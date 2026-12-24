// Tabs that were closed automatically after hours without use (Settings → Tabs).
const clear = el('button', { class: 'btn', html: icon('trash', 16) + 'Arşivi temizle' });
const list = el('div', { class: 'card' });
$('#page').append(pageHead('Arşivlenen sekmeler', clear), list);

async function load() {
  const items = await rota.call('archive:list');
  list.textContent = '';
  if (!items.length) {
    list.append(el('div', { class: 'empty' }, 'Arşiv boş. Ayarlar → Sekmeler → "Dokunulmayan sekmeleri arşivle" açıkken, uzun süre bakmadığın sekmeler buraya kaldırılır.'));
    return;
  }
  for (const a of items) {
    const open = el('a', { href: a.url, title: a.url }, a.title || a.url);
    open.onclick = (e) => {
      e.preventDefault();
      rota.call('tab:openUrl', a.url);
      rota.call('archive:remove', a.url).then(load);
    };
    list.append(el('div', { class: 'item' }, favImg(a.url),
      el('div', { class: 'grow' }, open, el('small', {}, `${a.url} · ${dayLabel(a.at)} ${new Date(a.at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`)),
      el('button', { class: 'icon-btn', title: 'Arşivden sil', html: icon('close', 15), onclick: () => rota.call('archive:remove', a.url).then(load) })));
  }
}

clear.onclick = () => rota.call('archive:remove', null).then(load);
load();
