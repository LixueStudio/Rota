// Snoozed tabs ("Sonra hatırlat"): the tab closes now and comes back at the chosen time.
// Kept in snoozed.json so a restart in between does not lose them.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

let items = null;

function file() {
  return path.join(app.getPath('userData'), 'snoozed.json');
}

function load() {
  if (items) return items;
  try {
    items = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (!Array.isArray(items)) items = [];
  } catch {
    items = [];
  }
  return items;
}

function save() {
  try {
    const tmp = file() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(items || []));
    fs.renameSync(tmp, file());
  } catch {
    // disk busy: kept in memory until the next change
  }
}

// When: '1h' | '3h' | 'evening' | 'morning' | 'week'
function timeFor(when, now = new Date()) {
  const d = new Date(now);
  switch (when) {
    case 'test': if (process.env.ROTA_CHECK) return now.getTime() + 2000; return now.getTime() + 3600000;
    case '1h': return now.getTime() + 3600000;
    case '3h': return now.getTime() + 3 * 3600000;
    case 'evening':
      d.setHours(19, 0, 0, 0);
      if (d <= now) d.setDate(d.getDate() + 1);
      return d.getTime();
    case 'morning':
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
      return d.getTime();
    case 'week':
      d.setDate(d.getDate() + 7);
      d.setHours(9, 0, 0, 0);
      return d.getTime();
    default: {
      const n = Number(when);
      return Number.isFinite(n) && n > now.getTime() ? n : now.getTime() + 3600000;
    }
  }
}

function add({ url, title }, when) {
  const at = timeFor(when);
  load().push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), url, title: String(title || '').slice(0, 200), at, made: Date.now() });
  items.sort((a, b) => a.at - b.at);
  save();
  return at;
}

function list() {
  return load().slice();
}

// The snoozed tabs whose time has come; they leave the list.
function takeDue(now = Date.now()) {
  const due = load().filter((s) => s.at <= now);
  if (!due.length) return [];
  items = items.filter((s) => s.at > now);
  save();
  return due;
}

function take(id) {
  const s = load().find((x) => x.id === id);
  if (!s) return null;
  items = items.filter((x) => x.id !== id);
  save();
  return s;
}

function remove(id) {
  load();
  items = id ? items.filter((x) => x.id !== id) : [];
  save();
}

module.exports = { add, list, takeDue, take, remove, timeFor };
