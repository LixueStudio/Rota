// Rota browser - main process.
// Test switches (ROTA_CHECK and friends) skip questions and load scripts: only in development.
if (require('electron').app.isPackaged) {
  for (const k of Object.keys(process.env)) if (/^ROTA_/i.test(k) && k.toUpperCase() !== 'ROTA_PROFILE') delete process.env[k];
}
// Startup profiling for development: ROTA_REQTIME=<path to a module-timing script>.
if (process.env.ROTA_REQTIME && process.env.ROTA_CHECK) require(process.env.ROTA_REQTIME);
const fs = require('fs');
const path = require('path');
const { app, protocol, session, ipcMain, nativeTheme, dialog, clipboard, shell, nativeImage, Notification, BrowserWindow, webContents } = require('electron');
const data = require('./data');
const shields = require('./shields');
const downloads = require('./downloads');
const menus = require('./menus');
const passwords = require('./passwords');
const { calculate } = require('./calc');
const { convert } = require('./convert');
const prod = require('./prod');
const formfill = require('./formfill');
const media = require('./media');
const devtools = require('./devtools');
const extensions = require('./extensions');
const updater = require('./updater');
const warp = require('./warp');
const skins = require('./skins');
const privacy = require('./privacy');
const appmode = require('./appmode');
const i18n = require('./i18n');
const clip = require('./clip');
const aitools = require('./aitools');
const gamemode = require('./gamemode');
const webapps = require('./webapps');
const bridge = require('./bridge');
const lan = require('./lan');
const tabtools = require('./tabtools');
const pt = require('./pagetools');
const profiles = require('./profiles');
const childmode = require('./childmode');
const { BrowserWin, windows, setHooks, findByContents, isInternal } = require('./window');

const PAGES = path.join(__dirname, '..', 'pages');
// Start-up timing for the performance report (tools\perf.ps1).
const STARTED = Date.now();
global.rotaPerf = { ready: 0, firstWindow: 0 };
const INTERNAL_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src * data: blob: crx: rota:; media-src *; font-src 'self' data:; connect-src 'self'; frame-src 'none'; frame-ancestors 'none'; object-src 'none'";
const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
const SCROLL_CSS = '::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-track{background:transparent}::-webkit-scrollbar-thumb{background:rgba(128,128,128,.45);border-radius:8px;border:2px solid transparent;background-clip:content-box}::-webkit-scrollbar-thumb:hover{background-color:rgba(128,128,128,.7)}';
const NIGHT_CSS = 'html{filter:invert(.9) hue-rotate(180deg)!important;background:#fff!important}img,video,picture,canvas,iframe,embed,object,[style*="background-image"]{filter:invert(1.1) hue-rotate(180deg)!important}';

app.setName('Rota');
// Middle-click autoscroll and smooth scrolling, like Chrome on Windows.
app.commandLine.appendSwitch('enable-blink-features', 'MiddleClickAutoscroll');
app.commandLine.appendSwitch('enable-smooth-scrolling');
// PDF viewer: drawing / signature and highlighter tools (Chromium's own annotation mode).
app.commandLine.appendSwitch('enable-features', 'PdfInk2,PdfUseSkiaRenderer');
if (process.env.ROTA_DEBUG) {
  const debugLog = (msg) => fs.appendFileSync(process.env.ROTA_DEBUG, `${new Date().toISOString()} ${msg}\n`);
  process.on('uncaughtException', (e) => debugLog('uncaught ' + (e && e.stack)));
  process.on('unhandledRejection', (e) => debugLog('rejection ' + (e && e.stack)));
  app.on('before-quit', () => debugLog('before-quit ' + new Error().stack));
  app.on('window-all-closed', () => debugLog('window-all-closed'));
  process.on('exit', (c) => debugLog('exit ' + c));
}
i18n.install(require('electron'));
if (appmode.portableDir()) app.setPath('userData', appmode.portableDir());
if (process.env.ROTA_PROFILE) app.setPath('userData', process.env.ROTA_PROFILE);
profiles.resolve(process.argv);
appmode.applyGpuSwitch();
if (process.env.ROTA_CHECK) {
  // Scripted checks keep their downloads inside the test profile.
  if (process.env.ROTA_PROFILE) app.setPath('downloads', path.join(process.env.ROTA_PROFILE, 'downloads'));
  if (process.env.ROTA_PROFILE) app.setPath('pictures', path.join(process.env.ROTA_PROFILE, 'pictures'));
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
}
app.setAppUserModelId('com.rota.browser');
protocol.registerSchemesAsPrivileged([
  { scheme: 'rota', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let lastFocused = null;
let quitting = false;
const readerCache = new Map();
let readabilitySource = null;

// ---------------------------------------------------------------- protocol
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };

const WALLPAPER_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm' };

function wallpaperFile() {
  const dir = app.getPath('userData');
  for (const ext of Object.keys(WALLPAPER_TYPES)) {
    const f = path.join(dir, 'wallpaper' + ext);
    if (fs.existsSync(f)) return f;
  }
  return null;
}

// The chosen colour theme for Rota's own pages, added to the end of common.css.
function skinCss() {
  const sk = skins.skin(data.getSettings().skin);
  const vars = (list) => list.filter(([, v]) => /^#[0-9a-f]{3,8}$/i.test(v || '')).map(([k, v]) => `${k}:${v};`).join('');
  const d = sk.dark || {};
  const l = sk.light || {};
  return `\n:root{${vars([['--accent', sk.accent], ['--accent-2', sk.accent2], ['--bg', l.bg], ['--field', l.field]])}}`
    + `\n@media (prefers-color-scheme: dark){:root{${vars([['--bg', d.bg], ['--card', d.bar], ['--field', d.tabActive]])}}}`;
}

async function serveInternal(request) {
  const u = new URL(request.url);
  if (u.hostname === 'wallpaper') {
    const f = wallpaperFile();
    if (!f) return new Response('Bulunamadı', { status: 404 });
    return new Response(await fs.promises.readFile(f), { headers: { 'content-type': WALLPAPER_TYPES[path.extname(f).toLowerCase()] } });
  }
  const p = decodeURIComponent(u.pathname);
  const file = p === '/' || p === '' ? u.hostname + '.html' : p.slice(1);
  const full = path.normalize(path.join(PAGES, file));
  if (!full.startsWith(PAGES + path.sep)) return new Response('Bulunamadı', { status: 404 });
  try {
    let body = await fs.promises.readFile(full);
    if (file === 'common.css' || p.endsWith('/common.css')) body = body.toString('utf8') + skinCss();
    return new Response(body, {
      headers: { 'content-type': MIME[path.extname(full)] || 'application/octet-stream', 'content-security-policy': INTERNAL_CSP },
    });
  } catch {
    return new Response('Bulunamadı', { status: 404 });
  }
}

const readySessions = new WeakSet();
function setupSession(ses, isPrivate = false) {
  if (readySessions.has(ses)) return;
  readySessions.add(ses);
  ses.protocol.handle('rota', serveInternal);
  ses.setUserAgent(cleanUserAgent());
  shields.attach(ses);
  downloads.attach(ses, (wc) => {
    const found = findByContents(wc);
    return found ? found.win.win : null;
  });
  try {
    ses.setSpellCheckerLanguages(['tr', 'en-US']);
  } catch {
    // dictionaries are optional
  }
  setupPermissions(ses, isPrivate);
  proxySessions.add(ses);
  applyProxy(ses);
}

function cleanUserAgent() {
  return app.userAgentFallback.replace(/\s(Electron|rota-browser|Rota)\/\S+/gi, '');
}

// ---------------------------------------------------------------- proxy
const proxySessions = new Set();
function proxyConfig() {
  const raw = (data.getSettings().proxy || '').trim();
  if (!raw) return { mode: 'system' };
  return { proxyRules: raw, proxyBypassRules: '<local>' };
}

async function applyProxy(ses) {
  const list = ses ? [ses] : [...proxySessions];
  for (const s of list) {
    try {
      await s.setProxy(proxyConfig());
      await s.closeAllConnections();
    } catch (err) {
      console.error('proxy', err);
    }
  }
}

// ---------------------------------------------------------------- permissions
const PERMISSION_LABELS = {
  media: 'kameranı ve/veya mikrofonunu',
  geolocation: 'konumunu',
  notifications: 'bildirim göndermeyi',
  'clipboard-read': 'panonu okumayı',
  midi: 'MIDI cihazlarını',
  midiSysex: 'MIDI cihazlarını',
  'display-capture': 'ekranını paylaşmayı',
  idleDetection: 'bilgisayarı kullanıp kullanmadığını görmeyi',
};
const ALWAYS_ALLOWED = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock', 'keyboardLock']);

function setupPermissions(ses, isPrivate) {
  ses.setPermissionRequestHandler(async (wc, permission, callback, details) => {
    if (ALWAYS_ALLOWED.has(permission)) return callback(true);
    if (permission === 'openExternal') return callback(await askExternal(wc, details));
    if (permission === 'display-capture' && String(details.requestingUrl || '').startsWith('rota://recorder/')) return callback(true);
    const label = PERMISSION_LABELS[permission];
    if (!label) return callback(false);
    let origin;
    try {
      origin = new URL(details.requestingUrl).origin;
    } catch {
      return callback(false);
    }
    const key = permission === 'media' ? 'media:' + (details.mediaTypes || []).sort().join(',') : permission;
    const saved = data.getPermission(origin, key);
    if (typeof saved === 'boolean') return callback(saved);
    const found = findByContents(wc);
    const parent = found ? found.win.win : BrowserWindow.getFocusedWindow();
    const res = await dialog.showMessageBox(parent, {
      type: 'question',
      buttons: ['İzin ver', '15 dakikalığına izin ver', 'Sadece bu oturum', 'Engelle'],
      defaultId: 3,
      cancelId: 3,
      noLink: true,
      title: 'İzin isteği',
      message: `${new URL(origin).host} ${label} kullanmak istiyor.`,
      detail: 'Süreli izinler süre dolunca ya da Rota kapanınca kendiliğinden kalkar.',
      checkboxLabel: isPrivate ? undefined : '"İzin ver" ya da "Engelle" kararımı bu site için hatırla',
      checkboxChecked: !isPrivate,
    });
    if (res.response === 1) data.grantTemporarily(origin, key, 15 * 60000);
    if (res.response === 2) data.grantTemporarily(origin, key, Infinity);
    const allowed = res.response !== 3;
    if (res.checkboxChecked && !isPrivate && (res.response === 0 || res.response === 3)) data.setPermission(origin, key, allowed);
    callback(allowed);
  });
  ses.setPermissionCheckHandler((wc, permission, origin) => {
    if (ALWAYS_ALLOWED.has(permission)) return true;
    try {
      const o = new URL(origin).origin;
      // Only sites you allowed may look at cameras / microphones; answering "yes"
      // to everyone made YouTube start a separate video-capture process.
      if (permission === 'media') return ['media:audio', 'media:video', 'media:audio,video'].some((k) => data.getPermission(o, k) === true);
      return data.getPermission(o, permission) === true;
    } catch {
      return false;
    }
  });
}

// Links that open another program (mailto:, Zoom, WhatsApp…): only well-known kinds, only after
// a click, and only when you say yes. Everything else stays blocked.
const EXTERNAL = /^(mailto|tel|sms|zoommtg|zoomus|msteams|whatsapp|tg|discord|spotify|steam|slack|skype|magnet|vscode|figma|notion|obsidian|epic|com\.epicgames\.launcher|roblox|roblox-player|minecraft):/i;
async function askExternal(wc, details) {
  const url = String((details && details.externalURL) || '');
  const found = findByContents(wc);
  if (!EXTERNAL.test(url) || !found || (found.tab && Date.now() - (found.tab.lastActivation || 0) > 5000)) return false;
  let host = '';
  try {
    host = new URL(details.requestingUrl).host;
  } catch {
    host = shields.hostOf(wc.getURL()) || '';
  }
  if (process.env.ROTA_CHECK) return console.error('[external] would ask: ' + host + ' ' + url) || false;
  const res = await dialog.showMessageBox(found.win.win, {
    type: 'question',
    title: 'Rota',
    message: i18n.t('{0} başka bir program açmak istiyor').replace('{0}', host),
    detail: url.length > 200 ? url.slice(0, 200) + '…' : url,
    buttons: [i18n.t('Aç'), i18n.t('İptal')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  return res.response === 0;
}

// ---------------------------------------------------------------- state
function buildState(bw) {
  const s = data.getSettings();
  const tab = bw.active;
  const url = tab ? tab.displayUrl() : '';
  const host = shields.hostOf(url);
  const bookmarks = data.listBookmarks();
  const folders = [];
  for (const b of bookmarks) {
    if (!b.folder) continue;
    const top = b.folder.split(' / ')[0];
    if (!folders.includes(top)) folders.push(top);
  }
  return {
    private: bw.isPrivate,
    tabs: bw.visible().map((t) => t.info()),
    workspaces: bw.isPrivate ? [] : (s.workspaces || []).map((w) => ({ ...w, count: bw.tabs.filter((t) => t.ws === w.id).length })),
    activeWs: bw.ws,
    activeId: bw.activeId,
    splitId: bw.splitId,
    splits: bw.splits,
    syncScroll: bw.syncScroll,
    zen: !!bw.zen,
    activePanel: bw.activePanel,
    openPanels: [...bw.panels.keys()],
    fullscreen: bw.win.isFullScreen(),
    htmlFullscreen: bw.htmlFullscreen,
    findOpen: bw.findOpen,
    bookmarked: !!url && data.isBookmarked(url),
    shieldsOn: s.shields && !(host && shields.siteOff(host)),
    downloads: downloads.summary(),
    warp: warp.snapshot(),
    profile: profiles.isDefault() ? null : profiles.current(),
    child: childmode.on(),
    containers: bw.isPrivate ? [] : s.containers || [],
    media: bw.tabs.filter((t) => t.media && t.wc).map((t) => ({ id: t.id, title: t.title || t.displayUrl(), media: t.media, muted: t.muted })),
    settings: {
      bookmarksBar: s.bookmarksBar,
      sidebar: s.sidebar,
      nightMode: s.nightMode,
      verticalTabs: s.verticalTabs,
      skin: skins.skin(s.skin),
      compact: !!s.compact,
      showHome: s.showHome !== false,
      theme: s.theme,
      searchEngine: data.SEARCH_ENGINES[s.searchEngine] ? data.SEARCH_ENGINES[s.searchEngine].name : 'Google',
      addressBar: s.addressBar || 'top',
      animations: s.animations || 'normal',
      adaptiveColor: !!s.adaptiveColor,
      loadBar: s.loadBar !== false,
      clipLink: s.clipLink !== false,
    },
    panels: s.panels || [],
    bar: bookmarks.filter((b) => !b.folder).slice(0, 60),
    folders,
    dark: nativeTheme.shouldUseDarkColors,
  };
}

function broadcastState() {
  for (const w of windows) w.sendState();
}

// ---------------------------------------------------------------- session save
let saveTimer = null;
function saveSession() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveSessionNow, 800);
}

function saveSessionNow() {
  clearTimeout(saveTimer);
  const list = [...windows].filter((w) => !w.isPrivate && !w.win.isDestroyed()).map((w) => w.serialize());
  if (list.length || quitting) data.saveSession(list);
}

// ---------------------------------------------------------------- web contents wiring
function wireContents(wc, ctx) {
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const found = findByContents(wc);
    if (found && handleShortcut(found.win, input, found.tab)) event.preventDefault();
  });

  if (ctx.isUi) {
    // Cut / copy / paste (and "paste and go" in the address bar) for Rota's own text boxes.
    wc.on('context-menu', (event, params) => {
      const found = findByContents(wc);
      if (found && params.isEditable) menus.uiEditMenu(found.win, wc, params, wc === found.win.ui);
    });
    return;
  }

  privacy.applyWebrtc(wc);

  wc.setWindowOpenHandler(({ url, disposition, features }) => {
    const found = findByContents(wc);
    if (!found) return { action: 'deny' };
    if (url.startsWith('rota:') && !isInternal(wc.getURL())) return { action: 'deny' };
    // Pop-up blocker: a page may only open windows right after you clicked or typed in it.
    if (found.tab && data.getSettings().popupBlocker !== false && !isInternal(wc.getURL()) &&
        Date.now() - (found.tab.lastActivation || 0) > 2000) {
      found.tab.blockedPopups = [...(found.tab.blockedPopups || []), url].slice(-5);
      toast(found.win, 'Açılır pencere engellendi — açmak için kalkan simgesine tıkla');
      found.win.sendState();
      return { action: 'deny' };
    }
    // Real popups (sign-in windows and the like) keep window.opener working.
    if (disposition === 'new-window' && features) {
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: path.join(__dirname, '..', '..', 'assets', 'icon.png') } };
    }
    const background = disposition === 'background-tab';
    found.win.newTab(url, { background, opener: found.tab || null });
    return { action: 'deny' };
  });

  wc.on('did-create-window', (child) => {
    // Sign-in windows are plain web pages: they never reach Rota's own pages.
    child.webContents.on('will-navigate', (e, url) => {
      if (/^rota:/i.test(url)) e.preventDefault();
    });
    child.webContents.setWindowOpenHandler(({ url }) => {
      const found = findByContents(wc);
      if (found && /^https?:/i.test(url)) found.win.newTab(url);
      return { action: 'deny' };
    });
    child.webContents.on('before-input-event', (e, input) => {
      if (input.type === 'keyDown' && input.control && input.key.toLowerCase() === 'w') child.close();
    });
  });

  wc.on('will-navigate', (event, url) => {
    if (url.startsWith('rota:') && !isInternal(wc.getURL())) event.preventDefault();
  });

  wc.on('context-menu', (event, params) => {
    const found = findByContents(wc);
    if (found) menus.pageMenu(found.win, wc, params, found);
  });

  if (ctx.panel) {
    wc.on('page-favicon-updated', () => {});
    return;
  }

  const tab = ctx.tab;
  const bw = ctx.win;
  extensions.addTab(wc, bw.win);
  // Back / forward: the page you return to slides in from the side it came from.
  let hist = null;
  wc.on('did-navigate', (e, url) => {
    const nav = wc.navigationHistory;
    const idx = nav.getActiveIndex();
    const len = nav.length();
    let dir = null;
    if (hist && hist.urls[idx] === url) {
      if (idx < hist.idx) dir = 'back';
      else if (idx > hist.idx && len === hist.len) dir = 'forward';
    }
    const urls = [];
    for (let i = 0; i < len; i++) urls.push((nav.getEntryAtIndex(i) || {}).url);
    hist = { idx, len, urls };
    if (dir && (bw.activeId === tab.id || (bw.splitTiles && bw.splitTiles().includes(tab)))) navTransition(wc, dir);
  });
  // A fresh picture for the tab hover card once the page has finished loading.
  let thumbTimer = null;
  wc.on('did-stop-loading', () => {
    clearTimeout(thumbTimer);
    thumbTimer = setTimeout(() => {
      if (bw.activeId === tab.id || (bw.splitTiles && bw.splitTiles().includes(tab))) captureThumb(tab);
    }, 1200);
  });
  if (process.env.ROTA_CHECK) {
    wc.on('console-message', (e) => {
      if (e.level === 'error' || e.level === 'warning') console.error('[page]', String(e.message).slice(0, 300));
    });
  }
  const changed = () => {
    if (bw.activeId === tab.id && !bw.win.isDestroyed()) bw.win.setTitle((tab.title || 'Yeni sekme') + ' - Rota');
    bw.sendState();
  };

  wc.on('did-start-loading', () => {
    tab.loading = true;
    changed();
  });
  wc.on('did-stop-loading', () => {
    tab.loading = false;
    changed();
  });
  wc.on('did-start-navigation', (e) => {
    if (e.isMainFrame && !e.isSameDocument && prod.focusBlocked(e.url)) {
      const blocked = e.url;
      setImmediate(() => !wc.isDestroyed() && wc.loadURL(`rota://focusblock/?url=${encodeURIComponent(blocked)}`).catch(() => {}));
      return;
    }
    if (e.isMainFrame && !e.isSameDocument && /^https?:/.test(e.url) && childmode.limitReached()) {
      // Swapping the navigation from inside this event crashes Chromium; do it on the next tick.
      setImmediate(() => !wc.isDestroyed() && wc.loadURL('rota://childlimit/').catch(() => {}));
      return;
    }
    if (e.isMainFrame && !e.isSameDocument) {
      tab.paintBackground(e.url);
      tab.media = null;
      tab.blockedPopups = [];
      tab.blocked = 0;
      tab.favicon = null;
    }
  });
  wc.on('did-navigate', (e, url) => {
    tab.url = url;
    tab.nightKey = null;
    if (!bw.isPrivate) applySiteZoom(wc, url);
    if (!bw.isPrivate) data.recordVisit(url, wc.getTitle());
    changed();
    saveSession();
  });
  wc.on('did-navigate-in-page', (e, url, isMainFrame) => {
    if (!isMainFrame) return;
    tab.url = url;
    if (!bw.isPrivate) data.recordVisit(url, wc.getTitle());
    changed();
    saveSession();
  });
  wc.on('page-title-updated', (e, title) => {
    tab.title = title;
    if (!bw.isPrivate) data.updateTitle(tab.url, title);
    changed();
  });
  wc.on('page-favicon-updated', (e, favicons) => {
    tab.favicon = favicons && favicons[0] ? favicons[0] : null;
    changed();
  });
  wc.on('audio-state-changed', (e) => {
    tab.audible = !!e.audible;
    changed();
  });
  wc.on('did-navigate-in-page', (e, url, isMainFrame) => isMainFrame && sponsorBlock(wc));
  wc.on('did-change-theme-color', (e, color) => {
    tab.themeColor = color || null;
    changed();
  });
  wc.on('media-started-playing', () => {
    tab.media = 'playing';
    changed();
  });
  wc.on('media-paused', () => {
    if (tab.media) tab.media = 'paused';
    changed();
  });
  wc.on('zoom-changed', (e, dir) => zoomContents(wc, dir === 'in' ? 1 : -1, bw));
  wc.on('found-in-page', (e, result) => {
    if (bw.activeId === tab.id) bw.ui.send('find:result', { active: result.activeMatchOrdinal, total: result.matches });
  });
  wc.on('dom-ready', () => {
    applyNight(tab);
    applyPageCss(wc);
    restoreHighlights(wc);
    const userJs = devtools.userScriptFor(wc.getURL());
    if (userJs) wc.executeJavaScript(`(() => { try {\n${userJs}\n} catch (e) { console.error('Rota kullanıcı betiği:', e); } })();`).catch(() => {});
    sponsorBlock(wc);
    shields.cosmeticCss(wc.getURL()).then((css) => css && !wc.isDestroyed() && wc.insertCSS(css)).catch(() => {});
  });
  wc.on('did-finish-load', () => trackPrice(tab));
  wc.on('did-fail-load', (e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    const strict = !!data.getSettings().httpsStrict;
    const fallback = shields.httpFallback(url, code, !strict);
    if (fallback) {
      // Strict HTTPS: ask first instead of quietly dropping to an unencrypted connection.
      wc.loadURL(strict ? 'rota://insecure/?' + new URLSearchParams({ url: fallback }).toString() : fallback).catch(() => {});
      return;
    }
    const q = new URLSearchParams({ code: String(code), desc, url });
    wc.loadURL('rota://error/?' + q.toString()).catch(() => {});
  });
  wc.on('render-process-gone', (e, details) => {
    if (details.reason === 'clean-exit') return;
    tab.loading = false;
    const q = new URLSearchParams({ code: 'crash', desc: details.reason, url: tab.displayUrl() });
    setTimeout(() => wc.isDestroyed() || wc.loadURL('rota://error/?' + q.toString()).catch(() => {}), 50);
  });
  wc.on('enter-html-full-screen', () => {
    bw.htmlFullscreen = true;
    bw.win.setFullScreen(true);
    bw.layout();
    bw.sendState();
  });
  wc.on('leave-html-full-screen', () => {
    bw.htmlFullscreen = false;
    bw.win.setFullScreen(false);
    bw.layout();
    bw.sendState();
  });
}

// ---------------------------------------------------------------- shortcuts
function handleShortcut(bw, input, tab) {
  if (customShortcut(bw, input)) return true;
  const k = input.key.length === 1 ? input.key.toLowerCase() : input.key;
  const ctrl = input.control || input.meta;
  const { shift, alt } = input;
  const active = bw.active;
  const wc = active && active.wc;
  const run = (fn) => {
    fn();
    return true;
  };

  if (ctrl && !alt) {
    if (shift) {
      switch (k) {
        case 't': return run(() => bw.reopenClosed());
        case 'n': return run(() => commands.newWindow(true));
        case 'b': return run(() => data.setSettings({ bookmarksBar: !data.getSettings().bookmarksBar }));
        case 'o': return run(() => commands.openInternal(bw, 'bookmarks'));
        case 'i': return run(() => commands.devtools(bw));
        case 'r': return run(() => wc && wc.reloadIgnoringCache());
        case 's': return run(() => commands.screenshot(bw));
        case 'v': return run(() => commands.pip(bw));
        case 'e': return run(() => bw.toggleSplit());
        case 'z': return run(() => commands.zen(bw));
        case 'a': return run(() => openPalette(bw));
        case 'Delete': return run(() => commands.openInternal(bw, 'settings', '#cleardata'));
        case 'Tab': return run(() => bw.cycle(-1));
        case '+': case '=': return run(() => commands.zoom(bw, 1));
        default: return false;
      }
    }
    switch (k) {
      case 't': return run(() => bw.newTab());
      case 'n': return run(() => commands.newWindow(false));
      case 'w': case 'F4': return run(() => {
        if (!active) return;
        if (active.pinned && data.getSettings().pinProtect !== false) return toast(bw, 'Sabit sekme Ctrl+W ile kapanmaz — kapatmak için sağ tıkla → Sabitlemeyi kaldır');
        closeWithUndo(bw, active.id);
      });
      case 'Tab': return run(() => commands.switcher(bw));
      case 'PageDown': return run(() => bw.cycle(1));
      case 'PageUp': return run(() => bw.cycle(-1));
      case 'l': return run(() => bw.ui.send('focus-omnibox'));
      case 'k': case 'e': return run(() => bw.ui.send('focus-omnibox', '?'));
      case 'r': return run(() => wc && wc.reload());
      case 'F5': return run(() => wc && wc.reloadIgnoringCache());
      case 'f': return run(() => commands.find(bw));
      case 'g': return run(() => commands.findNext(bw, !shift));
      case 'd': return run(() => commands.toggleBookmark(bw));
      case 'h': return run(() => commands.openInternal(bw, 'history'));
      case 'j': return run(() => commands.openInternal(bw, 'downloads'));
      case 'p': return run(() => commands.print(bw));
      case '+': case '=': return run(() => commands.zoom(bw, 1));
      case '-': return run(() => commands.zoom(bw, -1));
      case '0': return run(() => commands.zoom(bw, 0));
      case 'u': return false;
      default:
        if (/^[1-9]$/.test(k)) {
          const n = Number(k);
          const vis = bw.visible();
          const target = n === 9 ? vis[vis.length - 1] : vis[n - 1];
          if (target) bw.activate(target.id);
          return true;
        }
        return false;
    }
  }
  if (alt && !ctrl) {
    if (k === 'ArrowLeft') return run(() => wc && wc.navigationHistory.canGoBack() && wc.navigationHistory.goBack());
    if (k === 'ArrowRight') return run(() => wc && wc.navigationHistory.canGoForward() && wc.navigationHistory.goForward());
    if (k === 'd') return run(() => bw.ui.send('focus-omnibox'));
    if (k === 'Home') return run(() => commands.home(bw));
    return false;
  }
  switch (k) {
    case 'F5': return run(() => wc && wc.reload());
    case 'F6': return run(() => bw.ui.send('focus-omnibox'));
    case 'F9': return run(() => commands.reader(bw));
    case 'F2': return run(() => openPalette(bw));
    case 'F1': return run(() => commands.openInternal(bw, 'help'));
    case 'F11': return run(() => bw.win.setFullScreen(!bw.win.isFullScreen()));
    case 'F12': return run(() => commands.devtools(bw));
    case 'F3': return run(() => commands.findNext(bw, !shift));
    case 'Escape':
      if (shift) return run(() => commands.openInternal(bw, 'tasks'));
      if (bw.findOpen && tab) return run(() => commands.closeFind(bw));
      if (bw.htmlFullscreen && wc) return false;
      return false;
    default: return false;
  }
}

// ---------------------------------------------------------------- page helpers
function zoomContents(wc, dir, bw) {
  if (!wc) return;
  const cur = wc.getZoomFactor();
  let next = 1;
  if (dir > 0) next = ZOOM_STEPS.find((z) => z > cur + 0.001) || cur;
  else if (dir < 0) next = [...ZOOM_STEPS].reverse().find((z) => z < cur - 0.001) || cur;
  wc.setZoomFactor(next);
  if (bw && !bw.isPrivate) rememberZoom(wc.getURL(), next);
  if (bw) bw.sendState();
}

// Zoom per site survives a restart (Settings → Görünüm → Yakınlaştırmayı hatırla).
function zoomHost(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, '') : null;
  } catch {
    return null;
  }
}
function rememberZoom(url, factor) {
  const s = data.getSettings();
  const host = zoomHost(url);
  if (!host || s.rememberZoom === false) return;
  const map = { ...(s.siteZoom || {}) };
  delete map[host];
  if (Math.abs(factor - 1) > 0.001) map[host] = factor;
  const keys = Object.keys(map);
  if (keys.length > 300) for (const k of keys.slice(0, keys.length - 300)) delete map[k];
  data.setSettings({ siteZoom: map });
}
function applySiteZoom(wc, url) {
  const s = data.getSettings();
  if (s.rememberZoom === false) return;
  const host = zoomHost(url);
  const want = (host && s.siteZoom && s.siteZoom[host]) || null;
  if (want && Math.abs(wc.getZoomFactor() - want) > 0.001) wc.setZoomFactor(want);
}

function nightProbe() {
  function lum(c) {
    const m = (c || '').match(/[\d.]+/g);
    if (!m || (m.length > 3 && Number(m[3]) === 0)) return null;
    return (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]) / 255;
  }
  const b = document.body ? lum(getComputedStyle(document.body).backgroundColor) : null;
  const h = lum(getComputedStyle(document.documentElement).backgroundColor);
  const v = b != null ? b : h != null ? h : 1;
  return v > 0.55;
}

// Marker pen: the saved passages of this page come back after it loads.
const HL_CSS = '::highlight(rota-hl){background-color:#fde047;color:#111}';
function restoreHighlights(wc) {
  const url = wc.getURL();
  if (!/^https?:/.test(url)) return;
  const list = data.getHighlights(url);
  if (!list.length) return;
  wc.insertCSS(HL_CSS).catch(() => {});
  // Late content (articles that load in pieces) gets a second try.
  for (const delay of [300, 2500]) setTimeout(() => !wc.isDestroyed() && pt.run(wc, pt.hlClear).then(() => pt.run(wc, pt.hlApply, list)).catch(() => {}), delay);
}

// Product pages: remember today's price (only on this PC), to show the price history later.
function trackPrice(tab) {
  const wc = tab.wc;
  if (!wc || !data.getSettings().priceTracker || !/^https?:/.test(wc.getURL()) || tab.win.isPrivate) return;
  setTimeout(() => {
    if (wc.isDestroyed()) return;
    pt.run(wc, pt.productPrice).then((p) => {
      if (!p || !(p.price > 0)) return;
      const item = data.recordPrice(wc.getURL(), p.title, p.price, p.currency);
      tab.price = item;
    }).catch(() => {});
  }, 1500);
}

// Thin scrollbars and the user's own CSS for this site.
function applyPageCss(wc) {
  const s = data.getSettings();
  const url = wc.getURL();
  if (!/^https?:/.test(url)) return;
  const host = shields.hostOf(url).replace(/^www\./, '');
  const sites = (s.userCss && s.userCss.sites) || {};
  const zap = s.zapRules && Object.keys(s.zapRules).length ? require('./zapper').cssFor(url) : '';
  const css = [s.thinScrollbars ? SCROLL_CSS : '', sites[host] || '', zap].filter(Boolean).join('\n');
  if (css) wc.insertCSS(css).catch(() => {});
}

// The user's CSS for Rota's own interface.
async function applyUiCss(bw) {
  const css = (data.getSettings().userCss || {}).ui || '';
  try {
    if (bw.uiCssKey) await bw.ui.removeInsertedCSS(bw.uiCssKey);
    bw.uiCssKey = css.trim() ? await bw.ui.insertCSS(css) : null;
  } catch {
    // window closed
  }
}

async function applyNight(tab) {
  const wc = tab.wc;
  if (!wc) return;
  try {
    if (tab.nightKey) {
      await wc.removeInsertedCSS(tab.nightKey);
      tab.nightKey = null;
    }
    if (!data.getSettings().nightMode || !/^https?:/.test(wc.getURL())) return;
    const host = shields.hostOf(wc.getURL()).replace(/^www\./, '');
    if ((data.getSettings().nightOffSites || []).includes(host)) return;
    const light = await wc.executeJavaScript(`(${nightProbe.toString()})()`);
    if (light) tab.nightKey = await wc.insertCSS(NIGHT_CSS);
  } catch {
    // page went away
  }
}

function pipScript() {
  return (async () => {
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture();
      return 'exit';
    }
    const vids = [...document.querySelectorAll('video')].filter((v) => v.readyState > 0);
    vids.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight);
    if (!vids[0]) return 'none';
    vids[0].disablePictureInPicture = false;
    await vids[0].requestPictureInPicture();
    return 'ok';
  })();
}

function getReadability() {
  if (!readabilitySource) readabilitySource = fs.readFileSync(require.resolve('@mozilla/readability/Readability.js'), 'utf8');
  return readabilitySource;
}

function toast(bw, text) {
  if (bw && !bw.ui.isDestroyed()) bw.ui.send('toast', text);
}

// Closing one tab by hand (×, middle click, Ctrl+W, gesture) shows "Sekme kapatıldı" with
// a "Geri al" button. Bulk closes ("Diğer sekmeleri kapat") stay quiet.
function closeWithUndo(bw, id) {
  const before = bw.closedTabs[bw.closedTabs.length - 1];
  bw.closeTab(id);
  if (bw.win.isDestroyed() || bw.ui.isDestroyed()) return;
  const now = bw.closedTabs[bw.closedTabs.length - 1];
  if (!now || now === before || data.getSettings().undoToast === false) return;
  bw.ui.send('toast', i18n.t('Sekme kapatıldı'), { label: i18n.t('Geri al'), channel: 'tab:reopen' });
}

// ---------------------------------------------------------------- commands
const commands = {
  newWindow(isPrivate, url) {
    if (isPrivate && childmode.on()) {
      toast(lastFocused, 'Çocuk modunda gizli pencere açılamaz');
      return lastFocused;
    }
    const bw = new BrowserWin({ isPrivate, tabs: url ? [{ url }] : null });
    lastFocused = bw;
    return bw;
  },
  openInternal(bw, page, hash = '') {
    const url = `rota://${page}/${hash}`;
    const existing = bw.tabs.find((t) => t.url.startsWith(`rota://${page}/`));
    if (existing) {
      bw.activate(existing.id);
      if (hash) existing.load(url);
      return;
    }
    const active = bw.active;
    if (active && active.url === data.NEWTAB) active.load(url);
    else bw.newTab(url);
  },
  home(bw) {
    if (bw.active) bw.active.load(data.getSettings().homepage || data.NEWTAB);
  },
  toggleBookmark(bw) {
    const tab = bw.active;
    if (!tab) return;
    const url = tab.displayUrl();
    if (!/^https?:/.test(url)) return;
    if (data.isBookmarked(url)) {
      data.removeBookmark(url);
      toast(bw, 'Yer imi kaldırıldı');
    } else {
      data.addBookmark(url, tab.title);
      toast(bw, 'Yer imlerine eklendi ★');
    }
  },
  zoom(bw, dir) {
    zoomContents(bw.active && bw.active.wc, dir, bw);
  },
  find(bw) {
    bw.findOpen = true;
    bw.sendState();
    bw.ui.send('find:show');
  },
  findText(bw, text, opts = {}) {
    const wc = bw.active && bw.active.wc;
    if (!wc) return;
    if (!text) {
      wc.stopFindInPage('clearSelection');
      bw.ui.send('find:result', { active: 0, total: 0 });
      return;
    }
    wc.findInPage(text, { forward: opts.forward !== false, findNext: !!opts.findNext });
  },
  findNext(bw, forward) {
    if (!bw.findOpen) return commands.find(bw);
    bw.ui.send('find:next', forward);
  },
  closeFind(bw) {
    bw.findOpen = false;
    const wc = bw.active && bw.active.wc;
    if (wc) wc.stopFindInPage('clearSelection');
    bw.sendState();
  },
  print(bw) {
    const wc = bw.active && bw.active.wc;
    if (wc) wc.print({}, () => {});
  },
  devtools(bw) {
    const wc = bw.active && bw.active.wc;
    if (!wc) return;
    if (wc.isDevToolsOpened()) wc.closeDevTools();
    else wc.openDevTools({ mode: 'detach' });
  },
  muteOthers(bw, tab) {
    for (const t of bw.tabs) {
      if (t === tab || t.muted || !t.wc || !t.audible) continue;
      t.muted = true;
      t.wc.setAudioMuted(true);
    }
    bw.sendState();
  },
  snoozeTab(bw, tab, when) {
    if (!tab || bw.isPrivate || !/^https?:/.test(tab.displayUrl())) return;
    const at = require('./snooze').add({ url: tab.displayUrl(), title: tab.title }, when);
    // the last tab of the window: a new tab takes its place, so the window stays open
    if (bw.visible().length === 1) bw.newTab();
    bw.closeTab(tab.id);
    if (!bw.win.isDestroyed()) toast(bw, i18n.t('Sekme ertelendi — {0} geri gelecek').replace('{0}', whenText(at)));
  },
  snoozeActive(bw, when) {
    commands.snoozeTab(bw, bw.active, when);
  },
  checkSnoozed() {
    checkSnoozed();
  },
  // Every tab of the window in one list (the "+5" button when tabs do not fit, or the palette).
  allTabsMenu(bw, x, y) {
    if (!bw || bw.win.isDestroyed()) return;
    const { Menu } = require('electron');
    const short = (s) => (s.length > 60 ? s.slice(0, 58) + '…' : s).replace(/&/g, '&&');
    const row = (t) => ({
      label: short((t.audible && !t.muted ? '🔊 ' : t.asleep ? '💤 ' : '') + (t.title || t.displayUrl() || i18n.t('Yeni sekme'))),
      sublabel: shields.hostOf(t.displayUrl()) || '',
      type: 'checkbox',
      checked: t.id === bw.activeId,
      click: () => bw.activate(t.id),
    });
    const items = [{ label: i18n.t('{0} sekme açık').replace('{0}', bw.tabs.length), enabled: false }, { type: 'separator' }];
    let lastGroup;
    for (const t of bw.tabs) {
      const g = t.group ? t.group.name : null;
      if (g !== lastGroup && g) items.push({ type: 'separator' }, { label: g, enabled: false });
      else if (g !== lastGroup && lastGroup) items.push({ type: 'separator' });
      lastGroup = g;
      items.push(row(t));
    }
    if (bw.tabs.some((t) => !t.asleep && t.id !== bw.activeId && !t.pinned)) items.push({ type: 'separator' }, { label: i18n.t('Arka plandaki sekmeleri uyut'), click: () => {
      bw.tabs.forEach((t) => t.id !== bw.activeId && !t.asleep && !t.pinned && t.sleep());
      bw.sendState();
    } });
    const menu = Menu.buildFromTemplate(items);
    if (Number.isFinite(x) && Number.isFinite(y)) menu.popup({ window: bw.win, x, y });
    else menu.popup({ window: bw.win });
    return items.length;
  },
  // Watch the page (or, with part: true, the part around the selection) for changes.
  async watchPage(bw, part) {
    const tab = bw && bw.active;
    if (!tab || !tab.wc || tab.wc.isDestroyed() || bw.isPrivate) return;
    const url = tab.wc.getURL();
    if (!/^https?:/.test(url)) {
      toast(bw, i18n.t('Bu sayfa izlenemez'));
      return;
    }
    let selector = '';
    if (part) selector = await tab.wc.executeJavaScript("(() => { const s = getSelection(); if (!s || s.isCollapsed || !s.rangeCount) return ''; let n = s.getRangeAt(0).commonAncestorContainer; if (n.nodeType !== 1) n = n.parentElement; while (n && n !== document.body && (n.innerText || '').trim().length < 40) n = n.parentElement; const parts = []; for (let e = n; e && e !== document.body && e.nodeType === 1; e = e.parentElement) { if (e.id && /^[A-Za-z][\\w-]*$/.test(e.id)) { parts.unshift('#' + e.id); break; } let i = 1; let p = e; while ((p = p.previousElementSibling)) if (p.tagName === e.tagName) i++; parts.unshift(e.tagName.toLowerCase() + ':nth-of-type(' + i + ')'); } if (!parts.length) return ''; return (parts[0][0] === '#' ? '' : 'body > ') + parts.join(' > '); })()").catch(() => '') || '';
    if (data.getSettings().pageWatch === false) data.setSettings({ pageWatch: true });
    require('./watch').add({ url, title: tab.title, selector });
    bw.ui.send('toast', i18n.t(selector ? 'Seçtiğin bölüm izleniyor; değişince haber vereceğim' : 'Bu sayfa izleniyor; değişince haber vereceğim'), { label: i18n.t('İzlenen sayfalar'), channel: 'watch:list', args: [] });
  },
  // Reads the selected text aloud with the system voices; Turkish letters pick a Turkish voice.
  speakText(wc, text) {
    if (!wc || wc.isDestroyed()) return;
    const t = String(text || '').slice(0, 5000);
    const tr = /[çğışöüÇĞİŞÖÜ]/.test(t) || (data.getSettings().language || 'tr') === 'tr';
    wc.executeJavaScript(`(() => { const s = speechSynthesis; s.cancel(); const u = new SpeechSynthesisUtterance(${JSON.stringify(t)}); ${tr ? "u.lang = 'tr-TR'; const v = s.getVoices().find((x) => /^tr/i.test(x.lang)); if (v) u.voice = v;" : ''} s.speak(u); addEventListener('pagehide', () => s.cancel(), { once: true }); })()`).catch(() => {});
  },
  checkHeavyTabs() {
    heavyTabs();
  },
  copyUrl(bw) {
    const url = bw.active && bw.active.displayUrl();
    if (!url) return;
    clip.writeText(url);
    toast(bw, 'Adres kopyalandı');
  },
  toggleMute(bw, tab) {
    tab.muted = !tab.muted;
    if (tab.wc) tab.wc.setAudioMuted(tab.muted);
    bw.sendState();
  },
  // Translates the page in place (layout stays); running it again restores the original.
  translate(bw) {
    aitools.translateInPlace(bw, toast).catch(() => toast(bw, 'Bu sayfa çevrilemiyor'));
  },
  aiPanel(bw) {
    const gemini = require('./gemini');
    if (gemini.active()) return gemini.openPanel(bw);
    aitools.ensurePanel(bw);
  },
  // Right-click "analyse this image" only shows when Ollama has a vision model (checked at most once a minute).
  visionReady() {
    if (data.getSettings().aiProvider !== 'local') return false;
    if (Date.now() - visionCache.at > 60000) {
      visionCache.at = Date.now();
      require('./ai').status().then((s) => (visionCache.ok = !!s.vision)).catch(() => {});
    }
    return visionCache.ok;
  },
  async zapper(bw) {
    const tab = bw.active;
    if (!tab || !tab.wc || !/^https?:/.test(tab.displayUrl())) return toast(bw, 'Bu sayfada öğe gizlenemez');
    const z = require('./zapper');
    const labels = { hint: i18n.t('Gizlemek istediğin öğeye tıkla'), undo: i18n.t('Geri al'), done: i18n.t('Bitti'), count: i18n.t('{0} öğe gizlendi') };
    const picked = await tab.wc.executeJavaScript(`(${z.picker.toString()})(${JSON.stringify(labels)})`, true).catch(() => []);
    const n = z.save(tab.wc.getURL(), Array.isArray(picked) ? picked : []);
    if (n) toast(bw, `${z.siteOf(tab.wc.getURL())}: ${n} öğe kalıcı olarak gizlendi`);
  },
  zapClear(bw) {
    const tab = bw.active;
    if (!tab || !tab.wc) return;
    const n = require('./zapper').clear(tab.wc.getURL());
    if (n) tab.wc.reload();
    toast(bw, n ? 'Gizlenen öğeler geri getirildi' : 'Bu sitede gizlenmiş öğe yok');
  },
  async shelfAdd(bw, wc, item) {
    if (bw.isPrivate) return toast(bw, 'Gizli pencerede rafa eklenmez');
    try {
      await shelfApi().add({ ...item, page: wc && !wc.isDestroyed() ? wc.getURL() : '' }, wc && !wc.isDestroyed() ? wc : null);
      const s = data.getSettings();
      if (!(s.panels || []).some((p) => p.id === 'shelf')) data.setSettings({ panels: [...(s.panels || []), { id: 'shelf', title: 'Raf: resim, bağlantı, metin', url: 'rota://shelf/' }] });
      toast(bw, 'Rafa eklendi');
    } catch (err) {
      toast(bw, String(err.message || err));
    }
  },
  research(bw, ids) {
    bw.newTab(`rota://research/${ids && ids.length ? '?tabs=' + ids.join(',') : ''}`);
  },
  aiVision(bw, src) {
    aitools.request(bw, { task: 'vision', image: src });
  },
  aiAsk(bw, task, text) {
    const gemini = require('./gemini');
    if (gemini.active()) return gemini.ask(bw, task, text, toast).catch(() => toast(bw, 'Gemini’ye gönderilemedi'));
    aitools.request(bw, { task, text: String(text || '').slice(0, 14000), usePage: !text && task !== 'tabs', useTabs: task === 'tabs' });
  },
  readAloud(bw) {
    aitools.readAloud(bw, toast);
  },
  dualSubs(bw) {
    aitools.dualSubtitles(bw, toast);
  },
  async sortTabs(bw) {
    toast(bw, 'Sekmeler gruplanıyor…');
    const r = await aitools.sortTabs(bw);
    toast(bw, r.grouped ? `${r.grouped} sekme gruplandı: ${r.groups.join(', ')}` : 'Gruplanacak kadar sekme yok');
  },
  ungroupTabs(bw) {
    aitools.ungroupTabs(bw);
  },
  // Ctrl+Tab: tabs in the order they were last used, with pictures.
  async switcher(bw) {
    const vis = bw.visible();
    if (data.getSettings().visualSwitcher === false || vis.length < 3) return bw.cycle(1);
    const cur = bw.active;
    if (cur && cur.wc && /^https?:/.test(cur.displayUrl())) {
      try {
        const img = await cur.wc.capturePage(undefined, { stayHidden: true });
        if (!img.isEmpty()) {
          cur.thumb = 'data:image/jpeg;base64,' + img.resize({ width: 360 }).toJPEG(72).toString('base64');
          cur.thumbUrl = cur.displayUrl();
        }
      } catch {
        // keep the old picture
      }
    }
    const order = [...vis].sort((a, b) => (b === cur) - (a === cur) || (b.lastActive || 0) - (a.lastActive || 0));
    bw.showSwitcher({ start: 1, tabs: order.map((t) => ({ id: t.id, title: t.title, url: t.displayUrl(), thumb: t.thumb || null })) }, 'rota://switcher/');
  },
  toggleSyncScroll(bw) {
    bw.syncScroll = !bw.syncScroll;
    applySyncScroll(bw);
    toast(bw, bw.syncScroll ? 'Bölünmüş ekranda sayfalar birlikte kayacak' : 'Birlikte kaydırma kapatıldı');
    bw.sendState();
  },
  async boost(bw, tab, level) {
    if (!tab || !tab.wc) return;
    tab.boost = level;
    const n = await pt.run(tab.wc, pt.boost, level).catch(() => 0);
    toast(bw, n ? `Ses %${Math.round(level * 100)}` : 'Bu sekmede ses yükseltilecek bir video/ses yok');
  },
  // Screenshot straight into the editor (arrows, text, blur).
  async screenshotEdit(bw) {
    const wc = bw.active && bw.active.wc;
    if (!wc) return;
    const img = await wc.capturePage();
    lastShot = img.toDataURL();
    bw.newTab('rota://shot/');
  },
  // Colour picker: any pixel on screen; the code is copied.
  async eyedropper(bw) {
    const wc = bw.active && bw.active.wc;
    if (!wc) return;
    try {
      const hex = await wc.executeJavaScript('new EyeDropper().open().then((r) => r.sRGBHex)', true);
      if (!hex) return;
      const n = parseInt(hex.slice(1), 16);
      const rgb = `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
      clipboard.writeText(hex);
      toast(bw, `${hex} · ${rgb} — panoya kopyalandı`);
    } catch {
      // cancelled with Esc
    }
  },
  // Offline reading: the whole page with its pictures in one .mhtml file.
  async saveOffline(bw) {
    const tab = bw.active;
    if (!tab || !tab.wc || !/^https?:/.test(tab.displayUrl())) return toast(bw, 'Bu sayfa kaydedilemez');
    const dir = path.join(app.getPath('downloads'), 'Rota çevrimdışı');
    fs.mkdirSync(dir, { recursive: true });
    const name = (tab.title || 'sayfa').replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 80) || 'sayfa';
    const file = path.join(dir, `${name}.mhtml`);
    try {
      await tab.wc.savePage(file, 'MHTML');
      toast(bw, `İnternetsiz okumak için kaydedildi: İndirilenler\\Rota çevrimdışı\\${name}.mhtml`);
    } catch {
      toast(bw, 'Sayfa kaydedilemedi');
    }
  },
  async highlight(bw, wc) {
    if (!wc) return;
    const text = await pt.run(wc, pt.hlAdd).catch(() => null);
    if (!text) return;
    wc.insertCSS(HL_CSS).catch(() => {});
    data.addHighlight(wc.getURL(), text);
    toast(bw, 'Vurgulandı — sayfaya tekrar girdiğinde yerinde olacak');
  },
  async clearHighlights(bw, wc) {
    if (!wc) return;
    data.clearHighlights(wc.getURL());
    await pt.run(wc, pt.hlClear).catch(() => {});
    toast(bw, 'Bu sayfadaki vurgular silindi');
  },
  async fillForm(bw, wc) {
    const n = await formfill.fill(wc);
    if (n === -1) {
      toast(bw, 'Önce Ayarlar → Form doldurma’dan bilgilerini gir');
      return commands.openInternal(bw, 'settings', '#forms');
    }
    toast(bw, n ? `${n} alan dolduruldu` : 'Doldurulacak uygun alan bulunamadı');
  },
  // A note with the page's link and a picture of it.
  async noteFromPage(bw) {
    const tab = bw.active;
    if (!tab || !tab.wc || !/^https?:/.test(tab.displayUrl())) return toast(bw, 'Bu sayfa nota eklenemez');
    const img = await tab.wc.capturePage().catch(() => null);
    const pic = img && !img.isEmpty() ? img.resize({ width: 640 }).toJPEG(72).toString('base64') : null;
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const url = tab.displayUrl();
    const html = `<h3>${esc(tab.title || url)}</h3><p><a href="${esc(url)}">${esc(url)}</a></p>${pic ? `<img src="data:image/jpeg;base64,${pic}" alt="">` : ''}<p><br></p>`;
    data.saveNote(null, `${tab.title}\n${url}`, url, html);
    toast(bw, 'Sayfa notlara eklendi (bağlantı ve ekran görüntüsüyle)');
  },
  // QR codes: an image on the page (right-click) or whatever the tab shows right now.
  async qrFromImage(bw, wc, src) {
    let img = null;
    try {
      if (src.startsWith('data:')) img = nativeImage.createFromDataURL(src);
      else if (/^(https?|blob|file):/.test(src)) {
        if (src.startsWith('blob:')) {
          const b64 = await wc.executeJavaScript(`fetch(${JSON.stringify(src)}).then(r => r.blob()).then(b => new Promise(res => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(b); }))`, true);
          img = nativeImage.createFromDataURL(b64);
        } else {
          const res = await wc.session.fetch(src, { signal: AbortSignal.timeout(15000) });
          img = nativeImage.createFromBuffer(Buffer.from(await res.arrayBuffer()));
        }
      }
    } catch {
      img = null;
    }
    // SVG / WebP / AVIF the main process can't decode: let Chromium draw it in the page.
    if (!img || img.isEmpty()) {
      const url = await wc.executeJavaScript(`(async () => { const i = new Image(); i.crossOrigin = 'anonymous'; i.src = ${JSON.stringify(src)}; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL(); })()`, true).catch(() => null);
      if (url) img = nativeImage.createFromDataURL(url);
    }
    if (!img || img.isEmpty()) return toast(bw, 'Resim okunamadı');
    return showQrResult(bw, img);
  },
  async qrFromScreen(bw) {
    const tab = bw.active;
    if (!tab || !tab.wc) return;
    const img = await tab.wc.capturePage();
    return showQrResult(bw, img);
  },
  mediaGrab(bw) {
    const tab = bw.active;
    if (!tab || !tab.wc || !/^https?:/.test(tab.displayUrl())) return toast(bw, 'Bu sayfada medya aranamaz');
    bw.newTab(`rota://media/?tab=${tab.id}`);
  },
  record(bw) {
    const tab = bw.active;
    if (!tab || !tab.wc || !/^https?:/.test(tab.displayUrl())) return toast(bw, 'Bu sekme kaydedilemez');
    recorderFor(bw, tab);
  },
  device(bw, tab, key) {
    if (!tab || !tab.wc) return;
    devtools.setDevice(tab, key, cleanUserAgent());
    toast(bw, key && devtools.DEVICES[key] ? `Bu sekme kendini ${devtools.DEVICES[key].name} olarak tanıtıyor` : 'Bu sekme normal görünüme döndü');
  },
  async throttle(bw, tab, key) {
    if (!tab) return;
    const ok = await devtools.throttle(tab, key);
    const p = devtools.PROFILES[key];
    toast(bw, !ok ? 'Bağlantı sınırlanamadı (geliştirici araçları açıkken çalışmaz)' : p ? `Bu sekmenin bağlantısı: ${p.name}` : 'Bağlantı sınırı kaldırıldı');
  },
  async tech(bw) {
    const tab = bw.active;
    if (!tab || !tab.wc || !/^https?:/.test(tab.displayUrl())) return toast(bw, 'Bu sayfa incelenemez');
    const [page, server] = await Promise.all([pt.run(tab.wc, devtools.detectTech).catch(() => []), devtools.serverTech(tab.wc.session, tab.displayUrl())]);
    const list = [...page, ...server];
    const { Menu } = require('electron');
    const items = list.length
      ? list.map(([name, cat]) => ({ label: `${name}  —  ${cat}`, enabled: false }))
      : [{ label: 'Tanınan bir teknoloji bulunamadı', enabled: false }];
    Menu.buildFromTemplate([{ label: `${shields.hostOf(tab.displayUrl())} ne ile yapılmış?`, enabled: false }, { type: 'separator' }, ...items]).popup({ window: bw.win });
  },
  cookieEditor(bw) {
    const tab = bw.active;
    if (!tab || !/^https?:/.test(tab.displayUrl())) return toast(bw, 'Bu sayfanın çerezleri düzenlenemez');
    bw.newTab(`rota://cookies/?tab=${tab.id}&url=${encodeURIComponent(tab.displayUrl())}`);
  },
  speedTest(bw) {
    if (bw.activePanel !== 'tools') bw.togglePanel('tools');
    const v = bw.panels.get('tools');
    if (v) setTimeout(() => !v.webContents.isDestroyed() && v.webContents.executeJavaScript("document.querySelector('[data-t=speed]').click()").catch(() => {}), 600);
  },
  zen(bw) {
    bw.zen = !bw.zen;
    bw.sendState();
    if (bw.zen) toast(bw, 'Zen modu — geri dönmek için Ctrl+Shift+Z');
  },
  closeDuplicates(bw) {
    const n = tabtools.closeDuplicates(bw);
    toast(bw, n ? `${n} kopya sekme kapatıldı` : 'Kopya sekme yok');
  },
  async installApp(bw) {
    const tab = bw.active;
    if (!tab || !/^https?:/.test(tab.displayUrl())) return toast(bw, 'Bu sayfa uygulama olarak yüklenemez');
    const a = await webapps.install(tab);
    if (!a) return toast(bw, 'Uygulama yüklenemedi');
    toast(bw, `"${a.name}" uygulama olarak yüklendi — masaüstündeki simgesinden açabilirsin`);
    webapps.launch(a.id, openInRota);
  },
  async pip(bw) {
    const wc = bw.active && bw.active.wc;
    if (!wc) return;
    try {
      pt.run(wc, media.pipControls).catch(() => {});
      const res = await wc.executeJavaScript(`(${pipScript.toString()})()`, true);
      if (res === 'none') toast(bw, 'Bu sayfada video bulunamadı');
    } catch {
      toast(bw, 'Video ayrılamadı');
    }
  },
  async mediaToggle(bw, tab) {
    const wc = tab && tab.wc;
    if (!wc) return;
    try {
      await wc.executeJavaScript(`(() => {
        const all = [...document.querySelectorAll('video, audio')];
        const playing = all.filter((m) => !m.paused);
        if (playing.length) { playing.forEach((m) => m.pause()); return 'paused'; }
        const last = all.find((m) => m.currentTime > 0) || all[0];
        if (last) { last.play(); return 'playing'; }
        return 'none';
      })()`, true);
    } catch {
      // page went away
    }
  },
  pauseAllMedia(bw) {
    for (const t of bw.tabs) if (t.media === 'playing') commands.mediaToggle(bw, t);
  },
  addToReading(bw, url, title) {
    const tab = bw.active;
    const u = url || (tab && tab.displayUrl());
    if (data.addReading(u, title || (tab && tab.title))) toast(bw, 'Okuma listesine eklendi');
    else toast(bw, 'Bu sayfa okuma listesine eklenemez');
  },
  async screenshotFull(bw) {
    const wc = bw.active && bw.active.wc;
    if (!wc) return;
    const dbg = wc.debugger;
    let attached = false;
    try {
      if (!dbg.isAttached()) {
        dbg.attach('1.3');
        attached = true;
      }
      const m = await dbg.sendCommand('Page.getLayoutMetrics');
      const size = m.cssContentSize || m.contentSize;
      const width = Math.ceil(size.width);
      const height = Math.min(Math.ceil(size.height), 16000);
      const shot = await dbg.sendCommand('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
      const buf = Buffer.from(shot.data, 'base64');
      const dir = path.join(app.getPath('pictures'), 'Rota');
      fs.mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
      fs.writeFileSync(path.join(dir, `Tam sayfa ${stamp}.png`), buf);
      await clip.writeImage(nativeImage.createFromBuffer(buf));
      toast(bw, 'Tam sayfa görüntüsü panoya kopyalandı ve Resimler\\Rota klasörüne kaydedildi');
    } catch {
      await commands.screenshot(bw);
    } finally {
      if (attached && dbg.isAttached()) dbg.detach();
    }
  },
  async screenshot(bw) {
    const wc = bw.active && bw.active.wc;
    if (!wc) return;
    const img = await wc.capturePage();
    await clip.writeImage(img);
    const dir = path.join(app.getPath('pictures'), 'Rota');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    fs.writeFileSync(path.join(dir, `Ekran görüntüsü ${stamp}.png`), img.toPNG());
    toast(bw, 'Ekran görüntüsü panoya kopyalandı ve Resimler\\Rota klasörüne kaydedildi');
  },
  async reader(bw) {
    const tab = bw.active;
    const wc = tab && tab.wc;
    if (!wc) return;
    if (tab.url.startsWith('rota://reader/')) {
      if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
      return;
    }
    if (!/^https?:/.test(wc.getURL())) return toast(bw, 'Okuma modu bu sayfada kullanılamaz');
    try {
      const article = await wc.executeJavaScript(`(() => { ${getReadability()}
        const doc = document.cloneNode(true);
        // headings wrapped in their own box (Wikipedia and others) were dropped as clutter
        doc.querySelectorAll('.mw-editsection').forEach((n) => n.remove());
        doc.querySelectorAll('div > h2:only-child, div > h3:only-child, div > h4:only-child').forEach((h) => h.parentNode.replaceWith(h));
        const a = new Readability(doc).parse();
        return a ? { title: a.title, byline: a.byline, siteName: a.siteName, content: a.content, length: a.length, lang: document.documentElement.lang } : null; })()`);
      if (!article || !article.content || article.length < 200) return toast(bw, 'Bu sayfada okunacak bir makale bulunamadı');
      const id = String(Date.now());
      readerCache.set(id, { ...article, url: wc.getURL() });
      if (readerCache.size > 30) readerCache.delete(readerCache.keys().next().value);
      tab.load(`rota://reader/?id=${id}&src=${encodeURIComponent(wc.getURL())}`);
    } catch {
      toast(bw, 'Okuma modu açılamadı');
    }
  },
  async savePdf(bw) {
    const tab = bw.active;
    const wc = tab && tab.wc;
    if (!wc) return;
    try {
      const pdf = await wc.printToPDF({ printBackground: true });
      const base = (tab.title || 'sayfa').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'sayfa';
      const dir = app.getPath('downloads');
      fs.mkdirSync(dir, { recursive: true });
      let file = path.join(dir, base + '.pdf');
      for (let n = 1; fs.existsSync(file); n++) file = path.join(dir, `${base} (${n}).pdf`);
      await fs.promises.writeFile(file, pdf);
      if (!process.env.ROTA_CHECK) shell.showItemInFolder(file);
      toast(bw, `PDF kaydedildi: ${path.basename(file)}`);
    } catch {
      toast(bw, 'Sayfa PDF olarak kaydedilemedi');
    }
  },
  sendToPhone(bw) {
    const tab = bw.active;
    const url = tab && tab.displayUrl();
    if (!url || !/^https?:/.test(url)) return toast(bw, 'Bu sayfa telefona gönderilemez');
    bw.newTab('rota://qr/?u=' + encodeURIComponent(url));
  },
  saveSession,
  palette: (bw) => openPalette(bw),
  atlasMenu: (bw, wc, params) => atlasMenu(bw, wc, params),
  generatePassword(bw, wc = bw.active && bw.active.wc) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*?-_';
    const crypto = require('crypto');
    let pw = '';
    while (!(/[A-Z]/.test(pw) && /[a-z]/.test(pw) && /\d/.test(pw) && /[^A-Za-z0-9]/.test(pw))) {
      pw = Array.from({ length: 18 }, () => chars[crypto.randomInt(chars.length)]).join('');
    }
    wc.send('pw:generated', pw);
    toast(bw, 'Güçlü şifre dolduruldu — kaydolunca kaydetmeyi önereceğim');
  },
  async translateText(bw, text) {
    const q = String(text || '').trim().slice(0, 4000);
    if (!q) return;
    const ask = (tl) => fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${tl}&dt=t&q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(6000) }).then((r) => r.json());
    try {
      let res = await ask('tr');
      let target = 'Türkçe';
      if (res[2] === 'tr') {
        res = await ask('en');
        target = 'İngilizce';
      }
      const out = (res[0] || []).map((x) => x[0]).join('');
      const answer = await dialog.showMessageBox(bw.win, {
        type: 'none',
        title: 'Çeviri',
        message: out,
        detail: `${target} çevirisi · kaynak dil: ${res[2] || '?'}\n\n${q.length > 300 ? q.slice(0, 300) + '…' : q}`,
        buttons: ['Kopyala', 'Kapat'],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      });
      if (answer.response === 0) clipboard.writeText(out);
    } catch {
      toast(bw, 'Çeviri yapılamadı — internet bağlantını kontrol et');
    }
  },
  moveTabToWindow(bw, tab) {
    if (!tab || bw.tabs.length < 2) return;
    const url = tab.displayUrl();
    commands.newWindow(bw.isPrivate, url);
    bw.closeTab(tab.id);
  },
  notify: (bw, text) => toast(bw, text),
  quit() {
    app.quit();
  },
};
menus.setCommands(commands);

// ---------------------------------------------------------------- command palette
const PALETTE_COMMANDS = [
  ['newTab', 'Yeni sekme', 'Ctrl+T', (bw) => bw.newTab()],
  ['newWindow', 'Yeni pencere', 'Ctrl+N', () => commands.newWindow(false)],
  ['private', 'Yeni gizli pencere', 'Ctrl+Shift+N', () => commands.newWindow(true)],
  ['reopen', 'Son kapatılan sekmeyi aç', 'Ctrl+Shift+T', (bw) => bw.reopenClosed()],
  ['history', 'Geçmiş', 'Ctrl+H', (bw) => commands.openInternal(bw, 'history')],
  ['downloads', 'İndirilenler', 'Ctrl+J', (bw) => commands.openInternal(bw, 'downloads')],
  ['bookmarks', 'Yer imi yöneticisi', 'Ctrl+Shift+O', (bw) => commands.openInternal(bw, 'bookmarks')],
  ['passwords', 'Şifreler', '', (bw) => commands.openInternal(bw, 'passwords')],
  ['settings', 'Ayarlar', '', (bw) => commands.openInternal(bw, 'settings')],
  ['bookmark', 'Bu sayfayı yer imlerine ekle / kaldır', 'Ctrl+D', (bw) => commands.toggleBookmark(bw)],
  ['find', 'Sayfada bul', 'Ctrl+F', (bw) => commands.find(bw)],
  ['reader', 'Okuma modu', 'F9', (bw) => commands.reader(bw)],
  ['translate', 'Sayfayı Türkçeye çevir', '', (bw) => commands.translate(bw)],
  ['ai', 'Yapay zekâ paneli', '', (bw) => commands.aiPanel(bw)],
  ['aisummary', 'Sayfayı yapay zekâ ile özetle', '', (bw) => commands.aiAsk(bw, 'summarize')],
  ['aitabs', 'Açık sekmelerimi özetle', '', (bw) => commands.aiAsk(bw, 'tabs')],
  ['research', 'Sekmeleri yapay zekâ ile karşılaştır (araştırma masası)', '', (bw) => commands.research(bw)],
  ['zapper', 'Öğe gizleyici: sayfadaki sinir bozucu öğeleri kaldır', '', (bw) => commands.zapper(bw)],
  ['zapclear', 'Bu sitede gizlenen öğeleri geri getir', '', (bw) => commands.zapClear(bw)],
  ['shelf', 'Raf (resim, bağlantı, metin panosu)', '', (bw) => (bw.activePanel === 'shelf' ? null : bw.togglePanel('shelf'))],
  ['backups', 'Otomatik oturum yedekleri', '', (bw) => commands.openInternal(bw, 'sessions')],
  ['readaloud', 'Sayfayı sesli oku / durdur', '', (bw) => commands.readAloud(bw)],
  ['dualsubs', 'Çift dilli altyazı (YouTube)', '', (bw) => commands.dualSubs(bw)],
  ['sorttabs', 'Sekmeleri konuya göre grupla', '', (bw) => commands.sortTabs(bw)],
  ['ungroup', 'Sekme gruplarını kaldır', '', (bw) => commands.ungroupTabs(bw)],
  ['dupes', 'Kopya sekmeleri kapat', '', (bw) => commands.closeDuplicates(bw)],
  ['zen', 'Zen modu: bütün çubukları gizle', 'Ctrl+Shift+Z', (bw) => commands.zen(bw)],
  ['shotedit', 'Ekran görüntüsü al ve düzenle', '', (bw) => commands.screenshotEdit(bw)],
  ['media', 'Sayfadaki tüm resim ve videoları listele / indir', '', (bw) => commands.mediaGrab(bw)],
  ['record', 'Bu sekmeyi kaydet (görüntü + ses)', '', (bw) => commands.record(bw)],
  ['speed', 'İnternet hız testi ve ping', '', (bw) => commands.speedTest(bw)],
  ['tech', 'Bu site ne ile yapılmış? (teknoloji dedektörü)', '', (bw) => commands.tech(bw)],
  ['cookies', 'Çerez ve yerel depolama düzenleyici', '', (bw) => commands.cookieEditor(bw)],
  ['mobile', 'Mobil görünüm (iPhone gibi tanıt)', '', (bw) => commands.device(bw, bw.active, bw.active && bw.active.device === 'iphone' ? null : 'iphone')],
  ['slow3g', 'Yavaş 3G bağlantı simülasyonu (aç / kapat)', '', (bw) => commands.throttle(bw, bw.active, bw.active && bw.active.throttle ? 'off' : 'slow3g')],
  ['notepage', 'Bu sayfayı notlara ekle (bağlantı + görüntü)', '', (bw) => commands.noteFromPage(bw)],
  ['prices', 'Fiyat geçmişi (takip edilen ürünler)', '', (bw) => commands.openInternal(bw, 'prices')],
  ['fillform', 'Formu profilimle doldur', '', (bw) => commands.fillForm(bw, bw.active && bw.active.wc)],
  ['highlight', 'Seçili metni fosforlu kalemle vurgula', '', (bw) => commands.highlight(bw, bw.active && bw.active.wc)],
  ['eyedropper', 'Renk seçici (ekrandan renk al)', '', (bw) => commands.eyedropper(bw)],
  ['offline', 'Sayfayı internetsiz okumak için kaydet (.mhtml)', '', (bw) => commands.saveOffline(bw)],
  ['focus', 'Odak zamanlayıcısı (25 dk, dikkat dağıtan siteler kapalı)', '', (bw) => { prod.startFocus(25); toast(bw, '25 dakikalık odak başladı'); }],
  ['tools', 'Araçlar: pano geçmişi, odak, haberler', '', (bw) => (bw.activePanel === 'tools' ? null : bw.togglePanel('tools'))],
  ['css', 'Özel CSS (arayüz ve siteler)', '', (bw) => commands.openInternal(bw, 'settings', '#css')],
  ['syncscroll', 'Bölünmüş ekranda birlikte kaydır', '', (bw) => commands.toggleSyncScroll(bw)],
  ['boost', 'Sesi yükselt (%200)', '', (bw) => commands.boost(bw, bw.active, 2)],
  ['newgroup', 'Bu sekmeyi yeni gruba al', '', (bw) => bw.active && tabtools.addToNewGroup(bw, bw.active)],
  ['archive', 'Arşivlenen sekmeler', '', (bw) => commands.openInternal(bw, 'archive')],
  ['drafts', 'Kurtarılan yazılar', '', (bw) => commands.openInternal(bw, 'drafts')],
  ['copyurl', 'Sayfanın adresini kopyala', '', (bw) => commands.copyUrl(bw)],
  ['snoozed', 'Ertelenen sekmeler', '', (bw) => commands.openInternal(bw, 'snoozed')],
  ['usage', 'Site kullanım süreleri', '', (bw) => commands.openInternal(bw, 'usage')],
  ['watch', 'Bu sayfayı izle (değişince haber ver)', '', (bw) => commands.watchPage(bw, false)],
  ['watched', 'İzlenen sayfalar', '', (bw) => commands.openInternal(bw, 'watched')],
  ['alltabs', 'Bütün sekmeler (liste)', '', (bw) => commands.allTabsMenu(bw)],
  ['snooze1h', 'Bu sekmeyi 1 saat ertele', '', (bw) => commands.snoozeActive(bw, '1h')],
  ['snoozemorning', 'Bu sekmeyi yarın sabaha ertele', '', (bw) => commands.snoozeActive(bw, 'morning')],
  ['muteothers', 'Diğer sekmelerin sesini kapat', '', (bw) => commands.muteOthers(bw, bw.active)],
  ['suntheme', 'Tema: güneşe göre (gündüz açık, gece koyu)', '', () => data.setSettings({ theme: 'sun' })],
  ['installapp', 'Bu siteyi uygulama olarak yükle', '', (bw) => commands.installApp(bw)],
  ['apps', 'Yüklü uygulamalar', '', (bw) => commands.openInternal(bw, 'settings', '#apps')],
  ['devices', 'Diğer cihazlarımdaki sekmeler (yerel ağ)', '', (bw) => commands.openInternal(bw, 'settings', '#devices')],
  ['games', 'Mola: mini oyunlar', '', (bw) => (bw.activePanel === 'games' ? null : bw.togglePanel('games'))],
  ['pip', 'Videoyu ayır', 'Ctrl+Shift+V', (bw) => commands.pip(bw)],
  ['screenshot', 'Ekran görüntüsü al', 'Ctrl+Shift+S', (bw) => commands.screenshot(bw)],
  ['split', 'Bölünmüş ekranı aç / kapat', 'Ctrl+Shift+E', (bw) => bw.toggleSplit()],
  ['night', 'Gece modunu aç / kapat', '', () => data.setSettings({ nightMode: !data.getSettings().nightMode })],
  ['vertical', 'Dikey sekmeleri aç / kapat', '', () => data.setSettings({ verticalTabs: !data.getSettings().verticalTabs })],
  ['sidebar', 'Kenar panelini aç / kapat', '', () => data.setSettings({ sidebar: !data.getSettings().sidebar })],
  ['bar', 'Yer imleri çubuğunu aç / kapat', 'Ctrl+Shift+B', () => data.setSettings({ bookmarksBar: !data.getSettings().bookmarksBar })],
  ['notes', 'Notlar', '', (bw) => commands.openInternal(bw, 'notes')],
  ['extensions', 'Eklentiler', '', (bw) => commands.openInternal(bw, 'extensions')],
  ['webstore', 'Chrome Web Mağazası', '', (bw) => bw.newTab('https://chromewebstore.google.com/')],
  ['zoomIn', 'Yakınlaştır', 'Ctrl++', (bw) => commands.zoom(bw, 1)],
  ['zoomOut', 'Uzaklaştır', 'Ctrl+-', (bw) => commands.zoom(bw, -1)],
  ['zoomReset', 'Yakınlaştırmayı sıfırla', 'Ctrl+0', (bw) => commands.zoom(bw, 0)],
  ['print', 'Yazdır', 'Ctrl+P', (bw) => commands.print(bw)],
  ['pdf', 'Sayfayı PDF olarak kaydet', '', (bw) => commands.savePdf(bw)],
  ['qr', 'Sayfayı telefona gönder (QR kod)', '', (bw) => commands.sendToPhone(bw)],
  ['qrscan', 'Ekrandan QR kod tara', '', (bw) => commands.qrFromScreen(bw)],
  ['vpn', 'VPN (Cloudflare WARP) aç / kapat', '', (bw) => toggleWarp(bw)],
  ['reading', 'Okuma listesi', '', (bw) => commands.openInternal(bw, 'reading')],
  ['readlater', 'Bu sayfayı okuma listesine ekle', '', (bw) => commands.addToReading(bw)],
  ['sessions', 'Kayıtlı oturumlar', '', (bw) => commands.openInternal(bw, 'sessions')],
  ['fullshot', 'Tam sayfa ekran görüntüsü', '', (bw) => commands.screenshotFull(bw)],
  ['pausemedia', 'Çalan her şeyi duraklat', '', (bw) => commands.pauseAllMedia(bw)],
  ['tasks', 'Görev yöneticisi (bellek kullanımı)', 'Shift+Esc', (bw) => commands.openInternal(bw, 'tasks')],
  ['boss', 'Patron tuşu: her şeyi gizle (Ctrl+Alt+H)', 'Ctrl+Alt+H', () => appmode.toggleBoss(windows)],
  ['whatsnew', 'Neler yeni? (sürüm notları)', '', (bw) => commands.openInternal(bw, 'whatsnew')],
  ['welcome', 'Karşılama sihirbazını aç', '', (bw) => commands.openInternal(bw, 'welcome')],
  ['import', 'Başka tarayıcıdan içe aktar', '', (bw) => commands.openInternal(bw, 'settings', '#import')],
  ['backup', 'Yedekle / geri yükle (.rota)', '', (bw) => commands.openInternal(bw, 'settings', '#backup')],
  ['profiles', 'Profiller', '', (bw) => commands.openInternal(bw, 'settings', '#profiles')],
  ['child', 'Çocuk modu', '', (bw) => commands.openInternal(bw, 'settings', '#child')],
  ['help', 'Yardım ve kısayollar', 'F1', (bw) => commands.openInternal(bw, 'help')],
  ['fullscreen', 'Tam ekran', 'F11', (bw) => bw.win.setFullScreen(!bw.win.isFullScreen())],
  ['devtools', 'Geliştirici araçları', 'F12', (bw) => commands.devtools(bw)],
];

function openPalette(bw) {
  const spaces = data.getSettings().workspaces || [];
  const icons = Object.fromEntries(spaces.map((w) => [w.id, w.icon]));
  const seen = new Set();
  const history = [];
  for (const h of data.listHistory('', 3000)) {
    if (seen.has(h.url)) continue;
    seen.add(h.url);
    history.push({ title: h.title, url: h.url });
    if (history.length >= 300) break;
  }
  bw.showPalette({
    tabs: bw.tabs.map((t) => ({ id: t.id, title: t.title || 'Yeni sekme', url: t.displayUrl(), ws: bw.isPrivate ? '' : icons[t.ws] || '', active: t.id === bw.activeId })),
    commands: [
      ...(data.getSettings().macros || []).map((m, i) => ({ id: `macro:${i}`, label: `Makro: ${m.name}`, key: '' })),
      ...atlasPalette(),
      ...PALETTE_COMMANDS.map(([id, label, key]) => ({ id, label, key: (data.getSettings().keymap || {})[id] || key })),
    ],
    bookmarks: data.listBookmarks().slice(0, 2000).map((b) => ({ title: b.title, url: b.url })),
    history,
    dark: nativeTheme.shouldUseDarkColors || bw.isPrivate,
  });
}

async function toggleWarp(bw) {
  if (process.env.ROTA_CHECK) {
    // Scripted checks must never change the PC's VPN; log who asked instead.
    console.error('[warp] toggle requested', new Error().stack.split('\n').slice(1, 4).join(' | '));
    return;
  }
  const before = warp.snapshot();
  if (before.status === 'missing') {
    bw.newTab('https://one.one.one.one/');
    toast(bw, 'Önce ücretsiz Cloudflare WARP uygulamasını kur');
    return;
  }
  toast(bw, before.status === 'connected' ? 'VPN kapatılıyor…' : 'VPN açılıyor…');
  const after = await warp.toggle(() => applyProxy());
  toast(bw, after.status === 'connected' ? (warp.snapshot().scope === 'rota' ? 'VPN açık (sadece Rota)' : 'VPN açık (tüm bilgisayar)') : 'VPN kapalı');
}

// ---------------------------------------------------------------- suggestions
let suggestSeq = 0;
async function suggestions(bw, text, seq, remote) {
  const q = (text || '').trim();
  if (!q) return [];
  const lower = q.toLocaleLowerCase('tr');
  const items = [];
  const answer = calculate(q);
  const bang = data.bangUrl(q);
  if (bang) return [{ type: 'search', title: `${bang.name}: ${bang.query}`, url: bang.url }];
  if (answer) items.push({ type: 'calc', title: `${q.replace(/=$/, '')} = ${answer}`, value: answer, url: null });
  // Converters: currency, units, temperature, colour codes.
  if (!fxCache && /\d/.test(q)) fxRates().catch(() => {});
  const conv = !answer && convert(q, fxCache && fxCache.data.rates);
  if (conv) items.push({ type: 'calc', title: conv.title, value: conv.value, url: null });
  const isUrl = data.looksLikeUrl(q) || /^(https?|rota):/i.test(q);
  items.push(isUrl ? { type: 'url', title: q, url: data.inputToUrl(q) } : { type: 'search', title: q, url: data.searchUrl(q) });

  const seen = new Set(items.map((i) => i.url));
  const scored = new Map();
  for (const b of data.listBookmarks()) {
    if (b.url.toLowerCase().includes(lower) || (b.title || '').toLocaleLowerCase('tr').includes(lower)) {
      scored.set(b.url, { type: 'bookmark', title: b.title, url: b.url, score: 50 });
    }
  }
  for (const h of data.listHistory(q, 2000)) {
    const e = scored.get(h.url) || { type: 'history', title: h.title, url: h.url, score: 0 };
    e.score += 1;
    try {
      if (new URL(h.url).hostname.replace(/^www\./, '').startsWith(lower)) e.score += 3;
    } catch {
      // ignore
    }
    scored.set(h.url, e);
  }
  const local = [...scored.values()].sort((a, b) => b.score - a.score).filter((e) => !seen.has(e.url)).slice(0, 5);
  local.forEach((e) => seen.add(e.url));
  items.push(...local);

  if (remote && !isUrl) {
    try {
      const engine = data.SEARCH_ENGINES[data.getSettings().searchEngine] || data.SEARCH_ENGINES.google;
      const api = engine.suggest === 'ddg'
        ? `https://duckduckgo.com/ac/?type=list&q=${encodeURIComponent(q)}`
        : `https://suggestqueries.google.com/complete/search?client=firefox&hl=tr&q=${encodeURIComponent(q)}`;
      const res = await fetch(api, { signal: AbortSignal.timeout(1500) });
      if (seq !== suggestSeq) return null;
      const json = JSON.parse(await res.text());
      for (const s of (json[1] || []).slice(0, 6)) {
        if (typeof s !== 'string' || s.toLocaleLowerCase('tr') === lower || (answer && s.trim().startsWith('='))) continue;
        items.push({ type: 'search', title: s, url: data.searchUrl(s) });
      }
    } catch {
      // offline or slow: local results are enough
    }
  }
  return items.slice(0, 10);
}

// ---------------------------------------------------------------- IPC
function uiWindow(event) {
  const found = findByContents(event.sender);
  if (!found || found.tab || found.panel) return null;
  return found.win;
}

function internalSender(event) {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) return false;
  return (frame.url || '').startsWith('rota:');
}

function onUi(channel, fn) {
  ipcMain.on(channel, (event, ...args) => {
    const bw = uiWindow(event);
    if (bw) fn(bw, ...args);
  });
}

// ---------------------------------------------------------------- passwords
function loginOrigin(event) {
  const found = findByContents(event.sender);
  const frame = event.senderFrame;
  if (!found || !found.tab || !frame || frame !== event.sender.mainFrame) return null;
  let u;
  try {
    u = new URL(frame.url);
  } catch {
    return null;
  }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !local) return null;
  return { origin: u.origin, host: u.host, bw: found.win };
}

const recentPrompts = new Map();
async function offerSave(event, { username, password }) {
  const ctx = loginOrigin(event);
  if (!ctx || typeof password !== 'string' || !password || password.length > 512) return;
  username = typeof username === 'string' ? username.slice(0, 256) : '';
  const s = data.getSettings();
  if (ctx.bw.isPrivate || !s.offerPasswords || !passwords.available()) return;
  if ((s.neverSavePasswords || []).includes(ctx.origin)) return;
  const state = passwords.compare(ctx.origin, username, password);
  if (state === 'same') return passwords.touch(ctx.origin, username);
  const key = ctx.origin + '|' + username;
  if (Date.now() - (recentPrompts.get(key) || 0) < 8000) return;
  recentPrompts.set(key, Date.now());
  // Scripted checks can't click a dialog, so they take the default answer.
  const res = process.env.ROTA_CHECK ? { response: 0 } : await dialog.showMessageBox(ctx.bw.win, {
    type: 'question',
    title: 'Şifre',
    message: state === 'update' ? `${ctx.host} için kayıtlı şifre güncellensin mi?` : `${ctx.host} için şifre kaydedilsin mi?`,
    detail: `Kullanıcı adı: ${username || '(yok)'}\nŞifreler bu bilgisayarda Windows şifrelemesiyle korunur.`,
    buttons: [state === 'update' ? 'Güncelle' : 'Kaydet', 'Şimdi değil', 'Bu site için asla'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  if (res.response === 0) {
    passwords.save(ctx.origin, username, password);
    toast(ctx.bw, 'Şifre kaydedildi');
  } else if (res.response === 2) {
    data.setSettings({ neverSavePasswords: [...(s.neverSavePasswords || []), ctx.origin] });
  }
}

function setupIpc() {
  // Translation for rota:// pages (empty while the language is Turkish).
  ipcMain.on('i18n:script', (event) => {
    event.returnValue = i18n.script();
  });
  ipcMain.on('shields:scripts', (event, url) => {
    const found = findByContents(event.sender);
    if (!(found && (found.tab || found.panel) && typeof url === 'string')) {
      event.returnValue = [];
      return;
    }
    const fp = privacy.fingerprintScript(url);
    event.returnValue = fp ? [fp, ...shields.injectionScripts(url)] : shields.injectionScripts(url);
  });
  ipcMain.handle('page:prefs', (event) => {
    const found = findByContents(event.sender);
    if (!found || !found.tab) return null;
    const s = data.getSettings();
    let host = '';
    try {
      host = new URL(event.sender.getURL()).hostname;
    } catch {
      host = '';
    }
    return { drafts: s.textRescue !== false && !found.win.isPrivate, videoResume: s.videoResume !== false && !found.win.isPrivate, webstore: host === 'chromewebstore.google.com', gestures: !!s.mouseGestures, popout: !!s.videoPopout, codeButton: s.codeButton !== false, peek: s.peekLinks !== false, swipe: s.swipeNav !== false, vim: !!s.vimMode, dataViewer: s.dataViewer !== false,
      // Words Rota draws inside web pages, in the interface language.
      labels: Object.fromEntries(['Ağaç', 'Ham', 'Tümünü genişlet', 'Tümünü daralt', 'Kopyala', '⧉ NOVA’da aç', 'Bu kodu editörde aç', 'Rota’ya Ekle', 'Kuruluyor…', 'Rota’da yüklü', 'Kapalı — Eklentiler sayfasından aç', 'Kaldır', 'Kurulamadı', 'Yazını geri yükle', 'Kaldığın yerden devam et'].map((k) => [k, i18n.t(k)])) };
  });
  // Text rescue (drafts.js): only regular windows, only while the setting is on.
  const draftOk = (event, key = 'textRescue') => {
    const found = findByContents(event.sender);
    return !!(found && found.tab && !found.win.isPrivate && data.getSettings()[key] !== false);
  };
  // Video positions (videopos.js), regular windows only.
  ipcMain.on('vpos:put', (event, v) => {
    if (!v || typeof v !== 'object' || !draftOk(event, 'videoResume')) return;
    require('./videopos').put(String(v.key || ''), Number(v.t), Number(v.d), String(v.title || ''));
  });
  ipcMain.handle('vpos:get', (event, key) => (draftOk(event, 'videoResume') ? require('./videopos').get(String(key || '')) : null));
  ipcMain.on('draft:put', (event, d) => {
    if (!d || typeof d !== 'object' || !draftOk(event)) return;
    require('./drafts').put({ url: event.sender.getURL(), title: event.sender.getTitle(), field: String(d.field || ''), label: String(d.label || ''), text: d.text });
  });
  ipcMain.handle('draft:find', (event, field) => {
    if (!draftOk(event)) return null;
    const d = require('./drafts').find(event.sender.getURL(), String(field || ''));
    return d ? d.text : null;
  });
  ipcMain.on('page:peek', (event, url) => {
    const found = findByContents(event.sender);
    if (!found || !found.tab || typeof url !== 'string' || !/^https?:/.test(url)) return;
    found.win.openPeek(url, 'rota://peek/');
  });
  ipcMain.on('page:scroll', (event, ratio) => {
    const found = findByContents(event.sender);
    if (!found || !found.tab || !found.win.syncScroll || typeof ratio !== 'number') return;
    for (const t of found.win.splitTiles()) if (t !== found.tab && t.wc) t.wc.send('rota:scrollTo', ratio);
  });
  ipcMain.on('code:open', (event, msg) => {
    const found = findByContents(event.sender);
    if (!found || !found.tab || !msg || typeof msg.code !== 'string') return;
    openCodeInEditor(found.win, msg);
  });
  ipcMain.on('page:activation', (event) => {
    const found = findByContents(event.sender);
    if (found && found.tab) found.tab.lastActivation = Date.now();
  });
  ipcMain.on('page:gesture', (event, dir) => {
    const found = findByContents(event.sender);
    if (!found || !found.tab || event.senderFrame !== event.sender.mainFrame) return;
    const wc = found.tab.wc;
    if (!wc) return;
    // Swipes send back/forward; drawn gestures send strokes such as "L" or "DR".
    const action = dir === 'back' || dir === 'forward' ? dir : gestureAction(String(dir));
    runPageAction(found.win, found.tab, action);
  });
  ipcMain.on('page:vim', (event, action) => {
    const found = findByContents(event.sender);
    if (!found || !found.tab || event.senderFrame !== event.sender.mainFrame) return;
    runPageAction(found.win, found.tab, String(action));
  });
  ipcMain.on('pw:submitted', (event, payload) => {
    offerSave(event, payload || {}).catch(() => {});
  });
  // "Rota'ya Ekle" button on chromewebstore.google.com (drawn by page-preload).
  const fromStore = (event) => {
    try {
      return event.senderFrame === event.sender.mainFrame && new URL(event.sender.getURL()).hostname === 'chromewebstore.google.com' && !!findByContents(event.sender);
    } catch {
      return false;
    }
  };
  ipcMain.handle('webstore:status', (event, id) => (fromStore(event) && /^[a-p]{32}$/.test(String(id)) ? extensions.status(String(id)) : null));
  ipcMain.handle('webstore:install', async (event, id) => {
    if (!fromStore(event) || !/^[a-p]{32}$/.test(String(id))) return { ok: false };
    try {
      return await extensions.install(String(id));
    } catch (err) {
      return { ok: false, error: i18n.t(err.message) };
    }
  });
  ipcMain.handle('webstore:remove', async (event, id) => {
    if (!fromStore(event) || !/^[a-p]{32}$/.test(String(id))) return false;
    const res = await dialog.showMessageBox(findByContents(event.sender).win.win, { type: 'question', message: i18n.t('Bu eklenti kaldırılsın mı?'), buttons: [i18n.t('Kaldır'), i18n.t('İptal')], defaultId: 1, cancelId: 1, noLink: true });
    if (res.response !== 0) return false;
    await extensions.remove(String(id));
    return true;
  });
  ipcMain.handle('pw:fill', (event) => {
    const ctx = loginOrigin(event);
    if (!ctx || !passwords.available()) return [];
    const list = passwords.forOrigin(ctx.origin);
    if (list[0]) passwords.touch(ctx.origin, list[0].username);
    return list.map(({ username, password }) => ({ username, password }));
  });

  onUi('ui:layout', (bw, top, left, bottom) => bw.setChrome(top, left, bottom));
  onUi('ui:ready', (bw) => applyUiCss(bw));
  onUi('tab:new', (bw, url) => bw.newTab(url || null));
  onUi('tab:close', (bw, id) => closeWithUndo(bw, id));
  onUi('tab:reopen', (bw) => bw.reopenClosed());
  onUi('tab:sleep', (bw, id) => {
    const t = bw.tabs.find((x) => x.id === id);
    if (!t || t.id === bw.activeId || t.asleep) return;
    t.sleep();
    bw.sendState();
  });
  onUi('tab:activate', (bw, id) => bw.activate(id));
  onUi('watch:open', (bw, id) => openWatched(id, bw));
  onUi('tabs:menu', (bw, x, y) => commands.allTabsMenu(bw, x, y));
  onUi('watch:list', (bw) => commands.openInternal(bw, 'watched'));
  onUi('tab:move', (bw, id, index) => bw.moveTab(id, index));
  onUi('peek:close', (bw) => bw.closePeek());
  onUi('peek:tab', (bw) => {
    const url = bw.closePeek();
    if (url) bw.newTab(url);
  });
  onUi('switcher:pick', (bw, id) => {
    bw.hideSwitcher();
    bw.activate(id);
  });
  onUi('switcher:close', (bw) => bw.hideSwitcher());
  onUi('tab:stack', (bw, dragId, targetId) => tabtools.stack(bw, dragId, targetId));
  onUi('group:add', (bw, tabId, groupId) => {
    const tab = bw.tab(tabId);
    if (tab) tabtools.addToGroup(bw, tab, String(groupId));
  });
  onUi('group:toggle', (bw, id) => tabtools.toggleCollapse(bw, id));
  onUi('group:rename', (bw, id, name) => tabtools.renameGroup(bw, id, name));
  onUi('group:menu', (bw, id, pos) => menus.groupMenu(bw, String(id), pos));
  onUi('tab:menu', (bw, id, pos) => {
    const tab = bw.tab(id);
    if (tab) menus.tabMenu(bw, tab, pos);
  });
  onUi('tab:mute', (bw, id) => {
    const tab = bw.tab(id);
    if (tab) commands.toggleMute(bw, tab);
  });
  onUi('nav:go', (bw, text, opts = {}) => {
    const url = opts.url || data.inputToUrl(text);
    bw.hideSuggestions();
    if (!url) return;
    if (opts.newTab) bw.newTab(url);
    else if (bw.active) {
      bw.active.load(url);
      if (bw.active.wc) bw.active.wc.focus();
    }
  });
  onUi('nav:back', (bw) => {
    const wc = bw.active && bw.active.wc;
    if (wc && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
  });
  onUi('nav:forward', (bw) => {
    const wc = bw.active && bw.active.wc;
    if (wc && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
  });
  onUi('nav:reload', (bw, hard) => {
    const tab = bw.active;
    if (!tab) return;
    if (!tab.wc) return tab.wake();
    if (tab.loading) tab.wc.stop();
    else if (hard) tab.wc.reloadIgnoringCache();
    else tab.wc.reload();
  });
  onUi('nav:home', (bw) => commands.home(bw));
  onUi('nav:zoomreset', (bw) => commands.zoom(bw, 0));
  onUi('menu:main', (bw, pos) => menus.mainMenu(bw, pos));
  onUi('menu:shield', (bw, pos) => menus.shieldMenu(bw, pos));
  onUi('menu:bookmark', (bw, id, pos) => {
    const bm = data.listBookmarks().find((b) => b.id === id);
    if (bm) menus.bookmarkMenu(bw, bm, pos);
  });
  onUi('menu:folder', (bw, folder, pos) => menus.folderMenu(bw, folder, pos));
  onUi('menu:panel', (bw, id, pos) => menus.panelMenu(bw, id, pos));
  onUi('ws:switch', (bw, id) => bw.switchWorkspace(id));
  onUi('palette:open', (bw) => openPalette(bw));
  onUi('menu:site', (bw) => menus.siteMenu(bw));
  onUi('tab:hover', (bw, id, rect, vertical) => {
    const tab = bw.tab(id);
    if (!tab || !rect || data.getSettings().tabPreviews === false) return;
    const fresh = tab.thumb && tab.thumbUrl === tab.displayUrl();
    bw.showHoverCard({
      title: tab.title || 'Yeni sekme',
      url: tab.displayUrl(),
      thumb: tab.id !== bw.activeId && fresh ? tab.thumb : null,
      asleep: tab.asleep,
      active: tab.id === bw.activeId,
      audible: !!(tab.wc && !tab.wc.isDestroyed() && tab.wc.isCurrentlyAudible()),
      muted: !!tab.muted,
      group: tab.group ? { name: tab.group.name, color: tab.group.color } : null,
      dark: nativeTheme.shouldUseDarkColors || bw.isPrivate,
      mem: tabMemory(bw, tab),
    }, rect, vertical);
  });
  onUi('tab:hoverend', (bw) => bw.hideSuggestions());
  onUi('menu:media', (bw) => menus.mediaMenu(bw));
  onUi('warp:toggle', (bw) => toggleWarp(bw));
  onUi('menu:warp', (bw) => menus.warpMenu(bw));
  onUi('palette:close', (bw) => bw.hidePalette());
  onUi('palette:size', (bw, h) => bw.resizePalette(h));
  onUi('palette:pick', (bw, item) => {
    bw.hidePalette();
    if (!item) return;
    if (item.kind === 'tab') bw.activate(item.id);
    else if (item.kind === 'command' && String(item.id).startsWith('al:')) atlasRun(bw, String(item.id).slice(3), bw.active && bw.active.wc);
    else if (item.kind === 'command' && String(item.id).startsWith('macro:')) {
      const m = (data.getSettings().macros || [])[Number(String(item.id).slice(6))];
      if (m) runMacro(bw, m);
    } else if (item.kind === 'command') {
      const c = PALETTE_COMMANDS.find((x) => x[0] === item.id);
      if (c) c[3](bw);
    } else if (item.kind === 'url' && typeof item.url === 'string' && /^https?:/.test(item.url)) bw.newTab(item.url);
    else if (item.kind === 'search' && typeof item.text === 'string') bw.newTab(data.inputToUrl(item.text));
  });
  onUi('menu:ws', (bw, id, pos) => menus.workspaceMenu(bw, id, pos));
  onUi('menu:wsadd', (bw, pos) => menus.addWorkspaceMenu(bw, pos));
  onUi('bookmark:toggle', (bw) => commands.toggleBookmark(bw));
  onUi('bookmark:open', (bw, url, newTab) => (newTab ? bw.newTab(url, { background: true }) : bw.active && bw.active.load(url)));
  onUi('find:query', (bw, text, opts) => commands.findText(bw, text, opts));
  onUi('find:close', (bw) => commands.closeFind(bw));
  onUi('ui:visibility', (bw, state) => gamemode.visibility(bw, state));
  onUi('find:semantic', async (bw, text) => {
    const r = await aitools.semanticFind(bw, text).catch(() => ({ count: 0 }));
    if (!bw.ui.isDestroyed()) bw.ui.send('find:semantic', r);
  });
  onUi('panel:toggle', (bw, id) => bw.togglePanel(id));
  onUi('panel:resize', (bw, width, done) => bw.resizePanel(width, done));
  onUi('reader', (bw) => commands.reader(bw));
  onUi('night', (bw) => data.setSettings({ nightMode: !data.getSettings().nightMode }));
  onUi('open:internal', (bw, page, hash) => commands.openInternal(bw, page, hash));
  onUi('suggest:query', async (bw, text) => {
    const seq = ++suggestSeq;
    const quick = await suggestions(bw, text, seq, false);
    if (seq === suggestSeq) bw.ui.send('suggest:list', quick, text);
    if (bw.isPrivate || !data.getSettings().searchSuggestions) return;
    const full = await suggestions(bw, text, seq, true);
    if (full && seq === suggestSeq) bw.ui.send('suggest:list', full, text);
  });
  // Clicking into the address bar with a link on the clipboard: "Kopyaladığın bağlantıya git".
  onUi('suggest:clip', async (bw, forText) => {
    if (bw.isPrivate || data.getSettings().clipLink === false) return;
    const text = (await clip.readText()).trim();
    if (!text || text.length > 2000 || /\s/.test(text)) return;
    const isUrl = /^https?:\/\//i.test(text) || (data.looksLikeUrl(text) && /\.[a-z]{2,}(\/|$|:)/i.test(text));
    if (!isUrl) return;
    const target = data.inputToUrl(text);
    const cur = bw.active ? bw.active.displayUrl() : '';
    if (!target || target === cur || target === forText) return;
    suggestSeq++;
    bw.ui.send('suggest:list', [{ type: 'clip', title: i18n.t('Kopyaladığın bağlantıya git'), url: target }], forText);
  });
  onUi('suggest:show', (bw, payload) => bw.showSuggestions(payload));
  onUi('suggest:hide', (bw) => {
    suggestSeq++;
    bw.hideSuggestions();
  });
  onUi('calc:copy', (bw, value) => {
    if (typeof value !== 'string' || value.length > 64) return;
    clipboard.writeText(value);
    toast(bw, `${value} panoya kopyalandı`);
  });
  onUi('suggest:pick', (bw, item) => {
    bw.hideSuggestions();
    bw.ui.send('suggest:picked', item);
  });
  onUi('win:minimize', (bw) => bw.win.minimize());

  // Internal pages (rota://...) talk to us through one guarded channel.
  ipcMain.handle('internal', async (event, name, ...args) => {
    if (!internalSender(event)) throw new Error('not allowed');
    const found = findByContents(event.sender);
    const bw = found ? found.win : lastFocused;
    return internalApi(name, args, bw, event.sender);
  });
}

async function internalApi(name, args, bw, sender) {
  switch (name) {
    case 'settings:get':
      return { settings: data.getSettings(), engines: data.SEARCH_ENGINES, defaultPanels: data.DEFAULT_PANELS, skins: skins.all(), batterySaving: batterySaving() };
    case 'wallpaper:pick': {
      const parent = bw && !bw.win.isDestroyed() ? bw.win : undefined;
      const res = await dialog.showOpenDialog(parent, {
        title: 'Yeni sekme için resim ya da video seç',
        properties: ['openFile'],
        filters: [{ name: 'Resim ya da video', extensions: ['png', 'jpg', 'jpeg', 'webp', 'mp4', 'webm'] }],
      });
      if (res.canceled || !res.filePaths[0]) return false;
      const src = res.filePaths[0];
      const ext = path.extname(src).toLowerCase();
      if (!WALLPAPER_TYPES[ext]) return false;
      const old = wallpaperFile();
      if (old) fs.rmSync(old, { force: true });
      await fs.promises.copyFile(src, path.join(app.getPath('userData'), 'wallpaper' + ext));
      data.setSettings({ newtabWallpaper: ['.mp4', '.webm'].includes(ext) ? 'video' : 'resim', wallpaperVersion: Date.now() });
      return true;
    }
    case 'warp:status':
      return warp.snapshot();
    case 'settings:set':
      if (childmode.locked()) return false;
      data.setSettings(args[0]);
      return true;
    case 'child:status':
      return { on: childmode.on(), locked: childmode.locked(), usage: childmode.usage(), limit: data.getSettings().childDailyMinutes, hasPin: !!data.getSettings().childPin };
    case 'child:enable':
      return childmode.enable(args[0], args[1]);
    case 'child:unlock':
      return childmode.unlock(args[0]);
    case 'child:disable':
      return childmode.disable(args[0]);
    case 'child:extend':
      return childmode.extend(args[0], 30);
    case 'child:limit':
      if (childmode.locked()) return false;
      data.setSettings({ childDailyMinutes: Math.max(10, Number(args[0]) || 120) });
      return true;
    case 'profiles:list':
      return { items: profiles.list(), current: profiles.current().id };
    case 'profiles:add': {
      const id = profiles.add(args[0], args[1]);
      return id;
    }
    case 'profiles:open':
      profiles.open(String(args[0]));
      return true;
    case 'profiles:remove':
      return profiles.remove(String(args[0]));
    case 'profiles:shortcut':
      return profiles.desktopShortcut(String(args[0]));
    case 'containers:list':
      return data.getSettings().containers || [];
    case 'history:list':
      return data.listHistory(args[0], args[1] || 500);
    case 'history:delete':
      data.deleteHistory(args[0], args[1]);
      return true;
    case 'history:clear':
      data.clearHistory(args[0]);
      return true;
    case 'bookmarks:list':
      return data.listBookmarks();
    case 'bookmarks:add':
      data.addBookmark(args[0], args[1], args[2] || '');
      return true;
    case 'bookmarks:remove':
      data.removeBookmark(args[0]);
      return true;
    case 'bookmarks:update':
      data.updateBookmark(args[0], args[1] || {});
      return true;
    case 'bookmarks:sources':
      return data.importSources();
    case 'import:sources':
      return require('./importer').sources();
    case 'import:history':
      return data.addHistoryEntries(require('./importer').history(String(args[0])));
    case 'import:bookmarks':
      if (args[0] === 'firefox') return data.addBookmarkList(require('./importer').firefoxBookmarks(), 'Firefox');
      return data.importBookmarks(String(args[0]));
    case 'import:tabs': {
      const tabs = require('./importer').openTabs(String(args[0] || 'firefox'));
      if (tabs.length) lastFocused = new BrowserWin({ tabs, activeIndex: 0 });
      return tabs.length;
    }
    case 'import:browserPasswords': {
      if (!passwords.available()) throw new Error('Bu bilgisayarda şifre kasası kullanılamıyor.');
      return require('./importer').browserPasswords(String(args[0]), passwords.save);
    }
    case 'import:all': {
      // One click: bookmarks, history, passwords and the open tabs (in a new window).
      const id = String(args[0]);
      const imp = require('./importer');
      const src = imp.sources().find((s) => s.id === id);
      if (!src) throw new Error('Tarayıcı bulunamadı');
      const out = { bookmarks: 0, history: 0, passwords: 0, locked: 0, tabs: 0, errors: [] };
      const step = async (name, fn) => {
        try {
          await fn();
        } catch (err) {
          out.errors.push(`${i18n.t(name)}: ${i18n.t(String(err.message || err))}`);
        }
      };
      if (src.bookmarks) await step('Yer imleri', () => (out.bookmarks = id === 'firefox' ? data.addBookmarkList(imp.firefoxBookmarks(), 'Firefox') : data.importBookmarks(id)));
      if (src.history) await step('Geçmiş', () => (out.history = data.addHistoryEntries(imp.history(id))));
      if (src.passwords && passwords.available()) {
        await step('Şifreler', () => {
          const r = imp.browserPasswords(id, passwords.save);
          out.passwords = r.imported;
          out.locked = r.locked;
        });
      }
      if (src.tabs && args[1] !== false) {
        await step('Açık sekmeler', () => {
          const tabs = imp.openTabs(id);
          out.tabs = tabs.length;
          if (tabs.length) new BrowserWin({ tabs, activeIndex: 0 });
        });
      }
      return out;
    }
    case 'import:passwords': {
      if (!passwords.available()) throw new Error('Bu bilgisayarda şifre kasası kullanılamıyor.');
      let file = args[0];
      if (!process.env.ROTA_CHECK || !file) {
        const res = await dialog.showOpenDialog(bw.win, {
          title: 'Şifre dosyasını seç (CSV)',
          properties: ['openFile'],
          filters: [{ name: 'CSV', extensions: ['csv'] }],
        });
        if (res.canceled || !res.filePaths[0]) return null;
        file = res.filePaths[0];
      }
      return require('./importer').passwordsCsv(file, passwords.save);
    }
    case 'backup:export': {
      const pass = String(args[0] || '');
      if (pass.length < 6) return { ok: false, error: 'Yedek şifresi en az 6 karakter olmalı' };
      let file = process.env.ROTA_CHECK && args[1];
      if (!file) {
        const stamp = new Date().toISOString().slice(0, 10);
        const res = await dialog.showSaveDialog(bw.win, {
          title: 'Rota yedeğini kaydet',
          defaultPath: path.join(app.getPath('documents'), `Rota-yedek-${stamp}.rota`),
          filters: [{ name: 'Rota yedeği', extensions: ['rota'] }],
        });
        if (res.canceled || !res.filePath) return { ok: false };
        file = res.filePath;
      }
      data.flushAll();
      const payload = { app: 'Rota', version: app.getVersion(), created: Date.now(), ...data.exportAll() };
      fs.writeFileSync(file, require('./backup').encrypt(payload, pass));
      return { ok: true, file };
    }
    case 'backup:import': {
      if (childmode.locked()) return { ok: false, error: 'Çocuk modu açıkken yedek geri yüklenemez' };
      const pass = String(args[0] || '');
      let file = process.env.ROTA_CHECK && args[1];
      if (!file) {
        const res = await dialog.showOpenDialog(bw.win, {
          title: 'Rota yedeğini seç',
          properties: ['openFile'],
          filters: [{ name: 'Rota yedeği', extensions: ['rota'] }],
        });
        if (res.canceled || !res.filePaths[0]) return { ok: false };
        file = res.filePaths[0];
      }
      let payload;
      try {
        payload = require('./backup').decrypt(fs.readFileSync(file), pass);
      } catch (err) {
        return { ok: false, error: err.message === 'not-rota' ? 'Bu dosya bir Rota yedeği değil' : 'Şifre yanlış ya da dosya bozuk' };
      }
      const counts = data.importAll(payload);
      if (!process.env.ROTA_CHECK) {
        setTimeout(() => {
          app.relaunch();
          app.quit();
        }, 1500);
      }
      return { ok: true, counts };
    }
    case 'bookmarks:import':
      return data.importBookmarks(args[0]);
    case 'default:status':
      return { isDefault: app.isDefaultProtocolClient('https'), packaged: app.isPackaged };
    case 'default:open':
      await shell.openExternal('ms-settings:defaultapps?registeredAppUser=Rota');
      return true;
    case 'games:open':
    case 'games:openUrl': {
      const url = name === 'games:open' ? `rota://games/gameplay.html?g=${encodeURIComponent(String(args[0]))}` : String(args[0]);
      if (!/^(https?:|rota:)/.test(url)) return false;
      const win = new BrowserWindow({ width: 440, height: 660, title: 'Mola', autoHideMenuBar: true, backgroundColor: '#0c0b12', webPreferences: { preload: path.join(__dirname, '..', 'preload', 'page-preload.js'), sandbox: true, contextIsolation: true } });
      win.setMenu(null);
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.loadURL(url).catch(() => {});
      return true;
    }
    case 'editor:pick': {
      const res = await dialog.showOpenDialog(bw.win, { title: 'Kod editörünü seç (NOVA)', properties: ['openFile'], filters: [{ name: 'Program', extensions: ['exe', 'cmd', 'bat'] }] });
      if (res.canceled || !res.filePaths[0]) return null;
      data.setSettings({ codeEditor: res.filePaths[0] });
      return res.filePaths[0];
    }
    case 'lan:status':
      return lan.status();
    case 'lan:newCode': {
      const code = lan.newCode();
      lan.pair(code);
      return code;
    }
    case 'lan:pair':
      return lan.pair(String(args[0] || ''));
    case 'lan:unpair':
      lan.unpair();
      return true;
    case 'lan:connect': {
      const [host, port] = String(args[0] || '').trim().split(':');
      if (!/^[\d.]+$|^[a-z0-9.-]+$/i.test(host || '')) return false;
      return lan.syncWith(host, Number(port) || 47870).catch(() => false);
    }
    case 'lan:newLink':
      lan.newCompanionLink();
      return lan.status();
    case 'tab:openUrl':
      if (typeof args[0] === 'string' && /^https?:/.test(args[0])) bw.newTab(args[0]);
      return true;
    case 'bridge:info':
      return bridge.info();
    case 'atlas:status':
      return atlas ? atlas.status() : { connected: false, bubbles: [], manifest: null, off: !data.getSettings().atlasLuna };
    case 'atlas:run':
      if (bw && atlas && typeof args[0] === 'string') return atlasRun(bw, args[0], bw.active && bw.active.wc, args[1]);
      return false;
    case 'atlas:clear':
      if (atlas) atlas.status().bubbles.length = 0;
      return true;
    case 'media:list': {
      const tab = [...windows].flatMap((w) => w.tabs).find((t) => t.id === Number(args[0]));
      if (!tab || !tab.wc) return null;
      return pt.run(tab.wc, media.collectMedia).catch(() => null);
    }
    case 'media:download': {
      const tab = [...windows].flatMap((w) => w.tabs).find((t) => t.id === Number(args[0]));
      const urls = (Array.isArray(args[1]) ? args[1] : []).filter((u) => /^https?:/.test(u)).slice(0, 300);
      const wc = tab && tab.wc ? tab.wc : bw.active && bw.active.wc;
      if (!wc) return 0;
      urls.forEach((u, i) => setTimeout(() => !wc.isDestroyed() && wc.downloadURL(u), i * 150));
      return urls.length;
    }
    case 'rec:target': {
      const tab = [...windows].flatMap((w) => w.tabs).find((t) => t.id === Number(args[0]));
      return tab ? { title: tab.title, url: tab.displayUrl() } : null;
    }
    case 'rec:arm':
      recTarget = [...windows].flatMap((w) => w.tabs).find((t) => t.id === Number(args[0])) || null;
      return !!recTarget;
    case 'rec:save': {
      const ext = /^(mp4|webm|m4a|weba)$/.test(String(args[1])) ? String(args[1]) : 'webm';
      const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
      const parent = BrowserWindow.fromWebContents(sender) || undefined;
      const suggested = path.join(app.getPath(ext.startsWith('m4') || ext === 'weba' ? 'music' : 'videos'), `Rota kayıt ${stamp}.${ext}`);
      const res = process.env.ROTA_CHECK ? { filePath: path.join(app.getPath('downloads'), path.basename(suggested)) } : await dialog.showSaveDialog(parent, { title: 'Kaydı kaydet', defaultPath: suggested });
      if (res.canceled || !res.filePath) return null;
      fs.writeFileSync(res.filePath, Buffer.from(String(args[0] || ''), 'base64'));
      return res.filePath;
    }
    case 'cookies:list':
      return (await session.defaultSession.cookies.get({ url: String(args[0]) })).map((c) => ({ name: c.name, value: c.value, domain: c.domain, path: c.path, secure: c.secure, httpOnly: c.httpOnly, expirationDate: c.expirationDate, sameSite: c.sameSite }));
    case 'cookies:set': {
      const c = args[1] || {};
      try {
        await session.defaultSession.cookies.set({ url: String(args[0]), name: String(c.name), value: String(c.value ?? ''), path: c.path || '/', secure: c.secure, httpOnly: c.httpOnly, expirationDate: c.expirationDate, sameSite: c.sameSite });
        return true;
      } catch {
        return false;
      }
    }
    case 'cookies:remove':
      await session.defaultSession.cookies.remove(String(args[0]), String(args[1]));
      return true;
    case 'storage:list': {
      const tab = [...windows].flatMap((w) => w.tabs).find((t) => t.id === Number(args[0]));
      if (!tab || !tab.wc) return null;
      return tab.wc.executeJavaScript('Object.entries(localStorage)').catch(() => null);
    }
    case 'storage:set': {
      const tab = [...windows].flatMap((w) => w.tabs).find((t) => t.id === Number(args[0]));
      if (!tab || !tab.wc) return false;
      const k = JSON.stringify(String(args[1]));
      const code = args[2] === null ? `localStorage.removeItem(${k})` : `localStorage.setItem(${k}, ${JSON.stringify(String(args[2]))})`;
      return tab.wc.executeJavaScript(`${code}; true`).catch(() => false);
    }
    case 'speed:start':
      media.speedTest();
      return true;
    case 'speed:state':
      return media.speedState();
    case 'speed:ping':
      return media.ping();
    case 'dl:schedule': {
      const url = String(args[0] || '');
      const at = Number(args[1]);
      if (!/^https?:/.test(url) || !(at > 0)) return false;
      data.setSettings({ scheduledDownloads: [...(data.getSettings().scheduledDownloads || []), { url, at }] });
      return true;
    }
    case 'dl:unschedule':
      data.setSettings({ scheduledDownloads: (data.getSettings().scheduledDownloads || []).filter((d) => !(d.url === args[0] && d.at === args[1])) });
      return true;
    case 'macro:run': {
      const m = (data.getSettings().macros || [])[Number(args[0])];
      if (m) runMacro(bw, m);
      return !!m;
    }
    case 'palette:commands':
      return PALETTE_COMMANDS.map(([id, label, key]) => ({ id, label, key }));
    case 'themes:index': {
      // Community themes: index.json in the LixueStudio/rota-themes repository on GitHub.
      try {
        const res = await fetch('https://raw.githubusercontent.com/LixueStudio/rota-themes/main/index.json', { signal: AbortSignal.timeout(8000) });
        if (res.ok) return { online: true, themes: await res.json() };
      } catch {
        // offline or not published yet
      }
      return { online: false, themes: JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'themes', 'index.json'), 'utf8')) };
    }
    case 'themes:install': {
      const t = args[0] || {};
      const hex = /^#[0-9a-f]{6}$/i;
      const okTone = (o) => o && ['bg', 'bar', 'tabActive', 'field'].every((k) => hex.test(o[k]));
      if (!/^[a-z0-9-]{2,30}$/.test(String(t.id)) || !hex.test(t.accent) || !hex.test(t.accent2) || !okTone(t.dark) || !okTone(t.light)) return false;
      const skin = { name: String(t.name || t.id).slice(0, 40), accent: t.accent, accent2: t.accent2, dark: t.dark, light: t.light, author: String(t.author || '').slice(0, 40) };
      data.setSettings({ customSkins: { ...(data.getSettings().customSkins || {}), [t.id]: skin }, skin: t.id });
      return true;
    }
    case 'themes:remove': {
      const all = { ...(data.getSettings().customSkins || {}) };
      delete all[String(args[0])];
      const patch = { customSkins: all };
      if (data.getSettings().skin === args[0]) patch.skin = 'mor';
      data.setSettings(patch);
      return true;
    }
    case 'form:get':
      return formfill.load();
    case 'form:save':
      return formfill.save(args[0] || {});
    case 'prices:list':
      return data.listPrices();
    case 'prices:remove':
      data.removePrice(args[0] ? String(args[0]) : null);
      return true;
    case 'clip:list':
      return { on: !!data.getSettings().clipboardHistory, items: prod.clips() };
    case 'clip:copy':
      return prod.copyClip(String(args[0]));
    case 'focus:state':
      return prod.focusState();
    case 'focus:start':
      prod.startFocus(Math.max(1, Math.min(180, Number(args[0]) || 25)));
      return true;
    case 'focus:stop':
      prod.stopFocus();
      return true;
    case 'focus:allow':
      prod.allowOnce(String(args[0]));
      return true;
    case 'rss:fetch': {
      const u = String(args[0] || '');
      if (!/^https?:/.test(u)) return null;
      try {
        const res = await fetch(u, { signal: AbortSignal.timeout(10000), headers: { accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' } });
        const text = await res.text();
        return res.ok && /<(rss|feed|rdf:RDF)[\s>]/i.test(text.slice(0, 4000)) ? text.slice(0, 2000000) : null;
      } catch {
        return null;
      }
    }
    case 'rss:detect': {
      const tab = bw && bw.active;
      if (!tab || !tab.wc || !/^https?:/.test(tab.displayUrl())) return null;
      return tab.wc.executeJavaScript(`(() => { const l = document.querySelector('link[rel=alternate][type*="rss"], link[rel=alternate][type*="atom"]'); return l ? { url: new URL(l.getAttribute('href'), location.href).href, title: l.title || document.title } : null; })()`).catch(() => null);
    }
    case 'shot:get':
      return lastShot;
    case 'shot:copy': {
      const img = nativeImage.createFromDataURL(String(args[0] || ''));
      if (img.isEmpty()) return false;
      return clip.writeImage(img);
    }
    case 'shot:save': {
      const img = nativeImage.createFromDataURL(String(args[0] || ''));
      if (img.isEmpty()) return null;
      const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
      const res = await dialog.showSaveDialog(bw.win, { title: 'Ekran görüntüsünü kaydet', defaultPath: path.join(app.getPath('pictures'), `Rota ${stamp}.png`), filters: [{ name: 'PNG', extensions: ['png'] }] });
      if (res.canceled || !res.filePath) return null;
      fs.writeFileSync(res.filePath, img.toPNG());
      return res.filePath;
    }
    case 'fx:rates':
      return fxRates();
    case 'watch:list':
      return require('./watch').summary();
    case 'watch:remove':
      require('./watch').remove(args[0] || null);
      return true;
    case 'watch:every':
      require('./watch').setEvery(args[0], Number(args[1]));
      return true;
    case 'watch:check':
      return require('./watch').checkNow(args[0]);
    case 'watch:open':
      openWatched(args[0], findByContents(event.sender));
      return true;
    case 'usage:summary':
      return require('./usage').summary();
    case 'usage:limit': {
      const host = String(args[0] || '').toLowerCase().replace(/^www\./, '');
      const min = Math.max(0, Math.min(1440, Number(args[1]) || 0));
      if (!host) return false;
      const map = { ...(data.getSettings().siteLimits || {}) };
      if (min) map[host] = min;
      else delete map[host];
      data.setSettings({ siteLimits: map });
      return true;
    }
    case 'usage:clear':
      require('./usage').clear();
      return true;
    case 'snooze:list':
      return require('./snooze').list().map((s) => ({ ...s, when: whenText(s.at) }));
    case 'snooze:open': {
      const s = require('./snooze').take(String(args[0]));
      if (s) bw.newTab(s.url);
      return !!s;
    }
    case 'snooze:remove':
      require('./snooze').remove(args[0] ? String(args[0]) : null);
      return true;
    case 'drafts:list':
      return require('./drafts').list();
    case 'drafts:text': {
      const d = require('./drafts').get(String(args[0]));
      return d ? d.text : '';
    }
    case 'drafts:remove':
      require('./drafts').remove(args[0] ? String(args[0]) : null);
      return true;
    case 'archive:list':
      return data.listArchive();
    case 'archive:remove':
      data.removeArchive(args[0] ? String(args[0]) : null);
      return true;
    case 'apps:list':
      return webapps.list();
    case 'apps:open':
      return webapps.launch(String(args[0]), openInRota);
    case 'apps:remove':
      return webapps.remove(String(args[0]));
    case 'gemini:do': {
      const gemini = require('./gemini');
      const task = String(args[0]);
      if (task === 'new') gemini.newChat(bw);
      else if (['summarize', 'video', 'translate', 'simple', 'quiz', 'tabs'].includes(task)) await gemini.ask(bw, task, '', toast);
      return true;
    }
    case 'ai:setup': {
      const engine = require('./engine');
      if (args[0] === 'start') engine.setup();
      else if (args[0] === 'cancel') engine.cancel();
      else if (args[0] === 'remove') await engine.remove();
      return engine.setupState();
    }
    case 'ai:status':
      return require('./ai').status(true);
    case 'ai:run': {
      let task = String(args[0] || 'chat');
      const opts = { ...(args[1] || {}) };
      if (opts.usePage) {
        const ctx = await aitools.pageContext(bw);
        // No page to ask about (a new tab): just talk.
        if ((!ctx || !ctx.text) && task === 'ask') task = 'chat';
        else if (!ctx || !ctx.text) return { error: 'Bu sekmede okunabilir bir sayfa yok. Bir web sayfası açıp tekrar dene.' };
        else Object.assign(opts, { text: ctx.text, title: ctx.title, url: ctx.url });
      }
      if (opts.useVideo) {
        const v = await aitools.videoTranscript(bw);
        if (v.error) return { error: v.error === 'not-youtube' ? 'Önce bir YouTube videosu aç.' : v.error === 'no-captions' ? 'Bu videonun altyazısı yok, özet çıkarılamıyor.' : 'Videonun altyazısı alınamadı.' };
        Object.assign(opts, v);
      }
      if (opts.useTabs) {
        opts.text = [...windows].flatMap((w) => w.tabs).filter((t) => /^https?:/.test(t.displayUrl())).map((t) => `- ${t.title} — ${t.displayUrl()}`).join('\n');
        if (!opts.text) return { error: 'Açık bir web sekmesi yok.' };
      }
      if (task === 'vision') {
        // Image analysis: a vision model looks at the picture (sent as JPEG, never leaves the PC).
        const st = await require('./ai').status(true);
        if (!st.vision) return { error: aitools.errorText('no-vision') };
        const wc = bw.active && bw.active.wc;
        if (!wc || typeof opts.image !== 'string') return { error: 'Resim bulunamadı' };
        let b64;
        try {
          b64 = await require('./research').imageBase64(wc, opts.image);
        } catch {
          return { error: 'Resim alınamadı' };
        }
        const ask = String(opts.prompt || 'Bu görselde ne var? Önemli ayrıntıları, varsa üzerindeki yazıları ve olası bağlamı anlat.');
        const messages = [{ role: 'user', content: ask, images: [b64] }];
        return { id: aitools.startJob(sender, task, { messages, model: st.vision, vision: true }), messages: [{ role: 'user', content: ask }] };
      }
      const messages = Array.isArray(opts.messages) && opts.messages.length ? opts.messages : require('./ai').buildMessages(task, opts);
      return { id: aitools.startJob(sender, task, { messages }), messages };
    }
    case 'shelf:list':
      return shelfApi().list();
    case 'shelf:add':
      await shelfApi().add(args[0] || {}, bw && bw.active && bw.active.wc && /^https?:/.test(bw.active.displayUrl()) ? bw.active.wc : null);
      return shelfApi().list();
    case 'shelf:remove':
      shelfApi().remove(String(args[0]));
      return shelfApi().list();
    case 'shelf:clear':
      shelfApi().clearAll();
      return [];
    case 'shelf:export': {
      const kind = args[0] === 'zip' ? 'zip' : 'pdf';
      const name = `Rota-raf-${new Date().toISOString().slice(0, 10)}.${kind}`;
      let target = path.join(app.getPath('downloads'), name);
      if (!process.env.ROTA_CHECK) {
        const res = await dialog.showSaveDialog(bw.win, { defaultPath: target, filters: [{ name: kind.toUpperCase(), extensions: [kind] }] });
        if (res.canceled || !res.filePath) return null;
        target = res.filePath;
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      return kind === 'zip' ? shelfApi().exportZip(target) : shelfApi().exportPdf(target);
    }
    case 'backups:list':
      return require('./crashguard').list();
    case 'backups:restore': {
      const snap = require('./crashguard').load(args[0]);
      if (!snap) return 0;
      let n = 0;
      for (const w of snap.windows) {
        if (!w.tabs || !w.tabs.length) continue;
        lastFocused = new BrowserWin({ tabs: w.tabs, activeIndex: w.active || 0, workspace: w.ws });
        n += w.tabs.length;
      }
      return n;
    }
    case 'research:tabs':
      return bw ? { tabs: require('./research').list(bw), ai: await require('./ai').status() } : { tabs: [] };
    case 'research:compare': {
      try {
        return await require('./research').compare(bw, (args[0] || []).map(Number), String(args[1] || '').slice(0, 300));
      } catch (err) {
        const m = String(err.message || err);
        if (/^(ollama-off|no-model|engine-)/.test(m)) return { error: aitools.errorText(m) };
        if (m === 'bad-json') return { error: 'Model düzgün bir tablo üretemedi, tekrar dene.' };
        return { error: m };
      }
    }
    case 'ai:stop':
      aitools.stopJob(args[0]);
      return true;
    case 'ai:pending':
      return aitools.takeQueue(bw);
    case 'ai:translatePage':
      commands.translate(bw);
      return true;
    case 'ai:readAloud':
      commands.readAloud(bw);
      return true;
    case 'notes:list':
      return data.listNotes();
    case 'notes:save':
      return data.saveNote(args[0], args[1], undefined, typeof args[2] === 'string' ? args[2] : undefined);
    case 'notes:delete':
      data.deleteNote(String(args[0]));
      return true;
    case 'extensions:list':
      return extensions.list();
    case 'extensions:remove':
      await extensions.remove(String(args[0]));
      return true;
    case 'extensions:update':
      return extensions.update(typeof args[0] === 'string' ? args[0] : undefined);
    case 'extensions:install':
      return extensions.install(String(args[0] || ''));
    case 'extensions:enable':
      await extensions.setEnabled(String(args[0]), !!args[1]);
      return true;
    case 'extensions:popup':
      if (bw && /^[a-p]{32}$/.test(String(args[0])) && typeof args[1] === 'string') bw.newTab(`chrome-extension://${args[0]}/${args[1].replace(/^\//, '')}`);
      return true;
    case 'extensions:open':
      if (bw && typeof args[0] === 'string' && /^(chrome-extension:|https:\/\/chromewebstore\.google\.com\/)/.test(args[0])) bw.newTab(args[0]);
      return true;
    case 'passwords:list':
      return { available: passwords.available(), logins: passwords.list(), never: data.getSettings().neverSavePasswords || [] };
    case 'app:relaunch':
      app.relaunch();
      app.quit();
      return true;
    case 'https:allow': {
      try {
        shields.allowHttp(new URL(String(args[0])).hostname);
      } catch {
        return false;
      }
      return true;
    }
    case 'passwords:copy': {
      const pw = passwords.reveal(String(args[0]));
      if (pw == null) return false;
      prod.ignore(pw); // never kept in the clipboard history
      clipboard.writeText(pw);
      // Clipboard guard: the password leaves the clipboard after 30 seconds.
      if (data.getSettings().clipboardGuard !== false) {
        setTimeout(() => {
          clip.readText().then((now) => now === pw && clip.writeText(''));
        }, 30000);
      }
      return true;
    }
    case 'privacy:doh':
      return Object.fromEntries(Object.entries(privacy.DOH).map(([k, v]) => [k, v[0]]));
    case 'passwords:reveal':
      return passwords.reveal(String(args[0]));
    case 'passwords:remove':
      passwords.remove(String(args[0]));
      return true;
    case 'passwords:unnever':
      data.setSettings({ neverSavePasswords: (data.getSettings().neverSavePasswords || []).filter((o) => o !== args[0]) });
      return true;
    case 'downloads:list':
      return downloads.list();
    case 'downloads:act':
      downloads.act(args[0], args[1]);
      return true;
    case 'downloads:clear':
      downloads.clearFinished();
      return true;
    case 'reader:get':
      return readerCache.get(String(args[0])) || null;
    case 'data:clear': {
      const what = args[0] || {};
      const since = what.since || 0;
      const ses = sender.session;
      if (what.history) {
        data.clearHistory(since);
        require('./drafts').remove(null);
        require('./videopos').clear();
        require('./usage').clear();
      }
      if (what.cache) await ses.clearCache();
      if (what.cookies) await ses.clearStorageData();
      if (what.permissions) data.clearPermissions();
      if (what.downloads) downloads.clearFinished();
      if (what.passwords) passwords.clear();
      return true;
    }
    case 'app:info':
      return {
        version: app.getVersion(),
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        node: process.versions.node,
        blocked: data.getSettings().totalBlocked || 0,
        shieldsReady: shields.isReady(),
        downloadsDir: app.getPath('downloads'),
        drm,
      };
    case 'update:status':
      return updater.status();
    case 'update:check':
      await updater.check();
      return updater.status();
    case 'update:install':
      updater.install();
      return true;
    case 'qr:make':
      if (typeof args[0] !== 'string' || args[0].length > 2000) return null;
      return require('qrcode').toDataURL(args[0], { margin: 1, width: 360, errorCorrectionLevel: 'M' });
    case 'proxy:apply':
      await applyProxy();
      return true;
    case 'reading:list':
      return data.listReading();
    case 'reading:read':
      data.updateReading(String(args[0]), { read: args[1] !== false });
      return true;
    case 'reading:remove':
      data.removeReading(String(args[0]));
      return true;
    case 'sessions:list':
      return data.listSessions().map((s) => ({ id: s.id, name: s.name, created: s.created, count: s.tabs.length, sample: s.tabs.slice(0, 4).map((t) => t.title || t.url) }));
    case 'sessions:save': {
      if (!bw) return false;
      const tabs = bw.tabs.map((t) => ({ url: t.displayUrl(), title: t.title })).filter((t) => /^https?:/.test(t.url));
      if (!tabs.length) return false;
      const name = (typeof args[0] === 'string' && args[0].trim()) || new Date().toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
      return data.saveNamedSession(name, tabs);
    }
    case 'sessions:open': {
      const s = data.getSession(String(args[0]));
      if (!s || !s.tabs.length) return false;
      lastFocused = new BrowserWin({ tabs: s.tabs, activeIndex: 0 });
      return true;
    }
    case 'sessions:delete':
      data.deleteSession(String(args[0]));
      return true;
    case 'history:top': {
      // Most visited sites, one per host, for the new tab page.
      const counts = new Map();
      for (const h of data.listHistory('', 5000)) {
        let host;
        try {
          host = new URL(h.url).hostname.replace(/^www\./, '');
        } catch {
          continue;
        }
        const e = counts.get(host) || { host, url: h.url, title: h.title, n: 0 };
        e.n++;
        counts.set(host, e);
      }
      const skip = new Set((data.getSettings().speedDial || []).map((d) => { try { return new URL(d.url).hostname.replace(/^www\./, ''); } catch { return ''; } }));
      return [...counts.values()].filter((e) => e.n > 1 && !skip.has(e.host)).sort((a, b) => b.n - a.n).slice(0, 8)
        .map((e) => ({ title: (e.title || e.host).split(/ [-|·–] /)[0].slice(0, 40), url: `https://${e.host === new URL(e.url).hostname ? e.host : new URL(e.url).hostname}/`, host: e.host }));
    }
    case 'weather:get':
      return weather();
    case 'tasks:list':
      return taskList();
    case 'tasks:act': {
      const { action, kind, id, win } = args[0] || {};
      const target = [...windows].find((w) => !w.win.isDestroyed() && w.win.id === win);
      if (!target) return false;
      if (kind === 'tab') {
        const t = target.tab(id);
        if (!t) return false;
        if (action === 'close') target.closeTab(id);
        else if (action === 'sleep' && t.id !== target.activeId) {
          t.sleep();
          target.layout();
          target.sendState();
        }
      } else if (kind === 'panel' && action === 'close') target.removePanelView(id);
      return true;
    }
    case 'app:license':
      try {
        return await fs.promises.readFile(path.join(app.getAppPath(), 'LICENSE'), 'utf8');
      } catch {
        return null;
      }
    case 'navigate':
      if (bw && typeof args[0] === 'string') {
        const url = data.inputToUrl(args[0]);
        const found = findByContents(sender);
        if (url && found && found.tab) found.tab.load(url);
      }
      return true;
    default:
      throw new Error('unknown call ' + name);
  }
}

// ---------------------------------------------------------------- weather (Open-Meteo, no key)
const WEATHER = {
  0: ['☀️', 'Açık'], 1: ['🌤️', 'Az bulutlu'], 2: ['⛅', 'Parçalı bulutlu'], 3: ['☁️', 'Kapalı'],
  45: ['🌫️', 'Sisli'], 48: ['🌫️', 'Kırağılı sis'], 51: ['🌦️', 'Hafif çisenti'], 53: ['🌦️', 'Çisenti'], 55: ['🌧️', 'Yoğun çisenti'],
  61: ['🌦️', 'Hafif yağmur'], 63: ['🌧️', 'Yağmurlu'], 65: ['🌧️', 'Sağanak'], 66: ['🌧️', 'Dondurucu yağmur'], 67: ['🌧️', 'Dondurucu yağmur'],
  71: ['🌨️', 'Hafif kar'], 73: ['🌨️', 'Karlı'], 75: ['❄️', 'Yoğun kar'], 77: ['🌨️', 'Kar taneleri'],
  80: ['🌦️', 'Sağanak geçişleri'], 81: ['🌧️', 'Sağanak'], 82: ['⛈️', 'Şiddetli sağanak'], 85: ['🌨️', 'Kar sağanağı'], 86: ['❄️', 'Yoğun kar sağanağı'],
  95: ['⛈️', 'Gök gürültülü'], 96: ['⛈️', 'Dolu ile fırtına'], 99: ['⛈️', 'Şiddetli dolu'],
};
let weatherCache = null;

function dayHours(iso) {
  const m = /T(\d\d):(\d\d)/.exec(iso || '');
  return m ? Number(m[1]) + Number(m[2]) / 60 : null;
}

async function weather() {
  const city = (data.getSettings().weatherCity || '').trim();
  if (!city) return null;
  if (weatherCache && weatherCache.query === city && Date.now() - weatherCache.at < 30 * 60000) return weatherCache.result;
  try {
    const geo = await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=tr&name=${encodeURIComponent(city)}`, { signal: AbortSignal.timeout(5000) })).json();
    const place = geo.results && geo.results[0];
    if (!place) return { error: 'Şehir bulunamadı' };
    const fc = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset&forecast_days=1&timezone=auto`, { signal: AbortSignal.timeout(5000) })).json();
    const code = fc.current.weather_code;
    const [emoji, text] = WEATHER[code] || ['🌡️', ''];
    const result = {
      city: place.name, emoji, text,
      temp: Math.round(fc.current.temperature_2m),
      wind: Math.round(fc.current.wind_speed_10m),
      max: Math.round(fc.daily.temperature_2m_max[0]), min: Math.round(fc.daily.temperature_2m_min[0]),
      code,
      // the city's own sunrise / sunset as hours of the day, for the live sky wallpaper
      sunrise: dayHours(fc.daily.sunrise && fc.daily.sunrise[0]),
      sunset: dayHours(fc.daily.sunset && fc.daily.sunset[0]),
    };
    weatherCache = { query: city, at: Date.now(), result };
    return result;
  } catch {
    return weatherCache && weatherCache.query === city ? weatherCache.result : { error: 'Hava durumu alınamadı' };
  }
}

// ---------------------------------------------------------------- child mode time limit
function startChildTimer() {
  childmode.start(() => {
    for (const bw of windows) {
      for (const t of bw.tabs) if (t.wc && /^https?:/.test(t.wc.getURL())) t.wc.loadURL('rota://childlimit/').catch(() => {});
    }
  });
}

// ---------------------------------------------------------------- task manager
const PROCESS_NAMES = { Browser: 'Rota ana süreç', GPU: 'Ekran kartı (GPU)', Utility: 'Yardımcı servis', Tab: 'Arka plan sayfası (eklenti vb.)' };

function taskList() {
  const metrics = new Map(app.getAppMetrics().map((m) => [m.pid, m]));
  const groups = new Map();
  const add = (pid, item) => {
    if (!pid || pid < 0) return;
    let g = groups.get(pid);
    if (!g) {
      const m = metrics.get(pid);
      const kb = m ? m.memory.privateBytes || m.memory.workingSetSize : 0;
      g = { pid, items: [], mem: Math.round(kb / 1024), cpu: m ? Math.round(m.cpu.percentCPUUsage * 10) / 10 : 0 };
      groups.set(pid, g);
    }
    g.items.push(item);
  };
  let asleep = 0;
  const panelTitles = Object.fromEntries((data.getSettings().panels || []).map((p) => [p.id, p.title]));
  for (const bw of windows) {
    if (bw.win.isDestroyed()) continue;
    const win = bw.win.id;
    add(bw.ui.getOSProcessId(), { kind: 'ui', title: bw.isPrivate ? 'Rota arayüzü (gizli pencere)' : 'Rota arayüzü' });
    for (const t of bw.tabs) {
      if (!t.wc) {
        asleep++;
        continue;
      }
      add(t.wc.getOSProcessId(), { kind: 'tab', id: t.id, win, title: t.title || t.displayUrl(), url: t.displayUrl(), active: t.id === bw.activeId });
    }
    for (const [id, v] of bw.panels) {
      if (!v.webContents.isDestroyed()) add(v.webContents.getOSProcessId(), { kind: 'panel', id, win, title: `Kenar paneli: ${panelTitles[id] || id}` });
    }
    if (bw.popup && !bw.popup.webContents.isDestroyed()) add(bw.popup.webContents.getOSProcessId(), { kind: 'ui', title: 'Adres önerileri' });
    if (bw.palette && !bw.palette.webContents.isDestroyed()) add(bw.palette.webContents.getOSProcessId(), { kind: 'ui', title: 'Komut paleti' });
  }
  for (const m of metrics.values()) {
    if (groups.has(m.pid)) continue;
    const name = m.type === 'Utility' && m.serviceName ? (/network/i.test(m.serviceName) ? 'Ağ servisi' : m.name || m.serviceName) : PROCESS_NAMES[m.type] || m.type;
    add(m.pid, { kind: 'system', title: name });
  }
  const list = [...groups.values()].sort((a, b) => b.mem - a.mem);
  return { processes: list, total: list.reduce((n, g) => n + g.mem, 0), asleep };
}

// ---------------------------------------------------------------- battery saver
// On a laptop running on battery: background tabs sleep after 5 minutes and the
// moving new-tab wallpapers stand still. Back on the charger everything is as before.
function onBattery() {
  if (process.env.ROTA_CHECK && process.env.ROTA_FAKE_BATTERY) return process.env.ROTA_FAKE_BATTERY === '1';
  try {
    return require('electron').powerMonitor.isOnBatteryPower();
  } catch {
    return false;
  }
}
function batterySaving() {
  return data.getSettings().batterySaver !== false && onBattery();
}
function watchBattery() {
  const pm = require('electron').powerMonitor;
  pm.on('on-battery', () => {
    if (data.getSettings().batterySaver === false) return;
    for (const bw of windows) toast(bw, i18n.t('Pille çalışıyor — pil tasarrufu açık'));
  });
  if (process.env.ROTA_CHECK && process.env.ROTA_FAKE_BATTERY === '1') {
    setTimeout(() => batterySaving() && lastFocused && toast(lastFocused, i18n.t('Pille çalışıyor — pil tasarrufu açık')), 2500);
  }
}

// ---------------------------------------------------------------- snoozed tabs
const LOCALES = { tr: 'tr-TR', en: 'en-US', de: 'de-DE', es: 'es-ES' };
function whenText(at) {
  const loc = LOCALES[data.getSettings().language] || 'tr-TR';
  const d = new Date(at);
  const sameDay = d.toDateString() === new Date().toDateString();
  return d.toLocaleString(loc, sameDay ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
}
// Tabs whose time has come open again in the background, with a toast (and a Windows
// notification when Rota is not in front).
function checkSnoozed() {
  const snooze = require('./snooze');
  const due = snooze.takeDue();
  if (!due.length) return;
  let bw = lastFocused && !lastFocused.win.isDestroyed() && !lastFocused.isPrivate ? lastFocused : [...windows].find((w) => !w.isPrivate && !w.win.isDestroyed());
  if (!bw) bw = commands.newWindow(false) || lastFocused;
  if (!bw || bw.win.isDestroyed()) return;
  for (const s of due) bw.newTab(s.url, { background: true });
  const text = due.length === 1 ? i18n.t('Ertelediğin sekme geri geldi: {0}').replace('{0}', due[0].title || due[0].url) : i18n.t('Ertelediğin {0} sekme geri geldi').replace('{0}', due.length);
  toast(bw, text);
  if (!bw.win.isFocused() && !process.env.ROTA_CHECK && Notification.isSupported()) {
    const n = new Notification({ title: 'Rota', body: text, icon: path.join(__dirname, '..', '..', 'assets', 'icon.png') });
    n.on('click', () => {
      if (bw.win.isDestroyed()) return;
      bw.win.show();
      bw.win.focus();
    });
    n.show();
  }
}

// A watched page changed: a toast with "Aç" (and a system notification when Rota is not
// in front) that says what is new.
function pageChanged(entry) {
  const bw = lastFocused && !lastFocused.win.isDestroyed() && !lastFocused.isPrivate ? lastFocused : [...windows].find((w) => !w.isPrivate && !w.win.isDestroyed());
  const name = entry.title || shields.hostOf(entry.url);
  const text = i18n.t('İzlediğin sayfa değişti: {0}').replace('{0}', name);
  if (bw && !bw.ui.isDestroyed()) bw.ui.send('toast', text, { label: i18n.t('Aç'), channel: 'watch:open', args: [entry.id] });
  if ((!bw || !bw.win.isFocused()) && !process.env.ROTA_CHECK && Notification.isSupported()) {
    const n = new Notification({ title: text, body: (entry.news || []).slice(0, 3).join('\n').slice(0, 200), icon: path.join(__dirname, '..', '..', 'assets', 'icon.png') });
    n.on('click', () => openWatched(entry.id));
    n.show();
  }
}

function openWatched(id, inWin) {
  const e = require('./watch').seen(id);
  if (!e) return;
  let bw = inWin || (lastFocused && !lastFocused.win.isDestroyed() && !lastFocused.isPrivate ? lastFocused : [...windows].find((w) => !w.isPrivate && !w.win.isDestroyed()));
  if (!bw) bw = commands.newWindow(false);
  if (!bw || bw.win.isDestroyed()) return;
  const open = bw.tabs.find((t) => t.displayUrl() === e.url);
  if (open) {
    bw.activate(open.id);
    open.wc && !open.wc.isDestroyed() && open.wc.reload();
  } else bw.newTab(e.url);
  bw.win.show();
  bw.win.focus();
}

// Memory of a tab's own process in MB, or null when the process is shared with other
// tabs (the number would not belong to this tab alone) or the tab sleeps.
function tabMemory(bw, tab) {
  try {
    if (!tab.wc || tab.wc.isDestroyed() || tab.asleep) return null;
    const pid = tab.wc.getOSProcessId();
    if (bw.tabs.some((t) => t !== tab && t.wc && !t.wc.isDestroyed() && t.wc.getOSProcessId() === pid)) return null;
    const m = app.getAppMetrics().find((x) => x.pid === pid);
    return m ? Math.round((m.memory.privateBytes || m.memory.workingSetSize) / 1024) : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- heavy tabs
// A background tab that alone holds a lot of memory gets a toast with an "Uyut" button
// (at most once every 30 minutes per tab, one toast per check).
const heavyWarned = new Map();
function heavyTabs() {
  if (data.getSettings().heavyTabWarn === false) return;
  const limit = Number((process.env.ROTA_CHECK && process.env.ROTA_HEAVY_MB) || 700);
  const metrics = new Map(app.getAppMetrics().map((m) => [m.pid, m]));
  for (const bw of windows) {
    if (bw.win.isDestroyed() || bw.ui.isDestroyed()) continue;
    const perPid = new Map();
    for (const t of bw.tabs) if (t.wc && !t.wc.isDestroyed()) perPid.set(t.wc.getOSProcessId(), (perPid.get(t.wc.getOSProcessId()) || 0) + 1);
    for (const t of bw.tabs) {
      if (!t.wc || t.wc.isDestroyed() || t.asleep || t.id === bw.activeId || bw.splits.includes(t.id) || t.audible) continue;
      const pid = t.wc.getOSProcessId();
      if (perPid.get(pid) !== 1) continue; // shared with other tabs: the number would mislead
      const m = metrics.get(pid);
      const mb = m ? Math.round((m.memory.privateBytes || m.memory.workingSetSize) / 1024) : 0;
      if (mb < limit || Date.now() - (heavyWarned.get(t.id) || 0) < 30 * 60000) continue;
      heavyWarned.set(t.id, Date.now());
      const title = (t.title || t.displayUrl()).slice(0, 40);
      bw.ui.send('toast', i18n.t('“{0}” arka planda {1} MB bellek kullanıyor').replace('{0}', title).replace('{1}', mb), { label: i18n.t('Uyut'), channel: 'tab:sleep', args: [t.id] });
      return;
    }
  }
}

// ---------------------------------------------------------------- sleeping tabs
// Memory saver: tabs you haven't looked at for a while are put to sleep (their
// page is unloaded and reloads when you come back). "max" also closes side
// panels that have been hidden for 10 minutes.
function sleepIdleTabs() {
  tabtools.archiveOld(windows);
  try {
    checkSnoozed();
  } catch (err) {
    console.error('snooze', err);
  }
  try {
    heavyTabs();
  } catch {
    // metrics unavailable
  }
  const s = data.getSettings();
  const saving = batterySaving();
  const level = saving ? 'battery' : s.sleepingTabs === false ? 'off' : s.memorySaver || 'balanced';
  if (level === 'off') return;
  const minutes = level === 'max' || level === 'battery' ? 5 : Math.max(5, Number(s.sleepAfterMin) || 15);
  const limit = minutes * 60000;
  for (const bw of windows) {
    if (level === 'max') {
      for (const id of [...bw.panels.keys()]) {
        if (id !== bw.activePanel && Date.now() - (bw.panelUsed.get(id) || 0) > 10 * 60000) bw.removePanelView(id);
      }
    }
    for (const t of bw.tabs) {
      if (t.asleep || t.id === bw.activeId || bw.splits.includes(t.id) || t.audible || t.loading) continue;
      const rule = tabtools.sleepRule(t.displayUrl());
      if (rule === 'never') continue;
      if (Date.now() - t.lastActive > (rule === 'fast' ? 5 * 60000 : limit)) {
        t.sleep();
        bw.sendState();
      }
    }
  }
}

// ---------------------------------------------------------------- startup
function urlFromArgs(argv) {
  const arg = argv.slice(app.isPackaged ? 1 : 2).find((a) => /^(https?:|rota:)/i.test(a) || /\.(html?|pdf)$/i.test(a));
  if (!arg) return null;
  if (/^(https?:|rota:|file:)/i.test(arg)) return arg;
  return require('url').pathToFileURL(path.resolve(arg)).href; // Windows: file:///C:/…, Linux: file:///home/…
}

function startWindows(crashed = false) {
  const s = data.getSettings();
  const argUrl = urlFromArgs(process.argv);
  let saved = data.loadSession();
  // session.json empty or damaged after a crash: use the newest 30-second backup.
  if (crashed && !(saved && saved.windows && saved.windows.some((w) => w.tabs && w.tabs.length))) {
    const backup = require('./crashguard').load();
    if (backup) {
      saved = backup;
      if (!(s.workspaces || []).length && (backup.workspaces || []).length) data.setSettings({ workspaces: backup.workspaces });
    }
  }
  // After a crash or power cut the tabs come back even if startup isn't "restore".
  if ((s.startup === 'restore' || crashed) && saved && saved.windows && saved.windows.length) {
    for (const w of saved.windows) {
      if (!w.tabs || !w.tabs.length) continue;
      // Each update used to add one more "Neler yeni?" tab; keep only the first.
      const orig = w.active || 0;
      let active = orig;
      let seen = false;
      const tabs = w.tabs.filter((t, i) => {
        if (!/^rota:\/\/whatsnew\/?$/.test(t.url || '')) return true;
        if (!seen) return (seen = true);
        if (i <= orig) active--;
        return false;
      });
      lastFocused = new BrowserWin({ tabs, activeIndex: Math.max(0, active), bounds: w.bounds, workspace: w.ws });
    }
  }
  if (!windows.size) {
    const first = s.startup === 'home' ? s.homepage : data.NEWTAB;
    lastFocused = new BrowserWin({ tabs: [{ url: first }] });
  }
  const splash = require('./splash');
  if (splash.wanted(!!argUrl)) splash.show(lastFocused);
  if (argUrl) lastFocused.newTab(argUrl);
  if (crashed && saved && saved.windows && saved.windows.length) {
    setTimeout(() => toast(lastFocused, 'Rota beklenmedik şekilde kapanmıştı — sekmelerin geri getirildi'), 1500);
  }
  // First start: the welcome wizard. After an update: what's new.
  if (!process.env.ROTA_CHECK) {
    const version = app.getVersion();
    if (data.isFirstRun()) lastFocused.newTab('rota://welcome/');
    else if (s.lastSeenVersion !== version) {
      const old = lastFocused.tabs.find((t) => /^rota:\/\/whatsnew\/?$/.test(t.displayUrl()));
      if (old) {
        lastFocused.activate(old.id);
        if (old.wc && !old.wc.isDestroyed()) old.wc.reload();
      } else lastFocused.newTab('rota://whatsnew/');
    }
    data.setSettings({ lastSeenVersion: version });
  }
}

// ---------------------------------------------------------------- code → editor (NOVA)
const CODE_EXT = { js: 'js', javascript: 'js', ts: 'ts', typescript: 'ts', tsx: 'tsx', jsx: 'jsx', py: 'py', python: 'py', rb: 'rb', ruby: 'rb', go: 'go', rust: 'rs', rs: 'rs', java: 'java', kotlin: 'kt', kt: 'kt', c: 'c', cpp: 'cpp', 'c++': 'cpp', cs: 'cs', csharp: 'cs', 'c#': 'cs', php: 'php', html: 'html', css: 'css', scss: 'scss', json: 'json', yaml: 'yml', yml: 'yml', sh: 'sh', shell: 'sh', bash: 'sh', powershell: 'ps1', ps1: 'ps1', sql: 'sql', dart: 'dart', swift: 'swift', lua: 'lua', md: 'md', markdown: 'md', xml: 'xml' };
function openCodeInEditor(bw, { code, lang }) {
  const ext = CODE_EXT[String(lang || '').toLowerCase()] || 'txt';
  const dir = path.join(app.getPath('userData'), 'code');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `snippet-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.${ext}`);
  fs.writeFileSync(file, code.slice(0, 2000000));
  const editor = data.getSettings().codeEditor;
  if (editor && fs.existsSync(editor)) {
    const { spawn } = require('child_process');
    const child = spawn(editor, [file], { detached: true, stdio: 'ignore' });
    child.on('error', () => toast(bw, 'Editör açılamadı'));
    child.unref();
    return toast(bw, `Kod ${path.basename(editor, '.exe')} ile açıldı`);
  }
  clipboard.writeText(code);
  toast(bw, 'Kod panoya kopyalandı — NOVA’yı Ayarlar → Uygulama → Kod editörü’nden seçersen doğrudan orada açılır');
}

// Exchange rates (for the new tab widget and the address bar converter), cached for 6 hours.
let fxCache = null;
let lastShot = null;
async function fxRates() {
  if (fxCache && Date.now() - fxCache.at < 6 * 3600000) return fxCache.data;
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(8000) });
    const json = await res.json();
    if (json.result !== 'success') throw new Error('rates');
    fxCache = { at: Date.now(), data: { base: 'USD', rates: json.rates, updated: json.time_last_update_unix * 1000 } };
    return fxCache.data;
  } catch {
    return fxCache ? fxCache.data : null;
  }
}

function applySyncScroll(bw) {
  const on = !!(bw.syncScroll && bw.splits.length);
  for (const t of bw.tabs) if (t.wc && !t.wc.isDestroyed()) t.wc.send('rota:syncScroll', on && bw.splitTiles().includes(t));
}

// ---------------------------------------------------------------- gestures, vim keys and macros
const GESTURE_DEFAULTS = { L: 'back', R: 'forward', U: 'reload', D: 'bottom', DR: 'close', DL: 'reopen', UL: 'prevtab', UR: 'nexttab', LU: 'top', UD: 'reload' };
const PAGE_ACTIONS = ['back', 'forward', 'reload', 'close', 'newtab', 'reopen', 'prevtab', 'nexttab', 'top', 'bottom', 'none'];
function gestureAction(seq) {
  const map = { ...GESTURE_DEFAULTS, ...(data.getSettings().gestureMap || {}) };
  return map[seq] || 'none';
}
function runPageAction(bw, tab, action) {
  const wc = tab.wc;
  if (!wc) return;
  const nav = wc.navigationHistory;
  switch (action) {
    case 'back': if (nav.canGoBack()) nav.goBack(); break;
    case 'forward': if (nav.canGoForward()) nav.goForward(); break;
    case 'reload': wc.reload(); break;
    case 'close': closeWithUndo(bw, tab.id); break;
    case 'newtab': bw.newTab(); break;
    case 'reopen': bw.reopenClosed(); break;
    case 'prevtab': bw.cycle(-1); break;
    case 'nexttab': bw.cycle(1); break;
    case 'top': wc.executeJavaScript('scrollTo({ top: 0, behavior: "smooth" })').catch(() => {}); break;
    case 'bottom': wc.executeJavaScript('scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" })').catch(() => {}); break;
    default:
  }
}

// A macro opens several sites at once and puts them side by side.
function runMacro(bw, macro) {
  const urls = (macro.urls || []).map((u) => data.inputToUrl(u)).filter((u) => /^https?:/.test(u)).slice(0, 8);
  if (!urls.length) return;
  const tabs = urls.map((u, i) => bw.newTab(u, { background: i > 0 }));
  if (macro.split !== false && tabs.length > 1) {
    bw.activate(tabs[0].id);
    bw.toggleSplit(tabs[1].id);
    for (const t of tabs.slice(2, 4)) bw.addSplit(t.id);
  }
}

// Custom shortcuts: { paletteCommandId: "Ctrl+Shift+Y" } checked before the built-in ones.
function customShortcut(bw, input) {
  const map = data.getSettings().keymap || {};
  const ids = Object.keys(map);
  if (!ids.length || input.type !== 'keyDown') return false;
  const key = input.key.length === 1 ? input.key.toUpperCase() : input.key;
  const combo = [input.control || input.meta ? 'Ctrl' : '', input.shift ? 'Shift' : '', input.alt ? 'Alt' : '', key].filter(Boolean).join('+');
  const id = ids.find((x) => map[x] && map[x].toLowerCase() === combo.toLowerCase());
  if (!id) return false;
  const c = PALETTE_COMMANDS.find((x) => x[0] === id);
  if (!c) return false;
  c[3](bw);
  return true;
}

// ---------------------------------------------------------------- downloads: schedule, after-download action, WebP
function checkSchedule() {
  const list = data.getSettings().scheduledDownloads || [];
  const due = list.filter((d) => d.at <= Date.now());
  if (!due.length) return;
  data.setSettings({ scheduledDownloads: list.filter((d) => d.at > Date.now()) });
  for (const d of due) session.defaultSession.downloadURL(d.url);
}

let powerTimer = null;
function afterDownloads() {
  const mode = data.getSettings().afterDownloads;
  if (!mode || mode === 'none' || downloads.summary().active > 0 || process.env.ROTA_CHECK) return;
  const what = mode === 'shutdown' ? 'kapanacak' : 'uyku moduna geçecek';
  const bw = lastFocused && !lastFocused.win.isDestroyed() ? lastFocused : null;
  clearTimeout(powerTimer);
  powerTimer = setTimeout(() => {
    data.setSettings({ afterDownloads: 'none' });
    const { execFile } = require('child_process');
    if (mode === 'shutdown') execFile('shutdown', ['/s', '/t', '0']);
    else execFile('rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0']);
  }, 60000);
  dialog.showMessageBox(bw ? bw.win : undefined, {
    type: 'warning',
    title: 'İndirmeler bitti',
    message: `İndirmeler bitti. Bilgisayar 60 saniye sonra ${what}.`,
    buttons: ['Vazgeç'],
    noLink: true,
  }).then(() => {
    clearTimeout(powerTimer);
    data.setSettings({ afterDownloads: 'none' });
  });
}

// ---------------------------------------------------------------- SponsorBlock on YouTube
const sponsorCache = new Map();
async function sponsorBlock(wc) {
  if (data.getSettings().sponsorBlock === false || wc.isDestroyed()) return;
  let u;
  try {
    u = new URL(wc.getURL());
  } catch {
    return;
  }
  if (!/(^|\.)youtube\.com$/.test(u.hostname) || u.pathname !== '/watch') return;
  const id = u.searchParams.get('v');
  if (!id) return;
  if (!sponsorCache.has(id)) sponsorCache.set(id, await media.sponsorSegments(id));
  const segs = sponsorCache.get(id);
  const names = { sponsor: i18n.t('Sponsor'), selfpromo: i18n.t('Tanıtım'), intro: i18n.t('Giriş'), outro: i18n.t('Bitiş'), interaction: i18n.t('Abone ol hatırlatması'), skipped: i18n.t('{0} atlandı') };
  if (segs.length && !wc.isDestroyed()) pt.run(wc, media.installSkipper, segs, id, names).catch(() => {});
}

// ---------------------------------------------------------------- tab recording
let recTarget = null;
function recorderFor(bw, tab) {
  const win = new BrowserWindow({ width: 360, height: 210, resizable: false, alwaysOnTop: true, title: 'Kayıt', autoHideMenuBar: true, backgroundColor: '#16151f', webPreferences: { preload: path.join(__dirname, '..', 'preload', 'page-preload.js'), sandbox: true, contextIsolation: true } });
  win.setMenu(null);
  win.loadURL(`rota://recorder/?tab=${tab.id}`).catch(() => {});
  return win;
}

// Links from web app windows open in a normal Rota tab.
function openInRota(url) {
  const bw = lastFocused && !lastFocused.win.isDestroyed() ? lastFocused : [...windows][0];
  if (!bw) return commands.newWindow(false, url);
  bw.newTab(url);
  if (bw.win.isMinimized()) bw.win.restore();
  bw.win.focus();
}

// ---------------------------------------------------------------- back / forward page motion
// A short wipe with a fade, added to the page for half a second as a user style.
// Only clip-path and opacity are used: a transform on the page would make its fixed
// headers jump while it plays.
function navTransition(wc, dir) {
  const s = data.getSettings();
  if (s.pageTransitions === false || s.animations === 'off' || require('./gamemode').isActive()) return;
  const ms = s.animations === 'fast' ? 140 : 280;
  const from = dir === 'back' ? 'inset(0 22% 0 0)' : 'inset(0 0 0 22%)';
  const css = `@keyframes rota-nav-in { from { clip-path: ${from}; opacity: .55; } to { clip-path: inset(0); opacity: 1; } }
    html { animation: rota-nav-in ${ms}ms cubic-bezier(.2, .8, .2, 1) both !important; }
    @media (prefers-reduced-motion: reduce) { html { animation: none !important; } }`;
  wc.insertCSS(css, { cssOrigin: 'user' }).then((key) => {
    setTimeout(() => {
      if (!wc.isDestroyed()) wc.removeInsertedCSS(key).catch(() => {});
    }, ms + 200);
  }).catch(() => {});
}

// ---------------------------------------------------------------- tab pictures (hover card, switcher)
// A small JPEG of the page (about 15 KB), kept with the tab — also while it sleeps.
function captureThumb(tab) {
  const wc = tab.wc;
  if (!wc || wc.isDestroyed() || data.getSettings().tabPreviews === false || !/^https?:/.test(tab.displayUrl())) return;
  wc.capturePage(undefined, { stayHidden: true }).then((img) => {
    if (img.isEmpty()) return;
    tab.thumb = 'data:image/jpeg;base64,' + img.resize({ width: 360, quality: 'good' }).toJPEG(72).toString('base64');
    tab.thumbUrl = tab.displayUrl();
  }).catch(() => {});
}

// ---------------------------------------------------------------- QR reader
// qrdecode.js is our own decoder (Chromium's BarcodeDetector isn't in Electron on Windows).
async function showQrResult(bw, img) {
  let { width, height } = img.getSize();
  // Huge images: scale down first (decoding is linear in pixels).
  if (width * height > 4e6) {
    const k = Math.sqrt(4e6 / (width * height));
    img = img.resize({ width: Math.round(width * k), quality: 'better' });
    ({ width, height } = img.getSize());
  }
  const text = require('./qrdecode').decode(img.toBitmap(), width, height, { bgra: true });
  if (text == null) return toast(bw, 'QR kod bulunamadı');
  const isUrl = /^https?:\/\/\S+$/i.test(text.trim());
  if (process.env.ROTA_CHECK) return console.error('[qr] ' + text);
  const buttons = isUrl ? [i18n.t('Aç'), i18n.t('Kopyala'), i18n.t('Kapat')] : [i18n.t('Kopyala'), i18n.t('Kapat')];
  const res = await dialog.showMessageBox(bw.win, {
    type: 'info',
    title: i18n.t('QR kod'),
    message: i18n.t(isUrl ? 'QR kodda bir bağlantı var' : 'QR kodda şu yazıyor'),
    detail: text.length > 1500 ? text.slice(0, 1500) + '…' : text,
    buttons,
    defaultId: 0,
    cancelId: buttons.length - 1,
    noLink: true,
  });
  if (isUrl && res.response === 0) bw.newTab(text.trim());
  else if ((isUrl && res.response === 1) || (!isUrl && res.response === 0)) {
    clipboard.writeText(text);
    toast(bw, 'Kopyalandı');
  }
}

// ---------------------------------------------------------------- Atlas & Luna bridge
// The module is required only when the setting is on (lazy); see bridges/atlas_luna_bridge.js.
let atlas = null;
let shelf = null;
const shelfApi = () => {
  if (!shelf) {
    shelf = require('./shelf');
    shelf.onChange(() => {
      for (const w of windows) {
        const v = w.panels.get('shelf');
        if (v && !v.webContents.isDestroyed()) v.webContents.send('shelf:changed', shelf.list());
      }
    });
  }
  return shelf;
};
const visionCache = { at: 0, ok: false };
let atlasTicker = null;
const ATLAS_PANEL = { id: 'atlas', title: 'Atlas & Luna', url: 'rota://atlas/' };

function atlasWindow() {
  const bw = lastFocused && !lastFocused.win.isDestroyed() && !lastFocused.isPrivate ? lastFocused : [...windows].find((w) => !w.isPrivate);
  return bw || null;
}

function atlasTabs() {
  return [...windows].filter((w) => !w.isPrivate).flatMap((w) => w.tabs.map((t) => ({ w, t })));
}

async function atlasAction(type, args) {
  const s = data.getSettings();
  const bw = atlasWindow();
  const control = () => {
    if (!s.atlasLunaControl) throw new Error('Rota ayarlarında sekme yönetimi kapalı');
    if (!bw) throw new Error('açık Rota penceresi yok');
  };
  const findTab = () => {
    const hit = atlasTabs().find(({ t }) => (args.tabId != null && t.id === Number(args.tabId)) || (args.url && t.displayUrl() === args.url));
    if (!hit && (args.tabId != null || args.url)) throw new Error('sekme bulunamadı');
    return hit || (bw && bw.active ? { w: bw, t: bw.active } : null);
  };
  switch (type) {
    case 'listTabs':
      return atlasTabs().map(({ w, t }) => ({ id: t.id, title: t.title, url: t.displayUrl(), group: t.group ? t.group.name : '', active: w.active === t }));
    case 'activeTab': {
      const t = bw && bw.active;
      return t ? { id: t.id, title: t.title, url: t.displayUrl(), group: t.group ? t.group.name : '' } : null;
    }
    case 'openTab': {
      control();
      const url = data.inputToUrl(String(args.url || ''));
      if (!/^https?:/.test(url)) throw new Error('yalnızca http(s) adresleri');
      const t = bw.newTab(url, { background: !!args.background });
      return { id: t.id };
    }
    case 'closeTab': {
      control();
      const hit = findTab();
      if (!hit) throw new Error('sekme bulunamadı');
      hit.w.closeTab(hit.t.id);
      return true;
    }
    case 'switchGroup': {
      control();
      const name = String(args.name || '').toLocaleLowerCase('tr');
      for (const w of windows) {
        if (w.isPrivate) continue;
        const g = tabtools.groupsOf(w).find((x) => x.name.toLocaleLowerCase('tr') === name);
        if (!g) continue;
        if (g.collapsed) tabtools.toggleCollapse(w, g.id);
        const first = w.tabs.find((t) => t.group && t.group.id === g.id);
        if (first) w.activate(first.id);
        w.win.show();
        w.win.focus();
        return { tabs: w.tabs.filter((t) => t.group && t.group.id === g.id).length };
      }
      throw new Error('bu adda sekme grubu yok');
    }
    case 'readPage': {
      if (!s.atlasLunaRead) throw new Error('Rota ayarlarında sayfa okuma kapalı');
      const hit = findTab();
      if (!hit || !hit.t.wc || !/^https?:/.test(hit.t.displayUrl())) throw new Error('okunacak web sayfası yok');
      const ctx = await pt.run(hit.t.wc, pt.pageText);
      return { title: ctx.title, url: ctx.url, text: String(ctx.text || '').slice(0, 20000) };
    }
    case 'bubble':
      atlas.addBubble({ text: String(args.text || ''), persona: args.persona });
      return true;
    default:
      throw new Error('bilinmeyen eylem: ' + type);
  }
}

// First connection of a local program: ask once, remember the answer by its name.
const atlasDeclined = new Set();
async function atlasTrust(name, appName) {
  const s = data.getSettings();
  if ((s.bridgeTrusted || []).includes(name)) return true;
  if ((s.bridgeBlocked || []).includes(name) || atlasDeclined.has(name)) return false;
  if (process.env.ROTA_CHECK) return true;
  const bw = atlasWindow();
  const opts = {
    type: 'question',
    title: i18n.t('Bağlantı isteği'),
    message: i18n.t('“{0}” Rota’ya bağlanmak istiyor').replace('{0}', appName),
    detail: i18n.t('Bu bilgisayardaki bir program. İzin verirsen komutları F2 paletine ve sağ tık menüsüne eklenir; Ayarlar → Sistem’deki izinlere göre sekmeleri yönetebilir ve sayfa metnini isteyebilir. Gizli pencereler her zaman kapalıdır.'),
    buttons: [i18n.t('İzin ver'), i18n.t('Şimdi değil'), i18n.t('Hiçbir zaman')],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  };
  const res = bw ? await dialog.showMessageBox(bw.win, opts) : await dialog.showMessageBox(opts);
  if (res.response === 0) {
    data.setSettings({ bridgeTrusted: [...new Set([...(data.getSettings().bridgeTrusted || []), name])] });
    return true;
  }
  if (res.response === 2) data.setSettings({ bridgeBlocked: [...new Set([...(data.getSettings().bridgeBlocked || []), name])] });
  else atlasDeclined.add(name);
  return false;
}

function atlasShowBubbles() {
  const bw = atlasWindow();
  if (!bw) return;
  const s = data.getSettings();
  if (!(s.panels || []).some((p) => p.id === 'atlas')) data.setSettings({ panels: [...(s.panels || []), ATLAS_PANEL] });
  if (bw.activePanel !== 'atlas') bw.togglePanel('atlas');
}

function atlasPalette() {
  if (!atlas || !atlas.connected()) return [];
  const app = atlas.status().app || 'Atlas & Luna';
  return atlas.commands().map((c) => ({ id: `al:${c.id}`, label: `${app}: ${c.title}`, key: '' }));
}

// Context for a command: only what its manifest entry asks for.
async function atlasContext(cmd, wc, extra = {}) {
  const ctx = {};
  const s = data.getSettings();
  let url = '';
  try {
    url = wc && !wc.isDestroyed() ? wc.getURL() : '';
  } catch {
    url = '';
  }
  if (cmd.needs.includes('url') && /^https?:/.test(url)) Object.assign(ctx, { url, title: wc.getTitle() });
  if (cmd.needs.includes('selection') && extra.selection) ctx.selection = String(extra.selection).slice(0, 8000);
  if (cmd.needs.includes('image') && extra.image) ctx.image = extra.image;
  if (cmd.needs.includes('link') && extra.link) ctx.link = extra.link;
  if (cmd.needs.includes('pageText') && s.atlasLunaRead && /^https?:/.test(url)) {
    const page = await pt.run(wc, pt.pageText).catch(() => null);
    if (page) ctx.text = String(page.text || '').slice(0, 20000);
  }
  if (extra.text) ctx.prompt = String(extra.text).slice(0, 4000);
  return ctx;
}

async function atlasRun(bw, id, wc, extra = {}) {
  if (!atlas || !atlas.connected() || bw.isPrivate) return false;
  const cmd = [...atlas.commands(), ...atlas.menus()].find((c) => c.id === id);
  if (!cmd) return false;
  atlasShowBubbles();
  try {
    const ctx = await atlasContext(cmd, wc, extra);
    await atlas.invoke(id, ctx);
  } catch (err) {
    toast(bw, 'Atlas & Luna yanıt vermedi');
    return false;
  }
  return true;
}

// Right-click items from the manifest ("page", "selection", "link", "image").
function atlasMenu(bw, wc, params) {
  if (!atlas || !atlas.connected() || bw.isPrivate) return [];
  const kinds = [];
  if ((params.selectionText || '').trim()) kinds.push('selection');
  if (params.linkURL) kinds.push('link');
  if (params.mediaType === 'image' && params.srcURL) kinds.push('image');
  if (!kinds.length) kinds.push('page');
  const items = atlas.menus().filter((m) => m.contexts.some((c) => kinds.includes(c)));
  if (!items.length) return [];
  const extra = { selection: (params.selectionText || '').trim(), link: params.linkURL, image: params.srcURL };
  const app = atlas.status().app || 'Atlas & Luna';
  return [{ label: app, submenu: items.map((m) => ({ label: m.title, click: () => atlasRun(bw, m.id, wc, extra) })) }, { type: 'separator' }];
}

function startAtlas() {
  if (!data.getSettings().atlasLuna) {
    if (atlas) atlas.stop();
    clearInterval(atlasTicker);
    atlasTicker = null;
    return;
  }
  atlas ||= require('./bridges/atlas_luna_bridge');
  atlas.start({
    info: () => ({ app: 'Rota', version: app.getVersion(), protocol: atlas.PROTOCOL }),
    trust: atlasTrust,
    action: atlasAction,
    showBubbles: atlasShowBubbles,
  });
  if (!atlas.__wired) {
    atlas.__wired = true;
    atlas.onChange((st) => {
      for (const w of windows) {
        const v = w.panels.get('atlas');
        if (v && !v.webContents.isDestroyed()) v.webContents.send('atlas:changed', st);
      }
    });
  }
  // Every 5 s: which page is in front; every minute: long reading / game sessions.
  if (!atlasTicker) {
    let since = Date.now();
    let lastKey = '';
    let tick = 0;
    atlasTicker = setInterval(() => {
      if (!atlas.connected()) return;
      const bw = atlasWindow();
      const t = bw && bw.active;
      const url = t ? t.displayUrl() : '';
      if (t && /^https?:/.test(url) && bw.win.isFocused()) atlas.tabChanged({ id: t.id, url, title: t.title });
      const game = gamemode.isActive();
      const key = game ? 'game' : t && bw.win.isFocused() ? url : '';
      if (key !== lastKey) {
        lastKey = key;
        since = Date.now();
      }
      if (++tick % 12 === 0 && key) {
        atlas.sessionTick({ kind: game ? 'game' : 'reading', minutes: Math.floor((Date.now() - since) / 60000), url: game ? '' : url, title: game ? '' : t.title });
      }
    }, 5000);
    atlasTicker.unref?.();
  }
}

// ---------------------------------------------------------------- Elnira bridge
function startBridge() {
  if (!data.getSettings().elniraBridge) return bridge.stop();
  bridge.start(async (msg) => {
    const bw = lastFocused && !lastFocused.win.isDestroyed() ? lastFocused : [...windows][0];
    const ai = require('./ai');
    switch (msg.cmd) {
      case 'open': {
        const url = data.inputToUrl(String(msg.url || ''));
        if (!/^https?:/.test(url)) throw new Error('only http(s) addresses');
        openInRota(url);
        return { ok: true };
      }
      case 'search':
        openInRota(data.searchUrl(String(msg.query || '')));
        return { ok: true };
      case 'tabs':
        return { tabs: [...windows].flatMap((w) => w.tabs.map((t) => ({ id: t.id, title: t.title, url: t.displayUrl(), active: t === w.active }))) };
      case 'activate': {
        for (const w of windows) {
          const t = w.tabs.find((x) => x.id === Number(msg.id));
          if (t) {
            w.activate(t.id);
            if (w.win.isMinimized()) w.win.restore();
            w.win.focus();
            return { ok: true };
          }
        }
        throw new Error('no such tab');
      }
      case 'summarizeTabs': {
        const text = [...windows].flatMap((w) => w.tabs).filter((t) => /^https?:/.test(t.displayUrl())).map((t) => `- ${t.title} — ${t.displayUrl()}`).join('\n');
        if (!text) return { summary: '' };
        return { summary: await ai.complete(ai.buildMessages('tabs', { text })[0].content) };
      }
      case 'summarizePage': {
        const ctx = bw && (await aitools.pageContext(bw));
        if (!ctx) throw new Error('no web page open');
        return { title: ctx.title, url: ctx.url, summary: await ai.complete(ai.buildMessages('summarize', ctx)[0].content) };
      }
      default:
        throw new Error('unknown command');
    }
  });
}

// Theme "Güneşe göre": light from sunrise to sunset, dark at night. Uses the weather
// city's real times when a city is set, otherwise an estimate for Türkiye (the same one
// the live sky wallpaper uses).
function sunHours(d = new Date()) {
  const w = weatherCache && weatherCache.result;
  if (w && w.sunrise != null && w.sunset != null && Date.now() - weatherCache.at < 24 * 3600000) return { rise: w.sunrise, set: w.sunset };
  const doy = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5);
  const c = Math.cos((2 * Math.PI * (doy - 172)) / 365);
  return { rise: 6.6 - 1.15 * c, set: 18.5 + 1.8 * c };
}
function sunTheme(d = new Date()) {
  if (process.env.ROTA_CHECK && process.env.ROTA_FAKE_HOUR) d = new Date(2026, 11, 9, Number(process.env.ROTA_FAKE_HOUR), 0);
  const h = d.getHours() + d.getMinutes() / 60;
  const { rise, set } = sunHours(d);
  return h >= rise && h < set ? 'light' : 'dark';
}
let sunTimer = null;
function applyTheme() {
  const theme = data.getSettings().theme || 'system';
  const source = theme === 'sun' ? sunTheme() : theme;
  if (nativeTheme.themeSource !== source) nativeTheme.themeSource = source;
  clearInterval(sunTimer);
  sunTimer = theme === 'sun' ? setInterval(applyTheme, 5 * 60000) : null;
}

app.on('second-instance', (event, argv) => {
  const appId = webapps.idFromArgs(argv);
  if (appId && webapps.launch(appId, openInRota)) return;
  const url = urlFromArgs(argv);
  const bw = lastFocused && !lastFocused.win.isDestroyed() ? lastFocused : [...windows][0];
  if (!bw) return commands.newWindow(false, url);
  if (bw.win.isMinimized()) bw.win.restore();
  bw.win.focus();
  bw.newTab(url || null);
});

// Widevine (Netflix, Spotify, Disney+): only the castLabs build of Electron has it
// (tools\build-widevine.ps1). There `components` exists and must be ready before windows open.
const drm = { available: !!require('electron').components, ready: false, error: null };
async function prepareWidevine() {
  const { components } = require('electron');
  if (!components || !components.whenReady) return;
  try {
    await components.whenReady();
    drm.ready = true;
  } catch (err) {
    drm.error = String((err && err.message) || err).slice(0, 160);
  }
}

app.whenReady().then(async () => {
  await prepareWidevine();
  data.init();
  // First start: pick the interface language from Windows (Turkish, English, German, Spanish).
  if (!data.getSettings().language) {
    const sys = String(app.getLocale() || 'tr').slice(0, 2).toLowerCase();
    data.setSettings({ language: i18n.LANGS.includes(sys) ? sys : 'en' });
  }
  i18n.load(data.getSettings().language);
  passwords.init();
  app.userAgentFallback = cleanUserAgent();
  applyTheme();
  setupSession(session.defaultSession);
  privacy.applyDoh();
  setHooks({
    wireContents,
    setupSession,
    buildState,
    saveSession,
    onTabActivated: (tab) => {
      extensions.selectTab(tab.wc);
      // Coming back to a tab whose video we popped out: put it back in the page.
      if (tab.autoPip && tab.wc) {
        tab.autoPip = false;
        tab.wc.executeJavaScript('document.pictureInPictureElement && document.exitPictureInPicture()', true).catch(() => {});
      }
    },
    onTabClosed: (tab, bw) => {
      const list = data.getSettings().clearCookieSites || [];
      if (!list.length || bw.isPrivate) return;
      const host = shields.hostOf(tab.displayUrl());
      const site = list.find((d) => host === d || host.endsWith('.' + d));
      if (!site) return;
      const stillOpen = [...windows].some((w) => w.tabs.some((t) => shields.hostOf(t.displayUrl()).endsWith(site)));
      if (stillOpen) return;
      for (const origin of [`https://${host}`, `http://${host}`, `https://${site}`, `https://www.${site}`]) bw.session.clearStorageData({ origin }).catch(() => {});
      toast(bw, `${site} çerezleri silindi`);
    },
    onTabLeaving: (tab) => {
      const s = data.getSettings();
      const wc = tab.wc;
      if (!wc || wc.isDestroyed()) return;
      captureThumb(tab);
      // Auto picture-in-picture: a playing video keeps going in a small window.
      if (s.autoPip !== false && tab.media === 'playing') {
        wc.executeJavaScript(`(async () => {
          const v = [...document.querySelectorAll('video')].find((x) => !x.paused && x.readyState > 1 && x.clientWidth > 200);
          if (!v || document.pictureInPictureElement) return false;
          v.disablePictureInPicture = false;
          await v.requestPictureInPicture();
          return true;
        })()`, true).then((ok) => { tab.autoPip = !!ok; }).catch(() => {});
      }
    },
    onSplitChanged: (bw) => applySyncScroll(bw),
    onFocus: (bw) => {
      lastFocused = bw;
    },
    beforeClose: () => {
      if (!quitting) saveSessionNow();
    },
    onClosed: (bw) => {
      if (lastFocused === bw) lastFocused = [...windows][0] || null;
      if (!quitting) saveSession();
    },
  });
  setupIpc();
  extensions.init({
    find: findByContents,
    focusedWindow: () => (lastFocused ? lastFocused.win : null),
    focusedBrowserWin: () => (lastFocused && !lastFocused.isPrivate ? lastFocused : [...windows].find((w) => !w.isPrivate) || null),
    windowById: (id) => [...windows].find((w) => !w.win.isDestroyed() && w.win.id === id) || null,
    newWindow: (url) => commands.newWindow(false, url),
  });

  shields.init((wc) => {
    if (!wc) return;
    const found = findByContents(wc);
    if (found && found.tab) {
      found.tab.blocked++;
      found.win.sendState();
    }
    data.addBlocked(1);
  }).catch((err) => console.error('shields init failed', err));

  data.events.on('settings', (s, patch) => {
    if ('theme' in patch) applyTheme();
    if ('skin' in patch) {
      for (const wc of webContents.getAllWebContents()) if (wc.getURL().startsWith('rota:') && !wc.getURL().startsWith('rota://ui')) wc.insertCSS(skinCss().replaceAll(':root', ':root:root')).catch(() => {});
    }
    if ('proxy' in patch) applyProxy();
    if ('hideCookieBanners' in patch) shields.reload();
    if ('dohProvider' in patch || 'dohCustom' in patch || 'childMode' in patch) privacy.applyDoh();
    if ('language' in patch) i18n.load(s.language);
    if ('childMode' in patch) startChildTimer();
    if ('proxy' in patch || 'webrtcProtect' in patch) {
      for (const bw of windows) {
        for (const t of bw.tabs) privacy.applyWebrtc(t.wc);
        for (const v of bw.panels.values()) privacy.applyWebrtc(v.webContents);
      }
    }
    if ('skin' in patch) for (const bw of windows) bw.updateTheme();
    if ('gameMode' in patch) gamemode.start(() => [...windows]);
    if ('userCss' in patch) for (const bw of windows) applyUiCss(bw);
    if (['addressBar', 'animations', 'adaptiveColor'].some((k) => k in patch)) for (const bw of windows) bw.sendState();
    if ('elniraBridge' in patch) startBridge();
    if ('atlasLuna' in patch) startAtlas();
    if ('clipboardHistory' in patch) prod.startClipboard();
    if ('cacheLimitMB' in patch) prod.startCache();
    if ('lanSync' in patch || 'syncKey' in patch || 'companion' in patch) lan.apply();
    if ('nightMode' in patch) for (const bw of windows) for (const t of bw.tabs) applyNight(t);
    if ('workspaces' in patch) {
      const ids = (s.workspaces || []).map((w) => w.id);
      for (const bw of windows) {
        for (const t of bw.tabs) if (!ids.includes(t.ws)) bw.dropWorkspace(t.ws, ids[0]);
      }
    }
    if ('aiProvider' in patch) {
      // The side bar shows the AI you chose.
      const [on, off] = s.aiProvider === 'local' ? [data.AI_PANEL, 'gemini'] : [data.GEMINI_PANEL, 'ai'];
      const list = s.panels.filter((p) => p.id !== on.id);
      const at = list.findIndex((p) => p.id === off);
      if (at >= 0) list[at] = on;
      else list.splice(1, 0, on);
      setImmediate(() => data.setSettings({ panels: list }));
    }
    if ('panels' in patch) {
      for (const bw of windows) {
        for (const id of [...bw.panels.keys()]) if (!s.panels.some((p) => p.id === id)) bw.removePanelView(id);
      }
    }
    broadcastState();
  });
  data.events.on('bookmarks', broadcastState);
  data.events.on('notes', () => {
    for (const bw of windows) {
      const views = [...bw.tabs.map((t) => t.wc), ...[...bw.panels.values()].map((v) => v.webContents)];
      for (const wc of views) if (wc && !wc.isDestroyed() && wc.getURL().startsWith('rota://notes/')) wc.send('notes:changed');
    }
  });
  nativeTheme.on('updated', () => {
    for (const bw of windows) bw.updateTheme();
    broadcastState();
  });

  let dlTimer = null;
  downloads.events.on('changed', () => {
    clearTimeout(dlTimer);
    dlTimer = setTimeout(() => {
      broadcastState();
      for (const bw of windows) {
        for (const t of bw.tabs) if (t.wc && t.url.startsWith('rota://downloads/')) t.wc.send('downloads:changed');
      }
    }, 150);
  });
  downloads.events.on('changed', () => setTimeout(afterDownloads, 1500));
  downloads.events.on('done', (info, wc) => {
    const decoder = lastFocused && !lastFocused.ui.isDestroyed() ? lastFocused.ui : null;
    media.convertWebp(info.path, decoder).then((out) => {
      if (out) {
        info.path = out;
        info.name = path.basename(out);
        downloads.events.emit('changed');
      }
    }).catch(() => {});
    const found = wc && !wc.isDestroyed() ? findByContents(wc) : null;
    toast(found ? found.win : lastFocused, `İndirildi: ${info.name}`);
    // Mark the file as coming from the internet (like Chrome), so Windows SmartScreen checks it.
    try {
      fs.writeFileSync(info.path + ':Zone.Identifier', `[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=${info.url}\r\n`);
    } catch {
      // not NTFS, or no access
    }
    if (/\.(exe|msi|bat|cmd|scr|ps1|vbs|js|jar|com|hta|reg|lnk)$/i.test(info.name)) {
      setTimeout(() => toast(found ? found.win : lastFocused, `Dikkat: ${info.name} bir program dosyası — sadece güvendiğin yerden geldiyse aç`), 2800);
    }
    if (Notification.isSupported() && !process.env.ROTA_CHECK) {
      const n = new Notification({ title: i18n.t('İndirme tamamlandı'), body: `${info.name}\n${i18n.t('Açmak için tıkla')}`, icon: path.join(__dirname, '..', '..', 'assets', 'icon.png') });
      n.on('click', () => shell.openPath(info.path));
      n.show();
    }
  });

  setInterval(sleepIdleTabs, 60000);
  require('./watch').start(pageChanged, () => data.getSettings().pageWatch !== false);
  require('./usage').start((w) => [...windows].find((b) => b.win === w) || null, () => data.getSettings().siteTime !== false, {
    limits: () => data.getSettings().siteLimits || {},
    // the day's time on a site is up: a toast with a button that closes the tab
    reached(bw, tab, host, minutes) {
      if (!bw || bw.win.isDestroyed() || bw.ui.isDestroyed()) return;
      const len = minutes >= 60 && minutes % 60 === 0 ? i18n.t('{0} sa').replace('{0}', minutes / 60) : i18n.t('{0} dk').replace('{0}', minutes);
      bw.ui.send('toast', i18n.t('{0} için bugünkü {1} doldu').replace('{0}', host).replace('{1}', len), { label: i18n.t('Sekmeyi kapat'), channel: 'tab:close', args: [tab.id] });
    },
  });
  setTimeout(() => {
    try {
      checkSnoozed();
    } catch {
      // nothing due
    }
  }, 4000);
  watchBattery();
  startChildTimer();
  // Keep the saved session fresh so a power cut loses at most a minute.
  setInterval(() => saveSessionNow(), 60000);
  require('./crashguard').start(() => {
    const s = data.getSettings();
    return {
      windows: [...windows].filter((w) => !w.isPrivate && !w.win.isDestroyed()).map((w) => w.serialize()),
      workspaces: s.workspaces || [],
      containers: s.containers || [],
    };
  });
  const trayHandlers = {
    open: () => {
      if (appmode.isBossHidden()) return appmode.toggleBoss(windows);
      const bw = [...windows][0];
      if (!bw) return startWindows();
      for (const w of windows) w.win.show();
      bw.win.focus();
    },
    newWindow: (p) => commands.newWindow(p),
    quit: () => app.quit(),
  };
  appmode.setTray(!!data.getSettings().trayMode, trayHandlers);
  appmode.setBossKey(data.getSettings().bossKey !== false && !process.env.ROTA_CHECK, () => appmode.toggleBoss(windows));
  data.events.on('settings', (s, patch) => {
    if ('trayMode' in patch) appmode.setTray(!!s.trayMode, trayHandlers);
    if ('bossKey' in patch) appmode.setBossKey(s.bossKey !== false, () => appmode.toggleBoss(windows));
  });
  warp.events.on('changed', broadcastState);
  warp.refresh();
  setInterval(() => warp.refresh(), 20000);
  updater.init();
  updater.events.on('changed', (s) => {
    if (s.status === 'ready') {
      for (const bw of windows) toast(bw, `Rota ${s.version} hazır — Rota kapanınca kurulacak`);
    }
  });
  global.rotaPerf.ready = Date.now() - STARTED;
  const crashed = appmode.startRun();
  const appId = webapps.idFromArgs(process.argv);
  if (!(appId && webapps.launch(appId, openInRota))) startWindows(crashed);
  if (lastFocused) lastFocused.ui.once('did-finish-load', () => (global.rotaPerf.firstWindow = Date.now() - STARTED));
  gamemode.start(() => [...windows]);
  startBridge();
  setTimeout(startAtlas, 4000);
  setTimeout(() => commands.visionReady(), 20000);
  prod.init(() => broadcastState());
  setInterval(checkSchedule, 30000);
  // Screen / tab capture: the recorder gets its tab; websites get a screen after asking.
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    const fromRecorder = request.frame && String(request.frame.url || '').startsWith('rota://recorder/');
    if (fromRecorder && recTarget && recTarget.wc && !recTarget.wc.isDestroyed()) {
      return callback({ video: recTarget.wc.mainFrame, audio: recTarget.wc.mainFrame });
    }
    const { desktopCapturer } = require('electron');
    const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
    const screen0 = sources.find((x) => x.id.startsWith('screen:'));
    let host = '';
    try {
      host = new URL(request.frame ? request.frame.url : '').host;
    } catch {
      host = '';
    }
    const res = await dialog.showMessageBox(BrowserWindow.getFocusedWindow() || undefined, {
      type: 'question', title: 'Ekran paylaşımı', message: `${host || 'Bu site'} ekranını paylaşmak istiyor.`,
      buttons: ['Tüm ekranı paylaş', 'İptal'], defaultId: 1, cancelId: 1, noLink: true,
    });
    if (res.response === 0 && screen0) callback({ video: screen0, audio: 'loopback' });
    else callback({});
  });
  lan.init({
    tabs: () => [...windows].filter((w) => !w.isPrivate).flatMap((w) => w.tabs).filter((t) => /^https?:/.test(t.displayUrl())).map((t) => ({ title: t.title, url: t.displayUrl() })),
    open: (url) => openInRota(url),
  });
  skins.watchSystem(() => {
    if (data.getSettings().skin === 'sistem') for (const bw of windows) bw.updateTheme();
  });
  if (process.env.ROTA_CHECK) {
    require('./devcheck').run(process.env.ROTA_CHECK, () => lastFocused || [...windows][0], commands);
  }
});

let exitCleaned = false;
app.on('before-quit', (event) => {
  // "Clear on exit": wipe history, cookies and cache once, then quit for real.
  if (data.getSettings().clearOnExit && !exitCleaned) {
    event.preventDefault();
    exitCleaned = true;
    saveSessionNow();
    data.clearHistory(0);
    require('./drafts').remove(null);
    require('./drafts').saveNow();
    require('./videopos').clear();
    require('./usage').clear();
    const ses = session.defaultSession;
    Promise.allSettled([ses.clearStorageData(), ses.clearCache()]).finally(() => app.quit());
    return;
  }
  saveSessionNow();
  quitting = true;
  data.flushAll();
  passwords.flush();
  appmode.endRun();
});

app.on('will-quit', () => {
  if (require.cache[require.resolve('./engine')]) require('./engine').stop();
  require('electron').globalShortcut.unregisterAll();
  if (require.cache[require.resolve('./drafts')]) require('./drafts').saveNow();
  if (require.cache[require.resolve('./videopos')]) require('./videopos').saveNow();
  if (require.cache[require.resolve('./usage')]) require('./usage').saveNow();
});

app.on('window-all-closed', () => {
  data.flushAll();
  // Tray mode: keep running quietly in the notification area.
  if (data.getSettings().trayMode && !quitting) return;
  app.quit();
});
