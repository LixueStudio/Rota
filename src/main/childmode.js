// Child mode: PIN-protected safe search, adult-content DNS filter and a daily time limit.
// Inactive (no timers, no request rewriting) unless switched on in settings.
const crypto = require('crypto');
const { BrowserWindow } = require('electron');
const data = require('./data');

let unlockedUntil = 0;
let timer = null;

function on() {
  return !!data.getSettings().childMode;
}

function hashPin(pin, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(String(pin), salt, 32).toString('hex') };
}

function checkPin(pin) {
  const saved = data.getSettings().childPin;
  if (!saved || !saved.salt) return false;
  const { hash } = hashPin(pin, saved.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(saved.hash, 'hex'));
}

// Settings stay unlocked for 10 minutes after the right PIN.
function unlock(pin) {
  if (!checkPin(pin)) return false;
  unlockedUntil = Date.now() + 10 * 60000;
  return true;
}

function locked() {
  return on() && Date.now() > unlockedUntil;
}

function enable(pin, minutes) {
  if (!/^\d{4,8}$/.test(String(pin))) return false;
  data.setSettings({ childPin: hashPin(pin), childDailyMinutes: Math.max(10, Number(minutes) || 120), childMode: true });
  unlockedUntil = 0;
  return true;
}

function disable(pin) {
  if (!checkPin(pin)) return false;
  data.setSettings({ childMode: false });
  return true;
}

// ---------------------------------------------------------------- daily limit
function today() {
  const d = new Date(); // local day, not UTC
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function usage() {
  const u = data.getSettings().childUsage || {};
  return u.date === today() ? u : { date: today(), minutes: 0, extra: 0 };
}

function limitReached() {
  if (!on()) return false;
  const u = usage();
  return u.minutes >= (data.getSettings().childDailyMinutes || 120) + (u.extra || 0);
}

function extend(pin, minutes = 30) {
  if (!checkPin(pin)) return false;
  const u = usage();
  data.setSettings({ childUsage: { ...u, extra: (u.extra || 0) + minutes } });
  return true;
}

// Counts a minute whenever a Rota window is in front.
function start(onLimit) {
  if (timer) clearInterval(timer);
  timer = null;
  if (!on()) return;
  timer = setInterval(() => {
    if (!BrowserWindow.getFocusedWindow()) return;
    const u = usage();
    data.setSettings({ childUsage: { ...u, minutes: u.minutes + 1 } });
    if (limitReached()) onLimit();
  }, 60000);
}

// ---------------------------------------------------------------- safe search
// Returns a safe-search address for search engines, or null.
function safeSearchUrl(url) {
  if (!on()) return null;
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const h = u.hostname;
  const set = (k, v) => {
    if (u.searchParams.get(k) === v) return null;
    u.searchParams.set(k, v);
    return u.toString();
  };
  if (/(^|\.)google\.[a-z.]+$/.test(h) && /^\/(search|images)/.test(u.pathname)) return set('safe', 'active');
  if (/(^|\.)bing\.com$/.test(h) && u.pathname.startsWith('/search')) return set('adlt', 'strict');
  if (/(^|\.)duckduckgo\.com$/.test(h) && u.searchParams.has('q')) return set('kp', '1');
  if (/(^|\.)yandex\.[a-z.]+$/.test(h) && u.pathname.includes('search')) return set('family', 'yes');
  if (/(^|\.)search\.brave\.com$/.test(h)) return set('safesearch', 'strict');
  return null;
}

// YouTube "Restricted Mode" header.
function addHeaders(url, headers) {
  if (!on()) return;
  if (/^https:\/\/([a-z0-9-]+\.)?(youtube\.com|youtube-nocookie\.com|youtubei\.googleapis\.com)\//.test(url)) headers['YouTube-Restrict'] = 'Strict';
}

module.exports = { on, locked, unlock, enable, disable, usage, limitReached, extend, start, safeSearchUrl, addHeaders };
