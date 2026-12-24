// Task manager: memory and CPU per process, with buttons to free memory.
const summary = el('div', { class: 'summary' });
const list = el('div', { class: 'card' });
$('#page').append(
  pageHead('Görev yöneticisi'),
  el('p', { class: 'note' }, 'Aynı siteden açılan sekmeler tek bir işlemi paylaşabilir. "Uyut" sekmeyi kapatmadan belleğini boşaltır; sekmeye tıklayınca yeniden yüklenir.'),
  summary,
  list,
);

const ICONS = { tab: 'globe', panel: 'split', ui: 'sparkle', system: 'settings' };

function act(action, item) {
  return rota.call('tasks:act', { action, kind: item.kind, id: item.id, win: item.win }).then(load);
}

function row(g, max) {
  const main = g.items[0];
  const others = g.items.length - 1;
  const who = el('div', { class: 'who' },
    el('div', {}, main.title),
    el('div', { class: 'sub' }, others > 0 ? `+${others} sekme daha aynı işlemde` : main.kind === 'tab' ? main.url : `işlem ${g.pid}`));
  const acts = el('div', { class: 'acts' });
  const tabs = g.items.filter((i) => i.kind === 'tab');
  if (tabs.length) {
    const canSleep = tabs.filter((t) => !t.active);
    if (canSleep.length) acts.append(el('button', { class: 'btn', onclick: () => Promise.all(canSleep.map((t) => act('sleep', t))) }, 'Uyut'));
    acts.append(el('button', { class: 'btn danger', onclick: () => Promise.all(tabs.map((t) => act('close', t))) }, tabs.length > 1 ? 'Hepsini kapat' : 'Kapat'));
  } else if (main.kind === 'panel') {
    acts.append(el('button', { class: 'btn danger', onclick: () => act('close', main) }, 'Kapat'));
  }
  return el('div', { class: 'proc' },
    el('span', { html: icon(ICONS[main.kind] || 'globe', 18) }),
    who,
    el('div', { class: 'bar' }, el('i', { style: `width:${Math.max(2, Math.round((g.mem / max) * 100))}%` })),
    el('div', { class: 'mem' }, `${g.mem} MB`),
    el('div', { class: 'cpu' }, `%${g.cpu}`),
    acts);
}

async function load() {
  const data = await rota.call('tasks:list');
  summary.textContent = '';
  const tabCount = data.processes.reduce((n, g) => n + g.items.filter((i) => i.kind === 'tab').length, 0);
  summary.append(
    el('div', { class: 'stat' }, el('b', {}, `${data.total} MB`), el('span', {}, 'Rota’nın toplam bellek kullanımı')),
    el('div', { class: 'stat' }, el('b', {}, String(tabCount)), el('span', {}, 'Açık (uyanık) sekme')),
    el('div', { class: 'stat' }, el('b', {}, String(data.asleep)), el('span', {}, 'Uyuyan sekme (bellek kullanmıyor)')),
  );
  list.textContent = '';
  list.append(el('div', { class: 'head' }, el('span', { style: 'width:18px' }), el('span', { class: 'who' }, 'İşlem'), el('span', { class: 'bar' }), el('span', { class: 'mem' }, 'Bellek'), el('span', { class: 'cpu' }, 'İşlemci'), el('span', { class: 'acts' })));
  const max = Math.max(1, ...data.processes.map((g) => g.mem));
  for (const g of data.processes) list.append(row(g, max));
}

load();
setInterval(load, 2000);
