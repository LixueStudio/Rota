// Crash guard: every 30 s, quietly writes the open windows, their tabs, tab groups and
// workspaces to one of five rotating backup files — only when something changed, so an
// idle browser writes nothing. After a crash (or a damaged session.json) the newest good
// backup brings everything back.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app } = require('electron');

const SLOTS = 5;
let timer = null;
let lastHash = '';
let slot = 0;

const dir = () => path.join(app.getPath('userData'), 'session-backups');

function write(snapshot) {
  const json = JSON.stringify(snapshot);
  const hash = crypto.createHash('sha1').update(json).digest('hex');
  if (hash === lastHash) return false;
  lastHash = hash;
  fs.mkdirSync(dir(), { recursive: true });
  const file = path.join(dir(), `backup-${slot}.json`);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ at: Date.now(), ...snapshot }));
  fs.renameSync(tmp, file);
  slot = (slot + 1) % SLOTS;
  return true;
}

// getSnapshot() → { windows: [...serialized], workspaces, containers }
function start(getSnapshot) {
  // Continue after the newest slot so the latest good backup is never overwritten first.
  const newest = list()[0];
  if (newest) slot = (Number(newest.slot) + 1) % SLOTS;
  clearInterval(timer);
  timer = setInterval(() => {
    try {
      const snap = getSnapshot();
      if (snap && snap.windows && snap.windows.length) write(snap);
    } catch {
      // disk full / busy: try again in 30 s
    }
  }, 30000);
  timer.unref?.();
}

function read(file) {
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(j.windows) || !j.windows.some((w) => w.tabs && w.tabs.length)) return null;
    return j;
  } catch {
    return null;
  }
}

// Newest first: [{ slot, at, windows: n, tabs: n, groups: n, sample }]
function list() {
  let files = [];
  try {
    files = fs.readdirSync(dir()).filter((f) => /^backup-\d\.json$/.test(f));
  } catch {
    return [];
  }
  const out = [];
  for (const f of files) {
    const j = read(path.join(dir(), f));
    if (!j) continue;
    const tabs = j.windows.flatMap((w) => w.tabs || []);
    out.push({
      slot: f.match(/\d/)[0],
      at: j.at || 0,
      windows: j.windows.length,
      tabs: tabs.length,
      groups: new Set(tabs.filter((t) => t.group).map((t) => t.group.id || t.group.name)).size,
      sample: tabs.slice(0, 3).map((t) => t.title || t.url),
    });
  }
  return out.sort((a, b) => b.at - a.at);
}

function load(slotId) {
  const s = slotId == null ? (list()[0] || {}).slot : String(slotId);
  return s == null || !/^\d$/.test(s) ? null : read(path.join(dir(), `backup-${s}.json`));
}

module.exports = { start, list, load, write };
