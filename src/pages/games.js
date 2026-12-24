// Break drawer: built-in mini games plus the user's own LixGames links, opened in a small window.
$('#title').insertAdjacentHTML('afterbegin', icon('game', 18));

const GAMES = [
  ['neon', '🟣', 'Neon Kaçış', 'Düşen neon bloklardan kaç. Fare ya da ← → tuşları.'],
  ['chain', '🎨', 'Renk Zinciri', 'Yanan renk sırasını aklında tut ve tekrarla.'],
  ['reflex', '⚡', 'Hızlı Parmak', 'Ekran yeşile dönünce olabildiğince hızlı tıkla.'],
];

function best(id) {
  try {
    const v = localStorage.getItem('best-' + id);
    return v ? `En iyi: ${v}` : '';
  } catch {
    return '';
  }
}

for (const [id, ic, name, desc] of GAMES) {
  $('#list').append(el('button', { class: 'game', onclick: () => rota.call('games:open', id) },
    el('span', { class: 'ic' }, ic), el('span', {}, el('b', {}, name), el('small', {}, desc)), el('span', { class: 'best' }, best(id))));
}

async function links() {
  const { settings } = await rota.call('settings:get');
  const list = settings.gameLinks || [];
  $('#links').textContent = '';
  if (!list.length) $('#links').append(el('p', { class: 'sub' }, 'LixGames’teki ya da başka bir sitedeki oyunların adresini ekle; buradan tek tıkla mini pencerede açılır.'));
  for (const g of list) {
    $('#links').append(el('div', { class: 'link' },
      el('button', { class: 'game', onclick: () => rota.call('games:openUrl', g.url) }, el('span', { class: 'ic' }, '🎮'), el('span', {}, el('b', {}, g.name), el('small', {}, g.url))),
      el('button', {
        class: 'icon-btn', title: 'Kaldır', html: icon('trash', 16),
        onclick: async () => {
          await rota.call('settings:set', { gameLinks: list.filter((x) => x !== g) });
          links();
        },
      })));
  }
  $('#add').onclick = async () => {
    let url = $('#url').value.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    let name;
    try {
      name = new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return flash('Adres geçersiz');
    }
    await rota.call('settings:set', { gameLinks: [...list, { name, url }] });
    $('#url').value = '';
    links();
  };
}
links();
