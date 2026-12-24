// Chrome extensions: Rota's own CRX3 installer (./extensions/crx_installer.js, loaded only when
// needed) plus electron-chrome-extensions for the chrome.tabs / action APIs and toolbar buttons.
// electron-chrome-extensions is used under GPL-3.0 (see the README before publishing Rota).
const fs = require('fs');
const path = require('path');
const { app, session, dialog, nativeImage } = require('electron');
const { ElectronChromeExtensions } = require('electron-chrome-extensions');

let ext = null;
let hooks = null;
let installer = null;
const busy = new Set();

const crx = () => (installer ||= require('./extensions/crx_installer'));
const ses = () => session.defaultSession;
const api = () => ses().extensions || ses();
const root = () => path.join(app.getPath('userData'), 'Extensions');
const stateFile = () => path.join(root(), 'rota-extensions.json');

const PERMISSION_TEXT = {
  '<all_urls>': 'Ziyaret ettiğin tüm sitelerdeki verileri okuyup değiştirebilir',
  tabs: 'Sekmelerini ve gezinme etkinliğini görebilir',
  history: 'Tarama geçmişini okuyup değiştirebilir',
  bookmarks: 'Yer imlerini okuyup değiştirebilir',
  cookies: 'Çerezlere erişebilir',
  downloads: 'İndirmelerini yönetebilir',
  clipboardRead: 'Panoya kopyaladıklarını okuyabilir',
  clipboardWrite: 'Panoya yazabilir',
  notifications: 'Bildirim gösterebilir',
  geolocation: 'Konumunu görebilir',
  nativeMessaging: 'Bilgisayardaki başka programlarla konuşabilir',
  webRequest: 'Ağ isteklerini görebilir',
  declarativeNetRequest: 'Sayfa içeriğini engelleyebilir',
  management: 'Diğer eklentileri yönetebilir',
  privacy: 'Gizlilik ayarlarını değiştirebilir',
  proxy: 'Ağ bağlantı ayarlarını değiştirebilir',
};

function permissionLines(manifest) {
  const perms = [...(manifest.permissions || []), ...(manifest.host_permissions || [])];
  const contentHosts = (manifest.content_scripts || []).flatMap((c) => c.matches || []);
  const lines = new Set();
  const broad = (p) => p === '<all_urls>' || /^\*:\/\/\*\/\*$|^https?:\/\/\*\/\*$/.test(p);
  if ([...perms, ...contentHosts].some(broad)) lines.add(PERMISSION_TEXT['<all_urls>']);
  for (const p of perms) if (typeof p === 'string' && PERMISSION_TEXT[p]) lines.add(PERMISSION_TEXT[p]);
  const sites = [...perms, ...contentHosts].filter((p) => typeof p === 'string' && p.includes('://') && !broad(p));
  if (sites.length) lines.add(`Şu sitelerdeki verilere erişebilir: ${sites.slice(0, 4).map((s) => s.replace(/^\*?:?\/\/|\/\*$/g, '')).join(', ')}${sites.length > 4 ? '…' : ''}`);
  return [...lines];
}

// ---------------------------------------------------------------- saved state
let state = null;
function loadState() {
  if (state) return state;
  try {
    state = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
  } catch {
    state = {};
  }
  return state;
}
function saveState() {
  fs.mkdirSync(root(), { recursive: true });
  fs.writeFileSync(stateFile(), JSON.stringify(state, null, 2));
}

// Newest unpacked version folder of an extension, or null.
function versionDir(id) {
  const dir = path.join(root(), id);
  let names = [];
  try {
    names = fs.readdirSync(dir).filter((n) => !n.startsWith('.') && fs.existsSync(path.join(dir, n, 'manifest.json')));
  } catch {
    return null;
  }
  if (!names.length) return null;
  const num = (n) => n.replace(/_\d+$/, '').split('.').map((x) => parseInt(x, 10) || 0);
  names.sort((a, b) => {
    const pa = num(a);
    const pb = num(b);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pb[i] || 0) !== (pa[i] || 0)) return (pb[i] || 0) - (pa[i] || 0);
    return 0;
  });
  return path.join(dir, names[0]);
}

function manifestOf(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8').replace(/^﻿/, ''));
  } catch {
    return {};
  }
}

function loaded(id) {
  try {
    return api().getExtension(id);
  } catch {
    return null;
  }
}

async function loadDir(dir) {
  const e = await api().loadExtension(dir, { allowFileAccess: true });
  refreshRules();
  return e;
}

// ---------------------------------------------------------------- network rules (declarativeNetRequest)
// Electron never applies extension DNR rules; ./extensions/dnr.js does (loaded only if needed).
let dnr = null;
let dnrTimer = null;
function refreshRules() {
  const all = api().getAllExtensions();
  const wants = all.some((e) => e.manifest && e.manifest.declarative_net_request);
  if (!wants && !dnr) return;
  dnr ||= require('./extensions/dnr');
  dnr.update(all);
  // The extension may switch rulesets or change its dynamic rules later: check now and then.
  if (dnr.active() && !dnrTimer) {
    dnrTimer = setInterval(() => dnr.update(api().getAllExtensions()), 15000);
    dnrTimer.unref?.();
  } else if (!dnr.active() && dnrTimer) {
    clearInterval(dnrTimer);
    dnrTimer = null;
  }
}

function requestFilter(details, pageUrl) {
  return dnr && dnr.active() ? dnr.match(details, pageUrl) : null;
}

// Loads every enabled extension. Only folder names are read here; the installer module is
// required the first time something is installed or updated.
async function loadAll() {
  const st = loadState();
  let ids = [];
  try {
    ids = fs.readdirSync(root()).filter((n) => /^[a-p]{32}$/.test(n));
  } catch {
    return;
  }
  for (const id of ids) {
    if (st[id] && st[id].enabled === false) continue;
    const dir = versionDir(id);
    if (!dir || loaded(id)) continue;
    try {
      await loadDir(dir);
    } catch (err) {
      console.error('extension load failed', id, err.message);
    }
  }
}

// ---------------------------------------------------------------- install / update / remove
async function askInstall(manifest, dir, update) {
  if (process.env.ROTA_CHECK) return true;
  const lines = permissionLines(manifest);
  let icon;
  const icons = manifest.icons || {};
  const size = Object.keys(icons).map(Number).sort((a, b) => b - a)[0];
  if (size) icon = nativeImage.createFromPath(path.join(dir, icons[size]));
  const name = displayName(manifest, dir);
  const res = await dialog.showMessageBox(hooks.focusedWindow(), {
    type: 'question',
    title: update ? 'Eklenti güncellemesi' : 'Eklenti ekle',
    message: update ? `"${name}" güncellemesi yeni izinler istiyor. Güncellensin mi?` : `"${name}" Rota'ya eklensin mi?`,
    detail: lines.length ? 'Bu eklenti:\n• ' + lines.join('\n• ') : 'Bu eklenti özel bir izin istemiyor.',
    icon: icon && !icon.isEmpty() ? icon : undefined,
    buttons: [update ? 'Güncelle' : 'Eklentiyi ekle', 'İptal'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  return res.response === 0;
}

// "__MSG_appName__" → the English (or first) translation from _locales.
function displayName(m, dir) {
  const raw = m.name || '';
  const key = (raw.match(/^__MSG_(.+)__$/) || [])[1];
  if (!key) return raw;
  const dl = m.default_locale || 'en';
  for (const loc of [dl, 'en', 'en_US']) {
    try {
      const msgs = JSON.parse(fs.readFileSync(path.join(dir, '_locales', loc, 'messages.json'), 'utf8').replace(/^﻿/, ''));
      const hit = Object.entries(msgs).find(([k]) => k.toLowerCase() === key.toLowerCase());
      if (hit && hit[1].message) return hit[1].message;
    } catch {
      // try the next locale
    }
  }
  return m.short_name && !m.short_name.startsWith('__MSG_') ? m.short_name : '';
}

async function install(input) {
  const id = crx().parseId(input);
  if (!id) throw new Error('Geçerli bir eklenti kimliği ya da mağaza bağlantısı değil');
  if (busy.has(id)) throw new Error('Bu eklenti zaten kuruluyor');
  busy.add(id);
  try {
    const before = loaded(id);
    const prep = await crx().prepare(ses(), id);
    const oldPerms = before ? permissionLines(before.manifest || {}).join('\n') : null;
    const newPerms = permissionLines(prep.manifest).join('\n');
    // Updates only ask again when they want more than before.
    if (!before || oldPerms !== newPerms) {
      if (!(await askInstall(prep.manifest, prep.tmp, !!before))) {
        crx().discard(prep);
        return { ok: false, cancelled: true };
      }
    }
    if (before) api().removeExtension(id);
    const dir = crx().commit(prep);
    const e = await loadDir(dir);
    const st = loadState();
    st[id] = { ...(st[id] || {}), enabled: true, version: prep.manifest.version, installed: st[id] ? st[id].installed : Date.now(), updated: Date.now() };
    saveState();
    return { ok: true, id, name: e.name || displayName(prep.manifest, dir), version: e.version, updated: !!before };
  } finally {
    busy.delete(id);
  }
}

async function setEnabled(id, on) {
  const st = loadState();
  st[id] = { ...(st[id] || {}), enabled: !!on };
  saveState();
  if (on && !loaded(id)) {
    const dir = versionDir(id);
    if (dir) await loadDir(dir);
  } else if (!on && loaded(id)) {
    api().removeExtension(id);
    refreshRules();
  }
}

async function remove(id) {
  if (!/^[a-p]{32}$/.test(id)) return;
  if (loaded(id)) api().removeExtension(id);
  refreshRules();
  fs.rmSync(path.join(root(), id), { recursive: true, force: true });
  const st = loadState();
  delete st[id];
  saveState();
}

// Checks Google's update server; installs what is newer. Returns the updated names.
async function update(onlyId) {
  const all = list().filter((x) => !onlyId || x.id === onlyId);
  const newer = await crx().checkUpdates(ses(), all.map((x) => ({ id: x.id, version: x.version })));
  const done = [];
  for (const n of newer) {
    try {
      const r = await install(n.id);
      if (r.ok) done.push(r.name);
    } catch (err) {
      console.error('extension update failed', n.id, err.message);
    }
  }
  const st = loadState();
  st.__lastCheck = Date.now();
  saveState();
  return done;
}

// Once a day, a minute after start-up (so it never slows the first window).
function scheduleAutoUpdate() {
  setTimeout(() => {
    const st = loadState();
    if (Date.now() - (st.__lastCheck || 0) < 24 * 3600 * 1000) return;
    if (!list().length) return;
    update().catch(() => {});
  }, 60 * 1000).unref?.();
}

// ---------------------------------------------------------------- setup
function init(h) {
  hooks = h;
  ext = new ElectronChromeExtensions({
    license: 'GPL-3.0',
    session: ses(),
    async createTab(details) {
      const bw = hooks.windowById(details.windowId) || hooks.focusedBrowserWin() || hooks.newWindow();
      const tab = bw.newTab(details.url || null, { background: details.active === false });
      return [tab.wc, bw.win];
    },
    selectTab(wc) {
      const found = hooks.find(wc);
      if (found && found.tab) found.win.activate(found.tab.id);
    },
    removeTab(wc) {
      const found = hooks.find(wc);
      if (found && found.tab) found.win.closeTab(found.tab.id);
    },
    async createWindow(details) {
      const url = Array.isArray(details.url) ? details.url[0] : details.url;
      return hooks.newWindow(url).win;
    },
    removeWindow(win) {
      if (!win.isDestroyed()) win.close();
    },
  });
  ElectronChromeExtensions.handleCRXProtocol(ses());
  // `browser` → `chrome` in extension workers and pages (see preload/ext-compat.js).
  const compat = path.join(__dirname, '..', 'preload', 'ext-compat.js');
  if (ses().registerPreloadScript) {
    ses().registerPreloadScript({ id: 'rota-ext-compat-sw', type: 'service-worker', filePath: compat });
    ses().registerPreloadScript({ id: 'rota-ext-compat-frame', type: 'frame', filePath: compat });
  }
  ext.on('browser-action-popup-created', () => {});
  scheduleAutoUpdate();
  require('./shields').setExtensionFilter(requestFilter);
  return loadAll().catch((err) => console.error('extensions load failed', err));
}

function addTab(wc, win) {
  if (ext && wc && !wc.isDestroyed() && wc.session === ses()) ext.addTab(wc, win);
}

function selectTab(wc) {
  if (ext && wc && !wc.isDestroyed() && wc.session === ses()) ext.selectTab(wc);
}

function contextMenuItems(wc, params) {
  if (!ext || wc.session !== ses()) return [];
  try {
    return ext.getContextMenuItems(wc, params);
  } catch {
    return [];
  }
}

function iconOf(dir, m) {
  const icons = m.icons || {};
  const size = Object.keys(icons).map(Number).sort((a, b) => b - a)[0];
  try {
    if (size) return nativeImage.createFromPath(path.join(dir, icons[size])).resize({ width: 48, height: 48 }).toDataURL();
  } catch {
    // no icon
  }
  return '';
}

// Installed extensions, enabled or not.
function list() {
  const st = loadState();
  let ids = [];
  try {
    ids = fs.readdirSync(root()).filter((n) => /^[a-p]{32}$/.test(n));
  } catch {
    ids = [];
  }
  const live = new Map(api().getAllExtensions().map((e) => [e.id, e]));
  for (const id of live.keys()) if (!ids.includes(id)) ids.push(id);
  const out = [];
  for (const id of ids) {
    const e = live.get(id);
    const dir = e ? e.path : versionDir(id);
    if (!dir) continue;
    const m = e ? e.manifest || {} : manifestOf(dir);
    const msg = (s) => (typeof s === 'string' && s.startsWith('__MSG_') ? '' : s);
    const action = m.action || m.browser_action || {};
    out.push({
      id,
      name: (e && msg(e.name)) || displayName(m, dir) || id,
      version: e ? e.version : m.version,
      description: msg(m.description) || '',
      icon: iconOf(dir, m),
      enabled: !!e,
      popup: action.default_popup || '',
      options: m.options_page || (m.options_ui && m.options_ui.page) || '',
      installed: (st[id] && st[id].installed) || 0,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function status(id) {
  const e = loaded(id);
  if (e) return { installed: true, enabled: true, version: e.version, busy: busy.has(id) };
  if (versionDir(id)) return { installed: true, enabled: false, busy: busy.has(id) };
  return { installed: false, busy: busy.has(id) };
}

module.exports = { requestFilter, ruleStats: () => (dnr ? dnr.stats() : []), init, addTab, selectTab, contextMenuItems, list, install, remove, update, setEnabled, status, permissionLines };
