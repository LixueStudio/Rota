// Extensions page: installed extensions (on/off, popup, options, update, remove), install by id
// or store link, and a few popular picks. Installing is done by Rota's own CRX3 installer.
const STORE = 'https://chromewebstore.google.com/';
const PICKS = [
  ['Dark Reader', 'Her siteyi karanlık temaya çevirir', 'eimadpbcbfnmbkopoojfekhnkhdbieeh'],
  ['uBlock Origin Lite', 'Ek reklam engelleyici', 'ddkjiahejlhfcafbddmgiahcphecmpfh'],
  ['Google Çeviri', 'Seçili metni çevirir', 'aapbdbdomjkkjkaonfhkkikfgjllcleb'],
  ['Return YouTube Dislike', 'YouTube beğenmeme sayısını gösterir', 'gebbhagfogifgggkldgodflihgfeippi'],
  ['SponsorBlock', 'YouTube videolarındaki sponsor kısımlarını atlar', 'mnjggcdmjocbbbhaepdhchncahnbgone'],
  ['Grammarly', 'İngilizce yazım ve dilbilgisi denetimi', 'kbfnbcaeplbcioakkpcpgfkobkghlhen'],
];

const updateBtn = el('button', { class: 'btn', html: icon('reload', 16) + 'Güncellemeleri denetle' });
const storeBtn = el('button', { class: 'btn primary', html: icon('plus', 16) + 'Web Mağazası’nı aç' });
const idInput = el('input', { type: 'text', class: 'grow', placeholder: 'Mağaza bağlantısı ya da eklenti kimliği yapıştır', spellcheck: 'false' });
const idBtn = el('button', { class: 'btn primary' }, 'Kur');
const list = el('div', { class: 'card' });
const picks = el('div', { class: 'card' });
$('#page').append(
  pageHead('Eklentiler', el('span', { style: 'display:flex;gap:8px' }, updateBtn, storeBtn)),
  el('p', { class: 'note' }, 'Chrome Web Mağazası’nda bir eklentinin sayfasını aç ve sağ üstteki mavi "Rota’ya Ekle" düğmesine bas — ya da bağlantısını aşağıya yapıştır. Rota paketi Google’dan indirir, imzasını doğrular ve izinleri gösterip onayını ister. Eklentilerin simgeleri araç çubuğunda görünür; simgeye tıklayınca penceresi açılır. Eklentiler gizli pencerelerde çalışmaz.'),
  el('div', { class: 'card', style: 'display:flex;gap:8px;padding:12px' }, idInput, idBtn),
  list,
  picks,
);

const open = (url) => rota.call('extensions:open', url);
storeBtn.onclick = () => open(STORE);

async function install(id) {
  idBtn.disabled = true;
  flash('Eklenti indiriliyor…');
  try {
    const r = await rota.call('extensions:install', id);
    if (r && r.ok) {
      flash(`"${r.name}" kuruldu`);
      idInput.value = '';
    }
  } catch (err) {
    flash(String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
  }
  idBtn.disabled = false;
  load();
}
idBtn.onclick = () => idInput.value.trim() && install(idInput.value.trim());
idInput.onkeydown = (e) => {
  if (e.key === 'Enter') idBtn.click();
};

updateBtn.onclick = async () => {
  updateBtn.disabled = true;
  flash('Güncellemeler denetleniyor…');
  try {
    const done = await rota.call('extensions:update');
    flash(done && done.length ? `Güncellendi: ${done.join(', ')}` : 'Eklentiler güncel');
  } catch {
    flash('Güncelleme denetlenemedi');
  }
  updateBtn.disabled = false;
  load();
};

function row(x) {
  const ico = el('span', { class: 'ico' });
  if (x.icon) ico.append(el('img', { src: x.icon, alt: '' }));
  else ico.innerHTML = icon('sparkle', 22);
  const acts = el('div', { class: 'acts' });
  if (x.enabled && x.popup) acts.append(el('button', { class: 'btn', onclick: () => rota.call('extensions:popup', x.id, x.popup) }, 'Aç'));
  if (x.enabled && x.options) acts.append(el('button', { class: 'btn', onclick: () => open(`chrome-extension://${x.id}/${x.options.replace(/^\//, '')}`) }, 'Ayarlar'));
  acts.append(el('button', { class: 'btn', title: 'Güncellemeleri denetle', onclick: async (e) => {
    e.currentTarget.disabled = true;
    const done = await rota.call('extensions:update', x.id).catch(() => null);
    flash(done && done.length ? 'Güncellendi' : 'Bu eklenti güncel');
    load();
  } }, el('span', { html: icon('reload', 14) })));
  acts.append(el('button', { class: 'btn', onclick: () => open(`${STORE}detail/${x.id}`) }, 'Mağazada gör'));
  acts.append(el('button', {
    class: 'btn danger',
    onclick: async () => {
      if (!confirm(`"${x.name}" kaldırılsın mı?`)) return;
      await rota.call('extensions:remove', x.id);
      flash('Eklenti kaldırıldı');
      load();
    },
  }, 'Kaldır'));
  const sw = el('input', { type: 'checkbox' });
  sw.checked = x.enabled;
  sw.onchange = async () => {
    await rota.call('extensions:enable', x.id, sw.checked);
    flash(sw.checked ? 'Eklenti açıldı' : 'Eklenti kapatıldı');
    load();
  };
  return el('div', { class: 'ext' + (x.enabled ? '' : ' off') }, ico,
    el('div', { class: 'grow', style: 'min-width:0' },
      el('div', { class: 'name ellipsis' }, x.name, ' ', el('span', { class: 'ver' }, x.version)),
      el('div', { class: 'desc ellipsis', title: x.description }, x.description)),
    acts,
    el('label', { class: 'switch', title: x.enabled ? 'Kapat' : 'Aç' }, sw, el('span')));
}

async function load() {
  const items = await rota.call('extensions:list');
  list.textContent = '';
  if (!items.length) list.append(el('div', { class: 'empty' }, 'Henüz eklenti yok.'));
  for (const x of items) list.append(row(x));

  picks.textContent = '';
  picks.append(el('h2', {}, 'Popüler eklentiler'));
  const grid = el('div', { class: 'picks' });
  const have = new Set(items.map((x) => x.id));
  for (const [name, desc, id] of PICKS) {
    if (have.has(id)) continue;
    const a = el('a', { class: 'pick', href: '#' }, el('span', { html: icon('sparkle', 20) }), el('span', { class: 'grow' }, name, el('small', {}, desc)), el('span', { class: 'btn' }, 'Kur'));
    a.onclick = (e) => {
      e.preventDefault();
      install(id);
    };
    grid.append(a);
  }
  if (!grid.children.length) grid.append(el('span', { class: 'note' }, 'Önerilen eklentilerin hepsi kurulu.'));
  picks.append(grid);
}

load();
