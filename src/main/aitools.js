// Browser features built on the local AI and the page tools:
// AI panel jobs, page/selection actions, semantic find, tab sorting,
// YouTube summary + dual subtitles, read aloud and in-place translation.
const ai = require('./ai');
const pt = require('./pagetools');
const data = require('./data');

const AI_PANEL = { id: 'ai', title: 'Yapay zekâ', url: 'rota://ai/' };

// ---------------------------------------------------------------- jobs (streamed to the AI panel)
const jobs = new Map();
let seq = 0;

function errorText(err) {
  const m = String((err && err.message) || err);
  if (m === 'ollama-off' || m === 'no-model') return 'Bu özellik yerel yapay zekâ ile çalışır ve o kurulu değil. Ayarlar → Yapay zekâ bölümünden kurabilirsin.';
  if (m === 'no-vision') return 'Rota’nın yapay zekâsı şimdilik yalnızca yazıları anlıyor, resimleri inceleyemiyor.';
  if (m === 'engine-start') return 'Yapay zekâ başlatılamadı. Bilgisayarda boş bellek az olabilir; birkaç programı kapatıp tekrar dene.';
  if (/^engine-4/.test(m)) return 'Bu sohbet çok uzadı. “Yeni sohbet” ile baştan başla.';
  if (/abort/i.test(m)) return 'Durduruldu';
  return 'Yapay zekâ cevap veremedi: ' + m.slice(0, 160);
}

function startJob(sender, task, opts = {}) {
  const id = ++seq;
  const ctl = new AbortController();
  jobs.set(id, ctl);
  const send = (msg) => {
    if (!sender.isDestroyed()) sender.send('ai:chunk', { id, ...msg });
  };
  const messages = Array.isArray(opts.messages) && opts.messages.length ? opts.messages.slice(-12) : ai.buildMessages(task, opts);
  ai.chat(messages, (text) => send({ text }), ctl.signal, { model: opts.model, vision: opts.vision, onRead: (read) => send({ read }) })
    .then(() => send({ done: true }))
    .catch((err) => send({ done: true, error: errorText(err) }))
    .finally(() => jobs.delete(id));
  return id;
}

function stopJob(id) {
  const ctl = jobs.get(Number(id));
  if (ctl) ctl.abort();
}

// ---------------------------------------------------------------- page context
function webTab(bw) {
  const tab = bw && bw.active;
  return tab && tab.wc && /^https?:/.test(tab.displayUrl()) ? tab : null;
}

async function pageContext(bw) {
  const tab = webTab(bw);
  if (!tab) return null;
  try {
    return await pt.run(tab.wc, pt.pageText);
  } catch {
    return null;
  }
}

async function videoTranscript(bw) {
  const tab = webTab(bw);
  if (!tab) return { error: 'not-youtube' };
  try {
    const res = await pt.run(tab.wc, pt.ytTranscript);
    if (process.env.ROTA_CHECK) console.error('[video]', res.error || res.lines.length);
    if (res.error) return res;
    const fmt = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
    return { title: res.title, url: tab.displayUrl(), text: res.lines.map((l) => `[${fmt(l.t)}] ${l.text}`).join('\n') };
  } catch (err) {
    if (process.env.ROTA_CHECK) console.error('[video]', err && err.message);
    return { error: 'blocked' };
  }
}

// ---------------------------------------------------------------- AI panel requests (context menu, palette, bridge)
function ensurePanel(bw) {
  const s = data.getSettings();
  if (!(s.panels || []).some((p) => p.id === 'ai')) data.setSettings({ panels: [AI_PANEL, ...(s.panels || [])] });
  if (bw.activePanel !== 'ai') bw.togglePanel('ai');
}

function request(bw, req) {
  bw.aiQueue = [...(bw.aiQueue || []), req].slice(-5);
  ensurePanel(bw);
  const view = bw.panels.get('ai');
  if (view && !view.webContents.isLoading()) view.webContents.send('ai:request');
}

function takeQueue(bw) {
  const q = bw.aiQueue || [];
  bw.aiQueue = [];
  return q;
}

// ---------------------------------------------------------------- semantic find
const semCache = new WeakMap(); // tab -> { url, key, vecs }

function stems(text) {
  return [...new Set(String(text).toLocaleLowerCase('tr').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3).map((w) => w.slice(0, 5)))];
}

async function semanticFind(bw, query) {
  const tab = webTab(bw);
  if (!tab || !String(query || '').trim()) return { count: 0 };
  const dbg = process.env.ROTA_CHECK ? (...a) => console.error('[semantic]', ...a) : () => {};
  const texts = await pt.run(tab.wc, pt.semanticCollect);
  dbg('paragraphs', texts.length);
  if (!texts.length) return { count: 0 };
  let indices = null;
  let mode = 'ai';
  const key = texts.length + '|' + texts[0] + '|' + texts[texts.length - 1];
  let cached = semCache.get(tab);
  if (!cached || cached.url !== tab.displayUrl() || cached.key !== key) {
    const vecs = await ai.embed(texts.map((t) => 'search_document: ' + t)).catch(() => null);
    cached = { url: tab.displayUrl(), key, vecs };
    semCache.set(tab, cached);
    dbg('embedded', !!vecs);
  }
  if (cached.vecs) {
    const qv = await ai.embed(['search_query: ' + query]).catch(() => null);
    if (qv) {
      const scored = cached.vecs.map((v, i) => [ai.cosine(qv[0], v), i]).sort((a, b) => b[0] - a[0]);
      const best = scored[0][0];
      indices = scored.filter(([s]) => s >= Math.max(0.45, best - 0.08)).slice(0, 6).map(([, i]) => i);
    }
  }
  if (!indices) {
    // No embedding model: match word stems (finds "uçuş" for "uçuşlar", "rezervasyon" for "rezervasyonu").
    mode = 'words';
    const q = stems(query);
    indices = texts
      .map((t, i) => [stems(t).filter((w) => q.some((s) => w.startsWith(s) || s.startsWith(w))).length, i])
      .filter(([n]) => n > 0)
      .sort((a, b) => b[0] - a[0])
      .slice(0, 6)
      .map(([, i]) => i);
  }
  const count = await pt.run(tab.wc, pt.semanticMark, indices);
  return { count, mode };
}

// ---------------------------------------------------------------- tab sorter
const GROUPS = [
  ['Yazılım', '#3b82f6', /github|gitlab|stackoverflow|stackexchange|npmjs|developer\.|docs\.|mdn|python\.org|w3schools|dev\.to|readthedocs|pub\.dev|vercel|netlify|localhost|codepen|jsfiddle/],
  ['Video', '#ef4444', /youtube|youtu\.be|twitch|vimeo|netflix|dailymotion|disneyplus|primevideo|blutv|exxen|puhutv|gain\.tv/],
  ['Alışveriş', '#f59e0b', /amazon|trendyol|hepsiburada|n11\.|aliexpress|ebay|temu|sahibinden|ciceksepeti|getir|yemeksepeti|shop|store|akakce|cimri/],
  ['Sosyal', '#ec4899', /twitter|(^|\.)x\.com|instagram|facebook|reddit|tiktok|linkedin|discord|whatsapp|telegram|threads|eksisozluk|messenger/],
  ['Okuma', '#22c55e', /wikipedia|news|haber|hurriyet|milliyet|sozcu|bbc|cnn|ntv|nytimes|theguardian|substack|blog|medium|wikihow|dergi/],
  ['Müzik', '#a855f7', /spotify|music\.|soundcloud|deezer|fizy|last\.fm/],
  ['Yapay zekâ', '#14b8a6', /chatgpt|openai|claude\.ai|gemini\.google|perplexity|huggingface|copilot/],
];

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

async function sortTabs(bw) {
  const tabs = bw.visible().filter((t) => !t.pinned && /^https?:/.test(t.displayUrl()));
  if (tabs.length < 2) return { grouped: 0 };
  const unknown = [];
  // One shared group object per topic, so the tab strip can show and collapse it.
  const shared = new Map();
  const groupFor = (name, color) => {
    if (!shared.has(name)) shared.set(name, { id: `ai-${name}-${Date.now()}`, name, color, collapsed: false });
    return shared.get(name);
  };
  for (const t of tabs) {
    const host = hostOf(t.displayUrl());
    const g = GROUPS.find(([, , re]) => re.test(host));
    t.group = g ? groupFor(g[0], g[1]) : null;
    if (!g) unknown.push(t);
  }
  // Sites we don't know: ask the local AI, if there is one.
  if (unknown.length) {
    const names = GROUPS.map((g) => g[0]);
    try {
      const st = await ai.status();
      if (st.ok && st.model) {
        const list = unknown.map((t, i) => `${i + 1}. ${(t.title || '').slice(0, 80)} — ${hostOf(t.displayUrl())}`).join('\n');
        const out = await ai.complete(`Bu sekmeleri şu gruplardan birine yerleştir: ${names.join(', ')}, Diğer.\nSadece JSON yaz, örnek: {"1":"Okuma","2":"Diğer"}\n\n${list}`, AbortSignal.timeout(45000));
        const json = JSON.parse((out.match(/\{[\s\S]*\}/) || ['{}'])[0]);
        unknown.forEach((t, i) => {
          const g = GROUPS.find((x) => x[0] === json[String(i + 1)]);
          if (g) t.group = groupFor(g[0], g[1]);
        });
      }
    } catch {
      // keep "Diğer"
    }
  }
  for (const t of tabs) if (!t.group) t.group = groupFor('Diğer', '#94a3b8');
  // Put each group's tabs next to each other, in the order above.
  const order = [...GROUPS.map((g) => g[0]), 'Diğer'];
  const rank = (t) => (t.pinned || !t.group ? -1 : order.indexOf(t.group.name));
  const vis = bw.visible();
  const sorted = [...vis].sort((a, b) => rank(a) - rank(b) || vis.indexOf(a) - vis.indexOf(b));
  let k = 0;
  bw.tabs = bw.tabs.map((t) => (t.ws === bw.ws ? sorted[k++] : t));
  bw.sortPinned();
  return { grouped: tabs.length, groups: [...new Set(tabs.map((t) => t.group.name))] };
}

function ungroupTabs(bw) {
  for (const t of bw.tabs) t.group = null;
  bw.sendState();
}

// ---------------------------------------------------------------- translation helper
// Translates a list of short texts with the same free endpoint the page translator uses.
async function translateList(texts, tl) {
  const out = new Array(texts.length).fill('');
  for (let i = 0; i < texts.length; i += 100) {
    const body = new URLSearchParams();
    for (const t of texts.slice(i, i + 100)) body.append('q', t);
    try {
      const res = await fetch(`https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=${tl}&dt=t`, { method: 'POST', body, signal: AbortSignal.timeout(15000) });
      (await res.json()).forEach((x, k) => (out[i + k] = Array.isArray(x) ? x[0] : x));
    } catch {
      // leave the original text
    }
  }
  return out;
}

// ---------------------------------------------------------------- page translation in place
async function translateInPlace(bw, toast) {
  const tab = webTab(bw);
  if (!tab) return toast(bw, 'Bu sayfa çevrilemiyor');
  const wc = tab.wc;
  const got = await pt.run(wc, pt.translateCollect);
  if (got.already) {
    await pt.run(wc, pt.translateRestore);
    return toast(bw, 'Sayfanın aslı geri getirildi');
  }
  const texts = got.texts || [];
  if (!texts.length) return toast(bw, 'Bu sayfada çevrilecek yazı yok');
  const tl = data.getSettings().language || 'tr';
  toast(bw, 'Sayfa çevriliyor…');
  // Batches of ~4000 characters, three at a time.
  const batches = [];
  let start = 0;
  while (start < texts.length) {
    let len = 0;
    let end = start;
    while (end < texts.length && (len + texts[end].length < 4000 || end === start) && end - start < 120) len += texts[end++].length;
    batches.push([start, end]);
    start = end;
  }
  let failed = 0;
  const work = async ([from, to]) => {
    const body = new URLSearchParams();
    for (const t of texts.slice(from, to)) body.append('q', t);
    try {
      const res = await fetch(`https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=${tl}&dt=t`, { method: 'POST', body, signal: AbortSignal.timeout(15000) });
      const json = await res.json();
      const list = json.map((x) => (Array.isArray(x) ? x[0] : x));
      if (!wc.isDestroyed()) await pt.run(wc, pt.translateApply, from, list);
    } catch {
      failed++;
    }
  };
  for (let i = 0; i < batches.length; i += 3) await Promise.all(batches.slice(i, i + 3).map(work));
  toast(bw, failed ? 'Sayfanın bir kısmı çevrilemedi — internet bağlantını kontrol et' : 'Sayfa çevrildi — aslına dönmek için tekrar "Sayfayı çevir"');
}

// ---------------------------------------------------------------- YouTube dual subtitles
async function dualSubtitles(bw, toast) {
  const tab = webTab(bw);
  if (!tab || !/(^|\.)youtube\.com$/.test(hostOf(tab.displayUrl()))) return toast(bw, 'Çift dilli altyazı YouTube videolarında çalışır');
  if (tab.dualSubs) {
    tab.dualSubs = false;
    await pt.run(tab.wc, pt.dualSubs, null);
    return toast(bw, 'Çift dilli altyazı kapatıldı');
  }
  const tl = data.getSettings().language || 'tr';
  const res = await pt.run(tab.wc, pt.ytTranscript).catch(() => ({ error: 'blocked' }));
  if (res.error) return toast(bw, res.error === 'no-captions' ? 'Bu videonun altyazısı yok' : 'Altyazı alınamadı');
  if (!String(res.lang || '').startsWith(tl)) {
    toast(bw, 'Altyazı çevriliyor…');
    const out = await translateList(res.lines.map((l) => l.text), tl);
    res.lines = res.lines.map((l, i) => ({ ...l, text: out[i] || l.text }));
  }
  const state = await pt.run(tab.wc, pt.dualSubs, res.lines);
  tab.dualSubs = state === 'on';
  toast(bw, tab.dualSubs ? 'Çift dilli altyazı açık — YouTube altyazısını (CC) da açarsan iki dil birlikte görünür' : 'Video bulunamadı');
}

async function readAloud(bw, toast) {
  const tab = webTab(bw);
  if (!tab) return toast(bw, 'Bu sayfa sesli okunamaz');
  const res = await pt.run(tab.wc, pt.readAloud, data.getSettings().language || 'tr').catch(() => 'error');
  if (res === 'started') toast(bw, 'Sayfa sesli okunuyor — durdurmak için tekrar "Sesli oku"');
  else if (res === 'stopped') toast(bw, 'Sesli okuma durduruldu');
  else toast(bw, 'Bu sayfada okunacak yazı yok');
}

module.exports = {
  AI_PANEL, startJob, stopJob, pageContext, videoTranscript, request, takeQueue, ensurePanel,
  semanticFind, sortTabs, ungroupTabs, translateInPlace, dualSubtitles, readAloud, errorText,
};
