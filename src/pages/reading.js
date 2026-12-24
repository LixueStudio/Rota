// Reading list: pages saved to read later.
let filter = 'unread';
const tabs = el('div', { class: 'tabs' });
const list = el('div', { class: 'card' });
$('#page').append(pageHead('Okuma listesi'), tabs, list);

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function renderTabs(items) {
  tabs.textContent = '';
  const unread = items.filter((i) => !i.read).length;
  for (const [id, label] of [['unread', `Okunmadı (${unread})`], ['read', `Okundu (${items.length - unread})`], ['all', 'Hepsi']]) {
    tabs.append(el('button', { class: filter === id ? 'on' : '', onclick: () => { filter = id; load(); } }, label));
  }
}

function row(r) {
  const link = el('a', { href: r.url, title: r.url },
    el('div', { class: 't ellipsis' }, r.title),
    el('div', { class: 'meta ellipsis' }, `${hostOf(r.url)} · ${dayLabel(r.added)}`));
  link.addEventListener('click', () => rota.call('reading:read', r.id, true));
  return el('div', { class: 'item' + (r.read ? ' read' : '') }, favImg(r.url), link,
    el('button', {
      class: 'icon-btn',
      title: r.read ? 'Okunmadı olarak işaretle' : 'Okundu olarak işaretle',
      html: icon(r.read ? 'reload' : 'star', 16),
      onclick: async () => {
        await rota.call('reading:read', r.id, !r.read);
        load();
      },
    }),
    el('button', {
      class: 'icon-btn',
      title: 'Listeden kaldır',
      html: icon('trash', 16),
      onclick: async () => {
        await rota.call('reading:remove', r.id);
        load();
      },
    }));
}

async function load() {
  const items = await rota.call('reading:list');
  renderTabs(items);
  const shown = items.filter((i) => filter === 'all' || (filter === 'read' ? i.read : !i.read));
  list.textContent = '';
  if (!shown.length) {
    list.append(el('div', { class: 'empty' }, filter === 'unread'
      ? 'Okunacak bir şey yok. Bir sayfadayken menüden "Okuma listesine ekle" de ya da bir bağlantıya sağ tıkla.'
      : 'Liste boş.'));
    return;
  }
  for (const r of shown) list.append(row(r));
}

load();
