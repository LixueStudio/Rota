// Atlas & Luna bridge (Rota Bridge Protocol v1). Loaded only when the "Atlas & Luna" setting is
// on; it then looks for the assistant every 15 s and costs nothing else until it is found.
//
// Discovery: the assistant writes %LOCALAPPDATA%\RotaBridges\<name>.json
//   { "name": "atlasluna", "port": 47880, "token": "…", "pid": 1234, "protocol": 1 }
// and serves on 127.0.0.1:<port>, every request carrying "X-Rota-Token: <token>":
//   GET  /rota/v1/hello     → { protocol: 1, app, version, manifestVersion }
//   GET  /rota/v1/manifest  → capabilities (see normalise() below)
//   GET  /rota/v1/stream    → server-sent events: "manifest" (changed) and "action" { id, type, args }
//   POST /rota/v1/event     ← Rota tells it something  { type, data }
//   POST /rota/v1/invoke    ← a palette / menu command { command, context } → { bubble?, text? }
//   POST /rota/v1/result    ← answer to an action      { id, ok, result | error }
//
// Actions the assistant may ask for: openTab, closeTab, listTabs, activeTab, switchGroup,
// readPage, bubble. Private windows are never reported or touched.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const PROTOCOL = 1;
const DIR = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'RotaBridges');

let rota = null; // helpers from main.js
let conn = null; // { name, port, token, hello, manifest }
let stream = null;
let timer = null;
let stopped = true;
const bubbles = [];
const listeners = new Set();
let lastTab = '';
let tabTimer = null;
const longSent = new Set();

// ---------------------------------------------------------------- HTTP helpers
function request(method, url, body, timeout = 8000) {
  return new Promise((resolve, reject) => {
    if (!conn) return reject(new Error('not connected'));
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const req = http.request({
      host: '127.0.0.1', port: conn.port, path: url, method, timeout,
      headers: { 'x-rota-token': conn.token, 'content-type': 'application/json', ...(payload ? { 'content-length': payload.length } : {}) },
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (d) => {
        text += d;
        if (text.length > 4 * 1024 * 1024) req.destroy();
      });
      res.on('end', () => {
        if (res.statusCode >= 400) return reject(new Error(`HTTP ${res.statusCode}`));
        try {
          resolve(text ? JSON.parse(text) : {});
        } catch {
          reject(new Error('bad json'));
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

// ---------------------------------------------------------------- manifest
// Only what Rota understands is kept; titles are plain text, ids are short slugs.
function normalise(m) {
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const slug = (v) => (typeof v === 'string' && /^[a-z0-9._-]{1,40}$/i.test(v) ? v : null);
  const CONTEXTS = ['page', 'selection', 'link', 'image'];
  const NEEDS = ['url', 'selection', 'pageText', 'image'];
  const cmd = (c) => slug(c && c.id) && str(c.title, 80) ? {
    id: c.id,
    title: str(c.title, 80),
    hint: str(c.hint, 120),
    needs: Array.isArray(c.needs) ? c.needs.filter((x) => NEEDS.includes(x)) : ['url'],
    contexts: Array.isArray(c.contexts) ? c.contexts.filter((x) => CONTEXTS.includes(x)) : [],
  } : null;
  return {
    app: str(m.app, 40) || 'Atlas & Luna',
    version: str(m.version, 20),
    manifestVersion: Number(m.manifestVersion) || 0,
    personas: (Array.isArray(m.personas) ? m.personas : []).filter((p) => slug(p && p.id)).slice(0, 6)
      .map((p) => ({ id: p.id, name: str(p.name, 30) || p.id, color: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : '' })),
    commands: (Array.isArray(m.commands) ? m.commands : []).map(cmd).filter(Boolean).slice(0, 40),
    menus: (Array.isArray(m.menus) ? m.menus : []).map(cmd).filter((c) => c && c.contexts.length).slice(0, 20),
    events: (Array.isArray(m.events) ? m.events : []).filter((e) => ['tab', 'longSession', 'selection'].includes(e)),
    actions: (Array.isArray(m.actions) ? m.actions : []).filter((a) => typeof a === 'string').slice(0, 30),
    longSessionMinutes: Math.min(240, Math.max(5, Number(m.longSessionMinutes) || 45)),
  };
}

function emit() {
  for (const fn of listeners) {
    try {
      fn(status());
    } catch {
      // listener gone
    }
  }
}

async function refreshManifest() {
  const m = normalise(await request('GET', '/rota/v1/manifest'));
  conn.manifest = m;
  emit();
}

// ---------------------------------------------------------------- discovery
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

function candidates() {
  let files = [];
  try {
    files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json'));
  } catch {
    return [];
  }
  const out = [];
  for (const f of files) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
      if (!Number.isInteger(j.port) || j.port < 1 || j.port > 65535 || typeof j.token !== 'string' || j.token.length < 16) continue;
      if (j.pid && !alive(j.pid)) continue;
      out.push({ name: String(j.name || path.basename(f, '.json')), port: j.port, token: j.token });
    } catch {
      // half-written file; next round
    }
  }
  // Atlas & Luna first, then any other program speaking the same protocol.
  return out.sort((a, b) => (b.name === 'atlasluna') - (a.name === 'atlasluna'));
}

let discovering = false;
async function discover() {
  if (conn || stopped || discovering) return;
  discovering = true;
  try {
    await discoverOnce();
  } finally {
    discovering = false;
  }
}

async function discoverOnce() {
  for (const c of candidates()) {
    conn = { ...c, hello: null, manifest: null };
    try {
      const hello = await request('GET', '/rota/v1/hello', undefined, 3000);
      if (Math.floor(Number(hello.protocol)) !== PROTOCOL) throw new Error('protocol');
      conn.hello = { app: String(hello.app || c.name).slice(0, 40), version: String(hello.version || '').slice(0, 20) };
      // A program connects only after the user allowed it once (remembered by name).
      const pending = conn;
      if (!(await rota.trust(c.name, conn.hello.app))) {
        if (conn === pending) conn = null;
        continue;
      }
      await refreshManifest();
      openStream();
      await request('POST', '/rota/v1/event', { type: 'hello', data: rota.info() }).catch(() => {});
      return;
    } catch (err) {
      if (process.env.ROTA_CHECK) console.error('[atlas] handshake failed', c.name, c.port, err.message);
      conn = null;
    }
  }
}

function disconnect() {
  if (stream) stream.destroy();
  stream = null;
  conn = null;
  emit();
}

// ---------------------------------------------------------------- event stream (assistant → Rota)
function openStream() {
  const req = http.request({ host: '127.0.0.1', port: conn.port, path: '/rota/v1/stream', method: 'GET', headers: { 'x-rota-token': conn.token, accept: 'text/event-stream' } }, (res) => {
    if (res.statusCode !== 200) {
      res.resume();
      return disconnect();
    }
    res.setEncoding('utf8');
    let buf = '';
    res.on('data', (chunk) => {
      buf += chunk;
      if (buf.length > 1024 * 1024) return disconnect();
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        let ev = 'message';
        let dat = '';
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) ev = line.slice(6).trim();
          else if (line.startsWith('data:')) dat += line.slice(5).trim();
        }
        onStreamEvent(ev, dat);
      }
    });
    res.on('end', disconnect);
    res.on('error', disconnect);
  });
  req.on('error', disconnect);
  req.end();
  stream = req;
}

function onStreamEvent(ev, raw) {
  let msg = {};
  try {
    msg = raw ? JSON.parse(raw) : {};
  } catch {
    return;
  }
  if (ev === 'manifest') refreshManifest().catch(() => {});
  else if (ev === 'action') runAction(msg);
}

async function runAction(msg) {
  const id = msg && msg.id;
  const type = String((msg && msg.type) || '');
  const args = (msg && msg.args) || {};
  let reply;
  try {
    reply = { id, ok: true, result: await rota.action(type, args) };
  } catch (err) {
    reply = { id, ok: false, error: String((err && err.message) || err) };
  }
  if (id !== undefined) request('POST', '/rota/v1/result', reply).catch(() => {});
}

// ---------------------------------------------------------------- Rota → assistant
function wants(event) {
  return !!(conn && conn.manifest && conn.manifest.events.includes(event));
}

function send(type, data) {
  if (!conn || !conn.manifest) return Promise.resolve(null);
  return request('POST', '/rota/v1/event', { type, data }).catch(() => null);
}

// Called by main.js when the visible tab changes (debounced; private tabs never come here).
function tabChanged(info) {
  if (!wants('tab') || !info || info.url === lastTab) return;
  clearTimeout(tabTimer);
  tabTimer = setTimeout(() => {
    lastTab = info.url;
    send('tab', info);
  }, 1500);
}

// Called every minute with how long the current tab / game has been in front.
function sessionTick(info) {
  if (!wants('longSession') || !info) return;
  const limit = conn.manifest.longSessionMinutes;
  const key = `${info.kind}:${info.url}`;
  if (info.minutes >= limit && !longSent.has(key)) {
    longSent.add(key);
    send('longSession', info);
  }
}

async function invoke(commandId, context) {
  if (!conn) throw new Error('Atlas & Luna bağlı değil');
  const res = await request('POST', '/rota/v1/invoke', { command: commandId, context }, 180000);
  if (res && (res.bubble || res.text)) addBubble(res.bubble || { text: res.text });
  return res;
}

function addBubble(b) {
  if (!b || typeof b.text !== 'string' || !b.text.trim()) return;
  const personas = (conn && conn.manifest && conn.manifest.personas) || [];
  const p = personas.find((x) => x.id === b.persona);
  bubbles.push({ text: b.text.slice(0, 8000), persona: p ? p.name : String(b.persona || conn?.hello?.app || 'Atlas & Luna').slice(0, 30), color: p ? p.color : '', at: Date.now() });
  if (bubbles.length > 60) bubbles.shift();
  emit();
  rota.showBubbles();
}

// ---------------------------------------------------------------- public
function status() {
  return {
    connected: !!(conn && conn.manifest),
    app: conn && conn.hello ? conn.hello.app : '',
    version: conn && conn.hello ? conn.hello.version : '',
    manifest: conn ? conn.manifest : null,
    bubbles,
  };
}

function start(helpers) {
  rota = helpers;
  if (!stopped) return;
  stopped = false;
  discover();
  timer = setInterval(discover, 15000);
  timer.unref?.();
}

function stop() {
  stopped = true;
  clearInterval(timer);
  disconnect();
}

module.exports = {
  PROTOCOL, DIR, start, stop, status, normalise, tabChanged, sessionTick, invoke, addBubble, send,
  onChange: (fn) => listeners.add(fn),
  offChange: (fn) => listeners.delete(fn),
  commands: () => (conn && conn.manifest ? conn.manifest.commands : []),
  menus: () => (conn && conn.manifest ? conn.manifest.menus : []),
  connected: () => !!(conn && conn.manifest),
};
