// Time on sites ("Site kullanım süreleri"): every 15 seconds the site in the front tab of
// the focused window gets 15 seconds, while you are at the computer (or a video plays).
// Private windows are never counted. Four weeks are kept, on this computer only.
const fs = require('fs');
const path = require('path');
const { app, powerMonitor, BrowserWindow } = require('electron');

const STEP = 15;
// checks can count faster (seconds between counts; each count still adds STEP seconds)
const TICK = (process.env.ROTA_CHECK && Number(process.env.ROTA_USAGE_TICK)) || STEP;
const KEEP_DAYS = 28;

let store = null; // { days: { 'YYYY-MM-DD': { host: seconds } } }
let timer = null;
let dirty = false;
let lastSave = 0;

function file() {
  return path.join(app.getPath('userData'), 'site-time.json');
}

function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function load() {
  if (store) return store;
  try {
    store = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (!store || typeof store.days !== 'object') store = { days: {} };
  } catch {
    store = { days: {} };
  }
  const keep = new Set();
  for (let i = 0; i < KEEP_DAYS; i++) keep.add(dayKey(new Date(Date.now() - i * 864e5)));
  for (const k of Object.keys(store.days)) if (!keep.has(k)) delete store.days[k];
  return store;
}

function saveNow() {
  if (!store || !dirty) return;
  dirty = false;
  lastSave = Date.now();
  try {
    const tmp = file() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(store));
    fs.renameSync(tmp, file());
  } catch {
    dirty = true;
  }
}

function hostOf(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, '') : null;
  } catch {
    return null;
  }
}

// Daily limits: { 'youtube.com': minutes } also cover subdomains (m.youtube.com).
let limitHook = null;
const told = new Set(); // 'day|limitHost' already announced
function limitFor(host, limits) {
  for (const [h, min] of Object.entries(limits || {})) if (min > 0 && (host === h || host.endsWith('.' + h))) return [h, min];
  return null;
}
function usedToday(limitHost) {
  const day = load().days[dayKey()] || {};
  let sec = 0;
  for (const [h, v] of Object.entries(day)) if (h === limitHost || h.endsWith('.' + limitHost)) sec += v;
  return sec;
}

function add(host, seconds, bw, tab) {
  const s = load();
  const k = dayKey();
  const day = s.days[k] || (s.days[k] = {});
  day[host] = (day[host] || 0) + seconds;
  if (limitHook) {
    const lim = limitFor(host, limitHook.limits());
    if (lim && !told.has(k + '|' + lim[0]) && usedToday(lim[0]) >= lim[1] * 60) {
      told.add(k + '|' + lim[0]);
      limitHook.reached(bw, tab, lim[0], lim[1]);
    }
  }
  dirty = true;
  if (Date.now() - lastSave > 120000) saveNow();
}

// findWin: BrowserWindow → Rota window (or null)
function start(findWin, enabled, hook) {
  stop();
  limitHook = hook || null;
  timer = setInterval(() => {
    if (!enabled()) return;
    // in checks the test window may sit behind other windows and nobody is at the keyboard
    const testing = TICK !== STEP;
    const focused = BrowserWindow.getFocusedWindow() || (testing ? BrowserWindow.getAllWindows()[0] : null);
    const bw = focused && findWin(focused);
    if (!bw || bw.isPrivate || !bw.active) return;
    const tab = bw.active;
    let idle = 0;
    try {
      idle = powerMonitor.getSystemIdleTime();
    } catch {
      idle = 0;
    }
    const watching = tab.wc && !tab.wc.isDestroyed() && tab.wc.isCurrentlyAudible();
    if (idle > 90 && !watching && !testing) return;
    const host = hostOf(tab.displayUrl());
    if (host) add(host, STEP, bw, tab);
  }, TICK * 1000);
}

function stop() {
  clearInterval(timer);
  timer = null;
}

function summary() {
  const s = load();
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 864e5);
    const k = dayKey(d);
    const map = s.days[k] || {};
    days.push({ key: k, date: d.getTime(), total: Object.values(map).reduce((a, b) => a + b, 0) });
  }
  const sum = (keys) => {
    const out = {};
    for (const k of keys) for (const [h, sec] of Object.entries(s.days[k] || {})) out[h] = (out[h] || 0) + sec;
    return Object.entries(out).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([host, seconds]) => ({ host, seconds }));
  };
  const limits = limitHook ? limitHook.limits() : {};
  return { today: sum([dayKey()]), week: sum(days.map((d) => d.key)), days, limits };
}

function clear() {
  store = { days: {} };
  dirty = true;
  saveNow();
}

module.exports = { start, stop, summary, clear, saveNow };
