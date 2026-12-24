// Address bar suggestion list, drawn in its own small view above the page.
const list = document.getElementById('list');

function highlight(text, query) {
  const span = document.createElement('span');
  span.className = 't';
  const i = query ? text.toLocaleLowerCase('tr').indexOf(query.toLocaleLowerCase('tr')) : -1;
  if (i < 0) {
    span.textContent = text;
    return span;
  }
  span.append(text.slice(0, i));
  const b = document.createElement('b');
  b.textContent = text.slice(i, i + query.length);
  span.append(b, text.slice(i + query.length));
  return span;
}

const card = document.getElementById('card');

let cardShownAt = 0;
ui.on('hover:render', ({ title, url, thumb, asleep, active, audible, muted, group, dark, mem }) => {
  document.body.classList.toggle('dark', !!dark);
  list.hidden = true;
  // Opening: a springy pop. Moving from one tab to the next: a short slide.
  const hop = !card.hidden && Date.now() - cardShownAt < 1500;
  card.hidden = false;
  card.classList.remove('in', 'hop');
  void card.offsetWidth;
  card.classList.add(hop ? 'hop' : 'in');
  cardShownAt = Date.now();
  const shot = document.getElementById('card-shot');
  const img = document.getElementById('card-img');
  shot.hidden = !thumb;
  shot.classList.toggle('asleep', !!asleep);
  if (thumb) img.src = thumb;
  const badge = document.getElementById('card-badge');
  const label = muted ? '🔇 sessiz' : audible ? '🔊 ses çalıyor' : asleep ? '💤 uyuyor' : '';
  badge.hidden = !label;
  badge.textContent = label;
  document.getElementById('card-title').textContent = title;
  let host = url;
  try {
    host = new URL(url).hostname.replace(/^www\./, '') || url;
  } catch {
    host = url;
  }
  const grp = document.getElementById('card-grp');
  grp.hidden = !group;
  if (group) {
    grp.style.background = group.color;
    grp.title = group.name;
  }
  document.getElementById('card-host').textContent = host + (group ? ' · ' + group.name : '') + (asleep && !thumb ? ' · uyuyor (bellek kullanmıyor)' : active ? ' · şu an açık' : '') + (mem ? ` · ${mem} MB` : '');
  document.getElementById('card-host').classList.toggle('heavy', mem >= 700);
});

ui.on('suggest:render', ({ items, selected, query, dark }) => {
  document.body.classList.toggle('dark', !!dark);
  card.hidden = true;
  list.hidden = false;
  list.textContent = '';
  items.forEach((item, i) => {
    const row = document.createElement('div');
    row.className = 'row' + (i === selected ? ' sel' : '');
    let iconHtml = icon('search');
    if (item.type === 'calc') iconHtml = icon('sparkle');
    else if (item.type === 'bookmark') iconHtml = icon('star');
    else if (item.type === 'history') iconHtml = icon('history');
    else if (item.type === 'url') iconHtml = icon('globe');
    else if (item.type === 'clip') iconHtml = icon('copy');
    row.innerHTML = iconHtml;
    row.append(highlight(item.title || item.url, query));
    if (item.type === 'history' || item.type === 'bookmark' || item.type === 'clip') {
      const u = document.createElement('span');
      u.className = 'u';
      u.textContent = item.url.replace(/^https?:\/\/(www\.)?/, '');
      row.append(u);
    }
    row.addEventListener('mousedown', (e) => {
      e.preventDefault();
      ui.send('suggest:pick', item);
    });
    list.append(row);
  });
});
