// Bookmark manager.
const q = el('input', { type: 'search', id: 'q', placeholder: 'Yer imlerinde ara' });
const importBtn = el('a', { class: 'btn', href: 'rota://settings/#import', html: icon('download', 16) + 'İçe aktar' });
const list = el('div', { class: 'card' });
$('#page').append(pageHead('Yer imleri', el('span', { style: 'display:flex;gap:8px' }, q, importBtn)), list);

async function load() {
  const all = await rota.call('bookmarks:list');
  const term = q.value.toLocaleLowerCase('tr');
  const items = all.filter((b) => !term || b.title.toLocaleLowerCase('tr').includes(term) || b.url.toLowerCase().includes(term));
  list.textContent = '';
  if (!items.length) {
    list.append(el('div', { class: 'empty' }, term ? 'Eşleşen yer imi yok.' : 'Henüz yer imin yok. Bir sayfadayken ★ simgesine bas veya Ctrl+D kullan.'));
    return;
  }
  const groups = new Map();
  for (const b of items) {
    const f = b.folder || '';
    if (!groups.has(f)) groups.set(f, []);
    groups.get(f).push(b);
  }
  const names = [...groups.keys()].sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b, 'tr')));
  for (const f of names) {
    list.append(el('div', { class: 'folder', html: icon('folder', 16) }, f || 'Yer imleri çubuğu'));
    for (const b of groups.get(f)) list.append(row(b));
  }
}

function row(b) {
  const r = el('div', { class: 'item' });
  const view = () => {
    r.textContent = '';
    r.append(favImg(b.url),
      el('a', { href: b.url, title: b.url }, el('div', { class: 'ellipsis' }, b.title), el('div', { class: 'u ellipsis' }, b.url)),
      el('button', { class: 'icon-btn', title: 'Düzenle', html: icon('edit', 15), onclick: edit }),
      el('button', {
        class: 'icon-btn',
        title: 'Sil',
        html: icon('trash', 15),
        onclick: async () => {
          await rota.call('bookmarks:remove', b.id);
          r.remove();
        },
      }));
  };
  const edit = () => {
    const t = el('input', { type: 'text', value: b.title });
    const u = el('input', { type: 'url', value: b.url });
    const ok = el('button', { class: 'btn primary' }, 'Kaydet');
    const cancel = el('button', { class: 'btn' }, 'Vazgeç');
    ok.onclick = async () => {
      b.title = t.value.trim() || b.title;
      b.url = u.value.trim() || b.url;
      await rota.call('bookmarks:update', b.id, { title: b.title, url: b.url });
      view();
    };
    cancel.onclick = view;
    r.textContent = '';
    r.append(el('div', { class: 'edit' }, t, u, ok, cancel));
    t.focus();
  };
  view();
  return r;
}

q.addEventListener('input', load);
load();
