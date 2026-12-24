// Atlas & Luna side panel: connection state, the assistant's own quick commands (from its
// live manifest) and the comment bubbles it sends.
const log = $('#log');
const quick = $('#quick');
let shown = -1;

function time(ts) {
  return new Date(ts).toLocaleTimeString(document.documentElement.lang || 'tr', { hour: '2-digit', minute: '2-digit' });
}

function render(st) {
  $('#dot').classList.toggle('ok', st.connected);
  $('#state').textContent = st.connected
    ? `${st.app}${st.version ? ' ' + st.version : ''} bağlı`
    : st.off ? 'Köprü kapalı — Ayarlar → Sistem' : 'Atlas & Luna bulunamadı — açık olduğundan emin ol';
  quick.textContent = '';
  for (const c of (st.manifest && st.manifest.commands) || []) {
    quick.append(el('button', { class: 'chip', title: c.hint || '', onclick: () => rota.call('atlas:run', c.id) }, c.title));
  }
  const list = st.bubbles || [];
  if (!list.length) {
    log.textContent = '';
    log.append(el('div', { class: 'empty' }, st.connected
      ? 'Atlas ve Luna’nın yorumları burada görünür. Yukarıdaki komutları ya da F2 paletini kullan.'
      : 'Atlas & Luna çalışınca Rota onu kendiliğinden bulur.'));
    shown = 0;
    return;
  }
  if (shown <= 0 || shown > list.length) {
    log.textContent = '';
    shown = 0;
  }
  for (const b of list.slice(shown)) {
    const who = el('div', { class: 'who' }, b.persona, el('span', { class: 'when' }, time(b.at)));
    if (b.color) who.style.color = b.color;
    const box = el('div', { class: 'bubble' }, who, el('div', {}, b.text));
    if (b.color) box.style.borderLeftColor = b.color;
    log.append(box);
  }
  shown = list.length;
  log.scrollTop = log.scrollHeight;
}

$('#clear').onclick = async () => {
  await rota.call('atlas:clear');
  shown = -1;
  render(await rota.call('atlas:status'));
};
rota.on('atlas:changed', render);
rota.call('atlas:status').then(render);
setInterval(async () => render(await rota.call('atlas:status')), 10000);
