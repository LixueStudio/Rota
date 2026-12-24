// Reader view: shows a cleaned-up copy of an article.
const params = new URLSearchParams(location.search);
const prefs = loadPrefs();
let article = null;
let totalWords = 0;

function loadPrefs() {
  const base = { fs: 20, sans: false, theme: 'auto', w: 700, lh: 1.7, rate: 1 };
  try {
    return { ...base, ...JSON.parse(localStorage.getItem('reader') || '{}') };
  } catch {
    return base;
  }
}

function applyPrefs() {
  const art = $('#art');
  art.style.setProperty('--fs', prefs.fs + 'px');
  art.style.setProperty('--w', prefs.w + 'px');
  art.style.setProperty('--lh', prefs.lh);
  art.classList.toggle('sans', prefs.sans);
  const dark = prefs.theme === 'dark' || (prefs.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.body.classList.toggle('dark', dark);
  document.body.classList.toggle('sepia', prefs.theme === 'sepia');
  $('#rate').textContent = prefs.rate + '×';
  try {
    localStorage.setItem('reader', JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

// The article HTML comes from a web page, so only keep harmless markup.
function sanitize(html, base) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,iframe,object,embed,form,input,button,textarea,select,link,meta,base,svg,math,noscript').forEach((n) => n.remove());
  for (const n of doc.body.querySelectorAll('*')) {
    for (const a of [...n.attributes]) {
      const name = a.name.toLowerCase();
      const value = a.value.trim().toLowerCase();
      if (name.startsWith('on') || name === 'style' || name === 'class' || name === 'id') n.removeAttribute(a.name);
      else if ((name === 'href' || name === 'src' || name === 'srcset' || name === 'action' || name === 'formaction' || name === 'xlink:href') && /^(javascript|data:text|vbscript|rota)/.test(value)) n.removeAttribute(a.name);
    }
    if (n.tagName === 'A') {
      try {
        n.href = new URL(n.getAttribute('href') || '', base).href;
      } catch {
        n.removeAttribute('href');
      }
    }
    if (n.tagName === 'IMG' && n.getAttribute('src')) {
      try {
        n.src = new URL(n.getAttribute('src'), base).href;
      } catch {
        n.remove();
      }
      n.loading = 'lazy';
    }
  }
  return doc.body;
}

// ---------- where you were: remembered per article, offered when you come back ----------
const POS_KEY = 'reader-pos';
function savedPositions() {
  try {
    return JSON.parse(localStorage.getItem(POS_KEY) || '{}');
  } catch {
    return {};
  }
}
function readRatio() {
  const max = document.documentElement.scrollHeight - innerHeight;
  return max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : 1;
}
let saveTimer = null;
let ready = false; // nothing is saved before the remembered spot was offered
try {
  history.scrollRestoration = 'manual';
} catch {
  // ignore
}
function savePosition() {
  if (!ready) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!article) return;
    const all = savedPositions();
    delete all[article.url];
    const r = readRatio();
    if (r > 0.03 && r < 0.97) all[article.url] = Math.round(r * 1000) / 1000;
    const keys = Object.keys(all);
    for (const k of keys.slice(0, Math.max(0, keys.length - 80))) delete all[k];
    try {
      localStorage.setItem(POS_KEY, JSON.stringify(all));
    } catch {
      // ignore
    }
  }, 400);
}
function offerResume() {
  const r = savedPositions()[article.url];
  if (!r) return;
  const pill = $('#resume');
  pill.hidden = false;
  const hide = () => (pill.hidden = true);
  const t = setTimeout(hide, 9000);
  $('#resume-go').onclick = () => {
    clearTimeout(t);
    hide();
    scrollTo({ top: r * (document.documentElement.scrollHeight - innerHeight), behavior: 'smooth' });
  };
  $('#resume-x').onclick = () => {
    clearTimeout(t);
    hide();
  };
}

// ---------- contents: the article's headings, the one you're in is marked ----------
let heads = [];
function buildToc() {
  heads = [...$('#body').querySelectorAll('h2, h3')].filter((h) => h.textContent.trim());
  if (heads.length < 3) return;
  const toc = $('#toc');
  heads.forEach((h, i) => {
    h.id = 'sec-' + i;
    const a = el('a', { href: '#sec-' + i, class: h.tagName === 'H3' ? 'sub' : '' }, h.textContent.trim().slice(0, 90));
    a.onclick = (e) => {
      e.preventDefault();
      toc.hidden = true;
      h.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    toc.append(a);
  });
  $('#tocbtn').hidden = false;
  $('#tocbtn').onclick = (e) => {
    e.stopPropagation();
    toc.hidden = !toc.hidden;
  };
  document.addEventListener('click', (e) => {
    if (!toc.hidden && !toc.contains(e.target)) toc.hidden = true;
  });
}
function markSection() {
  if (!heads.length) return;
  let cur = -1;
  heads.forEach((h, i) => {
    if (h.getBoundingClientRect().top < 120) cur = i;
  });
  $('#toc').querySelectorAll('a').forEach((a, i) => a.classList.toggle('here', i === cur));
}

// ---------- on scroll: progress bar, minutes left, toolbar out of the way ----------
let lastY = 0;
let ticking = false;
function onScroll() {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => {
    ticking = false;
    const r = readRatio();
    $('#progress').style.transform = `scaleX(${r})`;
    const left = Math.ceil((totalWords * (1 - r)) / 220);
    $('#left').textContent = r > 0.985 ? 'Bitti ✓' : `${left} dk kaldı`;
    const tools = $('#tools');
    const down = scrollY > lastY;
    if (scrollY < 80 || !down || !$('#toc').hidden || speech.on) tools.classList.remove('away');
    else if (scrollY - lastY > 4) tools.classList.add('away');
    lastY = scrollY;
    markSection();
    savePosition();
  });
}
addEventListener('scroll', onScroll, { passive: true });
addEventListener('resize', onScroll);

(async () => {
  applyPrefs();
  const a = await rota.call('reader:get', params.get('id'));
  const src = params.get('src') || '';
  if (!a) {
    if (src && /^https?:/.test(src)) location.replace(src);
    return;
  }
  article = a;
  document.title = a.title || 'Okuma modu';
  if (a.lang) document.documentElement.lang = a.lang;
  $('#title').textContent = a.title || '';
  let host = '';
  try {
    host = new URL(a.url).hostname.replace(/^www\./, '');
  } catch {
    host = '';
  }
  const body = sanitize(a.content, a.url);
  $('#body').append(...body.childNodes);
  totalWords = ($('#body').textContent || '').trim().split(/\s+/).filter(Boolean).length;
  const minutes = Math.max(1, Math.round(totalWords / 220));
  const by = $('#by');
  if (a.byline) by.append(a.byline + ' · ');
  by.append(el('a', { href: a.url }, a.siteName || host), ` · ${totalWords.toLocaleString('tr-TR')} kelime · ${minutes} dk okuma`);
  $('#art').classList.add('ready');
  buildToc();
  offerResume();
  ready = true;
  onScroll();
})();

// ---------- read aloud: block by block, the one being read is highlighted ----------
const speech = { on: false, paused: false, blocks: [], i: 0, token: 0 };
function speechBlocks() {
  const sel = 'p, h2, h3, h4, li, blockquote, figcaption, pre';
  const list = [$('#title')];
  for (const n of $('#body').querySelectorAll(sel)) {
    if (n.querySelector(sel) || !n.innerText.trim()) continue;
    list.push(n);
  }
  return list;
}
function speakLabel() {
  $('#speak').textContent = !speech.on ? 'Sesli oku' : speech.paused ? 'Devam et' : 'Duraklat';
  $('#rate').hidden = !speech.on;
}
function speakFrom(i) {
  const synth = window.speechSynthesis;
  const token = ++speech.token;
  synth.cancel();
  speech.blocks.forEach((b) => b.classList.remove('speaking'));
  if (i >= speech.blocks.length) return stopSpeech();
  speech.i = i;
  const block = speech.blocks[i];
  block.classList.add('speaking');
  const r = block.getBoundingClientRect();
  if (r.top < 70 || r.bottom > innerHeight - 40) block.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const u = new SpeechSynthesisUtterance(block.innerText.slice(0, 4000));
  u.lang = document.documentElement.lang || 'tr-TR';
  u.rate = prefs.rate;
  u.onend = () => {
    if (token === speech.token && speech.on && !speech.paused) speakFrom(i + 1);
  };
  u.onerror = u.onend;
  synth.speak(u);
}
function stopSpeech() {
  speech.token++;
  speech.on = false;
  speech.paused = false;
  window.speechSynthesis.cancel();
  speech.blocks.forEach((b) => b.classList.remove('speaking'));
  speakLabel();
}
$('#speak').onclick = () => {
  if (!speech.on) {
    speech.blocks = speechBlocks();
    speech.on = true;
    speech.paused = false;
    // start where the reader is looking, not always at the top
    const first = speech.blocks.findIndex((b) => b.getBoundingClientRect().bottom > 60);
    speakFrom(scrollY > 200 && first > 0 ? first : 0);
  } else if (speech.paused) {
    speech.paused = false;
    speakFrom(speech.i);
  } else {
    speech.paused = true;
    speech.token++;
    window.speechSynthesis.cancel();
  }
  speakLabel();
};
$('#speak').oncontextmenu = (e) => {
  e.preventDefault();
  stopSpeech();
};
$('#rate').onclick = () => {
  const order = [1, 1.25, 1.5, 1.75, 0.85];
  prefs.rate = order[(order.indexOf(prefs.rate) + 1) % order.length];
  applyPrefs();
  if (speech.on && !speech.paused) speakFrom(speech.i);
};
// While reading aloud, clicking a paragraph jumps there.
$('#body').addEventListener('click', (e) => {
  if (!speech.on || e.target.closest('a')) return;
  const i = speech.blocks.findIndex((b) => b.contains(e.target));
  if (i >= 0) {
    speech.paused = false;
    speakFrom(i);
    speakLabel();
  }
});
addEventListener('pagehide', () => window.speechSynthesis.cancel());

// ---------- look ----------
const bigger = () => { prefs.fs = Math.min(32, prefs.fs + 2); applyPrefs(); };
const smaller = () => { prefs.fs = Math.max(14, prefs.fs - 2); applyPrefs(); };
$('#smaller').onclick = smaller;
$('#bigger').onclick = bigger;
$('#font').onclick = () => { prefs.sans = !prefs.sans; applyPrefs(); };
$('#spacing').onclick = () => {
  const order = [1.5, 1.7, 1.95];
  prefs.lh = order[(order.indexOf(prefs.lh) + 1) % order.length];
  applyPrefs();
};
$('#theme').onclick = () => {
  const order = ['auto', 'sepia', 'dark', 'light'];
  prefs.theme = order[(order.indexOf(prefs.theme) + 1) % order.length];
  applyPrefs();
};
$('#width').onclick = () => {
  const order = [600, 700, 860, 1040];
  prefs.w = order[(order.indexOf(prefs.w) + 1) % order.length];
  applyPrefs();
};
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.key === '+' || e.key === '=') bigger();
  else if (e.key === '-') smaller();
  else if (e.key === ' ' && speech.on && e.shiftKey) {
    e.preventDefault();
    $('#speak').click();
  } else if (e.key === 'Escape') $('#toc').hidden = true;
});
