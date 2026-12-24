// New tab page: clock, search box and the speed dial.
let settings = null;

function tick() {
  const now = new Date();
  $('#clock').textContent = now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  const h = now.getHours();
  const greet = h < 6 ? 'İyi geceler' : h < 12 ? 'Günaydın' : h < 18 ? 'İyi günler' : 'İyi akşamlar';
  $('#greet').textContent = `${greet} · ${now.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}`;
}

function normalize(url) {
  url = url.trim();
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  try {
    return new URL(url).href;
  } catch {
    return null;
  }
}

function renderDial() {
  const box = $('#dial');
  box.textContent = '';
  const list = settings.speedDial || [];
  list.forEach((item, i) => {
    const icoBox = el('span', { class: 'ico' });
    const img = el('img', { src: siteIcon(item.url), alt: '' });
    img.onerror = () => img.replaceWith(el('span', { class: 'letter' }, (item.title || '?')[0].toUpperCase()));
    icoBox.append(img);
    const rm = el('button', {
      class: 'rm',
      title: 'Kaldır',
      html: icon('close', 13),
      onclick: async (e) => {
        e.preventDefault();
        e.stopPropagation();
        list.splice(i, 1);
        await rota.call('settings:set', { speedDial: list });
        renderDial();
      },
    });
    box.append(el('a', { class: 'tile', href: item.url, title: item.url }, icoBox, el('span', { class: 'name' }, item.title), rm));
  });
  if (list.length < 24) {
    const add = el('a', { class: 'tile add', href: '#' }, el('span', { class: 'ico', html: icon('plus', 26) }), el('span', { class: 'name' }, 'Ekle'));
    add.onclick = (e) => {
      e.preventDefault();
      $('#addtitle').value = '';
      $('#addurl').value = '';
      $('#add').showModal();
    };
    box.append(add);
  }
}

$('#addcancel').onclick = () => $('#add').close();
$('#addform').addEventListener('submit', async (e) => {
  const url = normalize($('#addurl').value);
  if (!url) {
    e.preventDefault();
    return;
  }
  const title = $('#addtitle').value.trim() || new URL(url).hostname.replace(/^www\./, '');
  settings.speedDial = [...(settings.speedDial || []), { title, url }];
  await rota.call('settings:set', { speedDial: settings.speedDial });
  renderDial();
});

$('#search').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('#q').value.trim();
  if (q) rota.call('navigate', q);
});

(async () => {
  $('.s-ic').innerHTML = icon('search', 20);
  tick();
  setInterval(tick, 1000);
  const res = await rota.call('settings:get');
  settings = res.settings;
  document.body.dataset.wall = settings.newtabWallpaper || 'aurora';
  // Battery saver: moving wallpapers stand still while the laptop runs on battery.
  document.body.classList.toggle('saver', !!res.batterySaving);
  if (settings.newtabWallpaper === 'resim') {
    document.querySelector('.aurora').style.backgroundImage = `url("rota://wallpaper/?v=${settings.wallpaperVersion || 0}")`;
  }
  if (settings.newtabWallpaper === 'gokyuzu') startSky();
  if (settings.newtabWallpaper === 'video') {
    // Video wallpaper: plays only while this page is on screen.
    const v = $('#wallvideo');
    v.src = `rota://wallpaper/?v=${settings.wallpaperVersion || 0}`;
    v.hidden = false;
    const sync = () => (document.hidden || res.batterySaving ? v.pause() : v.play().catch(() => {}));
    document.addEventListener('visibilitychange', sync);
    sync();
  }
  setupWidgets();
  $('#clock').hidden = settings.newtabClock === false;
  $('#greet').hidden = settings.newtabGreeting === false;
  $('#dial').hidden = settings.newtabDial === false;
  const engine = res.engines[settings.searchEngine] || res.engines.google;
  $('#q').placeholder = `${engine.name} ile ara veya adres yaz`;
  renderDial();
  if (settings.newtabTop !== false && settings.newtabDial !== false) {
    rota.call('history:top').then((list) => {
      if (!list || !list.length) return;
      const box = $('#top-list');
      for (const t of list) {
        const img = el('img', { src: siteIcon(t.url), alt: '' });
        img.onerror = () => img.remove();
        box.append(el('a', { class: 'top-chip', href: t.url, title: t.url }, img, el('span', {}, t.title || t.host)));
      }
      $('#top').hidden = false;
    }).catch(() => {});
  }
  rota.call('weather:get').then((w) => {
    if (!w || w.error) return;
    if (skyWeather) skyWeather(w);
    const box = $('#weather');
    box.textContent = '';
    box.append(
      el('span', { class: 'w-emoji' }, w.emoji),
      el('span', { class: 'w-temp' }, `${w.temp}°`),
      el('span', { class: 'w-meta' }, el('div', {}, `${w.city} · ${w.text}`), el('div', {}, `En yüksek ${w.max}° · en düşük ${w.min}° · rüzgâr ${w.wind} km/s`)),
    );
    box.hidden = false;
  }).catch(() => {});
  const info = await rota.call('app:info');
  if (info.blocked > 0) {
    $('#stats').innerHTML = icon('shield', 15);
    $('#stats').append(`Rota şimdiye kadar ${info.blocked.toLocaleString('tr-TR')} reklam ve izleyiciyi engelledi`);
  }
})();

// ---------------------------------------------------------------- widgets
const WIDGET_NAMES = { clock: 'Saat', search: 'Arama', dial: 'Hızlı erişim', top: 'Sık ziyaret edilenler', todo: 'Yapılacaklar', currency: 'Döviz' };

function setupWidgets() {
  const main = document.querySelector('main');
  const all = [...main.querySelectorAll('.w')];
  const byName = Object.fromEntries(all.map((w) => [w.dataset.w, w]));
  let order = (settings.newtabLayout || []).filter((n) => byName[n]);
  for (const n of Object.keys(byName)) if (!order.includes(n)) order.push(n);
  let hidden = new Set(settings.newtabHidden || ['todo', 'currency']);

  const apply = () => {
    for (const n of order) main.insertBefore(byName[n], $('#stats'));
    for (const n of order) byName[n].hidden = hidden.has(n);
    const box = $('#hidden-ws');
    box.textContent = '';
    for (const n of order.filter((x) => hidden.has(x))) {
      box.append(el('button', { class: 'hw', onclick: () => { hidden.delete(n); store(); } }, `+ ${WIDGET_NAMES[n]}`));
    }
    if (!hidden.has('todo')) renderTodos();
    if (!hidden.has('currency')) loadFx();
  };
  const store = () => {
    rota.call('settings:set', { newtabLayout: order, newtabHidden: [...hidden] });
    apply();
  };

  let dragging = null;
  for (const w of all) {
    const x = el('button', { class: 'w-hide', title: 'Gizle', onclick: (e) => { e.stopPropagation(); hidden.add(w.dataset.w); store(); } }, '×');
    w.append(x);
    w.addEventListener('dragstart', () => (dragging = w.dataset.w));
    w.addEventListener('dragover', (e) => {
      if (!dragging) return;
      e.preventDefault();
      w.classList.add('drag-over');
    });
    w.addEventListener('dragleave', () => w.classList.remove('drag-over'));
    w.addEventListener('drop', (e) => {
      e.preventDefault();
      w.classList.remove('drag-over');
      const to = w.dataset.w;
      if (!dragging || dragging === to) return;
      order = order.filter((n) => n !== dragging);
      order.splice(order.indexOf(to), 0, dragging);
      dragging = null;
      store();
    });
  }
  $('#edit-btn').onclick = () => {
    const on = !document.body.classList.contains('editing');
    document.body.classList.toggle('editing', on);
    for (const w of all) w.draggable = on;
    $('#edit-btn').textContent = on ? '✓ Bitti' : '✎ Düzenle';
  };
  apply();
}

// To-do list (kept in settings, so it follows backups and profiles).
function renderTodos() {
  const list = settings.todos || [];
  const ul = $('#todo-list');
  ul.textContent = '';
  for (const t of list) {
    const cb = el('input', { type: 'checkbox' });
    cb.checked = !!t.done;
    cb.onchange = () => {
      t.done = cb.checked;
      saveTodos();
    };
    const rm = el('button', { title: 'Sil', onclick: () => { settings.todos = list.filter((x) => x !== t); saveTodos(); } }, '×');
    ul.append(el('li', { class: t.done ? 'done' : '' }, cb, el('span', {}, t.text), rm));
  }
}
function saveTodos() {
  rota.call('settings:set', { todos: settings.todos });
  renderTodos();
}
$('#todo-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('#todo-in').value.trim();
  if (!text) return;
  settings.todos = [...(settings.todos || []), { id: Date.now(), text: text.slice(0, 200), done: false }].slice(-30);
  $('#todo-in').value = '';
  saveTodos();
});

let fxLoaded = false;
async function loadFx() {
  if (fxLoaded) return;
  fxLoaded = true;
  const fx = await rota.call('fx:rates');
  const box = $('#fx');
  if (!fx) {
    box.textContent = 'Kurlar alınamadı';
    return;
  }
  const r = fx.rates;
  const pairs = [['USD', r.TRY], ['EUR', r.TRY / r.EUR], ['GBP', r.TRY / r.GBP]];
  box.textContent = '';
  for (const [c, v] of pairs) box.append(el('div', {}, el('small', {}, `${c} → TRY`), el('b', {}, v.toLocaleString('tr-TR', { maximumFractionDigits: 2 }))));
}

// ---------------------------------------------------------------- live sky wallpaper
// Sunrise and sunset are estimated for Türkiye from the day of the year (no location
// needed): about 05:30–20:15 in June and 07:45–16:45 in December.
function sunTimes(d) {
  const start = new Date(d.getFullYear(), 0, 0);
  const doy = Math.floor((d - start) / 864e5);
  const c = Math.cos((2 * Math.PI * (doy - 172)) / 365);
  return { rise: 6.6 - 1.15 * c, set: 18.5 + 1.8 * c };
}
// 0 = new moon, 0.5 = full moon
function moonPhase(d) {
  const p = ((d.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 864e5 / 29.530588853) % 1;
  return p < 0 ? p + 1 : p;
}
const SKY = [
  // [sun height, top, middle, glow, ground]
  [-1, '#020617', '#0b1030', '#1e1b4b', '#020208'],
  [-0.25, '#0b1238', '#1e2a6b', '#4338ca', '#05060f'],
  [-0.06, '#1e2a6b', '#6d4c9a', '#f97316', '#1a0d12'],
  [0.06, '#3b5bb5', '#f08a5d', '#fbbf24', '#2a1410'],
  [0.3, '#1d4ed8', '#3b82f6', '#7dd3fc', '#0b2447'],
  [1, '#1e40af', '#2563eb', '#93c5fd', '#0c2a5a'],
];
function mix(a, b, t) {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (s) => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t);
  return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
}
function skyColours(h) {
  let i = 0;
  while (i < SKY.length - 2 && h > SKY[i + 1][0]) i++;
  const [a, b] = [SKY[i], SKY[i + 1]];
  const t = Math.min(1, Math.max(0, (h - a[0]) / (b[0] - a[0])));
  return [1, 2, 3, 4].map((k) => mix(a[k], b[k], t));
}
function starField(n, seed) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const out = [];
  for (let i = 0; i < n; i++) {
    const size = rnd() < 0.15 ? 2 : 1;
    out.push(`${Math.round(rnd() * innerWidth)}px ${Math.round(rnd() * innerHeight * 0.75)}px 0 ${size > 1 ? '.6px' : '0'} rgba(255,255,255,${(0.45 + rnd() * 0.55).toFixed(2)})`);
  }
  return out.join(',');
}
// Weather on the sky: rain, snow, a storm's flashes, fog or a grey overcast,
// taken from the weather widget's report (only when a city is set).
let skyWeather = null;
let skySun = null; // the city's real sunrise/sunset when the weather report has them
function weatherKind(code) {
  if (code >= 95) return 'storm';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if (code === 45 || code === 48) return 'fog';
  if (code === 3) return 'overcast';
  if (code === 2) return 'cloudy';
  return 'clear';
}

// Drops at random places over two screen heights (the second a copy of the first),
// so sliding the layer down by one height loops without a seam.
function dropField(n, seed, colour) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const w = innerWidth + 60;
  const h = innerHeight;
  const out = [];
  for (let i = 0; i < n; i++) {
    const x = Math.round(rnd() * w) - 30;
    const y = Math.round(rnd() * h);
    const a = (0.45 + rnd() * 0.55).toFixed(2);
    out.push(`${x}px ${y}px ${colour(a)}`, `${x}px ${y + h}px ${colour(a)}`);
  }
  return out.join(',');
}

function startSky() {
  const box = document.querySelector('.aurora');
  const fall = el('div', { class: 'fall' }, el('i', { class: 'f1' }), el('i', { class: 'f2' }));
  const flash = el('i', { class: 'flash' });
  const sky = el('div', { class: 'sky' });
  const stars = el('i', { class: 'stars' });
  const stars2 = el('i', { class: 'stars2' });
  const orb = el('i', { class: 'orb' });
  sky.append(el('i', { class: 'cloud c1' }), el('i', { class: 'cloud c2' }), el('i', { class: 'cloud c3' }), stars, stars2, orb, el('i', { class: 'veil' }), fall, flash);
  box.append(sky);
  const drawStars = () => {
    stars.style.boxShadow = starField(110, 7);
    stars2.style.boxShadow = starField(45, 99);
    drawFall();
  };
  const drawFall = () => {
    const kind = sky.dataset.weather;
    const [f1, f2] = fall.children;
    fall.style.setProperty('--h', innerHeight + 'px');
    if (kind === 'snow') {
      f1.style.boxShadow = dropField(110, 11, (a) => `rgba(255,255,255,${a})`);
      f2.style.boxShadow = dropField(140, 23, (a) => `rgba(255,255,255,${a})`);
    } else if (kind === 'rain' || kind === 'storm') {
      f1.style.boxShadow = dropField(170, 31, (a) => `rgba(205,222,255,${(a * 0.7).toFixed(2)})`);
      f2.style.boxShadow = dropField(120, 47, (a) => `rgba(205,222,255,${(a * 0.6).toFixed(2)})`);
    } else {
      f1.style.boxShadow = f2.style.boxShadow = 'none';
    }
  };
  drawStars();
  addEventListener('resize', drawStars);

  const update = () => {
    const now = new Date();
    const hour = now.getHours() + now.getMinutes() / 60;
    const { rise, set } = skySun || sunTimes(now);
    const noon = (rise + set) / 2;
    const day = hour >= rise && hour <= set;
    // sun height: 0 at sunrise/sunset, 1 at noon, below zero at night (-1 at midnight)
    const h = day ? Math.sin((Math.PI * (hour - rise)) / (set - rise)) : -Math.sin((Math.PI * (((hour - set + 24) % 24))) / (24 - (set - rise)));
    const [c1, c2, c3, base] = skyColours(h);
    const st = box.style;
    st.setProperty('--c1', c1);
    st.setProperty('--c2', c2);
    st.setProperty('--c3', c3);
    st.setProperty('--base', base);
    sky.style.setProperty('--night', Math.min(1, Math.max(0, -h * 3)).toFixed(2));
    sky.style.setProperty('--day', Math.min(1, Math.max(0, h * 2.5)).toFixed(2));
    // the visible body travels a low arc from left to right
    let p;
    if (day) {
      p = (hour - rise) / (set - rise);
      orb.className = 'orb sun';
    } else {
      p = ((hour - set + 24) % 24) / (24 - (set - rise));
      orb.className = 'orb moon';
      const ph = moonPhase(now);
      // shade slides across the disc: full moon -> fully off, new moon -> covering it
      const lit = ph < 0.5 ? ph * 2 : (1 - ph) * 2;
      orb.classList.toggle('new', lit < 0.06); // a new moon can't be seen
      orb.style.setProperty('--shade', (ph < 0.5 ? -1 : 1) * Math.round(lit * 100) + '%');
    }
    const x = 8 + p * 84;
    const y = 78 - Math.sin(Math.PI * p) * 62;
    orb.style.setProperty('--ox', x + 'vw');
    orb.style.setProperty('--oy', y + 'vh');
    box.style.setProperty('--sx', x + '%');
    box.style.setProperty('--sy', y + '%');
    orb.style.opacity = Math.abs(h) < 0.02 ? 0.5 : 1;
  };
  // set the sky at once (no slow fade) when the page opens, comes back or gets the weather
  const now = () => {
    document.body.classList.add('sky-now');
    update();
    requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('sky-now')));
  };
  now();
  setInterval(update, 60000);
  skyWeather = (w) => {
    sky.dataset.weather = weatherKind(Number(w.code));
    drawFall();
    if (w.sunrise != null && w.sunset != null && w.sunset > w.sunrise) skySun = { rise: w.sunrise, set: w.sunset };
    now();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    now();
  });
}
