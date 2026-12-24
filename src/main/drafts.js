// Text rescue ("Yazı kurtarma"): longer texts typed into web page boxes are kept for a
// week, so a closed tab, a crash or an expired login form does not lose them.
// Nothing is loaded until the first text arrives or the drafts page is opened.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const MAX_ITEMS = 60;
const MAX_TEXT = 100000;
const KEEP_MS = 7 * 24 * 3600 * 1000;

let items = null;
let timer = null;

function file() {
  return path.join(app.getPath('userData'), 'drafts.json');
}

function load() {
  if (items) return items;
  try {
    items = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (!Array.isArray(items)) items = [];
  } catch {
    items = [];
  }
  const cut = Date.now() - KEEP_MS;
  items = items.filter((d) => d && d.at > cut && typeof d.text === 'string');
  return items;
}

function save() {
  clearTimeout(timer);
  timer = setTimeout(saveNow, 800);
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
    // disk full or busy — try again with the next text
  }
}

// The page without its #fragment: the same form is found again after a reload.
function pageKey(url) {
  try {
    const u = new URL(url);
    u.hash = '';
    return u.href;
  } catch {
    return String(url || '');
  }
}

function put({ url, title, field, label, text }) {
  if (typeof text !== 'string' || typeof url !== 'string' || !/^https?:/.test(url)) return;
  text = text.slice(0, MAX_TEXT);
  const page = pageKey(url);
  const list = load();
  const i = list.findIndex((d) => d.page === page && d.field === field);
  // A text that was emptied stays as it was: emptying the box is how sites reset it after sending.
  if (text.trim().length < 20) return;
  const entry = { id: i >= 0 ? list[i].id : Date.now().toString(36) + Math.random().toString(36).slice(2, 6), page, url, title: String(title || '').slice(0, 200), field: String(field || '').slice(0, 200), label: String(label || '').slice(0, 120), text, at: Date.now() };
  if (i >= 0) list.splice(i, 1);
  list.unshift(entry);
  if (list.length > MAX_ITEMS) list.length = MAX_ITEMS;
  save();
}

// The saved text for a box, if the box is now empty and a text was kept for it.
function find(url, field) {
  const page = pageKey(url);
  return load().find((d) => d.page === page && d.field === field) || null;
}

function list() {
  return load().map((d) => ({ ...d, text: d.text.slice(0, 600), length: d.text.length }));
}

function get(id) {
  return load().find((d) => d.id === id) || null;
}

function remove(id) {
  load();
  items = id ? items.filter((d) => d.id !== id) : [];
  save();
}

module.exports = { put, find, list, get, remove, saveNow };
