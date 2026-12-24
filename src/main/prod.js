// Productivity helpers that work in the background (each off until switched on):
// clipboard history, focus timer with site blocking, and the cache size limit.
const { clipboard, session, Notification } = require('electron');
const clip = require('./clip');
const crypto = require('crypto');
const data = require('./data');

// ---------------------------------------------------------------- clipboard history
// Kept in memory only (never written to disk); copied passwords are never recorded.
const clips = [];
const ignored = new Set();
let clipTimer = null;
let lastText = null;
let lastImage = null;
let tick = 0;

function ignore(text) {
  ignored.add(text);
  setTimeout(() => ignored.delete(text), 60000);
}

let polling = false;
async function pollClipboard() {
  if (polling) return;
  polling = true;
  try {
    await pollOnce();
  } finally {
    polling = false;
  }
}
async function pollOnce() {
  const text = await clip.readText();
  if (text && text !== lastText) {
    lastText = text;
    if (!ignored.has(text) && text.trim()) {
      const i = clips.findIndex((c) => c.type === 'text' && c.text === text);
      if (i >= 0) clips.splice(i, 1);
      clips.unshift({ id: crypto.randomBytes(4).toString('hex'), type: 'text', text: text.slice(0, 5000), at: Date.now() });
    }
  }
  // Pictures are checked less often (reading them costs more).
  if (++tick % 3) return;
  const img = await clip.readImage();
  if (!img) return;
  const small = img.resize({ width: 24 });
  const key = crypto.createHash('sha1').update(small.toBitmap()).digest('hex');
  if (key === lastImage) return;
  lastImage = key;
  const thumb = img.getSize().width > 480 ? img.resize({ width: 480 }) : img;
  clips.unshift({ id: key.slice(0, 8), type: 'image', image: thumb.toDataURL(), at: Date.now() });
  while (clips.filter((c) => c.type === 'image').length > 10) clips.splice(clips.map((c) => c.type).lastIndexOf('image'), 1);
}

function startClipboard() {
  clearInterval(clipTimer);
  clipTimer = null;
  if (!data.getSettings().clipboardHistory) {
    clips.length = 0;
    return;
  }
  clip.readText().then((t) => {
    if (lastText == null) lastText = t;
  });
  lastText = null;
  clipTimer = setInterval(() => {
    try {
      pollClipboard();
    } catch {
      // clipboard busy
    }
    if (clips.length > 50) clips.length = 50;
  }, 1500);
}

function copyClip(id) {
  const c = clips.find((x) => x.id === id);
  if (!c) return false;
  if (c.type === 'text') {
    lastText = c.text;
    clip.writeText(c.text);
  } else {
    clip.writeImage(require('electron').nativeImage.createFromDataURL(c.image));
  }
  return true;
}

// ---------------------------------------------------------------- focus timer (pomodoro)
const focus = { mode: 'idle', endsAt: 0, minutes: 25, allowOnce: new Set() };
let focusTimer = null;
let onFocusChange = () => {};

function focusState() {
  return { mode: focus.mode, endsAt: focus.endsAt, left: Math.max(0, focus.endsAt - Date.now()), sites: data.getSettings().focusSites || [] };
}

function notify(title, body) {
  if (Notification.isSupported() && !process.env.ROTA_CHECK) new Notification({ title, body, silent: false }).show();
}

function startFocus(minutes = 25, breakMinutes = 5) {
  clearTimeout(focusTimer);
  focus.mode = 'work';
  focus.minutes = minutes;
  focus.endsAt = Date.now() + minutes * 60000;
  focus.allowOnce.clear();
  focusTimer = setTimeout(() => {
    focus.mode = 'break';
    focus.endsAt = Date.now() + breakMinutes * 60000;
    notify('Mola zamanı', `${minutes} dakika odaklandın. ${breakMinutes} dakika ara ver.`);
    onFocusChange();
    focusTimer = setTimeout(() => {
      stopFocus();
      notify('Mola bitti', 'Yeni bir odak süresi başlatabilirsin.');
    }, breakMinutes * 60000);
  }, minutes * 60000);
  onFocusChange();
}

function stopFocus() {
  clearTimeout(focusTimer);
  focus.mode = 'idle';
  focus.endsAt = 0;
  onFocusChange();
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

// During a focus session the distracting sites wait.
function focusBlocked(url) {
  if (focus.mode !== 'work' || !/^https?:/.test(url)) return false;
  const host = hostOf(url);
  if (focus.allowOnce.has(host)) return false;
  return (data.getSettings().focusSites || []).some((s) => host === s || host.endsWith('.' + s));
}

function allowOnce(url) {
  focus.allowOnce.add(hostOf(url));
}

// ---------------------------------------------------------------- cache limit
let cacheTimer = null;
async function checkCache() {
  const mb = Number(data.getSettings().cacheLimitMB) || 0;
  if (!mb) return null;
  const size = await session.defaultSession.getCacheSize();
  if (size > mb * 1024 * 1024) {
    await session.defaultSession.clearCache();
    return size;
  }
  return 0;
}

function startCache() {
  clearInterval(cacheTimer);
  cacheTimer = null;
  if (Number(data.getSettings().cacheLimitMB) > 0) {
    cacheTimer = setInterval(() => checkCache().catch(() => {}), 10 * 60000);
    setTimeout(() => checkCache().catch(() => {}), 60000);
  }
}

function init(changed) {
  if (changed) onFocusChange = changed;
  startClipboard();
  startCache();
}

module.exports = { init, startClipboard, startCache, checkCache, clips: () => clips, copyClip, ignore, focusState, startFocus, stopFocus, focusBlocked, allowOnce };
