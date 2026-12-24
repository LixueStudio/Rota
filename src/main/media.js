// Media helpers: WebP → PNG/JPG after download, "all media on this page", SponsorBlock,
// picture-in-picture seek buttons, and an internet speed / ping test.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const data = require('./data');

// ---------------------------------------------------------------- WebP → PNG / JPG
// Decoding happens in a Rota page (Chromium knows WebP; the main process doesn't).
async function convertWebp(file, decoderWc) {
  const fmt = data.getSettings().webpConvert;
  if (!fmt || fmt === 'off' || !/\.webp$/i.test(file) || !decoderWc || decoderWc.isDestroyed()) return null;
  const b64 = fs.readFileSync(file).toString('base64');
  const type = fmt === 'jpg' ? 'image/jpeg' : 'image/png';
  const out = await decoderWc.executeJavaScript(`(async () => {
    const bin = atob(${JSON.stringify(b64)});
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }));
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = c.getContext('2d');
    ${type === 'image/jpeg' ? "ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, bmp.width, bmp.height);" : ''}
    ctx.drawImage(bmp, 0, 0);
    const blob = await c.convertToBlob({ type: '${type}', quality: 0.92 });
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  })()`);
  const target = file.replace(/\.webp$/i, fmt === 'jpg' ? '.jpg' : '.png');
  fs.writeFileSync(target, Buffer.from(out, 'base64'));
  fs.rmSync(file, { force: true });
  return target;
}

// ---------------------------------------------------------------- all media of a page
function collectMedia() {
  const seen = new Set();
  const out = [];
  const add = (url, kind, w, h) => {
    if (!url || url.startsWith('data:') || url.startsWith('blob:') || seen.has(url)) return;
    try {
      url = new URL(url, location.href).href;
    } catch {
      return;
    }
    seen.add(url);
    out.push({ url, kind, w: w || 0, h: h || 0 });
  };
  for (const img of document.images) {
    if (img.naturalWidth >= 80 && img.naturalHeight >= 80) add(img.currentSrc || img.src, 'image', img.naturalWidth, img.naturalHeight);
  }
  for (const el of document.querySelectorAll('video, audio')) {
    add(el.currentSrc || el.src, el.tagName.toLowerCase());
    for (const s of el.querySelectorAll('source')) add(s.src, el.tagName.toLowerCase());
    if (el.poster) add(el.poster, 'image');
  }
  for (const m of document.querySelectorAll('meta[property="og:image"], meta[property="og:video"], meta[name="twitter:image"]')) add(m.content, m.getAttribute('property') === 'og:video' ? 'video' : 'image');
  for (const a of document.querySelectorAll('a[href]')) {
    if (/\.(jpe?g|png|gif|webp|avif|mp4|webm|mov|mp3|m4a|ogg|wav|flac)(\?|$)/i.test(a.href)) add(a.href, /\.(mp4|webm|mov)/i.test(a.href) ? 'video' : /\.(mp3|m4a|ogg|wav|flac)/i.test(a.href) ? 'audio' : 'image');
  }
  return { title: document.title, url: location.href, items: out.slice(0, 500) };
}

// ---------------------------------------------------------------- SponsorBlock
// Only the first 4 characters of the video id's SHA-256 leave the PC (k-anonymity API).
async function sponsorSegments(videoId) {
  const prefix = crypto.createHash('sha256').update(videoId).digest('hex').slice(0, 4);
  const cats = encodeURIComponent(JSON.stringify(['sponsor', 'selfpromo', 'intro', 'outro', 'interaction']));
  try {
    const res = await fetch(`https://sponsor.ajay.app/api/skipSegments/${prefix}?categories=${cats}`, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return [];
    const list = await res.json();
    const hit = list.find((v) => v.videoID === videoId);
    return hit ? hit.segments.map((s) => ({ from: s.segment[0], to: s.segment[1], cat: s.category })) : [];
  } catch {
    return [];
  }
}

// Runs in the YouTube page: jump over the segments while playing.
function installSkipper(segments, videoId, names) {
  const NAMES = names || { sponsor: 'Sponsor', selfpromo: 'Tanıtım', intro: 'Giriş', outro: 'Bitiş', interaction: 'Abone ol hatırlatması', skipped: '{0} atlandı' };
  window.__rotaSkip = { id: videoId, segments };
  if (window.__rotaSkipTimer) return segments.length;
  window.__rotaSkipTimer = setInterval(() => {
    const st = window.__rotaSkip;
    const v = document.querySelector('video');
    if (!st || !v || v.paused) return;
    const id = new URLSearchParams(location.search).get('v');
    if (id !== st.id) return;
    const seg = st.segments.find((s) => v.currentTime >= s.from && v.currentTime < s.to - 0.3);
    if (!seg) return;
    v.currentTime = seg.to;
    const note = document.createElement('div');
    note.textContent = '⏭ ' + (NAMES.skipped || '{0} atlandı').replace('{0}', NAMES[seg.cat] || seg.cat);
    note.style.cssText = 'position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:2147483647;background:rgba(20,18,30,.9);color:#fff;font:600 14px system-ui;padding:8px 14px;border-radius:99px;pointer-events:none';
    document.documentElement.appendChild(note);
    setTimeout(() => note.remove(), 1800);
  }, 400);
  return segments.length;
}

// ---------------------------------------------------------------- PiP controls
// Seek ±10 s and previous/next buttons in the picture-in-picture window (Media Session).
function pipControls() {
  const ms = navigator.mediaSession;
  if (!ms) return false;
  const vid = () => document.pictureInPictureElement || document.querySelector('video');
  const set = (a, fn) => {
    try {
      ms.setActionHandler(a, fn);
    } catch {
      // not supported
    }
  };
  set('seekbackward', () => { const v = vid(); if (v) v.currentTime = Math.max(0, v.currentTime - 10); });
  set('seekforward', () => { const v = vid(); if (v) v.currentTime = Math.min(v.duration || 1e9, v.currentTime + 10); });
  set('previoustrack', () => { const v = vid(); if (v) v.currentTime = Math.max(0, v.currentTime - 30); });
  set('nexttrack', () => { const v = vid(); if (v) v.currentTime = Math.min(v.duration || 1e9, v.currentTime + 30); });
  return true;
}

// ---------------------------------------------------------------- speed test (Cloudflare's public test server)
const state = { running: false, phase: '', ping: null, jitter: null, down: null, up: null, error: null };

async function speedTest() {
  if (state.running) return state;
  Object.assign(state, { running: true, phase: 'ping', ping: null, jitter: null, down: null, up: null, error: null });
  const base = 'https://speed.cloudflare.com';
  try {
    const pings = [];
    for (let i = 0; i < 8; i++) {
      const t = performance.now();
      await (await fetch(`${base}/__down?bytes=0&r=${Math.random()}`, { cache: 'no-store', signal: AbortSignal.timeout(5000) })).arrayBuffer();
      pings.push(performance.now() - t);
    }
    pings.sort((a, b) => a - b);
    const best = pings.slice(0, 5);
    state.ping = Math.round(best.reduce((a, b) => a + b, 0) / best.length);
    state.jitter = Math.round(best[best.length - 1] - best[0]);
    state.phase = 'down';
    let bytes = 0;
    const t0 = performance.now();
    const until = t0 + 8000;
    await Promise.all([0, 1, 2, 3].map(async () => {
      while (performance.now() < until) {
        const res = await fetch(`${base}/__down?bytes=25000000&r=${Math.random()}`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
        const reader = res.body.getReader();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          bytes += value.length;
          state.down = Math.round(((bytes * 8) / ((performance.now() - t0) / 1000) / 1e6) * 10) / 10;
          if (performance.now() > until) {
            reader.cancel();
            break;
          }
        }
      }
    }));
    state.phase = 'up';
    const chunk = Buffer.alloc(4 * 1024 * 1024, 7);
    let sent = 0;
    const u0 = performance.now();
    while (performance.now() - u0 < 6000) {
      await fetch(`${base}/__up?r=${Math.random()}`, { method: 'POST', body: chunk, signal: AbortSignal.timeout(15000) });
      sent += chunk.length;
      state.up = Math.round(((sent * 8) / ((performance.now() - u0) / 1000) / 1e6) * 10) / 10;
    }
    state.phase = 'done';
  } catch (err) {
    state.error = 'Ölçüm yapılamadı — internet bağlantını kontrol et';
    state.phase = 'done';
  }
  state.running = false;
  return state;
}

async function ping() {
  const t = performance.now();
  try {
    await (await fetch(`https://speed.cloudflare.com/__down?bytes=0&r=${Math.random()}`, { cache: 'no-store', signal: AbortSignal.timeout(4000) })).arrayBuffer();
    return Math.round(performance.now() - t);
  } catch {
    return null;
  }
}

module.exports = { convertWebp, collectMedia, sponsorSegments, installSkipper, pipControls, speedTest, speedState: () => state, ping };
