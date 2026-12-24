// "Kaldığın yerden devam et": where you stopped long videos on any site, kept for 30 days.
// Loaded only when a page reports a video position.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const MAX_ITEMS = 300;
const KEEP_MS = 30 * 24 * 3600 * 1000;

let items = null; // { key: { t, d, at, title } }
let timer = null;

function file() {
  return path.join(app.getPath('userData'), 'video-positions.json');
}

function load() {
  if (items) return items;
  try {
    items = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (!items || typeof items !== 'object' || Array.isArray(items)) items = {};
  } catch {
    items = {};
  }
  const cut = Date.now() - KEEP_MS;
  for (const [k, v] of Object.entries(items)) if (!v || v.at < cut) delete items[k];
  return items;
}

function saveSoon() {
  clearTimeout(timer);
  timer = setTimeout(saveNow, 2000);
}

function saveNow() {
  clearTimeout(timer);
  timer = null;
  if (!items) return;
  try {
    const tmp = file() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(items));
    fs.renameSync(tmp, file());
  } catch {
    // try again with the next position
  }
}

function put(key, t, d, title) {
  if (typeof key !== 'string' || !key || key.length > 2000) return;
  if (!(t >= 0) || !(d > 0)) return;
  const all = load();
  // near the start or the end: nothing worth resuming
  if (t < 30 || t > d - 20) {
    if (all[key]) {
      delete all[key];
      saveSoon();
    }
    return;
  }
  delete all[key];
  all[key] = { t: Math.round(t), d: Math.round(d), at: Date.now(), title: String(title || '').slice(0, 160) };
  const keys = Object.keys(all);
  if (keys.length > MAX_ITEMS) for (const k of keys.slice(0, keys.length - MAX_ITEMS)) delete all[k];
  saveSoon();
}

function get(key) {
  const v = load()[key];
  return v ? { t: v.t, d: v.d } : null;
}

function clear() {
  items = {};
  saveNow();
}

module.exports = { put, get, clear, saveNow };
