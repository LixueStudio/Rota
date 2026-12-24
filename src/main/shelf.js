// Shelf (pinboard): a side panel you drop pictures, links and text onto while browsing.
// Items live in <userData>/shelf.json, pictures in <userData>/shelf/. Export as PDF or ZIP.
// Loaded only when the shelf panel or a "Rafa ekle" menu item is used.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { app, nativeImage, BrowserWindow } = require('electron');

const dir = () => path.join(app.getPath('userData'), 'shelf');
const file = () => path.join(app.getPath('userData'), 'shelf.json');
let items = null;
const listeners = new Set();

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

function persist() {
  fs.writeFileSync(file(), JSON.stringify(items, null, 1));
  for (const fn of listeners) fn();
}

const newId = () => Date.now().toString(36) + crypto.randomBytes(3).toString('hex');

function imagePath(it) {
  return it.file ? path.join(dir(), path.basename(it.file)) : null;
}

// Stores a picture (from a buffer) as PNG/JPEG; returns the file name.
function storeImage(img) {
  fs.mkdirSync(dir(), { recursive: true });
  const { width } = img.getSize();
  if (width > 2000) img = img.resize({ width: 2000, quality: 'better' });
  const name = newId() + '.png';
  fs.writeFileSync(path.join(dir(), name), img.toPNG());
  return name;
}

async function fetchImage(wc, src) {
  if (src.startsWith('data:image/')) return nativeImage.createFromDataURL(src);
  if (!/^https?:/i.test(src)) return null;
  const ses = wc ? wc.session : require('electron').session.defaultSession;
  let img = null;
  try {
    const res = await ses.fetch(src, { signal: AbortSignal.timeout(20000) });
    if (res.ok) img = nativeImage.createFromBuffer(Buffer.from(await res.arrayBuffer()));
  } catch {
    img = null;
  }
  // SVG / WebP / AVIF: the main process can't decode them; Chromium draws them in the page.
  if ((!img || img.isEmpty()) && wc && !wc.isDestroyed()) {
    const url = await wc.executeJavaScript(`(async () => { const i = new Image(); i.crossOrigin = 'anonymous'; i.src = ${JSON.stringify(src)}; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth || 800; c.height = i.naturalHeight || 600; c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); return c.toDataURL('image/png'); })()`, true).catch(() => null);
    if (url) img = nativeImage.createFromDataURL(url);
  }
  return img;
}

// item: { kind: 'image' | 'link' | 'text', url?, title?, text?, src?, dataUrl?, page? }
// wc: the tab the item came from (its cookies are used to fetch pictures).
async function add(item, wc) {
  load();
  const it = { id: newId(), kind: item.kind, at: Date.now(), page: String(item.page || '').slice(0, 2000) };
  if (item.kind === 'image') {
    let img = null;
    try {
      img = item.dataUrl ? nativeImage.createFromDataURL(item.dataUrl) : await fetchImage(wc, String(item.src || ''));
    } catch {
      img = null;
    }
    if (!img || img.isEmpty()) throw new Error('Resim alınamadı');
    it.file = storeImage(img);
    it.url = /^https?:/.test(item.src || '') ? item.src : '';
    it.title = String(item.title || '').slice(0, 300);
  } else if (item.kind === 'link') {
    if (!/^https?:/.test(item.url || '')) throw new Error('Geçersiz bağlantı');
    it.url = String(item.url).slice(0, 4000);
    it.title = String(item.title || item.url).slice(0, 300);
  } else {
    it.kind = 'text';
    it.text = String(item.text || '').slice(0, 20000);
    if (!it.text.trim()) throw new Error('Boş metin');
  }
  items.unshift(it);
  for (const old of items.splice(500)) {
    const p = imagePath(old);
    if (p) fs.rmSync(p, { force: true });
  }
  persist();
  return it;
}

function remove(id, quiet) {
  load();
  const i = items.findIndex((x) => x.id === id);
  if (i < 0) return false;
  const [it] = items.splice(i, 1);
  const p = imagePath(it);
  if (p) fs.rmSync(p, { force: true });
  if (!quiet) persist();
  return true;
}

function clearAll() {
  load();
  for (const it of items.slice()) remove(it.id, true);
  items = [];
  persist();
}

function move(id, to) {
  load();
  const i = items.findIndex((x) => x.id === id);
  if (i < 0) return;
  const [it] = items.splice(i, 1);
  items.splice(Math.max(0, Math.min(items.length, to)), 0, it);
  persist();
}

// For the panel: pictures as small thumbnails (data URLs).
function list() {
  return load().map((it) => {
    const out = { ...it };
    if (it.kind === 'image') {
      const p = imagePath(it);
      try {
        const img = nativeImage.createFromPath(p);
        out.thumb = img.isEmpty() ? '' : img.resize({ width: Math.min(360, img.getSize().width), quality: 'good' }).toDataURL();
      } catch {
        out.thumb = '';
      }
    }
    return out;
  });
}

// ---------------------------------------------------------------- export
const esc = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function html(forPdf) {
  const body = load().map((it) => {
    if (it.kind === 'image') {
      const p = imagePath(it);
      let src = '';
      try {
        src = forPdf ? nativeImage.createFromPath(p).toDataURL() : `images/${path.basename(p)}`;
      } catch {
        src = '';
      }
      return `<figure><img src="${src}" alt="">${it.title || it.url ? `<figcaption>${esc(it.title)} ${it.url ? `<a href="${esc(it.url)}">${esc(it.url)}</a>` : ''}</figcaption>` : ''}</figure>`;
    }
    if (it.kind === 'link') return `<p class="link">🔗 <a href="${esc(it.url)}">${esc(it.title)}</a><br><small>${esc(it.url)}</small></p>`;
    return `<blockquote>${esc(it.text).replace(/\n/g, '<br>')}${it.page ? `<br><small>${esc(it.page)}</small>` : ''}</blockquote>`;
  }).join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Rota — Raf</title><style>
body{font:14px/1.5 "Segoe UI",system-ui,sans-serif;color:#1f2330;margin:32px}h1{font-size:20px}
figure{margin:0 0 18px;break-inside:avoid}img{max-width:100%;border-radius:8px}figcaption{color:#555;font-size:12px;margin-top:4px}
.link{break-inside:avoid;padding:10px 12px;border:1px solid #ddd;border-radius:8px}small{color:#777;word-break:break-all}
blockquote{margin:0 0 14px;padding:10px 14px;border-left:4px solid #8b5cf6;background:#f6f4fb;border-radius:4px;break-inside:avoid}
</style></head><body><h1>Raf — ${new Date().toLocaleDateString()}</h1>${body}</body></html>`;
}

async function exportPdf(target) {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html(true)));
    const pdf = await win.webContents.printToPDF({ printBackground: true, pageSize: 'A4', margins: { marginType: 'default' } });
    fs.writeFileSync(target, pdf);
  } finally {
    win.destroy();
  }
  return target;
}

// Minimal ZIP writer (deflate), no library.
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  if (zlib.crc32) return zlib.crc32(buf) >>> 0;
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(entries) {
  const locals = [];
  const central = [];
  let offset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const [name, data] of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
    const comp = zlib.deflateRawSync(raw);
    const useComp = comp.length < raw.length;
    const body = useComp ? comp : raw;
    const crc = crc32(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6); // UTF-8 names
    lh.writeUInt16LE(useComp ? 8 : 0, 8);
    lh.writeUInt16LE(dosTime, 10);
    lh.writeUInt16LE(dosDate, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    locals.push(lh, nameBuf, body);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(useComp ? 8 : 0, 10);
    ch.writeUInt16LE(dosTime, 12);
    ch.writeUInt16LE(dosDate, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    central.push(ch, nameBuf);
    offset += 30 + nameBuf.length + body.length;
  }
  const cdSize = central.reduce((a, b) => a + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cdSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...central, end]);
}

function exportZip(target) {
  const entries = [['raf.html', html(false)]];
  const links = [];
  const notes = [];
  for (const it of load()) {
    if (it.kind === 'image') {
      const p = imagePath(it);
      if (p && fs.existsSync(p)) entries.push([`images/${path.basename(p)}`, fs.readFileSync(p)]);
    } else if (it.kind === 'link') links.push(`${it.title}\n${it.url}\n`);
    else notes.push(`${it.text}${it.page ? `\n— ${it.page}` : ''}\n`);
  }
  if (links.length) entries.push(['baglantilar.txt', links.join('\n')]);
  if (notes.length) entries.push(['notlar.txt', notes.join('\n-----\n\n')]);
  fs.writeFileSync(target, zip(entries));
  return target;
}

module.exports = { add, remove, clearAll, move, list, exportPdf, exportZip, zip, onChange: (fn) => listeners.add(fn), count: () => load().length };
