// Download tracking shared by every window.
const fs = require('fs');
const path = require('path');
const { app, shell } = require('electron');
const { EventEmitter } = require('events');
const data = require('./data');

const events = new EventEmitter();
const items = new Map(); // id -> { info, item }
let nextId = 1;

function uniquePath(dir, name) {
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  let candidate = path.join(dir, name);
  let n = 1;
  while (fs.existsSync(candidate)) candidate = path.join(dir, `${base} (${n++})${ext}`);
  return candidate;
}

// ---------------------------------------------------------------- folder organizer
const CATEGORIES = [
  ['Belgeler', /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|txt|rtf|csv|epub|md)$/i],
  ['Videolar', /\.(mp4|mkv|avi|mov|webm|wmv|m4v|flv)$/i],
  ['Müzik', /\.(mp3|wav|flac|m4a|ogg|aac|opus|wma)$/i],
  ['Resimler', /\.(jpe?g|png|gif|webp|svg|bmp|heic|avif|ico)$/i],
  ['Arşivler', /\.(zip|rar|7z|tar|gz|bz2|xz|iso)$/i],
  ['Programlar', /\.(exe|msi|apk|appx|msix|dmg|deb|rpm)$/i],
];

function folderFor(name) {
  const dir = app.getPath('downloads');
  if (!data.getSettings().organizeDownloads) return dir;
  const cat = CATEGORIES.find(([, re]) => re.test(name));
  if (!cat) return dir;
  const sub = path.join(dir, cat[0]);
  fs.mkdirSync(sub, { recursive: true });
  return sub;
}

// ---------------------------------------------------------------- multi-part engine
// Big files from servers that accept byte ranges are fetched in 8 parallel parts
// (straight into place in one file), so they come faster and can pause/resume.
const MIN_SIZE = 16 * 1024 * 1024;
const PARTS = 8;

async function supportsRanges(ses, url) {
  try {
    const ctl = new AbortController();
    const res = await ses.fetch(url, { headers: { Range: 'bytes=0-0' }, signal: ctl.signal });
    ctl.abort();
    const range = res.headers.get('content-range') || '';
    return res.status === 206 && /\/\d+$/.test(range) ? Number(range.split('/')[1]) : 0;
  } catch {
    return 0;
  }
}

function segmented(ses, info) {
  const total = info.total;
  const size = Math.ceil(total / PARTS);
  const segs = Array.from({ length: PARTS }, (_, i) => ({ start: i * size, end: Math.min(total, (i + 1) * size) - 1, pos: i * size, ctl: null, tries: 0 })).filter((s) => s.start < total);
  const tmp = info.path + '.rota-part';
  let fd = null;
  let finished = false;
  const progress = () => {
    info.received = segs.reduce((n, s) => n + (s.pos - s.start), 0);
    events.emit('changed');
  };
  let tick = null;
  const runSeg = async (s) => {
    while (s.pos <= s.end && !info.paused && !finished) {
      s.ctl = new AbortController();
      try {
        const res = await ses.fetch(info.url, { headers: { Range: `bytes=${s.pos}-${s.end}` }, signal: s.ctl.signal });
        if (res.status !== 206) throw new Error('no-range');
        const reader = res.body.getReader();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          await new Promise((ok, bad) => fs.write(fd, value, 0, value.length, s.pos, (err) => (err ? bad(err) : ok())));
          s.pos += value.length;
        }
        if (s.pos <= s.end) throw new Error('short');
      } catch (err) {
        if (info.paused || finished) return;
        if (++s.tries > 4) throw err;
        await new Promise((r) => setTimeout(r, 800 * s.tries));
      }
    }
  };
  const start = async () => {
    info.paused = false;
    info.state = 'progressing';
    if (fd === null) {
      fd = fs.openSync(tmp, fs.existsSync(tmp) ? 'r+' : 'w+');
      fs.ftruncateSync(fd, total);
    }
    clearInterval(tick);
    tick = setInterval(progress, 400);
    events.emit('changed');
    try {
      await Promise.all(segs.map(runSeg));
      if (info.paused) return;
      clearInterval(tick);
      fs.closeSync(fd);
      fd = null;
      finished = true;
      fs.renameSync(tmp, info.path);
      info.received = total;
      info.state = 'completed';
      events.emit('changed');
      events.emit('done', info, null);
      hashFile(info);
    } catch {
      clearInterval(tick);
      if (info.paused || finished) return;
      info.state = 'interrupted';
      progress();
    }
  };
  return {
    start,
    pause() {
      info.paused = true;
      clearInterval(tick);
      for (const s of segs) if (s.ctl) s.ctl.abort();
      progress();
    },
    resume: () => start(),
    cancel() {
      finished = true;
      clearInterval(tick);
      for (const s of segs) if (s.ctl) s.ctl.abort();
      setTimeout(() => {
        try {
          if (fd !== null) fs.closeSync(fd);
        } catch {
          // closed
        }
        fs.rmSync(tmp, { force: true });
      }, 300);
      info.state = 'cancelled';
      events.emit('changed');
    },
    canResume: () => true,
  };
}

function attach(ses, getWindowFor) {
  ses.on('will-download', (event, item, wc) => {
    // the hidden page-watch window never downloads anything
    if (wc && wc.isRotaWatcher) {
      event.preventDefault();
      return;
    }
    const id = nextId++;
    const name = item.getFilename() || 'indirilen-dosya';
    const dir = folderFor(name);
    if (data.getSettings().downloadAsk) {
      const win = getWindowFor(wc);
      item.setSaveDialogOptions({ defaultPath: path.join(dir, name) });
      if (!win) item.setSavePath(uniquePath(dir, name));
    } else {
      item.setSavePath(uniquePath(dir, name));
    }
    const info = {
      id, name, url: item.getURL(), path: item.getSavePath(), total: item.getTotalBytes(),
      received: 0, state: 'progressing', paused: false, start: Date.now(),
    };
    items.set(id, { info, item });
    events.emit('changed');

    // Big file: check whether the server can send it in parts.
    const s = data.getSettings();
    const url = item.getURL();
    if (s.fastDownload !== false && !s.downloadAsk && /^https?:/.test(url) && item.getTotalBytes() >= MIN_SIZE) {
      item.pause();
      supportsRanges(ses, url).then((total) => {
        if (total >= MIN_SIZE && item.getState() === 'progressing') {
          info.fast = true;
          info.total = total;
          info.path = item.getSavePath();
          item.removeAllListeners('updated');
          item.removeAllListeners('done');
          item.cancel();
          const eng = segmented(ses, info);
          items.set(id, { info, item: eng });
          eng.start();
        } else if (item.getState() === 'progressing') item.resume();
      });
    }

    item.on('updated', (e, state) => {
      info.path = item.getSavePath() || info.path;
      info.name = path.basename(info.path) || info.name;
      info.received = item.getReceivedBytes();
      info.total = item.getTotalBytes();
      info.state = state === 'interrupted' ? 'interrupted' : 'progressing';
      info.paused = item.isPaused();
      events.emit('changed');
    });
    item.once('done', (e, state) => {
      info.path = item.getSavePath() || info.path;
      info.name = path.basename(info.path) || info.name;
      info.received = item.getReceivedBytes();
      info.state = state; // completed | cancelled | interrupted
      events.emit('changed');
      if (state === 'completed') {
        events.emit('done', info, wc);
        hashFile(info);
      }
    });
  });
}

// SHA-256 of finished downloads, to compare with the checksum a site publishes.
function hashFile(info) {
  const h = require('crypto').createHash('sha256');
  require('fs').createReadStream(info.path)
    .on('data', (d) => h.update(d))
    .on('end', () => {
      info.sha256 = h.digest('hex');
      events.emit('changed');
    })
    .on('error', () => {});
}

function list() {
  return [...items.values()].map((x) => ({ ...x.info })).reverse();
}

function summary() {
  const active = list().filter((d) => d.state === 'progressing');
  const total = active.reduce((s, d) => s + (d.total || 0), 0);
  const got = active.reduce((s, d) => s + (d.received || 0), 0);
  return { active: active.length, progress: total ? got / total : -1, any: items.size > 0 };
}

function act(id, action) {
  const entry = items.get(Number(id));
  if (!entry) return;
  const { info, item } = entry;
  if (action === 'open' && info.state === 'completed') shell.openPath(info.path);
  else if (action === 'show') shell.showItemInFolder(info.path);
  else if (action === 'cancel' && info.state === 'progressing') item.cancel();
  else if (info.fast && action === 'resume' && info.state !== 'completed' && info.state !== 'cancelled') item.resume();
  else if (action === 'pause' && info.state === 'progressing') item.pause();
  else if (action === 'resume' && item.canResume()) item.resume();
  else if (action === 'remove' && info.state !== 'progressing') items.delete(info.id);
  events.emit('changed');
}

function clearFinished() {
  for (const [id, x] of items) if (x.info.state !== 'progressing') items.delete(id);
  events.emit('changed');
}

module.exports = { events, attach, list, summary, act, clearFinished, CATEGORIES };
