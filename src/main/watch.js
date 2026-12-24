// Page watch ("Sayfa değişince haber ver"): a watched page is opened now and then in a
// hidden, muted window with your normal cookies (so pages you are signed in to work too),
// its text is compared with the last check, and when it changed Rota tells you what is new.
// One page is checked at a time and the hidden window is closed right after (~20 s).
// A watch can cover the whole page or only the part you had selected (a CSS path).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app, BrowserWindow, session } = require('electron');

const MAX = 30;
const EVERY = [15, 60, 360, 1440]; // minutes
let list = null; // [{ id, url, title, selector, every, added, checked, changed, hash, text, news, error, fails, unseen }]
let timer = null;
let busy = false;
let onChange = () => {};

function file() {
  return path.join(app.getPath('userData'), 'watched.json');
}

function load() {
  if (list) return list;
  try {
    list = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (!Array.isArray(list)) list = [];
  } catch {
    list = [];
  }
  return list;
}

function save() {
  try {
    const tmp = file() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(list));
    fs.renameSync(tmp, file());
  } catch {}
}

// Text that changes on every visit by itself (clocks, "5 dakika önce", counters) would
// make every check look like news, so those bits are dropped before comparing.
function normalize(text) {
  return String(text || '')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .map((l) => l.replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, '').replace(/\b\d+\s*(sn|saniye|dk|dakika|sa|saat|gün|sec|seconds?|min|minutes?|hours?|days?)\s*(önce|ago)\b/gi, '').trim())
    .filter((l) => l.length > 2)
    .join('\n')
    .slice(0, 60000);
}

function hashOf(text) {
  return crypto.createHash('sha1').update(text).digest('hex');
}

// New lines (in the new text but not in the old one), first few only.
function newLines(oldText, newText) {
  const old = new Set(String(oldText || '').split('\n'));
  return newText.split('\n').filter((l) => !old.has(l)).slice(0, 8);
}

const READ = (selector) => `(() => {
  const sel = ${JSON.stringify(selector || '')};
  const el = (sel && document.querySelector(sel)) || document.body;
  return { text: el ? el.innerText : '', title: document.title, found: !sel || !!document.querySelector(sel) };
})()`;

function fetchText(entry) {
  return new Promise((resolve) => {
    let done = false;
    const win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 900,
      webPreferences: { sandbox: true, session: session.defaultSession, backgroundThrottling: false, images: false, spellcheck: false },
    });
    const wc = win.webContents;
    wc.isRotaWatcher = true;
    wc.setAudioMuted(true);
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    const finish = (res) => {
      if (done) return;
      done = true;
      clearTimeout(hard);
      if (!win.isDestroyed()) win.destroy();
      resolve(res);
    };
    const hard = setTimeout(() => finish({ error: 'timeout' }), 30000);
    wc.on('did-fail-load', (e, code, desc, url, main) => {
      if (main && code !== -3) finish({ error: desc || String(code) });
    });
    wc.on('did-finish-load', () => {
      // let scripts fill the page in
      setTimeout(() => {
        if (done || wc.isDestroyed()) return;
        wc.executeJavaScript(READ(entry.selector)).then((r) => finish(r), () => finish({ error: 'read' }));
      }, 4000);
    });
    wc.loadURL(entry.url).catch(() => {});
  });
}

async function check(entry) {
  const r = await fetchText(entry);
  entry.checked = Date.now();
  if (r.error) {
    entry.fails = (entry.fails || 0) + 1;
    entry.error = r.error;
    save();
    return false;
  }
  entry.fails = 0;
  entry.error = r.found ? null : 'part';
  const text = normalize(r.text);
  const hash = hashOf(text);
  let changed = false;
  if (entry.hash && hash !== entry.hash && text.length) {
    const news = newLines(entry.text, text);
    // only lines that went away (a news item dropped off) is not worth a ping
    if (news.length) {
      entry.news = news;
      entry.changed = Date.now();
      entry.unseen = true;
      changed = true;
    }
  }
  if (text.length || !entry.hash) {
    entry.hash = hash;
    entry.text = text;
  }
  if (!entry.title && r.title) entry.title = r.title;
  save();
  if (changed) onChange(entry);
  return changed;
}

function due(e, now) {
  const every = (e.every || 60) * 60000;
  // back off when a page keeps failing (offline, signed out)
  const wait = every * Math.min(8, 2 ** Math.max(0, (e.fails || 0) - 1));
  return now - (e.checked || 0) >= wait;
}

async function tick() {
  if (busy || !enabled()) return;
  busy = true;
  try {
    const now = Date.now();
    const next = load().filter((e) => due(e, now)).sort((a, b) => (a.checked || 0) - (b.checked || 0))[0];
    if (next) await check(next);
  } finally {
    busy = false;
  }
}

let enabled = () => true;
function start(handler, isOn, minuteMs = Number(process.env.ROTA_CHECK && process.env.ROTA_WATCH_TICK) || 60000) {
  onChange = handler;
  enabled = isOn || enabled;
  clearInterval(timer);
  if (!load().length) return;
  timer = setInterval(tick, minuteMs);
  setTimeout(tick, Math.min(20000, minuteMs));
}

function add({ url, title, selector, every }) {
  load();
  const u = String(url || '');
  if (!/^https?:/.test(u)) return null;
  let e = list.find((x) => x.url === u && (x.selector || '') === (selector || ''));
  if (!e) {
    if (list.length >= MAX) list.shift();
    e = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), url: u, title: title || '', selector: selector || '', every: EVERY.includes(every) ? every : 60, added: Date.now() };
    list.push(e);
  }
  save();
  if (!timer) start(onChange, enabled);
  // first look right away, so the next change can be told apart
  if (!e.hash && !busy) {
    busy = true;
    check(e).finally(() => {
      busy = false;
    });
  }
  return e;
}

function remove(id) {
  load();
  list = id ? list.filter((e) => e.id !== id) : [];
  save();
}

function setEvery(id, every) {
  const e = load().find((x) => x.id === id);
  if (e && EVERY.includes(every)) {
    e.every = every;
    save();
  }
}

function seen(id) {
  const e = load().find((x) => x.id === id);
  if (e && e.unseen) {
    e.unseen = false;
    save();
  }
  return e || null;
}

async function checkNow(id) {
  const e = load().find((x) => x.id === id);
  if (!e || busy) return false;
  busy = true;
  try {
    return await check(e);
  } finally {
    busy = false;
  }
}

function summary() {
  return load().map(({ text, hash, ...rest }) => rest).reverse();
}

function isWatched(url) {
  return load().some((e) => e.url === url);
}

module.exports = { start, add, remove, setEvery, seen, checkNow, summary, isWatched, EVERY };
