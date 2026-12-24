// Shelf panel: drop pictures, links and text here; export them as PDF or ZIP.
const box = $('#items');

function render(list) {
  box.textContent = '';
  if (!list.length) {
    box.append(el('div', { class: 'empty' }, 'Raf boş. Bir resmi, bağlantıyı ya da seçtiğin metni buraya sürükle — ya da sayfada sağ tıklayıp “Rafa ekle” de.'));
    return;
  }
  for (const it of list) {
    const x = el('button', { class: 'x', title: 'Kaldır', onclick: async () => render(await rota.call('shelf:remove', it.id)) }, '×');
    if (it.kind === 'image') {
      box.append(el('div', { class: 'it image' }, el('img', { src: it.thumb, alt: '' }), (it.title || it.url) ? el('div', { class: 'cap', title: it.url || '' }, it.title || it.url) : '', x));
    } else if (it.kind === 'link') {
      box.append(el('div', { class: 'it link' }, el('a', { href: it.url, target: '_blank' }, it.title, el('small', {}, it.url)), x));
    } else {
      const t = el('div', { class: 't', title: 'Kopyalamak için tıkla' }, it.text);
      t.onclick = async () => {
        await navigator.clipboard.writeText(it.text);
        flash('Kopyalandı');
      };
      box.append(el('div', { class: 'it text' }, t, x));
    }
  }
}

async function add(item) {
  try {
    render(await rota.call('shelf:add', item));
  } catch (err) {
    flash(String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
  }
}

const readFile = (f, how) => new Promise((resolve) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => resolve(null);
  if (how === 'url') r.readAsDataURL(f);
  else r.readAsText(f);
});

document.addEventListener('dragover', (e) => {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  document.body.classList.add('over');
});
document.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) document.body.classList.remove('over');
});
document.addEventListener('drop', async (e) => {
  e.preventDefault();
  document.body.classList.remove('over');
  const dt = e.dataTransfer;
  if (dt.files && dt.files.length) {
    for (const f of [...dt.files].slice(0, 20)) {
      if (f.type.startsWith('image/')) await add({ kind: 'image', dataUrl: await readFile(f, 'url'), title: f.name });
      else if (f.type.startsWith('text/') && f.size < 200000) await add({ kind: 'text', text: await readFile(f, 'text'), page: f.name });
    }
    return;
  }
  const html = dt.getData('text/html') || '';
  const uri = (dt.getData('text/uri-list') || '').split(/\r?\n/).find((l) => l && !l.startsWith('#')) || '';
  const plain = dt.getData('text/plain') || '';
  const img = (html.match(/<img[^>]+src=["']([^"']+)["']/i) || [])[1];
  const anchor = (html.match(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i) || []);
  const strip = (s) => (s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  if (img && (!uri || uri === img || /\.(png|jpe?g|gif|webp|avif|svg|bmp)(\?|$)/i.test(uri))) {
    const alt = (html.match(/alt=["']([^"']*)["']/i) || [])[1] || '';
    await add({ kind: 'image', src: img.replace(/&amp;/g, '&'), title: alt });
  } else if (/^https?:/i.test(uri) && (!plain || plain.trim() === uri || anchor[1])) {
    await add({ kind: 'link', url: uri, title: strip(anchor[2]) || (plain.trim() !== uri ? plain.trim() : uri) });
  } else if (plain.trim()) {
    if (/^https?:\/\/\S+$/.test(plain.trim())) await add({ kind: 'link', url: plain.trim(), title: plain.trim() });
    else await add({ kind: 'text', text: plain });
  }
});

$('#pdf').onclick = async () => {
  const f = await rota.call('shelf:export', 'pdf');
  if (f) flash('PDF kaydedildi');
};
$('#zip').onclick = async () => {
  const f = await rota.call('shelf:export', 'zip');
  if (f) flash('ZIP kaydedildi');
};
$('#clear').onclick = async () => {
  if (!confirm('Raftaki her şey silinsin mi?')) return;
  render(await rota.call('shelf:clear'));
};
rota.on('shelf:changed', render);
rota.call('shelf:list').then(render);
