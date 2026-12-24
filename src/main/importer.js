// Brings history, bookmarks, open tabs and passwords over from other browsers.
// Loaded only when the user opens the import screen; nothing runs in the background.
//
// What is possible on Windows:
//  - Chromium browsers (Chrome, Edge, Brave, Opera): bookmarks (JSON), history (SQLite), open
//    tabs (SNSS session file) and passwords (DPAPI + AES-GCM). Chrome 127+ locks newly saved
//    passwords to Chrome itself ("v20", app-bound) — those still need the CSV export.
//  - Firefox: bookmarks + history (places.sqlite), open tabs (sessionstore, LZ4) and passwords
//    (key4.db + logins.json, when no primary password is set).
const fs = require('fs');
const os = require('os');
const path = require('path');

const LOCAL = process.env.LOCALAPPDATA || '';
const ROAM = process.env.APPDATA || '';

const CHROMIUM = {
  chrome: ['Google Chrome', [path.join(LOCAL, 'Google/Chrome/User Data/Default')]],
  edge: ['Microsoft Edge', [path.join(LOCAL, 'Microsoft/Edge/User Data/Default')]],
  brave: ['Brave', [path.join(LOCAL, 'BraveSoftware/Brave-Browser/User Data/Default')]],
  opera: ['Opera', [path.join(ROAM, 'Opera Software/Opera Stable/Default'), path.join(ROAM, 'Opera Software/Opera Stable')]],
  operagx: ['Opera GX', [path.join(ROAM, 'Opera Software/Opera GX Stable/Default'), path.join(ROAM, 'Opera Software/Opera GX Stable')]],
};

function chromiumDir(id) {
  return CHROMIUM[id][1].find((d) => fs.existsSync(path.join(d, 'History')) || fs.existsSync(path.join(d, 'Bookmarks'))) || null;
}

function firefoxProfile() {
  const root = path.join(ROAM, 'Mozilla/Firefox/Profiles');
  try {
    const dirs = fs.readdirSync(root).map((n) => path.join(root, n)).filter((d) => fs.existsSync(path.join(d, 'places.sqlite')));
    const mtime = (d) => fs.statSync(path.join(d, 'places.sqlite')).mtimeMs;
    return dirs.sort((a, b) => mtime(b) - mtime(a))[0] || null;
  } catch {
    return null;
  }
}

function sources() {
  const out = Object.entries(CHROMIUM).map(([id, [name]]) => {
    const dir = chromiumDir(id);
    return {
      id, name,
      bookmarks: !!dir && fs.existsSync(path.join(dir, 'Bookmarks')),
      history: !!dir && fs.existsSync(path.join(dir, 'History')),
      tabs: !!dir && !!chromiumSessionFile(dir),
      passwords: !!dir && fs.existsSync(path.join(dir, 'Login Data')),
    };
  });
  const ff = firefoxProfile();
  out.push({ id: 'firefox', name: 'Mozilla Firefox', bookmarks: !!ff, history: !!ff, tabs: !!ff && !!firefoxSessionFile(ff), passwords: !!ff && fs.existsSync(path.join(ff, 'logins.json')) && fs.existsSync(path.join(ff, 'key4.db')) });
  return out;
}

// The browser keeps its database open, so we read a copy.
function withCopy(file, fn) {
  const tmp = path.join(os.tmpdir(), `rota-import-${process.pid}-${Date.now()}.sqlite`);
  try {
    fs.copyFileSync(file, tmp);
    if (fs.existsSync(file + '-wal')) fs.copyFileSync(file + '-wal', tmp + '-wal');
  } catch {
    throw new Error('Dosya okunamadı. Diğer tarayıcıyı kapatıp tekrar dene.');
  }
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(tmp);
  try {
    return fn(db);
  } finally {
    db.close();
    for (const f of [tmp, tmp + '-wal', tmp + '-shm']) fs.rmSync(f, { force: true });
  }
}

const LIMIT = 5000;

function history(id) {
  if (id === 'firefox') {
    const dir = firefoxProfile();
    if (!dir) return [];
    return withCopy(path.join(dir, 'places.sqlite'), (db) => db.prepare(
      `SELECT url, title, last_visit_date AS t FROM moz_places
       WHERE last_visit_date IS NOT NULL AND hidden = 0 ORDER BY last_visit_date DESC LIMIT ${LIMIT}`,
    ).all().map((r) => ({ url: r.url, title: r.title, time: Math.round(Number(r.t) / 1000) })));
  }
  if (!CHROMIUM[id]) return [];
  const dir = chromiumDir(id);
  if (!dir) return [];
  // Chromium time: microseconds since 1601-01-01.
  // Those numbers are too big for JS numbers, so SQLite converts them to milliseconds first.
  return withCopy(path.join(dir, 'History'), (db) => db.prepare(
    `SELECT url, title, last_visit_time / 1000 AS t FROM urls WHERE hidden = 0 ORDER BY last_visit_time DESC LIMIT ${LIMIT}`,
  ).all().map((r) => ({ url: r.url, title: r.title, time: Number(r.t) - 11644473600000 })));
}

function firefoxBookmarks() {
  const dir = firefoxProfile();
  if (!dir) return [];
  const ROOTS = new Set(['', 'menu', 'toolbar', 'unfiled', 'mobile', 'Bookmarks Menu', 'Bookmarks Toolbar', 'Other Bookmarks']);
  return withCopy(path.join(dir, 'places.sqlite'), (db) => db.prepare(
    `SELECT p.url AS url, b.title AS title, f.title AS folder FROM moz_bookmarks b
     JOIN moz_places p ON p.id = b.fk LEFT JOIN moz_bookmarks f ON f.id = b.parent WHERE b.type = 1`,
  ).all().map((r) => ({ url: r.url, title: r.title, folder: ROOTS.has(r.folder || '') ? null : r.folder })));
}

// ---------------------------------------------------------------- Firefox open tabs
function firefoxSessionFile(dir) {
  const files = [path.join(dir, 'sessionstore-backups', 'recovery.jsonlz4'), path.join(dir, 'sessionstore.jsonlz4')]
    .filter((f) => fs.existsSync(f));
  files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return files[0] || null;
}

// LZ4 block format (Firefox "mozLz4" files).
function lz4Block(src, size) {
  const out = Buffer.alloc(size);
  let i = 0;
  let o = 0;
  while (i < src.length) {
    const token = src[i++];
    let lit = token >> 4;
    if (lit === 15) for (let b = 255; b === 255; lit += b) b = src[i++];
    src.copy(out, o, i, i + lit);
    i += lit;
    o += lit;
    if (i >= src.length) break;
    const offset = src[i] | (src[i + 1] << 8);
    i += 2;
    let len = token & 15;
    if (len === 15) for (let b = 255; b === 255; len += b) b = src[i++];
    len += 4;
    for (let m = o - offset; len > 0; len--) out[o++] = out[m++];
  }
  return out.subarray(0, o);
}

function firefoxTabs() {
  const dir = firefoxProfile();
  const file = dir && firefoxSessionFile(dir);
  if (!file) return [];
  const buf = fs.readFileSync(file);
  if (buf.subarray(0, 8).toString('latin1') !== 'mozLz40\0') return [];
  const json = JSON.parse(lz4Block(buf.subarray(12), buf.readUInt32LE(8)).toString('utf8'));
  const tabs = [];
  for (const w of json.windows || []) {
    for (const t of w.tabs || []) {
      const e = (t.entries || [])[(t.index || 1) - 1];
      if (e && /^https?:/.test(e.url)) tabs.push({ url: e.url, title: e.title || e.url });
    }
  }
  return tabs.slice(0, 200);
}

// ---------------------------------------------------------------- Chromium open tabs (SNSS session files)
// Sessions\Session_<time>: "SNSS", int32 version, then records [uint16 size][uint8 command][payload].
function chromiumSessionFile(dir) {
  const sdir = path.join(dir, 'Sessions');
  let files = [];
  try {
    files = fs.readdirSync(sdir).filter((n) => /^Session_\d+$/.test(n)).map((n) => path.join(sdir, n));
  } catch {
    files = [];
  }
  if (!files.length && fs.existsSync(path.join(dir, 'Current Session'))) files = [path.join(dir, 'Current Session')];
  files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return files[0] || null;
}

// Chromium "Pickle": uint32 payload size, then 4-byte aligned fields.
function pickle(buf) {
  let o = 4;
  const align = (n) => (n + 3) & ~3;
  return {
    int() {
      const v = buf.readInt32LE(o);
      o += 4;
      return v;
    },
    str() {
      const n = this.int();
      if (n < 0 || o + n > buf.length) throw new Error('bad pickle');
      const s = buf.toString('utf8', o, o + n);
      o += align(n);
      return s;
    },
    str16() {
      const n = this.int();
      if (n < 0 || o + n * 2 > buf.length) throw new Error('bad pickle');
      const s = buf.toString('utf16le', o, o + n * 2);
      o += align(n * 2);
      return s;
    },
  };
}

const SNSS = { SET_TAB_WINDOW: 0, SET_TAB_INDEX: 2, UPDATE_NAV: 6, SELECTED_NAV: 7, PINNED: 12, TAB_CLOSED: 16, WINDOW_CLOSED: 17 };

function parseSnss(buf) {
  if (buf.length < 8 || buf.toString('latin1', 0, 4) !== 'SNSS') return [];
  const tabs = new Map();
  const closedWindows = new Set();
  const tab = (id) => {
    if (!tabs.has(id)) tabs.set(id, { id, nav: new Map(), selected: -1, window: 0, index: 0, closed: false, pinned: false });
    return tabs.get(id);
  };
  let pos = 8;
  while (pos + 3 <= buf.length) {
    const size = buf.readUInt16LE(pos);
    pos += 2;
    if (!size || pos + size > buf.length) break;
    const cmd = buf[pos];
    const p = buf.subarray(pos + 1, pos + size);
    pos += size;
    try {
      if (cmd === SNSS.SET_TAB_WINDOW && p.length >= 8) tab(p.readInt32LE(4)).window = p.readInt32LE(0);
      else if (cmd === SNSS.SET_TAB_INDEX && p.length >= 8) tab(p.readInt32LE(0)).index = p.readInt32LE(4);
      else if (cmd === SNSS.SELECTED_NAV && p.length >= 8) tab(p.readInt32LE(0)).selected = p.readInt32LE(4);
      else if (cmd === SNSS.PINNED && p.length >= 5) tab(p.readInt32LE(0)).pinned = !!p[4];
      else if (cmd === SNSS.TAB_CLOSED && p.length >= 4) tab(p.readInt32LE(0)).closed = true;
      else if (cmd === SNSS.WINDOW_CLOSED && p.length >= 4) closedWindows.add(p.readInt32LE(0));
      else if (cmd === SNSS.UPDATE_NAV) {
        const r = pickle(p);
        const id = r.int();
        const index = r.int();
        const url = r.str();
        const title = r.str16();
        tab(id).nav.set(index, { url, title });
      }
    } catch {
      // one broken record: keep going
    }
  }
  const out = [];
  for (const t of tabs.values()) {
    if (t.closed || closedWindows.has(t.window) || !t.nav.size) continue;
    const e = t.nav.get(t.selected) || t.nav.get(Math.max(...t.nav.keys()));
    if (e && /^https?:/.test(e.url)) out.push({ url: e.url, title: e.title || e.url, window: t.window, index: t.index, pinned: t.pinned });
  }
  out.sort((a, b) => a.window - b.window || a.index - b.index);
  return out.map(({ url, title, pinned }) => ({ url, title, pinned }));
}

function chromiumTabs(id) {
  const dir = CHROMIUM[id] && chromiumDir(id);
  const file = dir && chromiumSessionFile(dir);
  if (!file) return [];
  return parseSnss(fs.readFileSync(file)).slice(0, 200);
}

function openTabs(id) {
  return id === 'firefox' ? firefoxTabs() : chromiumTabs(id);
}

// ---------------------------------------------------------------- Chromium passwords (Login Data)
// The AES key in "Local State" is protected with Windows DPAPI for the signed-in user; Windows
// PowerShell unlocks it. "v10"/"v11" values are AES-256-GCM with that key. Chrome 127+ stores new
// passwords as "v20" (app-bound: only Chrome itself can open them) — those need the CSV export.
function dpapiUnprotect(b64) {
  const { execFileSync } = require('child_process');
  const script = "$i=[Console]::In.ReadToEnd().Trim(); Add-Type -AssemblyName System.Security; [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($i),$null,'CurrentUser'))";
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { input: b64, windowsHide: true, timeout: 20000 });
  return Buffer.from(out.toString().trim(), 'base64');
}

function localStateFor(dir) {
  for (const f of [path.join(dir, '..', 'Local State'), path.join(dir, 'Local State')]) if (fs.existsSync(f)) return f;
  return null;
}

function chromiumKey(dir) {
  const ls = localStateFor(dir);
  if (!ls) throw new Error('Tarayıcının anahtar dosyası bulunamadı');
  const enc = JSON.parse(fs.readFileSync(ls, 'utf8')).os_crypt?.encrypted_key;
  if (!enc) throw new Error('Tarayıcının anahtar dosyası bulunamadı');
  const raw = Buffer.from(enc, 'base64');
  if (raw.toString('latin1', 0, 5) !== 'DPAPI') throw new Error('Bilinmeyen anahtar biçimi');
  return dpapiUnprotect(raw.subarray(5).toString('base64'));
}

function decryptChromium(value, key) {
  const v = Buffer.from(value);
  const tag = v.toString('latin1', 0, 3);
  if (tag !== 'v10' && tag !== 'v11') return null;
  const d = require('crypto').createDecipheriv('aes-256-gcm', key, v.subarray(3, 15));
  d.setAuthTag(v.subarray(v.length - 16));
  return Buffer.concat([d.update(v.subarray(15, v.length - 16)), d.final()]).toString('utf8');
}

// Calls save(origin, username, password) for each login; returns { imported, locked }.
function chromiumPasswords(id, save, dirOverride) {
  const dir = dirOverride || (CHROMIUM[id] && chromiumDir(id));
  if (!dir || !fs.existsSync(path.join(dir, 'Login Data'))) return { imported: 0, locked: 0 };
  const rows = withCopy(path.join(dir, 'Login Data'), (db) => db.prepare(
    'SELECT origin_url AS url, username_value AS user, password_value AS pw FROM logins WHERE blacklisted_by_user = 0',
  ).all());
  if (!rows.length) return { imported: 0, locked: 0 };
  let key = null;
  let imported = 0;
  let locked = 0;
  for (const r of rows) {
    const v = Buffer.from(r.pw || []);
    if (!v.length) continue;
    const tag = v.toString('latin1', 0, 3);
    if (tag === 'v20') {
      locked++;
      continue;
    }
    let origin;
    try {
      origin = new URL(r.url).origin;
    } catch {
      continue;
    }
    if (!/^https?:/.test(origin)) continue;
    try {
      key ||= chromiumKey(dir);
      const pw = decryptChromium(v, key);
      if (pw == null) {
        locked++;
        continue;
      }
      save(origin, r.user || '', pw);
      imported++;
    } catch (err) {
      if (!key) throw err;
      locked++;
    }
  }
  return { imported, locked };
}

// ---------------------------------------------------------------- Firefox passwords (key4.db + logins.json)
// NSS: the key in key4.db is wrapped with PBES2 (PBKDF2-SHA256 + AES-256-CBC) or, in old
// profiles, PBE-SHA1-3DES, using an empty primary password. Logins are 3DES or AES-256-CBC.
function der(buf) {
  let o = 0;
  const node = () => {
    const tag = buf[o++];
    let len = buf[o++];
    if (len & 0x80) {
      const n = len & 0x7f;
      len = 0;
      for (let i = 0; i < n; i++) len = len * 256 + buf[o++];
    }
    const start = o;
    o += len;
    const value = buf.subarray(start, start + len);
    const out = { tag, value, children: [] };
    if (tag === 0x30) {
      const sub = der(value);
      out.children = sub;
    }
    return out;
  };
  const list = [];
  while (o < buf.length) list.push(node());
  return list;
}
const oid = (n) => {
  const v = n.value;
  const parts = [Math.floor(v[0] / 40), v[0] % 40];
  let x = 0;
  for (let i = 1; i < v.length; i++) {
    x = x * 128 + (v[i] & 0x7f);
    if (!(v[i] & 0x80)) {
      parts.push(x);
      x = 0;
    }
  }
  return parts.join('.');
};
const int = (n) => n.value.reduce((a, b) => a * 256 + b, 0);

function unpad(b) {
  const n = b[b.length - 1];
  return n > 0 && n <= 16 ? b.subarray(0, b.length - n) : b;
}

// Decrypts a PBE blob from key4.db with the (empty) primary password.
function decryptPbe(blob, globalSalt) {
  const crypto = require('crypto');
  const [top] = der(blob);
  const [algo, cipher] = top.children;
  const algoId = oid(algo.children[0]);
  const ct = cipher.value;
  if (algoId === '1.2.840.113549.1.5.13') {
    const [kdf, enc] = algo.children[1].children;
    const params = kdf.children[1].children;
    const salt = params[0].value;
    const iter = int(params[1]);
    const keyLen = int(params[2]);
    const k = crypto.createHash('sha1').update(globalSalt).digest();
    const key = crypto.pbkdf2Sync(k, salt, iter, keyLen, 'sha256');
    const iv = Buffer.concat([Buffer.from([0x04, 0x0e]), enc.children[1].value]);
    const d = crypto.createDecipheriv('aes-256-cbc', key, iv);
    d.setAutoPadding(false);
    return unpad(Buffer.concat([d.update(ct), d.final()]));
  }
  if (algoId === '1.2.840.113549.1.12.5.1.3') {
    const salt = algo.children[1].children[0].value;
    const hp = crypto.createHash('sha1').update(globalSalt).digest();
    const pes = Buffer.concat([salt, Buffer.alloc(Math.max(0, 20 - salt.length))]);
    const chp = crypto.createHash('sha1').update(Buffer.concat([hp, salt])).digest();
    const hmac = (data) => crypto.createHmac('sha1', chp).update(data).digest();
    const k1 = hmac(Buffer.concat([pes, salt]));
    const tk = hmac(pes);
    const k2 = hmac(Buffer.concat([tk, salt]));
    const k = Buffer.concat([k1, k2]);
    const d = crypto.createDecipheriv('des-ede3-cbc', k.subarray(0, 24), k.subarray(k.length - 8));
    d.setAutoPadding(false);
    return unpad(Buffer.concat([d.update(ct), d.final()]));
  }
  throw new Error('Firefox şifre biçimi tanınmadı');
}

function firefoxKey(dir) {
  return withCopy(path.join(dir, 'key4.db'), (db) => {
    const meta = db.prepare("SELECT item1, item2 FROM metaData WHERE id = 'password'").get();
    if (!meta) throw new Error('Firefox anahtar dosyası okunamadı');
    const globalSalt = Buffer.from(meta.item1);
    const check = decryptPbe(Buffer.from(meta.item2), globalSalt).toString('latin1');
    if (!check.startsWith('password-check')) throw new Error('Firefox’ta ana parola açık. Firefox → Ayarlar → Gizlilik’ten kapatıp tekrar dene ya da şifreleri CSV olarak aktar.');
    const rows = db.prepare('SELECT a11, a102 FROM nssPrivate').all();
    const CKA_ID = Buffer.from('f8000000000000000000000000000001', 'hex');
    const row = rows.find((r) => Buffer.from(r.a102 || []).equals(CKA_ID)) || rows[0];
    if (!row) throw new Error('Firefox anahtarı bulunamadı');
    return decryptPbe(Buffer.from(row.a11), globalSalt);
  });
}

function decryptLogin(b64, key) {
  const crypto = require('crypto');
  const [top] = der(Buffer.from(b64, 'base64'));
  const [, algo, ct] = top.children;
  const algoId = oid(algo.children[0]);
  const iv = algo.children[1].value;
  const d = algoId === '2.16.840.1.101.3.4.1.42'
    ? crypto.createDecipheriv('aes-256-cbc', key.subarray(0, 32), iv)
    : crypto.createDecipheriv('des-ede3-cbc', key.subarray(0, 24), iv);
  d.setAutoPadding(false);
  return unpad(Buffer.concat([d.update(ct.value), d.final()])).toString('utf8');
}

function firefoxPasswords(save, dirOverride) {
  const dir = dirOverride || firefoxProfile();
  if (!dir || !fs.existsSync(path.join(dir, 'logins.json')) || !fs.existsSync(path.join(dir, 'key4.db'))) return { imported: 0, locked: 0 };
  const logins = JSON.parse(fs.readFileSync(path.join(dir, 'logins.json'), 'utf8')).logins || [];
  if (!logins.length) return { imported: 0, locked: 0 };
  const key = firefoxKey(dir);
  let imported = 0;
  let locked = 0;
  for (const l of logins) {
    let origin;
    try {
      origin = new URL(l.hostname).origin;
    } catch {
      continue;
    }
    if (!/^https?:/.test(origin)) continue;
    try {
      save(origin, decryptLogin(l.encryptedUsername, key), decryptLogin(l.encryptedPassword, key));
      imported++;
    } catch {
      locked++;
    }
  }
  return { imported, locked };
}

function browserPasswords(id, save) {
  return id === 'firefox' ? firefoxPasswords(save) : chromiumPasswords(id, save);
}

// ---------------------------------------------------------------- passwords (CSV)
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((x) => x));
}

// Works with the CSV exported by Chrome, Edge, Brave, Opera and Firefox.
function passwordsCsv(file, save) {
  const rows = parseCsv(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  const head = (rows.shift() || []).map((h) => h.trim().toLowerCase());
  const iUrl = head.indexOf('url');
  const iUser = head.indexOf('username');
  const iPass = head.indexOf('password');
  if (iUrl < 0 || iPass < 0) throw new Error('Bu dosya bir şifre dışa aktarma dosyası gibi görünmüyor.');
  let n = 0;
  for (const r of rows) {
    const pass = r[iPass];
    let origin;
    try {
      origin = new URL(r[iUrl]).origin;
    } catch {
      continue;
    }
    if (!pass || !/^https?:/.test(origin)) continue;
    save(origin, iUser >= 0 ? r[iUser] || '' : '', pass);
    n++;
  }
  return n;
}

module.exports = { sources, history, firefoxBookmarks, firefoxTabs, chromiumTabs, openTabs, parseSnss, browserPasswords, chromiumPasswords, firefoxPasswords, decryptChromium, passwordsCsv, parseCsv, lz4Block };
