// Saved passwords page.
const q = el('input', { type: 'search', id: 'q', placeholder: 'Şifrelerde ara' });
const list = el('div', { class: 'card' });
const neverCard = el('div', { class: 'card' });
$('#page').append(
  pageHead('Şifreler', q),
  el('p', { class: 'note' }, 'Rota, giriş yaptığın sitelerde şifreni kaydetmeyi önerir. Şifreler yalnızca bu bilgisayarda, Windows şifrelemesiyle korunarak saklanır. Kayıtlı şifre, giriş kutusuna tıkladığında doldurulur.'),
  list,
  neverCard,
);

let data = null;

function hostOf(origin) {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}

function row(l) {
  const pw = el('span', { class: 'pw' }, '••••••••');
  let shown = false;
  const eye = el('button', { class: 'btn' }, 'Göster');
  eye.onclick = async () => {
    if (shown) {
      pw.textContent = '••••••••';
      eye.textContent = 'Göster';
      shown = false;
      return;
    }
    const value = await rota.call('passwords:reveal', l.id);
    pw.textContent = value == null ? '(okunamadı)' : value;
    eye.textContent = 'Gizle';
    shown = true;
  };
  const copy = el('button', { class: 'icon-btn', title: 'Şifreyi kopyala', html: icon('copy', 15) });
  copy.onclick = async () => {
    if (await rota.call('passwords:copy', l.id)) flash('Şifre panoya kopyalandı — 30 saniye sonra panodan silinecek');
  };
  const r = el('div', { class: 'item' },
    favImg(l.origin),
    el('a', { class: 'site ellipsis', href: l.origin, title: l.origin }, hostOf(l.origin)),
    el('span', { class: 'user ellipsis', title: l.username }, l.username || '(kullanıcı adı yok)'),
    pw, eye, copy,
    el('button', {
      class: 'icon-btn',
      title: 'Sil',
      html: icon('trash', 15),
      onclick: async () => {
        if (!confirm(`${hostOf(l.origin)} için kayıtlı şifre silinsin mi?`)) return;
        await rota.call('passwords:remove', l.id);
        load();
      },
    }));
  return r;
}

function render() {
  list.textContent = '';
  if (!data.available) {
    list.append(el('div', { class: 'empty' }, 'Bu bilgisayarda şifreleme kullanılamıyor, bu yüzden şifre kaydedilmiyor.'));
    return;
  }
  const term = q.value.toLocaleLowerCase('tr');
  const items = data.logins.filter((l) => !term || l.origin.toLowerCase().includes(term) || l.username.toLocaleLowerCase('tr').includes(term));
  if (!items.length) list.append(el('div', { class: 'empty' }, term ? 'Eşleşen şifre yok.' : 'Henüz kayıtlı şifre yok.'));
  for (const l of items) list.append(row(l));

  neverCard.textContent = '';
  neverCard.append(el('h2', {}, 'Şifresi hiç kaydedilmeyecek siteler'));
  const chips = el('div', { class: 'chips' });
  if (!data.never.length) chips.append(el('span', { class: 'note' }, 'Liste boş.'));
  for (const origin of data.never) {
    chips.append(el('span', { class: 'chip' }, hostOf(origin), el('button', {
      title: 'Listeden çıkar',
      html: icon('close', 13),
      onclick: async () => {
        await rota.call('passwords:unnever', origin);
        load();
      },
    })));
  }
  neverCard.append(chips);
}

async function load() {
  data = await rota.call('passwords:list');
  render();
}

q.addEventListener('input', render);
load();
