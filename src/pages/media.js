// "All media on this page": pictures, videos and sounds of a tab, downloaded in one go.
const tabId = Number(new URLSearchParams(location.search).get('tab'));
const info = el('span', { class: 'grow' }, 'Yükleniyor…');
const filter = el('select', {}, el('option', { value: 'all' }, 'Hepsi'), el('option', { value: 'image' }, 'Resimler'), el('option', { value: 'video' }, 'Videolar'), el('option', { value: 'audio' }, 'Sesler'));
const all = el('button', { class: 'btn' }, 'Hepsini seç');
const dl = el('button', { class: 'btn primary' }, 'Seçilenleri indir');
const grid = el('div', { class: 'grid' });
$('#page').append(pageHead('Sayfadaki medya'), el('div', { class: 'bar' }, info, filter, all, dl), grid);

let items = [];
const picked = new Set();

function draw() {
  grid.textContent = '';
  const shown = items.filter((m) => filter.value === 'all' || m.kind === filter.value);
  if (!shown.length) grid.append(el('div', { class: 'empty' }, 'Bu sayfada indirilebilir medya bulunamadı.'));
  for (const m of shown) {
    const pic = el('div', { class: 'pic' });
    if (m.kind === 'image') pic.style.backgroundImage = `url("${m.url.replace(/"/g, '%22')}")`;
    else pic.textContent = m.kind === 'video' ? '🎬' : '🎵';
    const cb = el('input', { type: 'checkbox' });
    cb.checked = picked.has(m.url);
    const name = decodeURIComponent(m.url.split('?')[0].split('/').pop() || m.url);
    const card = el('div', { class: 'm' + (cb.checked ? ' on' : ''), title: m.url }, pic, cb, el('div', { class: 'cap' }, (m.w ? `${m.w}×${m.h} · ` : '') + name));
    card.onclick = (e) => {
      if (e.target !== cb) cb.checked = !cb.checked;
      if (cb.checked) picked.add(m.url);
      else picked.delete(m.url);
      card.classList.toggle('on', cb.checked);
      dl.textContent = picked.size ? `Seçilenleri indir (${picked.size})` : 'Seçilenleri indir';
    };
    grid.append(card);
  }
}

filter.onchange = draw;
all.onclick = () => {
  for (const m of items) if (filter.value === 'all' || m.kind === filter.value) picked.add(m.url);
  draw();
  dl.textContent = `Seçilenleri indir (${picked.size})`;
};
dl.onclick = async () => {
  if (!picked.size) return flash('Önce indirilecek dosyaları seç');
  const n = await rota.call('media:download', tabId, [...picked]);
  flash(`${n} dosya indiriliyor`);
};

(async () => {
  const res = await rota.call('media:list', tabId);
  if (!res) {
    info.textContent = 'Sekme bulunamadı';
    return;
  }
  items = res.items;
  info.textContent = `${res.title} — ${items.length} dosya`;
  draw();
})();
