// Profiles: fully separate Rota data folders (bookmarks, cookies, passwords,
// extensions). The default profile is the normal Rota folder; others live in
// <Rota>\Profiles\<id> and are opened with --rota-profile=<id>.
// Each profile is its own Rota process, so several can be open at once.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { app, shell } = require('electron');

let baseDir = null;
let currentId = 'default';

// The main Rota data folder, whichever profile is open.
function base() {
  return baseDir || app.getPath('userData');
}

function listFile() {
  return path.join(baseDir, 'profiles.json');
}

// Must run before anything touches userData.
function resolve(argv) {
  baseDir = app.getPath('userData');
  const arg = argv.find((a) => a.startsWith('--rota-profile='));
  const id = arg ? arg.slice('--rota-profile='.length).replace(/[^\w-]/g, '') : '';
  if (id && id !== 'default') {
    currentId = id;
    app.setPath('userData', path.join(baseDir, 'Profiles', id));
  }
}

function list() {
  let items = [];
  try {
    items = JSON.parse(fs.readFileSync(listFile(), 'utf8'));
  } catch {
    items = [];
  }
  return [{ id: 'default', name: 'Ana profil', emoji: '🙂' }, ...items.filter((p) => p.id !== 'default')];
}

function save(items) {
  fs.mkdirSync(baseDir, { recursive: true });
  fs.writeFileSync(listFile(), JSON.stringify(items.filter((p) => p.id !== 'default')));
}

function current() {
  return list().find((p) => p.id === currentId) || { id: currentId, name: currentId, emoji: '🙂' };
}

function add(name, emoji) {
  const clean = String(name || '').trim().slice(0, 40);
  if (!clean) return null;
  const id = 'p' + Date.now().toString(36);
  save([...list(), { id, name: clean, emoji: emoji || '🙂' }]);
  return id;
}

function remove(id) {
  if (id === 'default' || id === currentId) return false;
  save(list().filter((p) => p.id !== id));
  const dir = path.join(baseDir, 'Profiles', id);
  // Only ever delete inside our own Profiles folder.
  if (path.dirname(dir) === path.join(baseDir, 'Profiles')) fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

function launchArgs(id) {
  const args = app.isPackaged ? [] : [app.getAppPath()];
  if (id !== 'default') args.push(`--rota-profile=${id}`);
  return args;
}

function open(id) {
  const child = spawn(process.execPath, launchArgs(id), { detached: true, stdio: 'ignore' });
  child.unref();
}

function desktopShortcut(id) {
  const p = list().find((x) => x.id === id);
  if (!p) return false;
  const file = path.join(app.getPath('desktop'), `Rota - ${p.name.replace(/[\\/:*?"<>|]/g, ' ')}.lnk`);
  return shell.writeShortcutLink(file, {
    target: process.execPath,
    args: launchArgs(id).map((a) => (a.includes(' ') ? `"${a}"` : a)).join(' '),
    description: `Rota – ${p.name}`,
    icon: process.execPath,
    iconIndex: 0,
  });
}

module.exports = { base, resolve, list, current, add, remove, open, desktopShortcut, isDefault: () => currentId === 'default' };
