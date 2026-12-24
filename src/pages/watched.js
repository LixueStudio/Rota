// Pages watched with right-click → "Bu sayfayı izle". Rota checks them in the background.
const clear = el('button', { class: 'btn', html: icon('trash', 16) + 'Tümünü sil' });
const list = el('div', { class: 'card' });
$('#page').append(pageHead('İzlenen sayfalar', clear), list);

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function ago(t) {
  if (!t) return 'henüz değil';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'az önce';
  if (m < 60) return `${m} dk önce`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} sa önce`;
  return new Date(t).toLocaleDateString(document.documentElement.lang || 'tr-TR', { day: 'numeric', month: 'short' });
}

const EVERY = [[15, 'Her 15 dk'], [60, 'Saatte bir'], [360, '6 saatte bir'], [1440, 'Günde bir']];

async function load() {
  const items = await rota.call('watch:list');
  list.textContent = '';
  if (!items.length) {
    list.append(el('div', { class: 'empty' }, 'İzlenen sayfa yok. Bir sayfada boş bir yere sağ tıklayıp “Bu sayfayı izle”yi seç; Rota o sayfayı arka planda ara ara kontrol eder ve içeriği değişince haber verir (duyurular, not sayfaları, stok, ilanlar…). Yalnızca bir bölümü izlemek için önce o bölümü seç, sonra sağ tıkla.'));
    return;
  }
  for (const w of items) {
    const open = el('a', { href: w.url, title: w.url }, w.title || hostOf(w.url));
    open.onclick = (e) => {
      e.preventDefault();
      rota.call('watch:open', w.id).then(load);
    };
    const sel = el('select', { title: 'Ne sıklıkla kontrol edilsin' }, ...EVERY.map(([v, t]) => el('option', { value: String(v) }, t)));
    sel.value = String(w.every || 60);
    sel.onchange = () => rota.call('watch:every', w.id, Number(sel.value));
    const now = el('button', { class: 'btn' }, 'Şimdi kontrol et');
    now.onclick = async () => {
      now.disabled = true;
      now.textContent = 'Kontrol ediliyor…';
      const changed = await rota.call('watch:check', w.id);
      now.textContent = changed ? 'Değişmiş!' : 'Değişiklik yok';
      setTimeout(load, 1500);
    };
    const status = w.error ? el('small', { class: 'err' }, w.error === 'part' ? 'İzlenen bölüm sayfada bulunamadı, bütün sayfa kontrol ediliyor' : 'Son kontrolde sayfa açılamadı') :
      el('small', {}, hostOf(w.url) + ' · ' + 'Son kontrol: ' + ago(w.checked) + (w.changed ? ' · ' + 'Son değişiklik: ' + ago(w.changed) : ''));
    const row = el('div', { class: 'item' + (w.unseen ? ' unseen' : '') }, favImg(w.url),
      el('div', { class: 'grow' }, open, status),
      w.selector ? el('span', { class: 'tag' }, 'Bir bölüm') : el('span', { class: 'tag' }, 'Bütün sayfa'),
      sel, now,
      el('button', { class: 'icon-btn', title: 'Sil', html: icon('close', 15), onclick: () => rota.call('watch:remove', w.id).then(load) }));
    if (w.news && w.news.length && w.changed) row.append(el('div', { class: 'news', title: 'Son değişiklikte eklenenler' }, w.news.join('\n')));
    list.append(row);
  }
}

clear.onclick = () => rota.call('watch:remove', null).then(load);
load();
setInterval(load, 30000);
