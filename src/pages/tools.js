// Tools panel: clipboard history, focus timer with site blocking, RSS / Atom reader.
for (const b of document.querySelectorAll('nav button')) {
  b.onclick = () => {
    document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('on', x === b));
    document.querySelectorAll('section').forEach((s) => s.classList.toggle('on', s.id === b.dataset.t));
    if (b.dataset.t === 'rss') loadFeeds();
  };
}

const ago = (t) => new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

// ---------------------------------------------------------------- clipboard history
async function loadClips() {
  const st = await rota.call('clip:list');
  const box = $('#clip');
  box.textContent = '';
  if (!st.on) {
    const on = el('button', { class: 'btn primary' }, 'Pano geçmişini aç');
    on.onclick = async () => {
      await rota.call('settings:set', { clipboardHistory: true });
      setTimeout(loadClips, 300);
    };
    box.append(el('p', { class: 'hint' }, 'Kopyaladığın son 50 yazı ve 10 resim burada durur; tıklayınca yeniden kopyalanır. Liste yalnızca bellekte tutulur, diske yazılmaz ve Rota kapanınca silinir. Kopyaladığın şifreler hiç kaydedilmez.'), on);
    return;
  }
  if (!st.items.length) box.append(el('p', { class: 'hint' }, 'Henüz bir şey kopyalamadın.'));
  for (const c of st.items) {
    const item = el('div', { class: 'clip', title: 'Tıkla: yeniden kopyala' });
    if (c.type === 'image') item.append(el('img', { src: c.image, alt: '' }));
    else item.append(c.text.length > 400 ? c.text.slice(0, 400) + '…' : c.text);
    item.append(el('small', {}, ago(c.at)));
    item.onclick = async () => flash((await rota.call('clip:copy', c.id)) ? 'Kopyalandı' : 'Kopyalanamadı');
    box.append(item);
  }
  box.append(el('button', { class: 'btn', style: 'margin-top:8px', onclick: async () => { await rota.call('settings:set', { clipboardHistory: false }); loadClips(); } }, 'Pano geçmişini kapat'));
}
loadClips();
setInterval(() => $('#clip').classList.contains('on') && loadClips(), 3000);

// ---------------------------------------------------------------- focus timer
let focus = null;
async function loadFocus() {
  focus = await rota.call('focus:state');
  if (document.activeElement !== $('#sites')) $('#sites').value = focus.sites.join('\n');
  drawFocus();
}
function drawFocus() {
  if (!focus) return;
  const left = focus.mode === 'idle' ? 25 * 60000 : Math.max(0, focus.endsAt - Date.now());
  const m = Math.floor(left / 60000);
  const s = Math.floor(left / 1000) % 60;
  $('#clock').textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  $('#mode').textContent = focus.mode === 'work' ? 'Odaklanma zamanı — dikkat dağıtan siteler kapalı' : focus.mode === 'break' ? 'Mola' : 'Hazır';
}
$('#f25').onclick = async () => { await rota.call('focus:start', 25); loadFocus(); };
$('#f50').onclick = async () => { await rota.call('focus:start', 50); loadFocus(); };
$('#fstop').onclick = async () => { await rota.call('focus:stop'); loadFocus(); };
$('#sites').onchange = () => {
  const sites = $('#sites').value.split(/\s+/).map((x) => x.trim().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0]).filter(Boolean);
  rota.call('settings:set', { focusSites: [...new Set(sites)] }).then(() => flash('Kaydedildi'));
};
loadFocus();
setInterval(drawFocus, 1000);
setInterval(loadFocus, 15000);

// ---------------------------------------------------------------- RSS / Atom
function parseFeed(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const text = (n, sel) => (n.querySelector(sel) || {}).textContent || '';
  const title = text(doc, 'channel > title') || text(doc, 'feed > title');
  const items = [...doc.querySelectorAll('item, entry')].slice(0, 12).map((n) => {
    const linkEl = n.querySelector('link');
    const link = (linkEl && (linkEl.getAttribute('href') || linkEl.textContent)) || '';
    const date = text(n, 'pubDate') || text(n, 'updated') || text(n, 'published');
    return { title: text(n, 'title').trim(), link: link.trim(), date: date ? new Date(date) : null };
  });
  return { title, items };
}

async function loadFeeds() {
  const { settings } = await rota.call('settings:get');
  const feeds = settings.rssFeeds || [];
  const box = $('#feeds');
  box.textContent = '';
  if (!feeds.length) box.append(el('p', { class: 'hint' }, 'Algoritma yok, reklam yok: takip ettiğin blog ve haber sitelerinin son yazıları sırayla burada. Bir haber sitesindeyken "Açık sayfanın beslemesini bul" de ya da adresi yapıştır.'));
  for (const f of feeds) {
    const wrap = el('div', { class: 'feed' });
    const rm = el('button', { class: 'icon-btn', title: 'Kaldır', html: icon('close', 14), onclick: async () => { await rota.call('settings:set', { rssFeeds: feeds.filter((x) => x !== f) }); loadFeeds(); } });
    wrap.append(el('h4', {}, el('span', {}, f.title || f.url), rm));
    box.append(wrap);
    rota.call('rss:fetch', f.url).then((xml) => {
      if (!xml) return wrap.append(el('p', { class: 'hint' }, 'Besleme okunamadı'));
      const feed = parseFeed(xml);
      for (const it of feed.items) {
        const a = el('a', { href: it.link }, it.title, el('small', {}, it.date && !isNaN(it.date) ? it.date.toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''));
        a.onclick = (e) => {
          e.preventDefault();
          rota.call('tab:openUrl', it.link);
        };
        wrap.append(a);
      }
    });
  }
}

async function addFeed(url, title) {
  const { settings } = await rota.call('settings:get');
  const feeds = settings.rssFeeds || [];
  if (feeds.some((f) => f.url === url)) return flash('Bu besleme zaten ekli');
  const xml = await rota.call('rss:fetch', url);
  if (!xml) return flash('Bu adreste besleme bulunamadı');
  const feed = parseFeed(xml);
  await rota.call('settings:set', { rssFeeds: [...feeds, { url, title: title || feed.title || url }] });
  loadFeeds();
}
$('#feedadd').onclick = () => {
  const url = $('#feedurl').value.trim();
  if (!url) return;
  $('#feedurl').value = '';
  addFeed(/^https?:/.test(url) ? url : 'https://' + url);
};
$('#feedpage').onclick = async () => {
  const found = await rota.call('rss:detect');
  if (!found) return flash('Açık sayfada besleme bulunamadı');
  addFeed(found.url, found.title);
};

// ---------------------------------------------------------------- speed test + live ping
const pings = [];
async function speedPoll() {
  const st = await rota.call('speed:state');
  $('#sp-ping').textContent = st.ping ?? '–';
  $('#sp-jit').textContent = st.jitter ?? '–';
  $('#sp-down').textContent = st.down ?? '–';
  $('#sp-up').textContent = st.up ?? '–';
  $('#sp-go').disabled = st.running;
  $('#sp-msg').textContent = st.error || (st.running ? { ping: 'Ping ölçülüyor…', down: 'İndirme hızı ölçülüyor…', up: 'Yükleme hızı ölçülüyor…' }[st.phase] || 'Ölçülüyor…' : 'Ölçüm Cloudflare’ın herkese açık hız testi sunucusuyla yapılır.');
  if (st.running) setTimeout(speedPoll, 500);
}
$('#sp-go').onclick = async () => {
  await rota.call('speed:start');
  speedPoll();
};
function drawPing() {
  const svg = $('#sp-chart');
  const vals = pings.slice(-60);
  const max = Math.max(50, ...vals.filter((v) => v != null));
  const pts = vals.map((v, i) => `${(i / 59) * 300},${v == null ? 58 : 58 - (v / max) * 54}`).join(' ');
  svg.innerHTML = `<polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/><text x="296" y="12" text-anchor="end" fill="currentColor" font-size="11" opacity=".7">${vals.length && vals[vals.length - 1] != null ? vals[vals.length - 1] + ' ms' : '—'}</text>`;
}
setInterval(async () => {
  if (!$('#speed').classList.contains('on')) return;
  pings.push(await rota.call('speed:ping'));
  if (pings.length > 120) pings.shift();
  drawPing();
}, 2000);
speedPoll();
