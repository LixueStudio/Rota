// Command palette: one box to jump to a tab, bookmark, history entry or browser command.
const q = document.getElementById('q');
const list = document.getElementById('list');
document.getElementById('sic').innerHTML = icon('search', 18);

let data = { tabs: [], commands: [], bookmarks: [], history: [] };
let rows = [];
let sel = 0;

const norm = (s) => (s || '').toLocaleLowerCase('tr');

// Every word must appear somewhere; earlier and title matches rank higher.
function score(text, words) {
  const t = norm(text);
  let total = 0;
  for (const w of words) {
    const i = t.indexOf(w);
    if (i < 0) return -1;
    total += i === 0 ? 3 : 1;
  }
  return total;
}

function pick(items, words, textOf, limit) {
  if (!words.length) return items.slice(0, limit);
  return items
    .map((it) => ({ it, s: score(textOf(it), words) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.it);
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function build() {
  const text = q.value.trim();
  const words = norm(text).split(/\s+/).filter(Boolean);
  rows = [];
  const groups = [
    ['Açık sekmeler', pick(data.tabs, words, (t) => t.title + ' ' + t.url, words.length ? 8 : 12).map((t) => ({ kind: 'tab', id: t.id, title: t.title, sub: hostOf(t.url), ws: t.ws, badge: t.active ? 'şu an açık' : '', icon: 'globe', url: t.url }))],
    ['Komutlar', pick(data.commands, words, (c) => c.label, words.length ? 6 : 0).map((c) => ({ kind: 'command', id: c.id, title: c.label, key: c.key, icon: 'sparkle' }))],
    ['Yer imleri', words.length ? pick(data.bookmarks, words, (b) => b.title + ' ' + b.url, 5).map((b) => ({ kind: 'url', url: b.url, title: b.title, sub: hostOf(b.url), icon: 'star' })) : []],
    ['Geçmiş', words.length ? pick(data.history, words, (h) => h.title + ' ' + h.url, 5).map((h) => ({ kind: 'url', url: h.url, title: h.title, sub: hostOf(h.url), icon: 'history' })) : []],
  ];
  if (text) groups.push(['Ara', [{ kind: 'search', text, title: `"${text}" için ara`, icon: 'search' }]]);

  list.textContent = '';
  for (const [name, items] of groups) {
    if (!items.length) continue;
    const g = document.createElement('div');
    g.className = 'group';
    g.textContent = name;
    list.append(g);
    for (const item of items) {
      const index = rows.length;
      rows.push(item);
      const r = document.createElement('div');
      r.className = 'row';
      r.dataset.i = index;
      if (item.ws) {
        const w = document.createElement('span');
        w.className = 'ws';
        w.textContent = item.ws;
        r.append(w);
      } else {
        r.insertAdjacentHTML('beforeend', icon(item.icon, 17));
      }
      const t = document.createElement('span');
      t.className = 't';
      t.textContent = item.title || item.url || '';
      r.append(t);
      if (item.sub) {
        const u = document.createElement('span');
        u.className = 'u';
        u.textContent = item.sub;
        r.append(u);
      }
      if (item.badge) {
        const b = document.createElement('span');
        b.className = 'badge';
        b.textContent = item.badge;
        r.append(b);
      }
      if (item.key) {
        const k = document.createElement('span');
        k.className = 'k';
        k.textContent = item.key;
        r.append(k);
      }
      r.addEventListener('mousemove', () => select(index, false));
      r.addEventListener('mousedown', (e) => {
        e.preventDefault();
        choose(index);
      });
      list.append(r);
    }
  }
  if (!rows.length) {
    const e = document.createElement('div');
    e.className = 'empty';
    e.textContent = 'Sonuç yok';
    list.append(e);
  }
  select(0, true);
  requestAnimationFrame(() => ui.send('palette:size', Math.min(480, document.querySelector('.top').offsetHeight + list.scrollHeight + 2) + 24));
}

function select(i, scroll) {
  if (!rows.length) return;
  sel = (i + rows.length) % rows.length;
  for (const r of list.querySelectorAll('.row')) r.classList.toggle('sel', Number(r.dataset.i) === sel);
  const cur = list.querySelector('.row.sel');
  if (scroll && cur) cur.scrollIntoView({ block: 'nearest' });
}

function choose(i) {
  const item = rows[i];
  if (item) ui.send('palette:pick', item);
}

q.addEventListener('input', build);
q.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    select(sel + 1, true);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    select(sel - 1, true);
  } else if (e.key === 'Enter') {
    e.preventDefault();
    choose(sel);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    ui.send('palette:close');
  }
});

ui.on('palette:data', (payload) => {
  data = payload;
  document.body.classList.toggle('dark', !!payload.dark);
  q.value = '';
  build();
  q.focus();
  document.body.classList.remove('enter');
  void document.body.offsetWidth;
  document.body.classList.add('enter');
});
