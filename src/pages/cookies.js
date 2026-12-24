// Cookie and localStorage editor for one site (opened from the site's lock menu).
const params = new URLSearchParams(location.search);
const tabId = Number(params.get('tab'));
const siteUrl = params.get('url') || '';
let host = '';
try {
  host = new URL(siteUrl).hostname;
} catch {
  host = siteUrl;
}

const tabsBar = el('div', { class: 'tabs' });
const body = el('div', { class: 'card', style: 'padding:12px' });
$('#page').append(pageHead(`Çerezler ve depolama — ${host}`), tabsBar, body);
let view = 'cookies';
for (const [id, name] of [['cookies', 'Çerezler'], ['storage', 'Yerel depolama (localStorage)']]) {
  const b = el('button', { class: 'btn' + (id === view ? ' on' : '') }, name);
  b.onclick = () => {
    view = id;
    tabsBar.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    load();
  };
  tabsBar.append(b);
}

function download(name, text) {
  const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
  a.click();
}

async function loadCookies() {
  const list = await rota.call('cookies:list', siteUrl);
  body.textContent = '';
  const table = el('table', {}, el('tr', {}, el('th', {}, 'Ad'), el('th', {}, 'Değer'), el('th', {}, 'Alan / yol'), el('th', {}, '')));
  for (const c of list) {
    const val = el('input', { value: c.value });
    val.onchange = async () => flash((await rota.call('cookies:set', siteUrl, { ...c, value: val.value })) ? 'Kaydedildi' : 'Kaydedilemedi');
    const rm = el('button', { class: 'icon-btn', title: 'Sil', html: icon('trash', 15), onclick: async () => { await rota.call('cookies:remove', siteUrl, c.name); load(); } });
    table.append(el('tr', {}, el('td', { class: 'k' }, c.name), el('td', {}, val), el('td', { class: 'hint' }, `${c.domain}${c.path}${c.httpOnly ? ' · HttpOnly' : ''}${c.secure ? ' · Secure' : ''}`), el('td', {}, rm)));
  }
  const name = el('input', { type: 'text', placeholder: 'Yeni çerez adı' });
  const value = el('input', { type: 'text', placeholder: 'Değer' });
  const add = el('button', { class: 'btn' }, 'Ekle');
  add.onclick = async () => {
    if (!name.value.trim()) return;
    await rota.call('cookies:set', siteUrl, { name: name.value.trim(), value: value.value, path: '/' });
    load();
  };
  const exp = el('button', { class: 'btn' }, 'Dışa aktar (JSON)');
  exp.onclick = () => download(`cerezler-${host}.json`, JSON.stringify(list, null, 2));
  const clear = el('button', { class: 'btn danger' }, 'Hepsini sil');
  clear.onclick = async () => {
    if (!confirm('Bu sitenin bütün çerezleri silinsin mi? Sitedeki oturumun kapanır.')) return;
    for (const c of list) await rota.call('cookies:remove', siteUrl, c.name);
    load();
  };
  body.append(list.length ? table : el('p', { class: 'hint' }, 'Bu sitenin çerezi yok.'), el('div', { class: 'acts' }, name, value, add), el('div', { class: 'acts' }, exp, clear));
}

async function loadStorage() {
  const items = await rota.call('storage:list', tabId);
  body.textContent = '';
  if (items == null) {
    body.append(el('p', { class: 'hint' }, 'Sekme bulunamadı ya da sayfa kapanmış.'));
    return;
  }
  const table = el('table', {}, el('tr', {}, el('th', {}, 'Anahtar'), el('th', {}, 'Değer'), el('th', {}, '')));
  for (const [k, v] of items) {
    const val = el('input', { value: v });
    val.onchange = async () => flash((await rota.call('storage:set', tabId, k, val.value)) ? 'Kaydedildi' : 'Kaydedilemedi');
    table.append(el('tr', {}, el('td', { class: 'k' }, k), el('td', {}, val), el('td', {}, el('button', { class: 'icon-btn', title: 'Sil', html: icon('trash', 15), onclick: async () => { await rota.call('storage:set', tabId, k, null); load(); } }))));
  }
  const key = el('input', { type: 'text', placeholder: 'Yeni anahtar' });
  const value = el('input', { type: 'text', placeholder: 'Değer' });
  const add = el('button', { class: 'btn' }, 'Ekle');
  add.onclick = async () => {
    if (!key.value.trim()) return;
    await rota.call('storage:set', tabId, key.value.trim(), value.value);
    load();
  };
  const exp = el('button', { class: 'btn' }, 'Dışa aktar (JSON)');
  exp.onclick = () => download(`localStorage-${host}.json`, JSON.stringify(Object.fromEntries(items), null, 2));
  body.append(items.length ? table : el('p', { class: 'hint' }, 'Bu sayfanın yerel depolaması boş.'), el('div', { class: 'acts' }, key, value, add), el('div', { class: 'acts' }, exp));
}

const load = () => (view === 'cookies' ? loadCookies() : loadStorage());
load();
