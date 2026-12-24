// AI research desk: pick tabs (or a whole group), the local model compares them in one table.
const pre = new Set((new URLSearchParams(location.search).get('tabs') || '').split(',').filter(Boolean).map(Number));
const picked = new Set();
const grid = el('div', { class: 'tabs' });
const focus = el('input', { type: 'text', placeholder: 'Neye göre karşılaştırılsın? (isteğe bağlı — ör. fiyat ve pil ömrü)' });
const go = el('button', { class: 'btn primary', html: icon('sparkle', 16) + 'Karşılaştır' });
const count = el('span', { class: 'note', style: 'margin:0' });
const result = el('div', { class: 'card', hidden: true });
$('#page').append(
  pageHead('Araştırma masası'),
  el('p', { class: 'note' }, 'Karşılaştırmak istediğin 2-6 sekmeyi seç. Bilgisayarındaki yapay zekâ sayfaları okuyup tek bir tabloda yan yana koyar; hiçbir şey internete gönderilmez.'),
  el('div', { class: 'card' }, grid, el('div', { class: 'bar' }, focus, count, go)),
  result,
);

function refresh() {
  count.textContent = `${picked.size} sekme seçili`;
  go.disabled = picked.size < 2 || picked.size > 6;
  for (const c of grid.children) c.classList.toggle('on', picked.has(Number(c.dataset.id)));
}

async function load() {
  const { tabs, ai } = await rota.call('research:tabs');
  grid.textContent = '';
  if (!ai || !ai.ok || !ai.model) {
    grid.append(el('div', { class: 'note', style: 'padding:10px' }, 'Bu özellik yerel yapay zekâ ile çalışır ve o kurulu değil. Ayarlar → Yapay zekâ bölümünden kurabilirsin.'));
  }
  for (const t of tabs) {
    if (pre.size ? pre.has(t.id) : false) picked.add(t.id);
    const box = el('input', { type: 'checkbox' });
    box.checked = picked.has(t.id);
    const row = el('label', { class: 'tab', 'data-id': String(t.id) }, box,
      el('div', { class: 't' },
        el('b', {}, t.group ? el('span', { class: 'grp', style: `background:${t.group.color}` }, t.group.name) : '', t.title || t.url),
        el('small', {}, t.url)));
    box.onchange = () => {
      if (box.checked) picked.add(t.id);
      else picked.delete(t.id);
      refresh();
    };
    grid.append(row);
  }
  // One tab picked from its menu: also pick the others in its group, if any.
  if (pre.size === 1) {
    const one = tabs.find((t) => pre.has(t.id));
    if (one && one.group) for (const t of tabs) if (t.group && t.group.id === one.group.id) picked.add(t.id);
    for (const c of grid.children) c.querySelector('input').checked = picked.has(Number(c.dataset.id));
  }
  if (!tabs.length) grid.append(el('div', { class: 'note', style: 'padding:10px' }, 'Bu pencerede web sekmesi yok.'));
  refresh();
}

go.onclick = async () => {
  go.disabled = true;
  result.hidden = false;
  result.textContent = '';
  result.append(el('div', { class: 'wait' }, `${picked.size} sayfa okunuyor ve karşılaştırılıyor — yerel modelle bu bir dakika sürebilir`));
  const r = await rota.call('research:compare', [...picked], focus.value.trim()).catch((e) => ({ error: String(e.message || e) }));
  result.textContent = '';
  go.disabled = false;
  if (r.error) {
    result.append(el('div', { class: 'wait', style: 'animation:none' }, r.error));
    return;
  }
  const head = el('tr', {}, el('th', {}, ''), ...r.items.map((it) => el('th', {}, el('a', { href: it.url, title: it.url, target: '_blank' }, it.name))));
  const body = r.criteria.map((c, k) => el('tr', {}, el('th', {}, c), ...r.items.map((it) => el('td', {}, it.values[k]))));
  result.append(el('h2', {}, 'Karşılaştırma'), el('div', { class: 'table-wrap' }, el('table', {}, el('thead', {}, head), el('tbody', {}, ...body))));
  if (r.summary) result.append(el('h2', {}, 'Sonuç'), el('div', { class: 'summary' }, r.summary));
  const copy = el('button', { class: 'btn', html: icon('copy', 16) + 'Tabloyu kopyala (Markdown)' });
  copy.onclick = async () => {
    const md = [`| | ${r.items.map((i) => i.name).join(' | ')} |`, `|---|${r.items.map(() => '---').join('|')}|`, ...r.criteria.map((c, k) => `| ${c} | ${r.items.map((i) => String(i.values[k]).replace(/\|/g, '/')).join(' | ')} |`)].join('\n');
    await navigator.clipboard.writeText(md + (r.summary ? `\n\n${r.summary}` : ''));
    flash('Tablo kopyalandı');
  };
  result.append(el('div', { class: 'bar' }, copy));
};

load();
