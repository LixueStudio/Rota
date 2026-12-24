// Privacy layer: tracking-parameter cleaner, local-network guard, crypto-miner
// blocking, WebRTC IP policy, DNS-over-HTTPS and fingerprint protection.
// Everything here is switched by settings and costs nothing while switched off.
const crypto = require('crypto');
const { app } = require('electron');
const data = require('./data');

// ---------------------------------------------------------------- tracking parameters
const TRACKING = new Set([
  'fbclid', 'gclid', 'dclid', 'gbraid', 'wbraid', 'msclkid', 'mc_cid', 'mc_eid', 'yclid', 'igshid', 'igsh',
  '_hsenc', '_hsmi', 'mkt_tok', 'oly_anon_id', 'oly_enc_id', 'vero_id', 'vero_conv', 'twclid', 'ttclid',
  'li_fat_id', 's_cid', 'ref_src', 'wickedid', 'srsltid', '_ga', '_gl', 'trk', 'trkCampaign',
]);
// Parameters that only mean tracking on particular sites.
const SITE_TRACKING = { 'youtube.com': ['si', 'pp'], 'youtu.be': ['si'], 'open.spotify.com': ['si'], 'instagram.com': ['igsh'], 'x.com': ['s', 't'], 'twitter.com': ['s', 't'] };

function hostMatches(host, domain) {
  return host === domain || host.endsWith('.' + domain);
}

// Returns the address without tracking parameters, or null if nothing changed.
function cleanUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!u.search) return null;
  const siteKeys = Object.entries(SITE_TRACKING).filter(([d]) => hostMatches(u.hostname, d)).flatMap(([, k]) => k);
  let changed = false;
  for (const key of [...u.searchParams.keys()]) {
    if (/^utm_/i.test(key) || TRACKING.has(key) || siteKeys.includes(key)) {
      u.searchParams.delete(key);
      changed = true;
    }
  }
  return changed ? u.toString() : null;
}

// ---------------------------------------------------------------- local network guard
function isPrivateHost(host) {
  const h = (host || '').replace(/^\[|\]$/g, '').toLowerCase();
  if (!h) return false;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h === '::1') return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254) || a === 0;
  }
  return /^f[cd][0-9a-f]{2}:/.test(h) || /^fe80:/.test(h);
}

// A public website asking for something on your own network (router, printer, local apps).
function lanBlocked(targetHost, pageHost) {
  if (data.getSettings().lanGuard === false) return false;
  return !!pageHost && isPrivateHost(targetHost) && !isPrivateHost(pageHost);
}

// ---------------------------------------------------------------- crypto miners
const MINER_HOSTS = [
  'coinhive.com', 'coin-hive.com', 'authedmine.com', 'cnhv.co', 'jsecoin.com', 'cryptoloot.pro', 'crypto-loot.com',
  'webminepool.com', 'minero.cc', 'coinimp.com', 'coinimp.net', 'monerominer.rocks', 'ppoi.org', 'minr.pw', 'webmine.pro',
  'cryptonoter.com', 'coinpot.co', 'deepminer.net', 'mineralt.io', 'webmine.cz', 'hashing.win', 'gridcash.net',
];
const MINER_PATH = /(coinhive|cryptonight|deepminer|xmrig|cryptoloot|webminer|coinimp)[^/]*\.(js|wasm)(\?|$)/i;

function isMiner(url) {
  if (data.getSettings().minerShield === false) return false;
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return MINER_HOSTS.some((d) => hostMatches(u.hostname, d)) || MINER_PATH.test(u.pathname);
}

// ---------------------------------------------------------------- WebRTC
// Hides your local network address from sites using WebRTC; while traffic goes
// through a proxy (WARP "only Rota" or a manual proxy) WebRTC must use it too.
function webrtcPolicy() {
  const s = data.getSettings();
  if (s.webrtcProtect === false) return 'default';
  return s.proxy ? 'disable_non_proxied_udp' : 'default_public_interface_only';
}

function applyWebrtc(wc) {
  try {
    if (wc && !wc.isDestroyed()) wc.setWebRTCIPHandlingPolicy(webrtcPolicy());
  } catch {
    // older webContents types
  }
}

// ---------------------------------------------------------------- DNS over HTTPS
const DOH = {
  cloudflare: ['Cloudflare (1.1.1.1)', 'https://cloudflare-dns.com/dns-query'],
  quad9: ['Quad9 (zararlı siteleri engeller)', 'https://dns.quad9.net/dns-query'],
  google: ['Google (8.8.8.8)', 'https://dns.google/dns-query'],
  adguard: ['AdGuard (reklamları da engeller)', 'https://dns.adguard-dns.com/dns-query'],
  family: ['Cloudflare Aile (zararlı + yetişkin içerik engeller)', 'https://family.cloudflare-dns.com/dns-query'],
};

function applyDoh() {
  const s = data.getSettings();
  // Child mode always uses the family resolver.
  const id = s.childMode ? 'family' : s.dohProvider || 'off';
  try {
    if (id === 'off') {
      app.configureHostResolver({ secureDnsMode: 'automatic' });
      return;
    }
    const template = id === 'custom' ? (s.dohCustom || '').trim() : DOH[id] && DOH[id][1];
    if (!template || !/^https:\/\//.test(template)) return;
    app.configureHostResolver({ secureDnsMode: 'secure', secureDnsServers: [template] });
  } catch (err) {
    console.error('doh', err);
  }
}

// ---------------------------------------------------------------- fingerprint protection
// Like Brave's "farbling": canvas, audio and a few hardware values get a tiny
// random difference that stays the same per site during a session, so sites can't
// build a stable fingerprint of this PC. Runs in the page before its own scripts.
const sessionSalt = crypto.randomBytes(16).toString('hex');

function fingerprintScript(url) {
  if (data.getSettings().fingerprintProtect === false) return null;
  let host;
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  const seed = crypto.createHash('sha256').update(sessionSalt + host).digest().readUInt32LE(0) || 1;
  return `(() => {
    let s = ${seed};
    const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
    const noise = (d) => { for (let i = 0; i < d.length; i += 4 * 61) d[i] = d[i] ^ (rnd() < 0.5 ? 1 : 0); };
    const C2D = CanvasRenderingContext2D.prototype;
    const getImageData = C2D.getImageData;
    C2D.getImageData = function (...a) { const r = getImageData.apply(this, a); try { noise(r.data); } catch (e) {} return r; };
    const copyNoisy = (canvas) => {
      const c = document.createElement('canvas');
      c.width = canvas.width; c.height = canvas.height;
      const x = c.getContext('2d');
      x.drawImage(canvas, 0, 0);
      if (c.width * c.height < 4e6) { const d = getImageData.call(x, 0, 0, c.width, c.height); noise(d.data); x.putImageData(d, 0, 0); }
      return c;
    };
    const HC = HTMLCanvasElement.prototype;
    const toDataURL = HC.toDataURL, toBlob = HC.toBlob;
    HC.toDataURL = function (...a) { try { if (this.width && this.height) return toDataURL.apply(copyNoisy(this), a); } catch (e) {} return toDataURL.apply(this, a); };
    HC.toBlob = function (...a) { try { if (this.width && this.height) return toBlob.apply(copyNoisy(this), a); } catch (e) {} return toBlob.apply(this, a); };
    for (const G of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      if (!G) continue;
      const gp = G.prototype.getParameter;
      G.prototype.getParameter = function (p) { if (p === 0x9245) return 'Google Inc.'; if (p === 0x9246) return 'ANGLE (Generic GPU)'; return gp.call(this, p); };
    }
    if (window.AudioBuffer) {
      const gcd = AudioBuffer.prototype.getChannelData;
      const done = new WeakSet();
      AudioBuffer.prototype.getChannelData = function (...a) { const d = gcd.apply(this, a); if (!done.has(d)) { done.add(d); for (let i = 0; i < d.length; i += 97) d[i] += (rnd() - 0.5) * 1e-7; } return d; };
    }
    if (window.AnalyserNode) {
      const gff = AnalyserNode.prototype.getFloatFrequencyData;
      AnalyserNode.prototype.getFloatFrequencyData = function (arr) { gff.call(this, arr); for (let i = 0; i < arr.length; i += 7) arr[i] += (rnd() - 0.5) * 1e-4; };
    }
    try {
      Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 4, configurable: true });
      Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => 8, configurable: true });
    } catch (e) {}
  })();`;
}

module.exports = { cleanUrl, isPrivateHost, lanBlocked, isMiner, webrtcPolicy, applyWebrtc, DOH, applyDoh, fingerprintScript };
