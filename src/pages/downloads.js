// Downloads page.
const clearBtn = el('button', { class: 'btn', html: icon('trash', 16) + 'Listeyi temizle' });
const list = el('div', { class: 'card' });
const sched = el('div', { class: 'card', style: 'padding:12px 14px;margin-top:14px' });
$('#page').append(pageHead('İndirilenler', clearBtn), list, sched);

// Scheduled downloads: start a download at a chosen time (e.g. at night).
async function loadSchedule() {
  const { settings } = await rota.call('settings:get');
  const items = settings.scheduledDownloads || [];
  sched.textContent = '';
  sched.append(el('div', { class: 'name', style: 'margin-bottom:8px' }, 'Zamanlanmış indirme'));
  for (const d of items) {
    sched.append(el('div', { class: 'meta', style: 'display:flex;gap:8px;align-items:center;margin-bottom:4px' },
      el('span', { style: 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, `${new Date(d.at).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${d.url}`),
      el('button', { class: 'icon-btn', title: 'Kaldır', html: icon('close', 14), onclick: () => rota.call('dl:unschedule', d.url, d.at).then(loadSchedule) })));
  }
  const url = el('input', { type: 'text', placeholder: 'İndirilecek dosyanın adresi', style: 'flex:1;min-width:0' });
  const when = el('input', { type: 'datetime-local' });
  const add = el('button', { class: 'btn' }, 'Zamanla');
  add.onclick = async () => {
    const at = new Date(when.value).getTime();
    if (!/^https?:\/\//.test(url.value.trim()) || !(at > Date.now())) return flash('Adres ve ileri bir saat seç');
    await rota.call('dl:schedule', url.value.trim(), at);
    flash('İndirme zamanlandı');
    loadSchedule();
  };
  sched.append(el('div', { style: 'display:flex;gap:8px;margin-top:6px;flex-wrap:wrap' }, url, when, add));
}
loadSchedule();

const STATE_TEXT = { cancelled: 'İptal edildi', interrupted: 'Yarıda kaldı' };

function act(id, what) {
  return rota.call('downloads:act', id, what);
}

async function load() {
  const items = await rota.call('downloads:list');
  list.textContent = '';
  if (!items.length) {
    list.append(el('div', { class: 'empty' }, 'Bu oturumda henüz bir şey indirmedin.'));
    return;
  }
  for (const d of items) {
    const running = d.state === 'progressing';
    const pct = d.total > 0 ? Math.round((d.received / d.total) * 100) : 0;
    let meta;
    if (running) meta = d.paused ? `Duraklatıldı · ${formatBytes(d.received)} / ${formatBytes(d.total)}` : `${formatBytes(d.received)} / ${formatBytes(d.total)}${d.total > 0 ? ` · %${pct}` : ''}`;
    else if (d.state === 'completed') meta = `${formatBytes(d.total || d.received)} · ${new Date(d.start).toLocaleString('tr-TR')}`;
    if (d.fast && running) meta += ' · ⚡ 8 parça';
    else meta = STATE_TEXT[d.state] || d.state;

    const info = el('div', { class: 'grow', style: 'min-width:0' },
      el('div', { class: 'name ellipsis' + (d.state === 'cancelled' ? ' gone' : '') }, d.name),
      el('div', { class: 'meta ellipsis', title: d.url }, meta));
    if (running) info.append(el('div', { class: 'bar' }, el('i', { style: `width:${d.total > 0 ? pct : 15}%` })));
    if (d.sha256) {
      const copy = el('button', { class: 'linkish', title: 'SHA-256 özetini kopyala' }, 'kopyala');
      copy.onclick = () => navigator.clipboard.writeText(d.sha256).then(() => flash('SHA-256 kopyalandı'));
      info.append(el('div', { class: 'meta hash', title: d.sha256 }, `SHA-256: ${d.sha256.slice(0, 16)}…${d.sha256.slice(-8)} `, copy));
    }

    const acts = el('div', { class: 'acts' });
    if (d.state === 'completed') {
      acts.append(el('button', { class: 'btn primary', onclick: () => act(d.id, 'open') }, 'Aç'));
      acts.append(el('button', { class: 'btn', onclick: () => act(d.id, 'show') }, 'Klasörde göster'));
    }
    if (running) {
      acts.append(el('button', { class: 'btn', onclick: () => act(d.id, d.paused ? 'resume' : 'pause') }, d.paused ? 'Devam et' : 'Duraklat'));
      acts.append(el('button', { class: 'btn danger', onclick: () => act(d.id, 'cancel') }, 'İptal'));
    }
    if (d.state === 'interrupted') acts.append(el('button', { class: 'btn', onclick: () => act(d.id, 'resume') }, 'Tekrar dene'));
    if (!running) acts.append(el('button', { class: 'icon-btn', title: 'Listeden kaldır', html: icon('close', 15), onclick: () => act(d.id, 'remove') }));

    list.append(el('div', { class: 'dl' }, el('span', { class: 'fileic', html: icon('download', 20) }), info, acts));
  }
}

clearBtn.onclick = () => rota.call('downloads:clear');
rota.on('downloads:changed', load);
load();
