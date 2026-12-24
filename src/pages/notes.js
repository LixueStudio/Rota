// Notes: rich text notes (bold, italic, lists, links, pictures) kept in the browser,
// usable as a side panel or a tab. Notes made from a page carry its link and a picture.
const list = $('#list');
const q = $('#q');
let notes = [];
let editing = null; // id of the note being typed in, so refreshes don't steal the cursor

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Only harmless formatting survives (pasted pages can carry anything).
function clean(html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  for (const n of t.content.querySelectorAll('script, style, iframe, object, embed, link, meta, form, input, button')) n.remove();
  for (const n of t.content.querySelectorAll('*')) {
    for (const a of [...n.attributes]) {
      const v = a.value.trim().toLowerCase();
      if (a.name.startsWith('on') || (['href', 'src'].includes(a.name) && v.startsWith('javascript:')) || !['href', 'src', 'alt', 'title'].includes(a.name)) n.removeAttribute(a.name);
    }
  }
  return t.innerHTML;
}

function htmlOf(n) {
  return n.html ? clean(n.html) : esc(n.text || '').replace(/\n/g, '<br>');
}

function card(n) {
  const ed = el('div', { class: 'ed', contenteditable: 'true', 'data-ph': 'Bir şeyler yaz…' });
  ed.innerHTML = htmlOf(n);
  let timer = null;
  let id = n.id;
  const store = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      id = await rota.call('notes:save', id, ed.innerText, clean(ed.innerHTML));
      n.id = id;
      editing = id;
    }, 400);
  };
  ed.addEventListener('focus', () => { editing = id; });
  ed.addEventListener('blur', () => { editing = null; });
  ed.addEventListener('input', store);
  ed.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (a && (e.ctrlKey || !ed.matches(':focus'))) {
      e.preventDefault();
      rota.call('tab:openUrl', a.href);
    }
  });

  const fmt = (cmd, val) => (e) => {
    e.preventDefault();
    ed.focus();
    document.execCommand(cmd, false, val);
    store();
  };
  const tools = el('div', { class: 'tools' },
    el('button', { title: 'Kalın (Ctrl+B)', onmousedown: fmt('bold') }, el('b', {}, 'K')),
    el('button', { title: 'İtalik (Ctrl+I)', onmousedown: fmt('italic') }, el('i', {}, 'İ')),
    el('button', { title: 'Altı çizili (Ctrl+U)', onmousedown: fmt('underline') }, el('u', {}, 'A')),
    el('button', { title: 'Başlık', onmousedown: fmt('formatBlock', 'h3') }, 'H'),
    el('button', { title: 'Madde listesi', onmousedown: fmt('insertUnorderedList') }, '•'),
    el('button', { title: 'Yapılacak listesi', onmousedown: fmt('insertText', '☐ ') }, '☐'),
    el('button', {
      title: 'Bağlantı',
      onmousedown: (e) => {
        e.preventDefault();
        const sel = document.getSelection().toString();
        const url = /^https?:\/\//.test(sel) ? sel : 'https://';
        ed.focus();
        document.execCommand('createLink', false, url);
        store();
      },
    }, '🔗'),
  );

  const meta = el('div', { class: 'meta' });
  if (n.source) {
    let host = n.source;
    try {
      host = new URL(n.source).hostname.replace(/^www\./, '');
    } catch {
      // keep raw text
    }
    const a = el('a', { href: n.source, title: n.source }, host);
    a.onclick = (e) => {
      e.preventDefault();
      rota.call('tab:openUrl', n.source);
    };
    meta.append(a);
  }
  meta.append(
    el('span', { class: 'grow' }),
    el('span', {}, new Date(n.updated || Date.now()).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })),
    el('button', {
      class: 'icon-btn',
      title: 'Kopyala',
      html: icon('copy', 14),
      onclick: async () => {
        await navigator.clipboard.writeText(ed.innerText);
        flash('Kopyalandı');
      },
    }),
    el('button', {
      class: 'icon-btn',
      title: 'Sil',
      html: icon('trash', 14),
      onclick: async () => {
        if (ed.innerText.trim() && !confirm('Bu not silinsin mi?')) return;
        if (id) await rota.call('notes:delete', id);
        load();
      },
    }),
  );
  const box = el('div', { class: 'note' }, tools, ed, meta);
  return { box, ed };
}

function render() {
  const term = q.value.toLocaleLowerCase('tr');
  list.textContent = '';
  const shown = notes.filter((n) => !term || (n.text || '').toLocaleLowerCase('tr').includes(term));
  if (!shown.length) list.append(el('div', { class: 'empty' }, term ? 'Eşleşen not yok.' : 'Henüz not yok. "Yeni not" ile başla ya da bir sayfada yazı seçip sağ tıkla → "Seçili metni notlara ekle".'));
  for (const n of shown) list.append(card(n).box);
}

async function load() {
  notes = await rota.call('notes:list');
  render();
}

$('#add').onclick = () => {
  q.value = '';
  const n = { id: null, text: '', updated: Date.now() };
  notes.unshift(n);
  render();
  list.querySelector('.ed').focus();
};
q.addEventListener('input', render);
rota.on('notes:changed', () => {
  if (!editing) load();
});
load();
