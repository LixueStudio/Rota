// Web apps (PWA-style): a site opens in its own window without an address bar, with
// its own desktop shortcut and icon. It shares cookies with normal Rota tabs, so you
// stay signed in. Links to other sites open in a normal Rota tab.
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, shell, nativeImage, net } = require('electron');
const data = require('./data');

const PRELOAD = path.join(__dirname, '..', 'preload', 'page-preload.js');
const open = new Map(); // id -> BrowserWindow

function list() {
  return data.getSettings().webApps || [];
}

function origin(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

function iconFile(id) {
  return path.join(app.getPath('userData'), 'apps', `${id}.ico`);
}

// An .ico file that simply wraps a PNG (supported since Windows Vista).
function pngToIco(png) {
  const head = Buffer.alloc(22);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(1, 4);
  head.writeUInt8(0, 6); // 256 px
  head.writeUInt8(0, 7);
  head.writeUInt16LE(1, 10);
  head.writeUInt16LE(32, 12);
  head.writeUInt32LE(png.length, 14);
  head.writeUInt32LE(22, 18);
  return Buffer.concat([head, png]);
}

async function saveIcon(id, faviconUrl, pageUrl) {
  const tries = [faviconUrl, `${origin(pageUrl)}/apple-touch-icon.png`, `${origin(pageUrl)}/favicon.ico`].filter(Boolean);
  for (const u of tries) {
    try {
      const res = await net.fetch(u);
      if (!res.ok) continue;
      const img = nativeImage.createFromBuffer(Buffer.from(await res.arrayBuffer()));
      if (img.isEmpty()) continue;
      fs.mkdirSync(path.dirname(iconFile(id)), { recursive: true });
      fs.writeFileSync(iconFile(id), pngToIco(img.resize({ width: 256, height: 256, quality: 'best' }).toPNG()));
      return iconFile(id);
    } catch {
      // try the next one
    }
  }
  return null;
}

function launchArgs(id) {
  const args = app.isPackaged ? [] : [app.getAppPath()];
  args.push(`--rota-app=${id}`);
  return args.map((a) => (a.includes(' ') ? `"${a}"` : a)).join(' ');
}

function shortcutFile(a) {
  return path.join(app.getPath('desktop'), `${a.name.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'Uygulama'}.lnk`);
}

async function install(tab) {
  const url = tab.displayUrl();
  if (!/^https?:/.test(url)) return null;
  const host = new URL(url).hostname.replace(/^www\./, '');
  const id = host.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  const name = (tab.title || host).split(/\s[-–|·:]\s/)[0].trim().slice(0, 40) || host;
  const icon = await saveIcon(id, tab.favicon, url);
  const entry = { id, name, url, icon };
  data.setSettings({ webApps: [...list().filter((a) => a.id !== id), entry] });
  if (!process.env.ROTA_CHECK) {
    shell.writeShortcutLink(shortcutFile(entry), {
      target: process.execPath,
      args: launchArgs(id),
      description: `${name} (Rota uygulaması)`,
      icon: icon || process.execPath,
      iconIndex: 0,
    });
  }
  return entry;
}

function remove(id) {
  const a = list().find((x) => x.id === id);
  if (!a) return false;
  data.setSettings({ webApps: list().filter((x) => x.id !== id) });
  for (const f of [shortcutFile(a), iconFile(id)]) fs.rmSync(f, { force: true });
  const w = open.get(id);
  if (w && !w.isDestroyed()) w.close();
  return true;
}

// openInRota(url) opens a link in a normal Rota tab.
function launch(id, openInRota) {
  const a = list().find((x) => x.id === id);
  if (!a) return false;
  const existing = open.get(id);
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore();
    existing.focus();
    return true;
  }
  const win = new BrowserWindow({
    width: 1100,
    height: 760,
    title: a.name,
    icon: a.icon && fs.existsSync(a.icon) ? a.icon : undefined,
    autoHideMenuBar: true,
    backgroundColor: '#16151f',
    webPreferences: { preload: PRELOAD, sandbox: true, contextIsolation: true, spellcheck: true },
  });
  win.setMenu(null);
  const home = origin(a.url);
  const wc = win.webContents;
  wc.setWindowOpenHandler(({ url }) => {
    if (origin(url) === home) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true } };
    openInRota(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => {
    // Sign-in pages of other sites (Google, Microsoft…) stay in the app window.
    if (origin(url) !== home && !/accounts\.|login\.|auth\.|oauth|signin/i.test(url)) {
      e.preventDefault();
      openInRota(url);
    }
  });
  wc.on('page-title-updated', (e, t) => win.setTitle(t ? `${t} — ${a.name}` : a.name));
  win.on('closed', () => open.delete(id));
  open.set(id, win);
  win.loadURL(a.url).catch(() => {});
  return true;
}

function idFromArgs(argv) {
  const arg = argv.find((x) => x.startsWith('--rota-app='));
  return arg ? arg.slice('--rota-app='.length).replace(/[^\w-]/g, '') : null;
}

module.exports = { list, install, remove, launch, idFromArgs, isAppWindow: (w) => [...open.values()].includes(w) };
