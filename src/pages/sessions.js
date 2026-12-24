// Saved sessions: keep a set of open tabs under a name and reopen them later.
const name = el('input', { type: 'text', placeholder: 'Oturum adı (örn. Ödev araştırması)' });
const saveBtn = el('button', { class: 'btn primary', html: icon('plus', 16) + 'Bu penceredeki sekmeleri kaydet' });
const list = el('div', { class: 'card' });
$('#page').append(
  pageHead('Kayıtlı oturumlar'),
  el('p', { class: 'note' }, 'Açık sekmelerini bir adla kaydet; sonra tek tıkla hepsini yeni bir pencerede yeniden aç. Sekmeler açılırken uyur, tıkladıkça yüklenir.'),
  el('div', { class: 'card' }, el('div', { class: 'save' }, name, saveBtn)),
  list,
);

saveBtn.onclick = async () => {
  const id = await rota.call('sessions:save', name.value);
  if (!id) return flash('Kaydedilecek açık bir site sekmesi yok');
  name.value = '';
  flash('Oturum kaydedildi');
  load();
};
name.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') saveBtn.click();
});

async function load() {
  const items = await rota.call('sessions:list');
  list.textContent = '';
  if (!items.length) {
    list.append(el('div', { class: 'empty' }, 'Henüz kayıtlı oturum yok.'));
    return;
  }
  for (const s of items) {
    list.append(el('div', { class: 'sess' },
      el('span', { class: 'ico', html: icon('folder', 20) }),
      el('div', { class: 'grow', style: 'min-width:0' },
        el('div', { class: 'name ellipsis' }, s.name),
        el('div', { class: 'meta ellipsis' }, `${s.count} sekme · ${dayLabel(s.created)} · ${s.sample.join(', ')}`)),
      el('button', {
        class: 'btn primary',
        onclick: async () => {
          await rota.call('sessions:open', s.id);
        },
      }, 'Aç'),
      el('button', {
        class: 'icon-btn',
        title: 'Sil',
        html: icon('trash', 16),
        onclick: async () => {
          if (!confirm(`"${s.name}" oturumu silinsin mi?`)) return;
          await rota.call('sessions:delete', s.id);
          load();
        },
      })));
  }
}

// Automatic backups: written every 30 s while something changes (last five kept).
const backups = el('div', { class: 'card' });
$('#page').append(backups);
async function loadBackups() {
  const items = await rota.call('backups:list');
  backups.textContent = '';
  backups.append(el('h2', {}, 'Otomatik yedekler'), el('p', { class: 'note', style: 'margin:0 14px 10px' }, 'Rota açık pencereleri, sekme gruplarını ve çalışma alanlarını 30 saniyede bir sessizce yedekler. Bir çökmeden sonra sekmeler kendiliğinden geri gelir; istersen buradan daha eski bir hâli de açabilirsin.'));
  if (!items.length) {
    backups.append(el('div', { class: 'empty' }, 'Henüz yedek yok.'));
    return;
  }
  for (const b of items) {
    backups.append(el('div', { class: 'sess' },
      el('span', { class: 'ico', html: icon('history', 20) }),
      el('div', { class: 'grow', style: 'min-width:0' },
        el('div', { class: 'name ellipsis' }, new Date(b.at).toLocaleString()),
        el('div', { class: 'meta ellipsis' }, `${b.windows} pencere · ${b.tabs} sekme${b.groups ? ` · ${b.groups} grup` : ''} · ${b.sample.join(', ')}`)),
      el('button', { class: 'btn', onclick: async () => flash(`${await rota.call('backups:restore', b.slot)} sekme açıldı`) }, 'Aç')));
  }
}

load();
loadBackups();
