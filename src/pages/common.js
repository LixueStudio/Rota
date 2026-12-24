// Small helpers shared by the internal pages.
const $ = (sel, root = document) => root.querySelector(sel);

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of children) if (c != null) e.append(c);
  return e;
}

function favImg(url) {
  const img = el('img', { class: 'fav', src: siteIcon(url), alt: '' });
  img.onerror = () => {
    img.replaceWith(el('span', { class: 'fav', html: icon('globe', 18) }));
  };
  return img;
}

function flash(text) {
  let t = $('.toast');
  if (!t) {
    t = el('div', { class: 'toast' });
    document.body.append(t);
  }
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(flash.timer);
  flash.timer = setTimeout(() => t.classList.remove('show'), 2200);
}

function dayLabel(time) {
  const d = new Date(time);
  const today = new Date();
  const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(today) - start(d)) / 86400000);
  if (diff === 0) return 'Bugün';
  if (diff === 1) return 'Dün';
  return d.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function formatBytes(n) {
  if (!n || n < 0) return '?';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(i ? 1 : 0)} ${u[i]}`;
}

function pageHead(title, extra) {
  const head = el('div', { class: 'page-head' }, el('span', { class: 'logo', html: LOGO_SVG }), el('h1', {}, title), el('span', { class: 'grow' }));
  if (extra) head.append(extra);
  return head;
}
