// Settings, history, bookmarks and the other things the browser remembers.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { JsonStore } = require('./store');

const NEWTAB = 'rota://newtab/';

const SEARCH_ENGINES = {
  google: { name: 'Google', url: 'https://www.google.com/search?q=%s', suggest: 'google' },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s', suggest: 'ddg' },
  brave: { name: 'Brave Search', url: 'https://search.brave.com/search?q=%s', suggest: 'google' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=%s', suggest: 'google' },
  yandex: { name: 'Yandex', url: 'https://yandex.com.tr/search/?text=%s', suggest: 'google' },
  ecosia: { name: 'Ecosia', url: 'https://www.ecosia.org/search?q=%s', suggest: 'google' },
};

const NOTES_PANEL = { id: 'notes', title: 'Notlar', url: 'rota://notes/' };
const AI_PANEL = { id: 'ai', title: 'Yapay zekâ', url: 'rota://ai/' };
const GEMINI_PANEL = { id: 'gemini', title: 'Gemini', url: 'https://gemini.google.com/app' };
const GAMES_PANEL = { id: 'games', title: 'Mola (oyunlar)', url: 'rota://games/' };
const TOOLS_PANEL = { id: 'tools', title: 'Araçlar: pano, odak, haberler', url: 'rota://tools/' };
const SHELF_PANEL = { id: 'shelf', title: 'Raf: resim, bağlantı, metin', url: 'rota://shelf/' };

const DEFAULT_PANELS = [
  NOTES_PANEL,
  GEMINI_PANEL,
  { id: 'whatsapp', title: 'WhatsApp', url: 'https://web.whatsapp.com/' },
  { id: 'telegram', title: 'Telegram', url: 'https://web.telegram.org/a/' },
  { id: 'instagram', title: 'Instagram', url: 'https://www.instagram.com/' },
  { id: 'messenger', title: 'Messenger', url: 'https://www.messenger.com/' },
  { id: 'x', title: 'X', url: 'https://x.com/' },
  { id: 'discord', title: 'Discord', url: 'https://discord.com/app' },
  { id: 'ytmusic', title: 'YouTube Music', url: 'https://music.youtube.com/' },
];

const DEFAULT_SPEED_DIAL = [
  { title: 'YouTube', url: 'https://www.youtube.com/' },
  { title: 'Google', url: 'https://www.google.com/' },
  { title: 'Instagram', url: 'https://www.instagram.com/' },
  { title: 'X', url: 'https://x.com/' },
  { title: 'Vikipedi', url: 'https://tr.wikipedia.org/' },
  { title: 'Reddit', url: 'https://www.reddit.com/' },
  { title: 'GitHub', url: 'https://github.com/' },
  { title: 'Gmail', url: 'https://mail.google.com/' },
];

const WORKSPACE_PRESETS = [
  { name: 'Kişisel', icon: '🏠' },
  { name: 'İş', icon: '💼' },
  { name: 'Okul', icon: '🎓' },
  { name: 'Oyun', icon: '🎮' },
  { name: 'Sosyal', icon: '💬' },
  { name: 'Alışveriş', icon: '🛒' },
  { name: 'Eğlence', icon: '🎬' },
  { name: 'Proje', icon: '🚀' },
];

const DEFAULT_SETTINGS = {
  // Every key must be listed here: setSettings() ignores unknown ones.
  language: null, // tr | en | de | es, picked from Windows on the first start
  lastSeenVersion: null,
  aiModel: null,
  aiProvider: 'gemini', // gemini | local
  geminiOk: false, // you agreed that quick actions send page text to Google
  panelWidths: {}, // side panel id -> width you dragged it to
  aiPrompts: null,
  bridgeTrusted: null,
  bridgeBlocked: null,
  deviceId: null,
  startup: 'restore', // restore | newtab | home
  homepage: NEWTAB,
  searchEngine: 'google',
  searchSuggestions: true,
  theme: 'system', // system | dark | light
  bookmarksBar: true,
  sidebar: true,
  verticalTabs: false,
  workspaces: [{ id: 'main', name: 'Kişisel', icon: '🏠' }],
  offerPasswords: true,
  clearOnExit: false,
  tabPreviews: true,
  popupBlocker: true,
  urlCleaner: true,
  hardwareAcceleration: true,
  trayMode: false,
  splash: true, // the LIXUE Studio opening screen
  gameMode: true,
  tabArchiveHours: 0, // 0 | 12 | 24 | 72
  sleepRules: {},
  pinProtect: true,
  peekLinks: true,
  visualSwitcher: true,
  addressBar: 'top', // top | bottom
  animations: 'normal', // normal | fast | off
  pageTransitions: true, // back / forward wipe
  loadBar: true, // thin load bar under the address bar
  textRescue: true, // keep texts typed into web pages for a week (drafts.js)
  batterySaver: true, // on battery: tabs sleep after 5 min, new-tab wallpaper stands still
  clipLink: true, // offer a copied link when the address bar is clicked
  rememberZoom: true, // zoom per site kept across restarts (siteZoom)
  heavyTabWarn: true, // toast when a background tab alone uses over 700 MB
  videoResume: true, // offer to resume long videos where you stopped (videopos.js)
  pageWatch: true, // check watched pages in the background (watch.js)
  siteTime: true, // time spent on each site, this computer only (usage.js)
  siteLimits: {}, // { host: minutes a day } — a toast when the time is up
  siteZoom: {},
  undoToast: true, // "Sekme kapatıldı — Geri al"
  thinScrollbars: false,
  adaptiveColor: false,
  userCss: { ui: '', sites: {} },
  nightOffSites: [],
  newtabLayout: ['clock', 'search', 'dial', 'top', 'todo', 'currency'],
  newtabHidden: ['todo', 'currency'],
  todos: [],
  clipboardHistory: false,
  focusSites: ['youtube.com', 'instagram.com', 'x.com', 'twitter.com', 'facebook.com', 'tiktok.com', 'reddit.com', 'twitch.tv'],
  cacheLimitMB: '0',
  rssFeeds: [],
  customBangs: {},
  swipeNav: true,
  priceTracker: true,
  fastDownload: true,
  organizeDownloads: false,
  webpConvert: 'off', // off | png | jpg
  afterDownloads: 'none', // none | sleep | shutdown
  scheduledDownloads: [],
  sponsorBlock: true,
  macros: [],
  userScripts: {},
  keymap: {},
  vimMode: false,
  gestureMap: {},
  customSkins: {},
  dataViewer: true,
  formProfile: null,
  elniraBridge: false,
  atlasLuna: true,
  zapRules: {},
  atlasLunaControl: true,
  atlasLunaRead: true,
  lanSync: false,
  syncKey: null,
  companion: false,
  companionToken: null,
  codeButton: true,
  codeEditor: '',
  gameLinks: [],
  webApps: [],
  containers: [
    { id: 'is', name: 'İş', color: '#3b82f6' },
    { id: 'kisisel', name: 'Kişisel', color: '#22c55e' },
    { id: 'alisveris', name: 'Alışveriş', color: '#f59e0b' },
    { id: 'banka', name: 'Banka', color: '#ef4444' },
  ],
  childMode: false,
  childPin: null,
  childDailyMinutes: 120,
  childUsage: null,
  bossKey: true,
  fingerprintProtect: true,
  webrtcProtect: true,
  lanGuard: true,
  minerShield: true,
  httpsStrict: false,
  dohProvider: 'off', // off | cloudflare | quad9 | google | adguard | family | custom
  dohCustom: '',
  clipboardGuard: true,
  clearCookieSites: [],
  hideCookieBanners: true,
  newtabTop: true,
  autoPip: true,
  weatherCity: '',
  mouseGestures: true,
  videoPopout: true,
  proxy: '',
  warpScope: 'pc', // pc | rota
  warpPrevMode: '',
  neverSavePasswords: [],
  shields: true,
  httpsOnly: true,
  gpc: true,
  shieldsOffSites: [],
  nightMode: false,
  sleepingTabs: true,
  sleepAfterMin: 15,
  memorySaver: 'balanced', // off | balanced | max
  downloadAsk: false,
  panels: DEFAULT_PANELS,
  speedDial: DEFAULT_SPEED_DIAL,
  newtabWallpaper: 'aurora',
  wallpaperVersion: 0,
  skin: 'mor',
  newtabClock: true,
  newtabGreeting: true,
  newtabDial: true,
  compact: false,
  showHome: true,
  totalBlocked: 0,
};

const events = new EventEmitter();
let settings, history, bookmarks, session, permissions, notes, reading, sessions, archive, highlights, prices;

function init() {
  settings = new JsonStore('settings', DEFAULT_SETTINGS);
  history = new JsonStore('history', []);
  bookmarks = new JsonStore('bookmarks', []);
  session = new JsonStore('session', { windows: [] });
  notes = new JsonStore('notes', []);
  reading = new JsonStore('reading', []);
  sessions = new JsonStore('sessions', []);
  archive = new JsonStore('archive', []);
  highlights = new JsonStore('highlights', {});
  prices = new JsonStore('prices', {});
  // Profiles from before the notes panel existed get it added once.
  if (!settings.data.notesPanelAdded) {
    if (!settings.data.panels.some((p) => p.id === 'notes')) settings.data.panels = [NOTES_PANEL, ...settings.data.panels];
    settings.data.notesPanelAdded = true;
    settings.save();
  }
  // The local AI panel arrives once, under the notes panel.
  if (!settings.data.aiPanelAdded) {
    if (!settings.data.panels.some((p) => p.id === 'ai')) {
      const at = settings.data.panels.findIndex((p) => p.id === 'notes') + 1;
      settings.data.panels = [...settings.data.panels.slice(0, at), AI_PANEL, ...settings.data.panels.slice(at)];
    }
    settings.data.aiPanelAdded = true;
    settings.save();
  }
  // Gemini takes the local AI panel's place once (the local one can be chosen in settings).
  if (!settings.data.geminiPanelAdded) {
    const list = settings.data.panels.filter((p) => p.id !== 'gemini');
    const at = list.findIndex((p) => p.id === 'ai');
    if (at >= 0) list[at] = GEMINI_PANEL;
    else list.splice(list.findIndex((p) => p.id === 'notes') + 1, 0, GEMINI_PANEL);
    settings.data.panels = list;
    settings.data.geminiPanelAdded = true;
    settings.save();
  }
  // Tools (clipboard history, focus timer, RSS) sit just before the games drawer.
  if (!settings.data.toolsPanelAdded) {
    if (!settings.data.panels.some((p) => p.id === 'tools')) settings.data.panels = [...settings.data.panels, TOOLS_PANEL];
    settings.data.toolsPanelAdded = true;
    settings.save();
  }
  // The shelf (pinboard) arrives once, before the tools panel.
  if (!settings.data.shelfPanelAdded) {
    if (!settings.data.panels.some((p) => p.id === 'shelf')) {
      const at = settings.data.panels.findIndex((p) => p.id === 'tools');
      const list = settings.data.panels;
      settings.data.panels = at < 0 ? [...list, SHELF_PANEL] : [...list.slice(0, at), SHELF_PANEL, ...list.slice(at)];
    }
    settings.data.shelfPanelAdded = true;
    settings.save();
  }
  // The break drawer (mini games) goes to the end of the side bar once.
  if (!settings.data.gamesPanelAdded) {
    if (!settings.data.panels.some((p) => p.id === 'games')) settings.data.panels = [...settings.data.panels, GAMES_PANEL];
    settings.data.gamesPanelAdded = true;
    settings.save();
  }
  permissions = new JsonStore('permissions', {});
}

function getSettings() {
  return settings.data;
}

function setSettings(patch) {
  const allowed = Object.keys(DEFAULT_SETTINGS);
  for (const [k, v] of Object.entries(patch || {})) {
    if (allowed.includes(k)) settings.data[k] = v;
  }
  settings.save();
  events.emit('settings', settings.data, patch);
}

function addBlocked(n) {
  settings.data.totalBlocked = (settings.data.totalBlocked || 0) + n;
  settings.save();
}

// ---- history ----
const HISTORY_MAX = 20000;

function recordVisit(url, title) {
  if (!/^https?:/.test(url)) return;
  const list = history.data;
  const last = list[0];
  if (last && last.url === url && Date.now() - last.time < 60000) {
    if (title) last.title = title;
  } else {
    list.unshift({ url, title: title || url, time: Date.now() });
    if (list.length > HISTORY_MAX) list.length = HISTORY_MAX;
  }
  history.save();
}

function updateTitle(url, title) {
  const e = history.data.find((h) => h.url === url);
  if (e && title) {
    e.title = title;
    history.save();
  }
}

function listHistory(q, limit = 300) {
  const query = (q || '').toLocaleLowerCase('tr');
  const out = [];
  for (const h of history.data) {
    if (!query || h.url.toLowerCase().includes(query) || (h.title || '').toLocaleLowerCase('tr').includes(query)) {
      out.push(h);
      if (out.length >= limit) break;
    }
  }
  return out;
}

function deleteHistory(url, time) {
  history.data = history.data.filter((h) => !(h.url === url && (time == null || h.time === time)));
  history.save();
}

function clearHistory(sinceMs) {
  if (!sinceMs) history.data = [];
  else history.data = history.data.filter((h) => h.time < Date.now() - sinceMs);
  history.save();
}

// ---- bookmarks ----
let bmId = Date.now();

function listBookmarks() {
  return bookmarks.data;
}

function isBookmarked(url) {
  return bookmarks.data.some((b) => b.url === url);
}

function addBookmark(url, title, folder = '') {
  if (!url || isBookmarked(url)) return;
  bookmarks.data.push({ id: String(bmId++), url, title: title || url, folder });
  bookmarks.save();
  events.emit('bookmarks');
}

function removeBookmark(idOrUrl) {
  bookmarks.data = bookmarks.data.filter((b) => b.id !== idOrUrl && b.url !== idOrUrl);
  bookmarks.save();
  events.emit('bookmarks');
}

function updateBookmark(id, patch) {
  const b = bookmarks.data.find((x) => x.id === id);
  if (!b) return;
  if (typeof patch.title === 'string') b.title = patch.title;
  if (typeof patch.url === 'string') b.url = patch.url;
  if (typeof patch.folder === 'string') b.folder = patch.folder;
  bookmarks.save();
  events.emit('bookmarks');
}

const IMPORT_SOURCES = {
  chrome: { name: 'Google Chrome', file: () => path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/User Data/Default/Bookmarks') },
  edge: { name: 'Microsoft Edge', file: () => path.join(process.env.LOCALAPPDATA || '', 'Microsoft/Edge/User Data/Default/Bookmarks') },
  brave: { name: 'Brave', file: () => path.join(process.env.LOCALAPPDATA || '', 'BraveSoftware/Brave-Browser/User Data/Default/Bookmarks') },
  opera: { name: 'Opera', file: () => firstExisting([
    path.join(process.env.APPDATA || '', 'Opera Software/Opera Stable/Default/Bookmarks'),
    path.join(process.env.APPDATA || '', 'Opera Software/Opera Stable/Bookmarks'),
  ]) },
  operagx: { name: 'Opera GX', file: () => firstExisting([
    path.join(process.env.APPDATA || '', 'Opera Software/Opera GX Stable/Default/Bookmarks'),
    path.join(process.env.APPDATA || '', 'Opera Software/Opera GX Stable/Bookmarks'),
  ]) },
};

function firstExisting(files) {
  return files.find((f) => fs.existsSync(f)) || files[0];
}

function importSources() {
  return Object.entries(IMPORT_SOURCES).map(([id, s]) => ({ id, name: s.name, available: fs.existsSync(s.file()) }));
}

function importBookmarks(sourceId) {
  const src = IMPORT_SOURCES[sourceId];
  if (!src) return 0;
  const json = JSON.parse(fs.readFileSync(src.file(), 'utf8'));
  let count = 0;
  const walk = (node, folder) => {
    if (!node) return;
    if (node.type === 'url' && /^https?:/.test(node.url) && !isBookmarked(node.url)) {
      bookmarks.data.push({ id: String(bmId++), url: node.url, title: node.name || node.url, folder });
      count++;
    }
    for (const child of node.children || []) {
      walk(child, node.type === 'folder' && node.name && folder !== null ? folder + ' / ' + node.name : folder);
    }
  };
  for (const root of Object.values(json.roots || {})) {
    if (root && root.children) for (const c of root.children) walk(c, src.name);
  }
  bookmarks.save();
  events.emit('bookmarks');
  return count;
}

// ---- notes ----
let noteId = Date.now();

function listNotes() {
  return [...notes.data].sort((a, b) => b.updated - a.updated);
}

function saveNote(id, text, source, html) {
  const now = Date.now();
  let n = id && notes.data.find((x) => x.id === id);
  if (!n) {
    n = { id: String(noteId++), text: '', created: now, updated: now };
    notes.data.push(n);
  }
  n.text = String(text || '').slice(0, 100000);
  if (typeof html === 'string') n.html = html.slice(0, 3000000);
  if (source) n.source = source;
  n.updated = now;
  notes.save();
  events.emit('notes');
  return n.id;
}

function deleteNote(id) {
  notes.data = notes.data.filter((x) => x.id !== id);
  notes.save();
  events.emit('notes');
}

// ---- quick search shortcuts ("bangs", like DuckDuckGo): "!y kedi" searches YouTube ----
const BANGS = {
  g: ['Google', 'https://www.google.com/search?q=%s'],
  y: ['YouTube', 'https://www.youtube.com/results?search_query=%s'],
  w: ['Vikipedi', 'https://tr.wikipedia.org/w/index.php?search=%s'],
  we: ['Wikipedia (İngilizce)', 'https://en.wikipedia.org/w/index.php?search=%s'],
  i: ['Google Görseller', 'https://www.google.com/search?tbm=isch&q=%s'],
  m: ['Google Haritalar', 'https://www.google.com/maps/search/%s'],
  t: ['Google Çeviri', 'https://translate.google.com/?sl=auto&tl=tr&text=%s'],
  d: ['DuckDuckGo', 'https://duckduckgo.com/?q=%s'],
  b: ['Bing', 'https://www.bing.com/search?q=%s'],
  gh: ['GitHub', 'https://github.com/search?q=%s'],
  r: ['Reddit', 'https://www.reddit.com/search/?q=%s'],
  x: ['X', 'https://x.com/search?q=%s'],
  e: ['Ekşi Sözlük', 'https://eksisozluk.com/?q=%s'],
  a: ['Amazon', 'https://www.amazon.com.tr/s?k=%s'],
  ty: ['Trendyol', 'https://www.trendyol.com/sr?q=%s'],
  hb: ['Hepsiburada', 'https://www.hepsiburada.com/ara?q=%s'],
  s: ['Spotify', 'https://open.spotify.com/search/%s'],
};

function bangUrl(text) {
  const m = /^!([a-z0-9]{1,6})\s+(.+)$/i.exec((text || '').trim());
  if (!m) return null;
  const custom = (settings && settings.data.customBangs) || {};
  const hit = custom[m[1].toLowerCase()] || BANGS[m[1].toLowerCase()];
  if (!hit) return null;
  return { name: hit[0], query: m[2], url: hit[1].replace('%s', encodeURIComponent(m[2])) };
}

// ---- reading list ----
let readId = Date.now();

function listReading() {
  return [...reading.data].sort((a, b) => b.added - a.added);
}

function addReading(url, title) {
  if (!/^https?:/.test(url || '')) return false;
  const hit = reading.data.find((r) => r.url === url);
  if (hit) {
    hit.read = false;
    hit.added = Date.now();
  } else {
    reading.data.push({ id: String(readId++), url, title: title || url, added: Date.now(), read: false });
  }
  reading.save();
  return true;
}

function updateReading(id, patch) {
  const r = reading.data.find((x) => x.id === id);
  if (!r) return;
  if (typeof patch.read === 'boolean') r.read = patch.read;
  reading.save();
}

function removeReading(id) {
  reading.data = reading.data.filter((r) => r.id !== id);
  reading.save();
}

// ---- saved sessions (named sets of tabs) ----
let sessId = Date.now();

function listSessions() {
  return [...sessions.data].sort((a, b) => b.created - a.created);
}

function saveNamedSession(name, tabs) {
  const s = { id: String(sessId++), name: String(name || '').slice(0, 80), created: Date.now(), tabs };
  sessions.data.push(s);
  sessions.save();
  return s.id;
}

function getSession(id) {
  return sessions.data.find((s) => s.id === id) || null;
}

function deleteSession(id) {
  sessions.data = sessions.data.filter((s) => s.id !== id);
  sessions.save();
}

// ---- session ----
function saveSession(windows) {
  session.data = { windows };
  session.save();
}

function loadSession() {
  return session.data;
}

// ---- site permissions ----
// Time-limited grants ("15 minutes", "this session") live only in memory.
const tempGrants = new Map(); // key -> expiry time (Infinity = until Rota closes)

function grantTemporarily(origin, perm, ms) {
  tempGrants.set(origin + '|' + perm, ms === Infinity ? Infinity : Date.now() + ms);
}

function getPermission(origin, perm) {
  const key = origin + '|' + perm;
  const until = tempGrants.get(key);
  if (until !== undefined) {
    if (until > Date.now()) return true;
    tempGrants.delete(key);
  }
  return permissions.data[key];
}

function setPermission(origin, perm, allowed) {
  permissions.data[origin + '|' + perm] = allowed;
  permissions.save();
}

function sitePermissions(origin) {
  const prefix = origin + '|';
  return Object.entries(permissions.data)
    .filter(([k]) => k.startsWith(prefix))
    .map(([k, allowed]) => ({ perm: k.slice(prefix.length), allowed }));
}

function forgetPermission(origin, perm) {
  delete permissions.data[origin + '|' + perm];
  permissions.save();
}

function clearPermissions() {
  permissions.data = {};
  permissions.save();
}

// ---- address bar ----
function searchUrl(text) {
  const engine = SEARCH_ENGINES[settings.data.searchEngine] || SEARCH_ENGINES.google;
  return engine.url.replace('%s', encodeURIComponent(text));
}

function looksLikeUrl(text) {
  if (/\s/.test(text)) return false;
  if (/^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:]+\])(:\d+)?(\/.*)?$/i.test(text)) return true;
  return /^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)*\.[\p{L}]{2,}(:\d+)?([/?#].*)?$/u.test(text);
}

function inputToUrl(raw) {
  const text = (raw || '').trim();
  if (!text) return null;
  const bang = bangUrl(text);
  if (bang) return bang.url;
  if (/^(https?|rota|file):/i.test(text)) return text;
  if (/^about:blank$/i.test(text)) return text;
  if (looksLikeUrl(text)) {
    const local = /^(localhost|\d{1,3}(\.\d{1,3}){3}|\[)/i.test(text);
    return (local ? 'http://' : 'https://') + text;
  }
  return searchUrl(text);
}

// ---- import helpers ----
function addHistoryEntries(list) {
  const seen = new Set(history.data.map((h) => h.url + '|' + h.time));
  let n = 0;
  for (const e of list) {
    if (!e || !/^https?:/.test(e.url) || !e.time) continue;
    const k = e.url + '|' + e.time;
    if (seen.has(k)) continue;
    seen.add(k);
    history.data.push({ url: e.url, title: e.title || e.url, time: e.time });
    n++;
  }
  history.data.sort((a, b) => b.time - a.time);
  if (history.data.length > HISTORY_MAX) history.data.length = HISTORY_MAX;
  history.save();
  return n;
}

function addBookmarkList(list, folder) {
  let n = 0;
  for (const b of list) {
    if (!b || !/^https?:/.test(b.url) || isBookmarked(b.url)) continue;
    bookmarks.data.push({ id: String(bmId++), url: b.url, title: b.title || b.url, folder: b.folder ? `${folder} / ${b.folder}` : folder });
    n++;
  }
  bookmarks.save();
  events.emit('bookmarks');
  return n;
}

function isFirstRun() {
  return !!(settings && settings.fresh);
}

// ---- backup ----
// Child-mode fields never travel in a backup (restoring one must not switch it off).
const CHILD_KEYS = ['childMode', 'childPin', 'childDailyMinutes', 'childUsage'];

function exportAll() {
  const s = { ...settings.data };
  for (const k of CHILD_KEYS) delete s[k];
  return { settings: s, history: history.data, bookmarks: bookmarks.data, notes: notes.data, reading: reading.data, sessions: sessions.data, permissions: permissions.data };
}

function importAll(obj) {
  const stores = { history, bookmarks, notes, reading, sessions };
  const counts = {};
  for (const [k, store] of Object.entries(stores)) {
    if (!Array.isArray(obj[k])) continue;
    store.data = obj[k];
    store.saveNow();
    counts[k] = obj[k].length;
  }
  if (obj.permissions && typeof obj.permissions === 'object') {
    permissions.data = obj.permissions;
    permissions.saveNow();
  }
  if (obj.settings && typeof obj.settings === 'object') {
    const keep = {};
    for (const k of CHILD_KEYS) keep[k] = settings.data[k];
    settings.data = { ...DEFAULT_SETTINGS, ...obj.settings, ...keep };
    settings.saveNow();
  }
  events.emit('bookmarks');
  return counts;
}

// ---- archived tabs (closed automatically after hours without use) ----
function addArchive(item) {
  archive.data = [item, ...archive.data.filter((a) => a.url !== item.url)].slice(0, 500);
  archive.save();
}

function listArchive() {
  return archive.data;
}

function removeArchive(url) {
  archive.data = url ? archive.data.filter((a) => a.url !== url) : [];
  archive.save();
}

// ---- page highlights (marker pen), per address ----
function pageKey(url) {
  try {
    const u = new URL(url);
    return u.origin + u.pathname;
  } catch {
    return url;
  }
}

function getHighlights(url) {
  return highlights.data[pageKey(url)] || [];
}

function addHighlight(url, text) {
  const k = pageKey(url);
  const list = (highlights.data[k] || []).filter((t) => t !== text);
  highlights.data[k] = [...list, String(text).slice(0, 2000)].slice(-100);
  highlights.save();
}

function clearHighlights(url) {
  delete highlights.data[pageKey(url)];
  highlights.save();
}

// ---- price history of products (recorded on this PC while you browse) ----
function recordPrice(url, title, price, currency) {
  const k = pageKey(url);
  const today = new Date().toISOString().slice(0, 10);
  const item = prices.data[k] || { url: k, title, currency, points: [] };
  item.title = title || item.title;
  item.currency = currency || item.currency;
  const last = item.points[item.points.length - 1];
  if (last && last.d === today) last.p = price;
  else item.points.push({ d: today, p: price });
  item.points = item.points.slice(-120);
  item.seen = Date.now();
  prices.data[k] = item;
  // Keep the 300 most recently seen products.
  const keys = Object.keys(prices.data);
  if (keys.length > 300) {
    keys.sort((a, b) => (prices.data[a].seen || 0) - (prices.data[b].seen || 0)).slice(0, keys.length - 300).forEach((x) => delete prices.data[x]);
  }
  prices.save();
  return item;
}

function priceOf(url) {
  return prices.data[pageKey(url)] || null;
}

function listPrices() {
  return Object.values(prices.data).sort((a, b) => (b.seen || 0) - (a.seen || 0));
}

function removePrice(url) {
  if (url) delete prices.data[pageKey(url)];
  else prices.data = {};
  prices.save();
}

function flushAll() {
  for (const s of [settings, history, bookmarks, session, permissions, notes, reading, sessions, archive, highlights, prices]) if (s) s.saveNow();
}

module.exports = {
  GEMINI_PANEL,
  AI_PANEL,
  NEWTAB, SEARCH_ENGINES, DEFAULT_PANELS, WORKSPACE_PRESETS, events, init, getSettings, setSettings, addBlocked,
  recordVisit, updateTitle, listHistory, deleteHistory, clearHistory,
  listBookmarks, isBookmarked, addBookmark, removeBookmark, updateBookmark, importSources, importBookmarks,
  listNotes, saveNote, deleteNote,
  BANGS, bangUrl, listReading, addReading, updateReading, removeReading,
  listSessions, saveNamedSession, getSession, deleteSession,
  saveSession, loadSession, getPermission, setPermission, grantTemporarily, clearPermissions, sitePermissions, forgetPermission,
  searchUrl, looksLikeUrl, inputToUrl, flushAll,
  addHistoryEntries, addBookmarkList, isFirstRun, exportAll, importAll, addArchive, listArchive, removeArchive,
  getHighlights, addHighlight, clearHighlights, recordPrice, priceOf, listPrices, removePrice,
};
