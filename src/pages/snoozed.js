// Tabs put away with "Sonra hatırlat" (right-click a tab). They open again by themselves.
const clear = el('button', { class: 'btn', html: icon('trash', 16) + 'Tümünü sil' });
const list = el('div', { class: 'card' });
$('#page').append(pageHead('Ertelenen sekmeler', clear), list);

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

async function load() {
  const items = await rota.call('snooze:list');
  list.textContent = '';
  if (!items.length) {
    list.append(el('div', { class: 'empty' }, 'Ertelenen sekme yok. Bir sekmeye sağ tıklayıp “Sonra hatırlat”ı seçersen sekme kapanır ve seçtiğin zamanda kendiliğinden geri açılır.'));
    return;
  }
  for (const s of items) {
    const open = el('a', { href: s.url, title: s.url }, s.title || hostOf(s.url));
    open.onclick = (e) => {
      e.preventDefault();
      rota.call('snooze:open', s.id).then(load);
    };
    list.append(el('div', { class: 'item' }, favImg(s.url),
      el('div', { class: 'grow' }, open, el('small', {}, hostOf(s.url))),
      el('span', { class: 'when', title: 'Geri geleceği zaman' }, s.when),
      el('button', { class: 'btn', onclick: () => rota.call('snooze:open', s.id).then(load) }, 'Şimdi aç'),
      el('button', { class: 'icon-btn', title: 'Sil', html: icon('close', 15), onclick: () => rota.call('snooze:remove', s.id).then(load) })));
  }
}

clear.onclick = () => rota.call('snooze:remove', null).then(load);
load();
setInterval(load, 60000);
