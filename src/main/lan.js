// Local network features (both off by default):
//
// 1) Device sync: two Rota computers on the same network share bookmarks and see each
//    other's open tabs. They are paired with a short code typed on both; the key made from
//    it never leaves the devices and every message is AES-256-GCM encrypted, so the network
//    (and nobody else) can read it. No server is involved: devices find each other with a
//    UDP broadcast and talk directly.
// 2) Phone companion: a small web page for a phone on the same Wi-Fi (opened by scanning a
//    QR code) to send links to the PC and see the open tabs. Protected by a secret link.
const http = require('http');
const dgram = require('dgram');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app } = require('electron');
const data = require('./data');

const HTTP_PORT = 47870;
const UDP_PORT = 47871;

let server = null;
let udp = null;
let beacon = null;
let hooks = { tabs: () => [], open: () => {}, changed: () => {} };
const peers = new Map(); // device -> { name, address, port, tabs, at }

// ---------------------------------------------------------------- crypto
function syncKey() {
  const k = data.getSettings().syncKey;
  return k ? Buffer.from(k, 'hex') : null;
}

function groupId(key) {
  return crypto.createHash('sha256').update(key).update('rota-group').digest('hex').slice(0, 16);
}

function seal(obj, key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(JSON.stringify(obj)), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}

function open(text, key) {
  const buf = Buffer.from(String(text), 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8'));
}

// Pairing: one device shows a code, the other types it. Both derive the same key.
function newCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = () => Array.from(crypto.randomBytes(4), (b) => abc[b % abc.length]).join('');
  return `${pick()}-${pick()}`;
}

function pair(code) {
  const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length < 8) return false;
  const key = crypto.scryptSync(clean, 'rota-lan-sync-v1', 32);
  data.setSettings({ syncKey: key.toString('hex'), lanSync: true });
  return true;
}

function unpair() {
  peers.clear();
  data.setSettings({ syncKey: null, lanSync: false });
}

function deviceId() {
  let id = data.getSettings().deviceId;
  if (!id) {
    id = crypto.randomBytes(8).toString('hex');
    data.setSettings({ deviceId: id });
  }
  return id;
}

// ---------------------------------------------------------------- what we share
function snapshot() {
  return {
    device: deviceId(),
    name: os.hostname(),
    port: server && server.address() ? server.address().port : 0,
    tabs: hooks.tabs().slice(0, 300),
    bookmarks: data.listBookmarks().map((b) => ({ url: b.url, title: b.title, folder: b.folder })).slice(0, 5000),
  };
}

function receive(snap, address) {
  if (!snap || !snap.device || snap.device === deviceId()) return;
  peers.set(snap.device, { name: String(snap.name || 'Rota'), address, port: snap.port, tabs: Array.isArray(snap.tabs) ? snap.tabs : [], at: Date.now() });
  // Bookmarks: everything either side has (deletions are not carried over).
  if (Array.isArray(snap.bookmarks)) data.addBookmarkList(snap.bookmarks.map((b) => ({ ...b, folder: b.folder || null })), 'Eşitlenen');
  hooks.changed();
}

// Sends our snapshot to a peer and stores theirs from the reply.
async function syncWith(address, port) {
  const key = syncKey();
  if (!key) return false;
  const host = address.includes(':') ? `[${address}]` : address;
  const res = await fetch(`http://${host}:${port}/sync`, {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: JSON.stringify({ g: groupId(key), p: seal(snapshot(), key) }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return false;
  receive(open(await res.text(), key), address);
  return true;
}

// ---------------------------------------------------------------- HTTP server (sync + phone page)
const PHONE_PAGE = path.join(__dirname, '..', 'pages', 'companion.html');

function send(res, code, body, type = 'application/json; charset=utf-8', extra = {}) {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...extra });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

// Only the page's own script may run on the phone, and no other site can put the page in a frame.
function sendPhonePage(res) {
  const nonce = crypto.randomBytes(16).toString('base64');
  const html = fs.readFileSync(PHONE_PAGE, 'utf8').replace('<script>', `<script nonce="${nonce}">`);
  const csp = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`;
  send(res, 200, html, 'text/html; charset=utf-8', { 'content-security-policy': csp });
}

function readBody(req, max = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const parts = [];
    req.on('data', (d) => {
      size += d.length;
      if (size > max) {
        reject(new Error('too big'));
        req.destroy();
      } else parts.push(d);
    });
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
  });
}

function privateClient(req) {
  const a = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|::1$|fe80:|f[cd])/i.test(a);
}

function sameToken(a, b) {
  return typeof a === 'string' && typeof b === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

async function onRequest(req, res) {
  if (!privateClient(req)) return send(res, 403, { error: 'local network only' });
  const url = new URL(req.url, 'http://x');
  try {
    // Device sync
    if (url.pathname === '/sync' && req.method === 'POST') {
      const key = syncKey();
      if (!key || !data.getSettings().lanSync) return send(res, 404, { error: 'off' });
      const msg = JSON.parse(await readBody(req));
      if (msg.g !== groupId(key)) return send(res, 403, { error: 'other group' });
      receive(open(msg.p, key), String(req.socket.remoteAddress || '').replace(/^::ffff:/, ''));
      return send(res, 200, seal(snapshot(), key), 'text/plain');
    }
    // Phone companion: /c/<token>/…
    const m = url.pathname.match(/^\/c\/([a-f0-9]{32})(\/.*)?$/);
    const s = data.getSettings();
    if (m && s.companion && sameToken(m[1], s.companionToken)) {
      const rest = m[2] || '/';
      if (rest === '/' && req.method === 'GET') return sendPhonePage(res);
      if (rest === '/api/tabs' && req.method === 'GET') return send(res, 200, { name: os.hostname(), tabs: hooks.tabs() });
      if (rest === '/api/open' && req.method === 'POST') {
        const body = JSON.parse(await readBody(req, 16384));
        const target = data.inputToUrl(String(body.url || ''));
        if (!/^https?:/.test(target)) return send(res, 400, { error: 'bad url' });
        hooks.open(target);
        return send(res, 200, { ok: true });
      }
    }
    return send(res, 404, { error: 'not found' });
  } catch {
    return send(res, 400, { error: 'bad request' });
  }
}

function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal && /^(10\.|192\.168\.|172\.)/.test(i.address)) return i.address;
  }
  return '127.0.0.1';
}

// ---------------------------------------------------------------- discovery (UDP broadcast)
function announce() {
  const key = syncKey();
  if (!udp || !key || !server || !server.address()) return;
  const msg = Buffer.from(JSON.stringify({ rota: 1, g: groupId(key), d: deviceId(), port: server.address().port }));
  udp.send(msg, UDP_PORT, '255.255.255.255');
}

function startDiscovery() {
  if (udp || process.env.ROTA_CHECK) return;
  udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  udp.on('error', () => stopDiscovery());
  udp.on('message', (buf, rinfo) => {
    let msg;
    try {
      msg = JSON.parse(buf.toString('utf8'));
    } catch {
      return;
    }
    const key = syncKey();
    if (!key || msg.rota !== 1 || msg.g !== groupId(key) || msg.d === deviceId()) return;
    const known = peers.get(msg.d);
    // Talk to a device at most once a minute.
    if (known && Date.now() - known.at < 60000) return;
    syncWith(rinfo.address, msg.port).catch(() => {});
  });
  udp.bind(UDP_PORT, () => {
    udp.setBroadcast(true);
    announce();
  });
  beacon = setInterval(announce, 30000);
}

function stopDiscovery() {
  clearInterval(beacon);
  beacon = null;
  if (udp) {
    try {
      udp.close();
    } catch {
      // closed
    }
  }
  udp = null;
}

// ---------------------------------------------------------------- start / stop with the settings
function apply() {
  const s = data.getSettings();
  const want = (s.lanSync && s.syncKey) || s.companion;
  if (want && !server) {
    server = http.createServer(onRequest);
    // Scripted checks stay on this PC (no firewall question).
    const host = process.env.ROTA_CHECK ? '127.0.0.1' : '0.0.0.0';
    server.on('error', () => server.listen(0, host));
    server.listen(Number(process.env.ROTA_LAN_PORT) || HTTP_PORT, host);
  } else if (!want && server) {
    server.close();
    server = null;
  }
  if (s.lanSync && s.syncKey) startDiscovery();
  else stopDiscovery();
}

function init(h) {
  hooks = { ...hooks, ...h };
  apply();
}

function status() {
  const s = data.getSettings();
  const port = server && server.address() ? server.address().port : null;
  if (s.companion && !s.companionToken) data.setSettings({ companionToken: crypto.randomBytes(16).toString('hex') });
  const token = data.getSettings().companionToken;
  return {
    sync: !!(s.lanSync && s.syncKey),
    paired: !!s.syncKey,
    companion: !!s.companion,
    port,
    address: lanAddress(),
    phoneUrl: s.companion && port ? `http://${lanAddress()}:${port}/c/${token}/` : null,
    devices: [...peers.entries()].map(([id, p]) => ({ id, name: p.name, at: p.at, tabs: p.tabs })),
  };
}

function newCompanionLink() {
  data.setSettings({ companionToken: crypto.randomBytes(16).toString('hex') });
}

module.exports = { init, apply, status, newCode, pair, unpair, syncWith, newCompanionLink };
