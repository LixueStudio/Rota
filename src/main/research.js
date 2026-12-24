// AI research desk: several tabs (or a whole tab group) compared side by side in one table by
// the local model, and image analysis with a vision model. Loaded only when used.
const ai = require('./ai');
const pt = require('./pagetools');
const data = require('./data');

const PER_TAB = 3500;
const PER_TAB_BUILTIN = 1800; // Rota's own engine runs on the processor

function webTabs(bw) {
  return bw.tabs.filter((t) => /^https?:/.test(t.displayUrl()));
}

function list(bw) {
  return webTabs(bw).map((t) => ({ id: t.id, title: t.title, url: t.displayUrl(), group: t.group ? { id: t.group.id, name: t.group.name, color: t.group.color } : null, active: t === bw.active }));
}

// Tabs that were never shown since start-up have no page yet: load them first.
async function textOf(tab, max = PER_TAB) {
  if (!tab.wc) {
    tab.wake();
    await new Promise((resolve) => {
      const t = setTimeout(resolve, 12000);
      tab.wc.once('did-finish-load', () => {
        clearTimeout(t);
        setTimeout(resolve, 800);
      });
    });
  }
  const ctx = await pt.run(tab.wc, pt.pageText);
  return { title: ctx.title || tab.title, url: ctx.url || tab.displayUrl(), text: String(ctx.text || '').replace(/\s+/g, ' ').slice(0, max) };
}

function parseJson(text) {
  const s = String(text || '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('bad-json');
  return JSON.parse(s.slice(a, b + 1));
}

async function compare(bw, ids, focus) {
  const tabs = webTabs(bw).filter((t) => ids.includes(t.id)).slice(0, 6);
  if (tabs.length < 2) throw new Error('Karşılaştırmak için en az iki web sekmesi seç');
  const st = await ai.status();
  if (!st.ok) throw new Error('ollama-off');
  if (!st.model) throw new Error('no-model');
  const pages = [];
  for (const t of tabs) {
    try {
      pages.push(await textOf(t, st.builtin ? PER_TAB_BUILTIN : PER_TAB));
    } catch {
      pages.push({ title: t.title, url: t.displayUrl(), text: '' });
    }
  }
  const lang = { tr: 'Türkçe', en: 'English', de: 'Deutsch', es: 'Español' }[data.getSettings().language] || 'Türkçe';
  const body = pages.map((p, i) => `### Sayfa ${i + 1}: ${p.title}\n${p.url}\n${p.text || '(metin okunamadı)'}`).join('\n\n');
  const prompt = `Aşağıda ${pages.length} web sayfasının metni var. Bunları tek bir tabloda karşılaştır.
${focus ? `Kullanıcı özellikle şuna göre karşılaştırmak istiyor: ${focus}\n` : ''}Sayfaların ortak konusuna uygun 4-7 karşılaştırma ölçütü seç (ör. ürünse fiyat, özellikler, artı, eksi; haberse iddia, kaynak, tarih).
Her hücre en fazla 12 kelime olsun. Sayfada bilgi yoksa "—" yaz, uydurma.
Yalnızca şu biçimde JSON döndür:
{"criteria": ["ölçüt 1", "ölçüt 2"], "items": [{"name": "kısa sayfa adı", "values": ["ölçüt 1 değeri", "ölçüt 2 değeri"]}], "summary": "2-3 cümlelik sonuç / öneri"}
"items" dizisi sayfalarla aynı sırada ve aynı sayıda olmalı. Bütün metinleri ${lang} yaz.

${body}`;
  const raw = await ai.json(prompt, { numCtx: 12288 });
  const j = parseJson(raw);
  const criteria = (Array.isArray(j.criteria) ? j.criteria : []).map(String).slice(0, 8);
  const items = pages.map((p, i) => {
    const it = (Array.isArray(j.items) ? j.items : [])[i] || {};
    const values = Array.isArray(it.values) ? it.values.map((v) => String(v)) : [];
    return { name: String(it.name || p.title).slice(0, 80), url: p.url, values: criteria.map((_, k) => values[k] || '—') };
  });
  if (!criteria.length) throw new Error('bad-json');
  return { criteria, items, summary: String(j.summary || '') };
}

// ---------------------------------------------------------------- vision
// Fetches the picture through the tab's session (cookies, referer), turns it into a JPEG ≤ 1024 px.
async function imageBase64(wc, src) {
  const { nativeImage } = require('electron');
  let img = null;
  if (src.startsWith('data:')) img = nativeImage.createFromDataURL(src);
  else {
    try {
      const res = await wc.session.fetch(src, { signal: AbortSignal.timeout(15000) });
      img = nativeImage.createFromBuffer(Buffer.from(await res.arrayBuffer()));
    } catch {
      img = null;
    }
  }
  if (!img || img.isEmpty()) {
    // WebP / AVIF / SVG: let Chromium draw it in the page.
    const url = await wc.executeJavaScript(`(async () => { const i = new Image(); i.crossOrigin = 'anonymous'; i.src = ${JSON.stringify(src)}; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/png'); })()`, true).catch(() => null);
    if (url) img = nativeImage.createFromDataURL(url);
  }
  if (!img || img.isEmpty()) throw new Error('Resim alınamadı');
  const { width, height } = img.getSize();
  if (Math.max(width, height) > 1024) img = img.resize(width >= height ? { width: 1024, quality: 'good' } : { height: 1024, quality: 'good' });
  return img.toJPEG(85).toString('base64');
}

module.exports = { list, compare, imageBase64 };
