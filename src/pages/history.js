// History page with a timeline: pick a day, see its visits hour by hour, click an hour to filter.
const q = el('input', { type: 'search', id: 'q', placeholder: 'Geçmişte ara' });
const clearAll = el('button', { class: 'btn danger', html: icon('trash', 16) + 'Tümünü temizle' });
const days = el('div', { class: 'tl-days' });
const chart = el('div', { class: 'tl-chart' });
const list = el('div', { class: 'card' });
$('#page').append(pageHead('Geçmiş', el('span', { style: 'display:flex;gap:8px' }, q, clearAll)), days, chart, list);

const style = document.createElement('style');
style.textContent = `
.tl-days { display: flex; gap: 6px; overflow-x: auto; padding: 2px 2px 10px; }
.tl-days button { flex: none; border: 1px solid var(--line); background: var(--card); color: var(--text); border-radius: 99px; padding: 6px 12px; font: inherit; font-size: 12.5px; cursor: pointer; }
.tl-days button.on { background: var(--accent); border-color: transparent; color: #fff; }
.tl-days button small { opacity: .7; margin-left: 4px; }
.tl-chart { display: grid; grid-template-columns: repeat(24, 1fr); gap: 3px; align-items: end; height: 92px; padding: 10px 12px 22px; margin-bottom: 12px; border-radius: 14px; background: var(--card); border: 1px solid var(--line); position: relative; }
.tl-chart .bar { position: relative; height: 100%; display: flex; align-items: flex-end; cursor: pointer; }
.tl-chart .bar i { display: block; width: 100%; min-height: 2px; border-radius: 4px 4px 1px 1px; background: color-mix(in srgb, var(--accent) 55%, transparent); transition: background .15s; }
.tl-chart .bar:hover i, .tl-chart .bar.on i { background: var(--accent); }
.tl-chart .bar span { position: absolute; bottom: -18px; left: 50%; transform: translateX(-50%); font-size: 10px; color: var(--muted); }
`;
document.head.append(style);

let all = [];
let pickDay = null; // 'YYYY-M-D' or null = everything
let pickHour = null;
const dayKey = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

function drawDays() {
  days.textContent = '';
  const counts = new Map();
  for (const h of all) counts.set(dayKey(h.time), (counts.get(dayKey(h.time)) || 0) + 1);
  const allBtn = el('button', { class: pickDay ? '' : 'on' }, 'Hepsi');
  allBtn.onclick = () => {
    pickDay = null;
    pickHour = null;
    draw();
  };
  days.append(allBtn);
  for (let i = 0; i < 14; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = dayKey(d);
    const n = counts.get(key) || 0;
    if (!n) continue;
    const label = i === 0 ? 'Bugün' : i === 1 ? 'Dün' : d.toLocaleDateString('tr-TR', { weekday: 'short', day: 'numeric', month: 'short' });
    const b = el('button', { class: pickDay === key ? 'on' : '' }, label, el('small', {}, String(n)));
    b.onclick = () => {
      pickDay = key;
      pickHour = null;
      draw();
    };
    days.append(b);
  }
}

function drawChart() {
  chart.textContent = '';
  chart.hidden = !pickDay;
  if (!pickDay) return;
  const hours = new Array(24).fill(0);
  for (const h of all) if (dayKey(h.time) === pickDay) hours[new Date(h.time).getHours()]++;
  const max = Math.max(1, ...hours);
  hours.forEach((n, hour) => {
    const b = el('div', { class: 'bar' + (pickHour === hour ? ' on' : ''), title: `${String(hour).padStart(2, '0')}:00 · ${n}` }, el('i', { style: `height:${Math.round((n / max) * 100)}%` }), hour % 3 === 0 ? el('span', {}, String(hour)) : null);
    b.onclick = () => {
      pickHour = pickHour === hour ? null : hour;
      draw();
    };
    chart.append(b);
  });
}

function drawList() {
  list.textContent = '';
  const items = all.filter((h) => (!pickDay || dayKey(h.time) === pickDay) && (pickHour == null || new Date(h.time).getHours() === pickHour));
  if (!items.length) {
    list.append(el('div', { class: 'empty' }, q.value ? 'Eşleşen sonuç yok.' : 'Geçmiş boş.'));
    return;
  }
  let lastDay = '';
  for (const h of items.slice(0, 1500)) {
    const day = dayLabel(h.time);
    if (day !== lastDay) {
      list.append(el('div', { class: 'day' }, day));
      lastDay = day;
    }
    let host = '';
    try {
      host = new URL(h.url).hostname.replace(/^www\./, '');
    } catch {
      host = h.url;
    }
    const row = el('div', { class: 'item' },
      el('span', { class: 'time' }, new Date(h.time).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })),
      favImg(h.url),
      el('a', { href: h.url, title: h.url }, el('span', { class: 't' }, h.title || h.url), el('span', { class: 'h' }, host)),
      el('button', {
        class: 'icon-btn',
        title: 'Geçmişten kaldır',
        html: icon('close', 15),
        onclick: async () => {
          await rota.call('history:delete', h.url, h.time);
          all = all.filter((x) => x !== h);
          row.remove();
        },
      }));
    list.append(row);
  }
}

function draw() {
  drawDays();
  drawChart();
  drawList();
}

async function load() {
  all = await rota.call('history:list', q.value, 5000);
  draw();
}

let timer = null;
q.addEventListener('input', () => {
  clearTimeout(timer);
  timer = setTimeout(load, 150);
});
clearAll.onclick = async () => {
  if (!confirm('Tüm tarama geçmişi silinsin mi?')) return;
  await rota.call('history:clear', 0);
  load();
};
load();
