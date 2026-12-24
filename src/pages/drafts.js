// Texts typed into web pages, kept for a week (Settings → Privacy → Yazı kurtarma).
const clear = el('button', { class: 'btn', html: icon('trash', 16) + 'Tümünü sil' });
const search = el('input', { class: 'input search', type: 'search', placeholder: 'Yazılarda ara' });
const list = el('div', { class: 'card' });
$('#page').append(pageHead('Kurtarılan yazılar', clear), search, list);

let items = [];

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function render() {
  const q = search.value.trim().toLocaleLowerCase('tr');
  list.textContent = '';
  const shown = items.filter((d) => !q || (d.text + ' ' + d.title + ' ' + d.url).toLocaleLowerCase('tr').includes(q));
  if (!shown.length) {
    list.append(el('div', { class: 'empty' }, items.length ? 'Aramana uyan yazı yok.' : 'Henüz kurtarılan yazı yok. Sitelerdeki kutulara 20 harften uzun bir şey yazdığında Rota onu burada bir hafta saklar. Sayfa kapanır ya da çökerse aynı kutuya dönünce “Yazını geri yükle” düğmesi çıkar.'));
    return;
  }
  for (const d of shown) {
    const open = el('a', { href: d.url, title: d.url }, d.title || hostOf(d.url));
    open.onclick = (e) => {
      e.preventDefault();
      rota.call('tab:openUrl', d.url);
    };
    const when = `${dayLabel(d.at)} ${new Date(d.at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`;
    const copy = el('button', { class: 'icon-btn', title: 'Kopyala', html: icon('copy', 15) });
    copy.onclick = async () => {
      await navigator.clipboard.writeText(await rota.call('drafts:text', d.id));
      flash('Kopyalandı');
    };
    const del = el('button', { class: 'icon-btn', title: 'Sil', html: icon('close', 15) });
    del.onclick = () => rota.call('drafts:remove', d.id).then(load);
    const text = el('div', { class: 'text' }, d.text + (d.length > d.text.length ? '…' : ''));
    const item = el('div', { class: 'item' },
      el('div', { class: 'top' }, favImg(d.url),
        el('div', { class: 'grow' }, open, el('small', {}, [hostOf(d.url), d.label, when, `${d.length} harf`].filter(Boolean).join(' · '))),
        copy, del),
      text);
    list.append(item);
    requestAnimationFrame(() => {
      if (text.scrollHeight > text.clientHeight + 4) {
        text.classList.add('more');
        text.onclick = () => item.classList.toggle('open');
      }
    });
  }
}

async function load() {
  items = await rota.call('drafts:list');
  render();
}

search.oninput = render;
clear.onclick = () => rota.call('drafts:remove', null).then(load);
load();
