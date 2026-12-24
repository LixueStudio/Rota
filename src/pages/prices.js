// Price history of products seen while browsing (stored only on this PC).
const clear = el('button', { class: 'btn', html: icon('trash', 16) + 'Hepsini sil' });
const list = el('div', { class: 'card' });
$('#page').append(pageHead('Fiyat geçmişi', clear), list);

const money = (v, c) => `${Number(v).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} ${c === 'TRY' ? '₺' : c || ''}`.trim();

function spark(points) {
  const ps = points.map((p) => p.p);
  const min = Math.min(...ps);
  const max = Math.max(...ps);
  const w = 140;
  const h = 38;
  const xy = ps.map((v, i) => [ps.length === 1 ? w / 2 : (i / (ps.length - 1)) * (w - 6) + 3, max === min ? h / 2 : h - 4 - ((v - min) / (max - min)) * (h - 8)]);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('class', 'spark');
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  line.setAttribute('points', xy.map((p) => p.join(',')).join(' '));
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', 'var(--accent)');
  line.setAttribute('stroke-width', '2');
  line.setAttribute('stroke-linejoin', 'round');
  svg.append(line);
  for (const [x, y] of xy.slice(-1)) {
    const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    dot.setAttribute('cx', x);
    dot.setAttribute('cy', y);
    dot.setAttribute('r', 3);
    dot.setAttribute('fill', 'var(--accent)');
    svg.append(dot);
  }
  return svg;
}

async function load() {
  const items = await rota.call('prices:list');
  list.textContent = '';
  if (!items.length) {
    list.append(el('div', { class: 'empty' }, 'Henüz kayıtlı ürün yok. Alışveriş sitelerinde bir ürün sayfası açtığında fiyatı burada birikir; tekrar baktığında fiyatın düşüp düşmediğini görürsün. Kayıtlar yalnızca bu bilgisayarda tutulur.'));
    return;
  }
  for (const it of items) {
    const ps = it.points.map((p) => p.p);
    const now = ps[ps.length - 1];
    const first = ps[0];
    const diff = now - first;
    const a = el('a', { href: it.url, title: it.url }, it.title || it.url);
    a.onclick = (e) => {
      e.preventDefault();
      rota.call('tab:openUrl', it.url);
    };
    const meta = ps.length > 1
      ? `En düşük ${money(Math.min(...ps), it.currency)} · en yüksek ${money(Math.max(...ps), it.currency)} · ${it.points.length} gün`
      : `İlk görülme: ${it.points[0].d}`;
    list.append(el('div', { class: 'item' }, favImg(it.url),
      el('div', { class: 'grow' }, a, el('small', {}, meta)),
      spark(it.points),
      el('div', { class: 'now ' + (diff < 0 ? 'down' : diff > 0 ? 'up' : '') }, money(now, it.currency), diff ? el('small', {}, `${diff < 0 ? '▼' : '▲'} ${money(Math.abs(diff), it.currency)}`) : null),
      el('button', { class: 'icon-btn', title: 'Sil', html: icon('close', 15), onclick: () => rota.call('prices:remove', it.url).then(load) })));
  }
}

clear.onclick = () => rota.call('prices:remove', null).then(load);
load();
