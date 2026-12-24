// Small scripts that run inside a web page (main world) for the AI and page tools.
// Each one is a plain function; callers send it as source with run(wc, fn, ...args).

function run(wc, fn, ...args) {
  return wc.executeJavaScript(`(${fn.toString()})(...${JSON.stringify(args)})`, true);
}

// Readable text of the page (article first).
function pageText() {
  const root = document.querySelector('article') || document.querySelector('main') || document.body;
  const text = (root ? root.innerText : '').replace(/\n{3,}/g, '\n\n').trim();
  return { title: document.title, url: location.href, text: text.slice(0, 20000), lang: document.documentElement.lang || '' };
}

// YouTube captions of the current video. First the caption track, then (newer YouTube,
// where that is blocked) the same transcript the "Show transcript" panel uses.
async function ytTranscript() {
  if (!/(^|\.)youtube\.com$/.test(location.hostname) || !location.pathname.startsWith('/watch')) return { error: 'not-youtube' };
  const html = await (await fetch(location.href, { credentials: 'include' })).text();
  const title = (document.querySelector('h1.ytd-watch-metadata') || {}).innerText || document.title;
  let lines = [];
  let lang = '';
  const m = html.match(/"captionTracks":(\[.*?\])/);
  if (m) {
    try {
      const tracks = JSON.parse(m[1]);
      const pick = tracks.find((t) => t.kind !== 'asr' && /^(tr|en)/.test(t.languageCode)) || tracks.find((t) => t.kind !== 'asr') || tracks[0];
      lang = pick.languageCode;
      let raw = await (await fetch(pick.baseUrl.replace(/\u0026/g, '&') + '&fmt=json3', { credentials: 'include' })).text();
      if (!raw) {
        // YouTube only answers requests carrying the player's own token ("pot"). Let the player
        // load captions once, read that address from the page's resource list and reuse it.
        // The page's resource list is usually full on YouTube, so clear it and watch for new requests.
        const urls = [];
        performance.clearResourceTimings();
        const obs = new PerformanceObserver((l) => {
          for (const e of l.getEntries()) if (e.name.includes('/api/timedtext') && e.name.includes('pot=')) urls.push(e.name);
        });
        obs.observe({ type: 'resource' });
        const btn = document.querySelector('.ytp-subtitles-button');
        const wasOn = btn && btn.getAttribute('aria-pressed') === 'true';
        const video = document.querySelector('video');
        for (let i = 0; i < 20 && video && video.readyState < 1; i++) await new Promise((r) => setTimeout(r, 250));
        const player = document.getElementById('movie_player');
        const wait = async (n) => {
          for (let i = 0; i < n && !urls.length; i++) await new Promise((r) => setTimeout(r, 250));
        };
        // 1) Ask the player to load this track (a track change always makes a fresh request).
        if (player && player.setOption) {
          try {
            if (player.loadModule) player.loadModule('captions');
            const alt = tracks.find((t) => t.languageCode !== pick.languageCode && t.kind !== 'asr');
            if (alt) player.setOption('captions', 'track', { languageCode: alt.languageCode });
            await wait(12);
            if (!urls.length) player.setOption('captions', 'track', { languageCode: pick.languageCode });
            await wait(20);
          } catch {
            // older player
          }
        }
        // 2) Otherwise the CC button, twice if needed.
        for (let attempt = 0; btn && attempt < 2 && !urls.length; attempt++) {
          btn.click();
          await new Promise((r) => setTimeout(r, 500));
          btn.click();
          await wait(24);
        }
        // Put captions back the way they were.
        try {
          if (!wasOn && player && player.unloadModule) player.unloadModule('captions');
        } catch {
          // ignore
        }
        if (btn && (btn.getAttribute('aria-pressed') === 'true') !== wasOn) btn.click();
        obs.disconnect();
        if (urls.length) {
          const u = new URL(urls[urls.length - 1]);
          u.searchParams.set('fmt', 'json3');
          u.searchParams.set('lang', pick.languageCode);
          if (pick.kind === 'asr') u.searchParams.set('kind', 'asr');
          else u.searchParams.delete('kind');
          u.searchParams.delete('tlang');
          raw = await (await fetch(u.href, { credentials: 'include' })).text();
        }
      }
      if (raw) {
        lines = (JSON.parse(raw).events || [])
          .filter((e) => e.segs)
          .map((e) => ({ t: e.tStartMs || 0, d: e.dDurationMs || 2000, text: e.segs.map((x) => x.utf8).join('').replace(/\s+/g, ' ').trim() }))
          .filter((l) => l.text);
      }
    } catch {
      lines = [];
    }
  }
  if (!lines.length) {
    const params = (html.match(/"getTranscriptEndpoint":\{"params":"([^"]+)"/) || [])[1];
    const ctxMatch = html.match(/"INNERTUBE_CONTEXT":(\{.*?\}),"INNERTUBE_CONTEXT_CLIENT_NAME"/);
    const ctx = (window.ytcfg && window.ytcfg.get && window.ytcfg.get('INNERTUBE_CONTEXT')) || (ctxMatch ? JSON.parse(ctxMatch[1]) : null);
    if (!params || !ctx) return { error: m ? 'blocked' : 'no-captions' };
    const res = await fetch('/youtubei/v1/get_transcript?prettyPrint=false', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ context: ctx, params }),
    });
    const json = await res.json();
    const segs = [];
    const walk = (o) => {
      if (!o || typeof o !== 'object') return;
      if (o.transcriptSegmentRenderer) {
        const r = o.transcriptSegmentRenderer;
        const text = ((r.snippet && r.snippet.runs) || []).map((x) => x.text).join('').replace(/\s+/g, ' ').trim();
        if (text) segs.push({ t: Number(r.startMs) || 0, d: Math.max(500, (Number(r.endMs) || 0) - (Number(r.startMs) || 0)), text });
        return;
      }
      for (const k in o) walk(o[k]);
    };
    walk(json);
    lines = segs;
    lang = lang || (document.documentElement.lang || '').slice(0, 2);
  }
  if (!lines.length) return { error: 'blocked' };
  return { title, lang, lines };
}

// Semantic find, step 1: collect paragraphs and remember their elements.
function semanticCollect() {
  const els = [...document.querySelectorAll('p, li, h1, h2, h3, h4, td, blockquote, dd, figcaption, pre')]
    .filter((e) => e.offsetParent !== null && !e.closest('nav, footer, header, aside'));
  const items = [];
  for (const e of els) {
    const t = (e.innerText || '').replace(/\s+/g, ' ').trim();
    if (t.length < 25 || items.some((x) => x.el.contains(e))) continue;
    items.push({ el: e, text: t.slice(0, 600) });
    if (items.length >= 400) break;
  }
  window.__rotaSem = items.map((x) => x.el);
  return items.map((x) => x.text);
}

// Semantic find, step 2: mark the best matches and scroll to the first one.
function semanticMark(indices) {
  for (const e of document.querySelectorAll('[data-rota-sem]')) {
    e.style.outline = '';
    e.style.backgroundColor = '';
    e.removeAttribute('data-rota-sem');
  }
  const els = window.__rotaSem || [];
  indices.forEach((i, n) => {
    const e = els[i];
    if (!e) return;
    e.setAttribute('data-rota-sem', n);
    e.style.outline = `2px solid rgba(139, 92, 246, ${n === 0 ? 1 : 0.55})`;
    e.style.backgroundColor = `rgba(139, 92, 246, ${n === 0 ? 0.16 : 0.08})`;
  });
  const first = els[indices[0]];
  if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
  return indices.length;
}

function semanticGo(n) {
  const e = document.querySelector(`[data-rota-sem="${n}"]`);
  if (e) e.scrollIntoView({ behavior: 'smooth', block: 'center' });
  return !!e;
}

// In-place page translation: collect text, then put the translations back into the same nodes.
function translateCollect() {
  if (window.__rotaTr) return { already: true };
  const skip = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'TEXTAREA', 'SVG', 'KBD', 'SAMP']);
  const nodes = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      const p = n.parentElement;
      if (!p || skip.has(p.tagName) || p.isContentEditable || p.closest('[translate="no"], .notranslate')) return NodeFilter.FILTER_REJECT;
      return /\p{L}{2}/u.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  while (walker.nextNode() && nodes.length < 4000) nodes.push(walker.currentNode);
  window.__rotaTr = { nodes, orig: nodes.map((n) => n.nodeValue), on: false };
  return { texts: nodes.map((n) => n.nodeValue.trim()) };
}

function translateApply(from, list) {
  const st = window.__rotaTr;
  if (!st) return 0;
  list.forEach((t, i) => {
    const n = st.nodes[from + i];
    if (!n || !t) return;
    const o = st.orig[from + i];
    const lead = o.match(/^\s*/)[0];
    const trail = o.match(/\s*$/)[0];
    n.nodeValue = lead + t + trail;
  });
  st.on = true;
  return list.length;
}

function translateRestore() {
  const st = window.__rotaTr;
  if (!st) return false;
  st.nodes.forEach((n, i) => (n.nodeValue = st.orig[i]));
  window.__rotaTr = null;
  return true;
}

// Read the page aloud in the background with the best installed voice. Calling again stops.
function readAloud(uiLang) {
  const synth = window.speechSynthesis;
  if (synth.speaking || synth.pending) {
    synth.cancel();
    return 'stopped';
  }
  const root = document.querySelector('article') || document.querySelector('main') || document.body;
  const text = (root.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 60000);
  if (!text) return 'empty';
  const lang = (document.documentElement.lang || uiLang || 'tr').slice(0, 2).toLowerCase();
  const start = () => {
    const voices = synth.getVoices().filter((v) => v.lang.toLowerCase().startsWith(lang));
    const voice = voices.find((v) => /natural|neural|online/i.test(v.name)) || voices[0] || null;
    const parts = text.match(/[^.!?…]{1,220}[.!?…]*/g) || [text];
    for (const p of parts) {
      const u = new SpeechSynthesisUtterance(p);
      if (voice) u.voice = voice;
      u.lang = voice ? voice.lang : lang;
      u.rate = 1.02;
      synth.speak(u);
    }
  };
  if (synth.getVoices().length) start();
  else synth.addEventListener('voiceschanged', start, { once: true });
  return 'started';
}

// Dual-language subtitles on YouTube: the translated line under the video's own captions.
function dualSubs(lines) {
  const old = document.getElementById('rota-dual-subs');
  if (old) {
    old.remove();
    clearInterval(window.__rotaDualTimer);
    if (!lines) return 'off';
  }
  if (!lines) return 'off';
  const player = document.querySelector('#movie_player') || document.querySelector('.html5-video-player');
  const video = document.querySelector('video');
  if (!player || !video) return 'no-video';
  const box = document.createElement('div');
  box.id = 'rota-dual-subs';
  box.style.cssText = 'position:absolute;left:50%;bottom:14%;transform:translateX(-50%);max-width:80%;z-index:60;pointer-events:none;'
    + 'background:rgba(8,8,12,.72);color:#fde68a;font:600 18px/1.35 system-ui,sans-serif;padding:4px 12px;border-radius:6px;text-align:center;display:none';
  player.appendChild(box);
  window.__rotaDualTimer = setInterval(() => {
    const ms = video.currentTime * 1000;
    const line = lines.find((l) => ms >= l.t && ms < l.t + l.d);
    box.textContent = line ? line.text : '';
    box.style.display = line ? 'block' : 'none';
  }, 200);
  return 'on';
}

// Volume booster: Web Audio gain on every <video>/<audio> of the page (up to 300 %).
// Cross-origin media without CORS can't be routed through Web Audio, so it is left alone.
function boost(level) {
  const g = (window.__rotaBoost = window.__rotaBoost || { ctx: null, nodes: new WeakMap(), level: 1 });
  g.level = level;
  const hook = (m) => {
    if (g.nodes.has(m)) {
      g.nodes.get(m).gain.value = g.level;
      return;
    }
    if (g.level === 1) return;
    try {
      if (m.currentSrc && !m.currentSrc.startsWith('blob:') && new URL(m.currentSrc).origin !== location.origin && !m.crossOrigin) return;
      g.ctx = g.ctx || new AudioContext();
      const src = g.ctx.createMediaElementSource(m);
      const gain = g.ctx.createGain();
      gain.gain.value = g.level;
      src.connect(gain).connect(g.ctx.destination);
      g.nodes.set(m, gain);
    } catch {
      // already routed by the site itself
    }
  };
  document.querySelectorAll('video, audio').forEach(hook);
  if (!g.observer) {
    g.observer = new MutationObserver(() => document.querySelectorAll('video, audio').forEach(hook));
    g.observer.observe(document.documentElement, { childList: true, subtree: true });
  }
  if (g.ctx && g.ctx.state === 'suspended') g.ctx.resume();
  return document.querySelectorAll('video, audio').length;
}

// Marker pen with the CSS Highlight API: nothing in the page is changed, so it can't break sites.
function hlAdd() {
  const sel = document.getSelection();
  if (!sel || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0).cloneRange();
  const text = sel.toString().trim();
  if (!text) return null;
  const hl = CSS.highlights.get('rota-hl') || new Highlight();
  hl.add(range);
  CSS.highlights.set('rota-hl', hl);
  sel.removeAllRanges();
  return text;
}

// Finds saved passages again after a reload (also across element borders).
function hlApply(texts) {
  const nodes = [];
  let full = '';
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (n.parentElement && /^(SCRIPT|STYLE|NOSCRIPT)$/.test(n.parentElement.tagName)) continue;
    nodes.push([n, full.length]);
    full += n.nodeValue;
  }
  const norm = (s) => s.replace(/\s+/g, ' ');
  const flat = norm(full);
  // Map positions in the whitespace-collapsed text back to the original.
  const map = [];
  for (let i = 0, j = 0; i < full.length; i++) {
    if (/\s/.test(full[i]) && i > 0 && /\s/.test(full[i - 1])) continue;
    map[j++] = i;
  }
  const at = (pos) => {
    for (let k = nodes.length - 1; k >= 0; k--) if (nodes[k][1] <= pos) return [nodes[k][0], pos - nodes[k][1]];
    return null;
  };
  const hl = CSS.highlights.get('rota-hl') || new Highlight();
  let found = 0;
  for (const t of texts) {
    const i = flat.indexOf(norm(t));
    if (i < 0) continue;
    const a = at(map[i]);
    const b = at(map[i + norm(t).length - 1] + 1);
    if (!a || !b) continue;
    try {
      const r = document.createRange();
      r.setStart(a[0], Math.min(a[1], a[0].nodeValue.length));
      r.setEnd(b[0], Math.min(b[1], b[0].nodeValue.length));
      hl.add(r);
      found++;
    } catch {
      // page changed
    }
  }
  CSS.highlights.set('rota-hl', hl);
  return found;
}

function hlClear() {
  CSS.highlights.delete('rota-hl');
  return true;
}

// Product price from the page's own data (JSON-LD, Open Graph, microdata).
function productPrice() {
  const pick = (o) => {
    if (!o || typeof o !== 'object') return null;
    if (Array.isArray(o)) return o.map(pick).find(Boolean) || null;
    if (o['@graph']) return pick(o['@graph']);
    const type = [].concat(o['@type'] || []).join(',');
    if (/Product/i.test(type)) {
      const offer = [].concat(o.offers || [])[0] || {};
      const price = offer.price || offer.lowPrice || (offer.priceSpecification && offer.priceSpecification.price);
      if (price) return { price: parseFloat(String(price).replace(',', '.')), currency: offer.priceCurrency || '', title: o.name || document.title };
    }
    return null;
  };
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const r = pick(JSON.parse(s.textContent));
      if (r && r.price > 0) return r;
    } catch {
      // broken JSON on the page
    }
  }
  const meta = (p) => (document.querySelector(`meta[property="${p}"], meta[itemprop="${p}"], meta[name="${p}"]`) || {}).content;
  const p = meta('product:price:amount') || meta('og:price:amount') || meta('price');
  if (p && parseFloat(p) > 0) return { price: parseFloat(String(p).replace(',', '.')), currency: meta('product:price:currency') || meta('og:price:currency') || meta('priceCurrency') || '', title: document.title };
  return null;
}

module.exports = { run, boost, hlAdd, hlApply, hlClear, productPrice, pageText, ytTranscript, semanticCollect, semanticMark, semanticGo, translateCollect, translateApply, translateRestore, readAloud, dualSubs };
