// Time spent on each site (Settings → Privacy → Site kullanım süreleri).
const clear = el('button', { class: 'btn', html: icon('trash', 16) + 'Verileri sil' });
const sum = el('div', { class: 'sum' });
const week = el('div', { class: 'card week' });
const pick = el('div', { class: 'tabs2' });
const list = el('div', { class: 'card' });
const hint = el('p', { class: 'hint2' }, 'Bir siteye günlük süre sınırı koyarsan, süre dolunca Rota haber verir ve sekmeyi kapatmayı önerir. Engellemez; karar senin.');
$('#page').append(pageHead('Site kullanım süreleri', clear), sum, week, pick, list);

let data = null;
let mode = 'today';

function dur(sec) {
  const m = Math.round(sec / 60);
  if (m < 1) return '<1 dk';
  if (m < 60) return `${m} dk`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} sa ${m % 60} dk` : `${h} sa`;
}

function dayName(t, i) {
  if (i === 6) return 'Bugün';
  return new Date(t).toLocaleDateString(document.documentElement.lang || 'tr-TR', { weekday: 'short' });
}

function render() {
  sum.textContent = '';
  week.textContent = '';
  pick.textContent = '';
  list.textContent = '';
  const today = data.days[6].total;
  const weekTotal = data.days.reduce((a, d) => a + d.total, 0);
  const top = data.today[0];
  sum.append(
    el('div', { class: 'card tile' }, el('div', { class: 'l' }, 'Bugün'), el('div', { class: 'n' }, dur(today))),
    el('div', { class: 'card tile' }, el('div', { class: 'l' }, 'Son 7 gün'), el('div', { class: 'n' }, dur(weekTotal))),
    el('div', { class: 'card tile' }, el('div', { class: 'l' }, 'Bugün en çok'), el('div', { class: 'n', style: 'font-size:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis' }, top ? top.host : '—')));
  const max = Math.max(60, ...data.days.map((d) => d.total));
  data.days.forEach((d, i) => {
    week.append(el('div', { class: 'day' + (i === 6 ? ' today' : '') },
      el('b', {}, d.total ? dur(d.total) : ''),
      el('div', { class: 'slot' }, el('div', { class: 'bar', style: `height:${Math.max(2, (d.total / max) * 100)}%;animation-delay:${i * 40}ms` })),
      el('small', {}, dayName(d.date, i))));
  });
  for (const [k, label] of [['today', 'Bugün'], ['week', 'Son 7 gün']]) {
    pick.append(el('button', { class: 'btn' + (mode === k ? ' primary' : ''), onclick: () => { mode = k; render(); } }, label));
  }
  const rows = data[mode];
  if (!rows.length) {
    list.append(el('div', { class: 'empty' }, 'Henüz sayılan bir şey yok. Rota, önündeki sekmede hangi sitenin açık olduğunu 15 saniyede bir not eder; bilgisayarın başında değilsen (video izlemiyorsan) saymaz. Gizli pencereler hiç sayılmaz, veriler yalnızca bu bilgisayarda durur.'));
    return;
  }
  const top1 = rows[0].seconds;
  const limits = data.limits || {};
  rows.forEach((r, i) => {
    const lim = limits[r.host] || 0;
    const sel = el('select', { title: 'Günlük süre sınırı' }, ...[[0, 'Sınır yok'], [15, '15 dk'], [30, '30 dk'], [60, '1 sa'], [120, '2 sa'], [180, '3 sa']].map(([v, t]) => el('option', { value: String(v) }, t)));
    if (lim && ![15, 30, 60, 120, 180].includes(lim)) sel.append(el('option', { value: String(lim) }, dur(lim * 60)));
    sel.value = String(lim);
    sel.classList.toggle('on', !!lim);
    sel.onchange = () => rota.call('usage:limit', r.host, Number(sel.value)).then(load);
    const over = mode === 'today' && lim && r.seconds >= lim * 60;
    list.append(el('div', { class: 'row' }, favImg('https://' + r.host + '/'),
      el('div', { class: 'name', title: r.host }, r.host),
      el('div', { class: 'track' }, el('div', { class: 'fill' + (over ? ' over' : ''), style: `width:${(r.seconds / top1) * 100}%;animation-delay:${i * 30}ms` })),
      el('div', { class: 't' }, dur(r.seconds)), sel));
  });
  list.after(hint);
}

async function load() {
  data = await rota.call('usage:summary');
  render();
}

clear.onclick = () => rota.call('usage:clear').then(load);
load();
setInterval(load, 60000);
