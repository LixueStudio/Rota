// The browser's own interface: tab strip, toolbar, bookmarks bar, find bar and side bar.
const $ = (id) => document.getElementById(id);
const NEWTAB = 'rota://newtab/';
let state = null;
let omniFocused = false;
let suggestItems = [];
let suggestIndex = -1;
let typedText = '';
let toastTimer = null;
const hover = { timer: null, endTimer: null, open: false }; // tab hover card
let starUrl = null; // the star only bursts when this page becomes a bookmark, not when you switch tabs
let dragId = null;
let lastLayout = '';

// ---------- static icons ----------
$('logo').innerHTML = LOGO_SVG;
$('newtab').innerHTML = icon('plus', 18);
$('back').innerHTML = icon('back');
$('forward').innerHTML = icon('forward');
$('home').innerHTML = icon('home');
$('star').innerHTML = icon('star', 17);
$('reader').innerHTML = icon('reader', 17);
$('shield').insertAdjacentHTML('afterbegin', icon('shield'));
$('night').innerHTML = icon('moon');
$('downloads').insertAdjacentHTML('afterbegin', icon('download'));
$('menu').innerHTML = icon('menu');
$('findprev').innerHTML = icon('up', 16);
$('findnext').innerHTML = icon('down', 16);
$('findclose').innerHTML = icon('close', 16);
$('findsem').innerHTML = icon('sparkle', 16);
$('sb-add').innerHTML = icon('plus');
$('sb-history').innerHTML = icon('history');
$('sb-bookmarks').innerHTML = icon('book');
$('sb-settings').innerHTML = icon('settings');

if (location.search.includes('private=1')) document.body.classList.add('private');

// ---------- helpers ----------
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function posBelow(target) {
  const r = target.getBoundingClientRect();
  return { x: r.left, y: r.bottom + 2 };
}

function prettyUrl(url) {
  if (!url || url === NEWTAB) return '';
  if (url.startsWith('https://')) url = url.slice(8);
  if (url.startsWith('www.')) url = url.slice(4);
  if (/^[^/]+\/$/.test(url)) url = url.slice(0, -1);
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}

function favicon(tab) {
  if (tab.loading && !tab.asleep) return el('span', 'spinner');
  if (tab.realUrl && tab.realUrl.startsWith('rota:')) {
    const s = el('span', 'fav');
    s.innerHTML = LOGO_SVG;
    return s;
  }
  if (tab.favicon) {
    const img = el('img', 'fav');
    img.src = tab.favicon;
    img.onerror = () => img.replaceWith(letterIcon(tab));
    return img;
  }
  return letterIcon(tab);
}

function letterIcon(tab) {
  let ch = '•';
  try {
    ch = new URL(tab.url).hostname.replace(/^www\./, '')[0].toUpperCase();
  } catch {
    ch = (tab.title || '•')[0].toUpperCase();
  }
  return el('span', 'fav letter', ch);
}

// ---------- render ----------
function render() {
  if (!state) return;
  document.body.classList.toggle('dark', state.dark || state.private);
  applySkin();
  document.body.classList.toggle('no-chrome', (state.fullscreen && state.htmlFullscreen) || !!state.zen);
  document.body.classList.toggle('bar-bottom', state.settings.addressBar === 'bottom');
  document.body.classList.toggle('anim-fast', state.settings.animations === 'fast');
  document.body.classList.toggle('anim-off', state.settings.animations === 'off');
  // Tint the toolbar with the site's own colour (theme-color), softly.
  const at = activeTab();
  const tint = state.settings.adaptiveColor && at && at.themeColor;
  document.body.classList.toggle('tinted', !!tint);
  if (tint) document.documentElement.style.setProperty('--site-tint', at.themeColor);
  const badge = $('private-badge');
  badge.hidden = !(state.private || state.profile || state.child);
  if (state.private) badge.innerHTML = icon('incognito', 15) + '<span>Gizli pencere</span>';
  else if (state.child) badge.textContent = '🧒 Çocuk modu';
  else if (state.profile) badge.textContent = `${state.profile.emoji || '🙂'} ${state.profile.name}`;
  renderTabs();
  renderToolbar();
  renderBookmarks();
  renderSidebar();
  $('findbar').hidden = !state.findOpen;
  reportLayout();
}

function applySkin() {
  const sk = state.settings.skin;
  const st = document.body.style;
  if (!sk) return;
  st.setProperty('--accent', sk.accent);
  st.setProperty('--accent-2', sk.accent2);
  const c = state.dark ? sk.dark : sk.light;
  for (const [k, v] of [['--bg', c.bg], ['--bar', c.bar], ['--tab-active', c.tabActive], ['--field', c.field]]) {
    if (state.private) st.removeProperty(k);
    else st.setProperty(k, v);
  }
  document.body.classList.toggle('compact', !!state.settings.compact);
  $('home').hidden = !state.settings.showHome;
}

// Tab elements are kept and updated in place (keyed by tab id) instead of being
// rebuilt on every state change, so tabs can animate in and out smoothly.
const tabEls = new Map(); // id -> { el, fav, favKey, title, audio, close }
const groupEls = new Map(); // group id -> name chip in the tab strip
let tabsVertical = null;
let tabsReady = false;

function renderTabs() {
  const vertical = !!state.settings.verticalTabs;
  document.body.classList.toggle('vertical', vertical);
  $('vtabs').hidden = !vertical;
  if (vertical !== tabsVertical) {
    $('tabs').textContent = '';
    $('vtabs-list').textContent = '';
    tabEls.clear();
    groupEls.clear();
    tabsVertical = vertical;
    tabsReady = false;
  }
  const box = vertical ? $('vtabs-list') : $('tabs');
  const before = tabsReady ? tabPositions() : null;
  const count = vertical ? 0 : state.tabs.length;
  const avail = $('tabbar').clientWidth - 260;
  const narrow = count > 0 && avail / count < 90;

  const ids = new Set(state.tabs.map((t) => t.id));
  for (const [id, rec] of tabEls) {
    if (ids.has(id)) continue;
    tabEls.delete(id);
    rec.el.classList.add('closing');
    setTimeout(() => rec.el.remove(), 220);
  }

  let prev = null;
  let lastGroup = null;
  const usedGroups = new Set();
  for (const tab of state.tabs) {
    // A named chip in front of each group's first tab.
    const gid = tab.group && tab.group.id;
    if (gid && gid !== lastGroup) {
      const chip = groupChip(tab.group, state.tabs.filter((t) => t.group && t.group.id === gid).length);
      usedGroups.add(gid);
      let at = prev ? prev.nextSibling : box.firstChild;
      while (at && at.classList.contains('closing')) at = at.nextSibling;
      if (chip !== at) box.insertBefore(chip, at);
      prev = chip;
    }
    lastGroup = gid || null;
    let rec = tabEls.get(tab.id);
    if (!rec) {
      rec = createTab(tab.id);
      tabEls.set(tab.id, rec);
      if (tabsReady) {
        rec.el.classList.add('entering');
        setTimeout(() => rec.el.classList.remove('entering'), 260);
      }
    }
    updateTab(rec, tab, narrow);
    let want = prev ? prev.nextSibling : box.firstChild;
    while (want && want.classList.contains('closing')) want = want.nextSibling;
    if (rec.el !== want) box.insertBefore(rec.el, want);
    prev = rec.el;
  }
  for (const [gid, chip] of groupEls) {
    if (usedGroups.has(gid)) continue;
    groupEls.delete(gid);
    chip.remove();
  }
  tabsReady = true;
  if (before) slideMovedTabs(before);
  placeGlide();
  if (!vertical) keepActiveTabInView();
}

// ---------- a tab strip with more tabs than fit ----------
let shownActive = null;
function stripEdges() {
  const box = $('tabs');
  const max = box.scrollWidth - box.clientWidth;
  box.classList.toggle('more-l', max > 1 && box.scrollLeft > 1);
  box.classList.toggle('more-r', max > 1 && box.scrollLeft < max - 1);
  // count the tabs that are not at least half in sight
  const more = $('tabmore');
  let hidden = 0;
  if (max > 1) {
    const a = box.scrollLeft;
    const b = a + box.clientWidth;
    for (const t of box.querySelectorAll('.tab')) {
      const mid = t.offsetLeft + t.offsetWidth / 2;
      if (mid < a || mid > b) hidden++;
    }
  }
  more.hidden = !hidden;
  if (hidden) more.textContent = '+' + hidden;
}
$('tabs').addEventListener('scroll', () => stripEdges(), { passive: true });
$('tabmore').addEventListener('click', () => {
  const r = $('tabmore').getBoundingClientRect();
  ui.send('tabs:menu', Math.round(r.left), Math.round(r.bottom));
});
function keepActiveTabInView() {
  const box = $('tabs');
  const rec = tabEls.get(state.activeId);
  // only when the active tab changes, so the strip doesn't jump back while you scroll it
  if (!rec || shownActive === state.activeId) return stripEdges();
  shownActive = state.activeId;
  // wait for a new tab to finish growing before measuring
  setTimeout(() => {
    if (!rec.el.isConnected) return;
    const l = rec.el.offsetLeft;
    const r = l + rec.el.offsetWidth;
    const pad = 32;
    if (l - pad < box.scrollLeft) box.scrollTo({ left: Math.max(0, l - pad), behavior: motionMs() ? 'smooth' : 'auto' });
    else if (r + pad > box.scrollLeft + box.clientWidth) box.scrollTo({ left: r + pad - box.clientWidth, behavior: motionMs() ? 'smooth' : 'auto' });
    stripEdges();
  }, tabsReady ? 270 : 0);
}
$('tabs').addEventListener('wheel', (e) => {
  const box = $('tabs');
  if (box.scrollWidth <= box.clientWidth || e.ctrlKey) return;
  e.preventDefault();
  box.scrollLeft += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
}, { passive: false });
$('tabs').addEventListener('scroll', stripEdges, { passive: true });
// dragging a tab near an edge scrolls the strip
$('tabs').addEventListener('dragover', (e) => {
  if (dragId == null) return;
  const box = $('tabs');
  const r = box.getBoundingClientRect();
  if (e.clientX < r.left + 36) box.scrollLeft -= 14;
  else if (e.clientX > r.right - 36) box.scrollLeft += 14;
});
window.addEventListener('resize', () => stripEdges());

// Tabs that changed place (dragged, moved by a shortcut, a neighbour pinned) glide
// to their new spot instead of jumping there: measure, then animate the difference.
function motionMs() {
  const a = state.settings.animations;
  if (a === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches) return 0;
  return a === 'fast' ? 110 : 240;
}
function tabPositions() {
  const pos = new Map();
  if (!motionMs()) return pos;
  for (const [id, rec] of tabEls) {
    if (!rec.el.isConnected || rec.el.classList.contains('closing')) continue;
    const r = rec.el.getBoundingClientRect();
    pos.set(id, { x: r.left, y: r.top });
  }
  return pos;
}
function slideMovedTabs(before) {
  const ms = motionMs();
  if (!ms || !before.size) return;
  for (const [id, rec] of tabEls) {
    const was = before.get(id);
    if (was == null || rec.el.classList.contains('entering')) continue;
    const r = rec.el.getBoundingClientRect();
    const dx = was.x - r.left;
    const dy = was.y - r.top;
    if (Math.abs(dx) < 3 && Math.abs(dy) < 3) continue;
    rec.el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: ms, easing: 'cubic-bezier(.2, .8, .2, 1)' });
  }
}

// Where a dragged tab would land: a bar before/after the tab, or a frame for "stack here".
let dropMark = null;
function markDrop(t, kind) {
  if (dropMark && (dropMark !== t || !t.classList.contains('drop-' + kind))) dropMark.classList.remove('drop-before', 'drop-after', 'drop-stack');
  dropMark = t;
  if (t) t.classList.add('drop-' + kind);
}
function dropZone(t, e) {
  const r = t.getBoundingClientRect();
  const pos = tabsVertical ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
  return pos > 0.3 && pos < 0.7 ? 'stack' : pos >= 0.5 ? 'after' : 'before';
}

// The accent line under the active tab: measured after layout, again once a new tab has grown.
let glide = null;
let glideTimer = null;
function placeGlide() {
  if (state.settings.verticalTabs) return;
  if (!glide) {
    glide = el('div');
    glide.id = 'tabglide';
  }
  if (glide.parentNode !== $('tabs') || glide.nextSibling) $('tabs').append(glide);
  const measure = () => {
    const rec = tabEls.get(state.activeId);
    if (!rec || !rec.el.isConnected || rec.el.classList.contains('closing') || rec.el.classList.contains('pinned') && rec.el.offsetWidth < 30) {
      glide.classList.remove('on');
      return;
    }
    const inset = rec.el.offsetWidth > 80 ? 14 : 8;
    glide.style.width = Math.max(14, rec.el.offsetWidth - inset * 2) + 'px';
    glide.style.transform = `translateX(${rec.el.offsetLeft + inset}px)`;
    glide.classList.add('on');
  };
  requestAnimationFrame(measure);
  clearTimeout(glideTimer);
  glideTimer = setTimeout(measure, 360);
}
window.addEventListener('resize', () => placeGlide());

function groupChip(g, count) {
  let c = groupEls.get(g.id);
  if (!c) {
    c = el('div', 'tab-group');
    c.dataset.gid = g.id;
    c.addEventListener('click', () => {
      if (c.isContentEditable) return;
      ui.send('group:toggle', g.id);
    });
    c.addEventListener('dblclick', () => editGroup(g.id));
    c.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      ui.send('group:menu', g.id, { x: e.clientX, y: e.clientY });
    });
    c.addEventListener('dragover', (e) => {
      if (dragId != null) e.preventDefault();
    });
    c.addEventListener('drop', (e) => {
      e.preventDefault();
      if (dragId != null) ui.send('group:add', dragId, g.id);
    });
    groupEls.set(g.id, c);
  }
  c.style.setProperty('--grp', g.color);
  c.classList.toggle('collapsed', !!g.collapsed);
  if (!c.isContentEditable) c.textContent = g.collapsed ? `${g.name} · ${count}` : g.name;
  c.title = `${g.name} — tıkla: ${g.collapsed ? 'aç' : 'daralt'}, çift tıkla: yeniden adlandır`;
  return c;
}

function editGroup(gid) {
  const c = groupEls.get(String(gid));
  if (!c) return;
  const g = state.tabs.find((t) => t.group && t.group.id === String(gid)).group;
  c.textContent = g.name;
  c.contentEditable = 'true';
  c.focus();
  document.getSelection().selectAllChildren(c);
  const done = (save) => {
    c.contentEditable = 'false';
    if (save) ui.send('group:rename', gid, c.textContent);
    c.textContent = g.name;
  };
  c.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      done(true);
    } else if (e.key === 'Escape') done(false);
  };
  c.onblur = () => c.isContentEditable && done(true);
}
ui.on('group:edit', editGroup);

function createTab(id) {
  const t = el('div', 'tab');
  t.dataset.id = id;
  t.setAttribute('role', 'tab');
  t.draggable = true;
  const rec = { el: t, fav: el('span', 'fav'), favKey: '', title: el('span', 'title'), audio: el('button', 'icon-btn audio'), close: el('button', 'icon-btn close') };
  rec.audio.hidden = true;
  rec.close.innerHTML = icon('close', 14);
  rec.close.title = 'Sekmeyi kapat (Ctrl+W)';
  t.append(rec.fav, rec.title, rec.audio, rec.close);

  rec.audio.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    ui.send('tab:mute', id);
  });
  rec.close.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    ui.send('tab:close', id);
  });
  t.addEventListener('mouseenter', () => {
    clearTimeout(hover.timer);
    clearTimeout(hover.endTimer);
    // While a card is open, moving to the next tab swaps it almost at once.
    hover.timer = setTimeout(() => {
      const r = t.getBoundingClientRect();
      hover.open = true;
      ui.send('tab:hover', id, { x: r.left, y: r.top, width: r.width, height: r.height }, !!tabsVertical);
    }, hover.open ? 90 : 450);
  });
  t.addEventListener('mouseleave', () => {
    clearTimeout(hover.timer);
    clearTimeout(hover.endTimer);
    hover.endTimer = setTimeout(() => {
      hover.open = false;
      ui.send('tab:hoverend');
    }, 140);
  });
  t.addEventListener('mousedown', (e) => {
    clearTimeout(hover.timer);
    clearTimeout(hover.endTimer);
    hover.open = false;
    ui.send('tab:hoverend');
    if (e.button === 0) ui.send('tab:activate', id);
    else if (e.button === 1) {
      e.preventDefault();
      ui.send('tab:close', id);
    }
  });
  t.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    ui.send('tab:menu', id, { x: e.clientX, y: e.clientY });
  });
  t.addEventListener('dragstart', (e) => {
    dragId = id;
    // the picture under the cursor is taken right after this event, so fade the tab a frame later
    requestAnimationFrame(() => dragId === id && t.classList.add('dragging'));
    e.dataTransfer.effectAllowed = 'move';
  });
  t.addEventListener('dragend', () => {
    dragId = null;
    t.classList.remove('dragging');
    markDrop(null);
  });
  t.addEventListener('dragover', (e) => {
    if (dragId == null) return;
    e.preventDefault();
    if (dragId === id) markDrop(null);
    else markDrop(t, dropZone(t, e));
  });
  t.addEventListener('dragleave', (e) => {
    if (dropMark === t && !t.contains(e.relatedTarget)) markDrop(null);
  });
  t.addEventListener('drop', (e) => {
    e.preventDefault();
    markDrop(null);
    if (dragId == null || dragId === id) return;
    const zone = dropZone(t, e);
    if (zone === 'stack') {
      ui.send('tab:stack', dragId, id);
      return;
    }
    let to = state.tabs.findIndex((x) => x.id === id);
    const from = state.tabs.findIndex((x) => x.id === dragId);
    if (zone === 'after') to += 1;
    if (from < to) to -= 1;
    ui.send('tab:move', dragId, to);
  });
  return rec;
}

function updateTab(rec, tab, narrow) {
  const t = rec.el;
  t.title = tab.title + (tab.asleep ? ' (uyuyor)' : '');
  t.classList.toggle('active', tab.id === state.activeId);
  t.classList.toggle('split-partner', (state.splits || []).includes(tab.id));
  t.classList.toggle('pinned', !!tab.pinned);
  t.classList.toggle('asleep', !!tab.asleep);
  t.classList.toggle('narrow', narrow);
  const ct = tab.container && (state.containers || []).find((c) => c.id === tab.container);
  t.style.setProperty('--ct', ct ? ct.color : 'transparent');
  t.classList.toggle('in-container', !!ct);
  if (ct) t.title = `${tab.title} — ${ct.name} konteyneri`;
  t.style.setProperty('--grp', tab.group ? tab.group.color : 'transparent');
  t.classList.toggle('in-group', !!tab.group);
  t.classList.toggle('collapsed', !!(tab.group && tab.group.collapsed && tab.id !== state.activeId));
  if (tab.group) t.title = `${tab.title} — ${tab.group.name}`;
  if (rec.title.textContent !== tab.title) rec.title.textContent = tab.title;
  const favKey = [tab.loading && !tab.asleep, tab.favicon, (tab.realUrl || '').startsWith('rota:'), tab.url].join('|');
  if (favKey !== rec.favKey) {
    const wasLoading = rec.loadingNow;
    rec.favKey = favKey;
    rec.loadingNow = !!(tab.loading && !tab.asleep);
    const next = favicon(tab);
    // the page finished loading: its icon pops in
    if (wasLoading && !rec.loadingNow) next.classList.add('pop');
    rec.fav.replaceWith(next);
    rec.fav = next;
  }
  const showAudio = !!(tab.audible || tab.muted);
  rec.audio.hidden = !showAudio;
  if (showAudio) {
    const want = tab.muted ? 'mute' : 'volume';
    if (rec.audio.dataset.icon !== want) {
      rec.audio.dataset.icon = want;
      rec.audio.innerHTML = icon(want, 14);
      rec.audio.title = tab.muted ? 'Sesi aç' : 'Sesi kapat';
    }
  }
}

function activeTab() {
  return state && state.tabs.find((t) => t.id === state.activeId);
}

// The thin bar under the address bar. Electron gives no real percentage, so it
// creeps toward 86 % while loading (fast first, then slower) and fills when done.
let loadSeen = null; // 'tabId' while the bar runs for that tab
function renderLoadBar(tab) {
  const bar = $('loadbar');
  const on = !!(tab && tab.loading && !tab.asleep && state.settings.loadBar !== false && !String(tab.url || '').startsWith('rota:'));
  const key = on ? String(tab.id) : null;
  if (key === loadSeen) return;
  const was = loadSeen;
  loadSeen = key;
  if (on) {
    bar.className = '';
    void bar.offsetWidth; // restart from zero
    bar.className = 'run';
  } else if (was && tab && String(tab.id) === was) {
    bar.className = 'done';
  } else {
    bar.className = '';
  }
}

function renderToolbar() {
  const tab = activeTab();
  renderLoadBar(tab);
  $('back').disabled = !(tab && tab.canBack);
  $('forward').disabled = !(tab && tab.canForward);
  $('reload').innerHTML = icon(tab && tab.loading ? 'stop' : 'reload');
  $('reload').title = tab && tab.loading ? 'Durdur' : 'Yeniden yükle (F5)';

  const url = tab ? tab.url : '';
  if (!omniFocused) $('url').value = prettyUrl(url);
  const si = $('siteicon');
  si.className = '';
  if (omniFocused) si.innerHTML = icon('search', 16);
  else if (!url || url === NEWTAB) si.innerHTML = icon('search', 16);
  else if (url.startsWith('rota:')) si.innerHTML = `<span class="mini-logo">${LOGO_SVG}</span>`;
  else if (url.startsWith('https:')) {
    si.innerHTML = icon('lock', 15);
    si.classList.add('secure');
    si.title = 'Bağlantı güvenli';
  } else if (url.startsWith('http:')) {
    si.innerHTML = icon('warn', 15);
    si.classList.add('insecure');
    si.title = 'Bağlantı güvenli değil';
  } else si.innerHTML = icon('globe', 16);

  const web = /^https?:/.test(url);
  $('star').hidden = !web || omniFocused;
  if (!!state.bookmarked && !$('star').classList.contains('on') && starUrl === url) {
    $('star').classList.remove('pop');
    void $('star').offsetWidth;
    $('star').classList.add('pop');
  }
  starUrl = url;
  $('star').classList.toggle('on', !!state.bookmarked);
  $('star').title = state.bookmarked ? 'Yer iminden kaldır (Ctrl+D)' : 'Yer imlerine ekle (Ctrl+D)';
  $('reader').hidden = !(web || (tab && tab.reader)) || omniFocused;
  $('reader').classList.toggle('on', !!(tab && tab.reader));
  const zoom = tab ? tab.zoom : 100;
  $('zoom').hidden = zoom === 100;
  $('zoom').textContent = `%${zoom}`;

  const sh = $('shield');
  sh.classList.toggle('on', state.shieldsOn);
  sh.classList.toggle('off', !state.shieldsOn);
  $('shieldcount').textContent = tab && tab.blocked && state.shieldsOn ? String(tab.blocked > 99 ? '99+' : tab.blocked) : '';
  $('night').classList.toggle('on', state.settings.nightMode);
  const media = state.media || [];
  const mb = $('media');
  mb.hidden = !media.length;
  if (media.length) {
    const playing = media.some((m) => m.media === 'playing');
    mb.classList.toggle('on', playing);
    if (!mb.dataset.icon) {
      mb.dataset.icon = 'music';
      mb.innerHTML = icon('music', 18) + '<span class="eq"><i></i><i></i><i></i></span>';
    }
    mb.title = 'Şu an çalan: ' + media.map((m) => m.title).join(', ');
  }
  const w = state.warp || {};
  $('vpn').classList.toggle('on', w.status === 'connected');
  $('vpn').classList.toggle('busy', !!w.busy || w.status === 'connecting');
  $('vpn').title = w.status === 'missing'
    ? 'VPN: Cloudflare WARP kurulu değil — tıkla, ücretsiz indir'
    : `VPN (Cloudflare WARP): ${w.status === 'connected' ? 'açık' : 'kapalı'}${w.scope === 'rota' ? ' · sadece Rota' : ' · tüm bilgisayar'} — sağ tıkla: seçenekler`;

  const dl = $('downloads');
  dl.classList.toggle('show', state.downloads.any);
  dl.classList.toggle('busy', state.downloads.active > 0);
  dl.style.setProperty('--p', Math.max(0.03, state.downloads.progress));
  $('url').placeholder = `${state.settings.searchEngine} ile ara veya adres yaz`;
}

// The bookmarks bar and side bar only change rarely, but state arrives many times a
// second while pages load (every blocked ad bumps a counter). Skip rebuilding them,
// and re-requesting their icons, unless their own data changed.
let bookmarksKey = '';
let sidebarKey = '';

function renderBookmarks() {
  const key = JSON.stringify([state.settings.bookmarksBar, state.bar, state.folders]);
  if (key === bookmarksKey) return;
  bookmarksKey = key;
  const bar = $('bookmarks');
  // Like Chrome, the bar only shows up once there is something to put in it.
  bar.hidden = !state.settings.bookmarksBar || (!state.bar.length && !state.folders.length);
  if (bar.hidden) return;
  bar.textContent = '';
  for (const f of state.folders) {
    const b = el('button', 'bm');
    b.innerHTML = icon('folder', 14);
    b.append(el('span', null, f));
    b.onclick = () => ui.send('menu:folder', f, posBelow(b));
    bar.append(b);
  }
  for (const bm of state.bar) {
    const b = el('button', 'bm');
    b.title = `${bm.title}\n${bm.url}`;
    const img = el('img');
    img.src = siteIcon(bm.url);
    img.onerror = () => {
      img.replaceWith(document.createRange().createContextualFragment(icon('globe', 14)));
    };
    b.append(img, el('span', null, bm.title));
    b.onclick = (e) => ui.send('bookmark:open', bm.url, e.ctrlKey);
    b.onauxclick = (e) => e.button === 1 && ui.send('bookmark:open', bm.url, true);
    b.oncontextmenu = (e) => {
      e.preventDefault();
      ui.send('menu:bookmark', bm.id, { x: e.clientX, y: e.clientY });
    };
    bar.append(b);
  }
  if (!state.bar.length && !state.folders.length) {
    bar.append(el('span', 'bm-empty', 'Yer imlerin burada görünür. ★ simgesine bas veya Ctrl+D kullan.'));
  }
}

function renderSidebar() {
  const key = JSON.stringify([state.settings.sidebar, state.panels, state.activePanel, state.openPanels, state.workspaces, state.activeWs]);
  if (key === sidebarKey) return;
  sidebarKey = key;
  const sb = $('sidebar');
  sb.hidden = !state.settings.sidebar;
  if (sb.hidden) return;
  const spaces = $('spaces');
  spaces.textContent = '';
  if (state.workspaces.length) {
    for (const w of state.workspaces) {
      const b = el('button', 'ws-btn', w.icon);
      b.title = `${w.name} (${w.count} sekme)`;
      if (w.id === state.activeWs) b.classList.add('active');
      else if (w.count) b.append(el('span', 'n', String(w.count)));
      b.onclick = () => ui.send('ws:switch', w.id);
      b.oncontextmenu = (e) => {
        e.preventDefault();
        ui.send('menu:ws', w.id, { x: e.clientX, y: e.clientY });
      };
      spaces.append(b);
    }
    const add = el('button', 'ws-add');
    add.innerHTML = icon('plus', 14);
    add.title = 'Yeni çalışma alanı';
    add.onclick = () => ui.send('menu:wsadd', posBelow(add));
    spaces.append(add);
  }
  const box = $('panels');
  box.textContent = '';
  for (const p of state.panels) {
    const b = el('button', 'panel-btn');
    b.title = p.title;
    if (state.activePanel === p.id) b.classList.add('active');
    if (state.openPanels.includes(p.id)) b.classList.add('open');
    if (p.id === 'gemini') {
      b.classList.add('gemini');
      b.innerHTML = GEMINI_SVG;
    } else if (p.url.startsWith('rota:')) {
      b.innerHTML = icon(p.url.startsWith('rota://ai') ? 'sparkle' : p.url.startsWith('rota://games') ? 'game' : p.url.startsWith('rota://tools') ? 'copy' : p.url.startsWith('rota://atlas') ? 'duo' : p.url.startsWith('rota://shelf') ? 'shelf' : 'edit', 20);
    } else {
      const img = el('img');
      img.src = siteIcon(p.url);
      img.onerror = () => {
        img.replaceWith(el('span', 'fav letter', p.title[0]));
      };
      b.append(img);
    }
    b.onclick = () => ui.send('panel:toggle', p.id);
    b.oncontextmenu = (e) => {
      e.preventDefault();
      ui.send('menu:panel', p.id, { x: e.clientX, y: e.clientY });
    };
    box.append(b);
  }
}

function reportLayout() {
  if (!state) return; // window resized before the first state arrived
  const hide = state &&((state.fullscreen && state.htmlFullscreen) || state.zen);
  const top = hide ? 0 : $('top').offsetHeight;
  const bottomBar = !hide && document.body.classList.contains('bar-bottom') ? $('toolbar').offsetHeight : 0;
  $('sidebar').style.bottom = bottomBar + 'px';
  $('vtabs').style.bottom = bottomBar + 'px';
  const side = hide || !state.settings.sidebar ? 0 : $('sidebar').offsetWidth;
  const vt = hide || !state.settings.verticalTabs ? 0 : $('vtabs').offsetWidth;
  const left = side + vt;
  $('sidebar').style.top = top + 'px';
  $('vtabs').style.top = top + 'px';
  $('vtabs').style.left = side + 'px';
  const key = top + ':' + left + ':' + bottomBar;
  if (key !== lastLayout) {
    lastLayout = key;
    ui.send('ui:layout', top, left, bottomBar);
  }
}
new ResizeObserver(reportLayout).observe($('top'));
window.addEventListener('resize', () => state && renderTabs());

// ---------- toolbar actions ----------
$('logo').onclick = () => ui.send('menu:main', posBelow($('logo')));
$('menu').onclick = () => {
  const r = $('menu').getBoundingClientRect();
  ui.send('menu:main', { x: r.right - 300, y: r.bottom + 2 });
};
$('newtab').onclick = () => ui.send('tab:new');
$('vnewtab').insertAdjacentHTML('afterbegin', icon('plus', 16));
$('vnewtab').onclick = () => ui.send('tab:new');
$('vtabs').addEventListener('dblclick', (e) => {
  if (e.target === $('vtabs') || e.target === $('vtabs-list')) ui.send('tab:new');
});
$('tabbar').addEventListener('dblclick', (e) => {
  if (e.target === $('tabbar') || e.target === $('tabs')) ui.send('tab:new');
});
$('back').onclick = () => ui.send('nav:back');
$('forward').onclick = () => ui.send('nav:forward');
$('reload').onclick = (e) => ui.send('nav:reload', e.shiftKey || e.ctrlKey);
$('home').onclick = () => ui.send('nav:home');
$('star').onclick = () => ui.send('bookmark:toggle');
$('siteicon').addEventListener('mousedown', (e) => {
  const tab = activeTab();
  if (!tab || !/^https?:/.test(tab.url)) return;
  e.preventDefault();
  ui.send('menu:site');
});
$('reader').onclick = () => ui.send('reader');
$('zoom').onclick = () => ui.send('nav:zoomreset');
$('shield').onclick = () => {
  const r = $('shield').getBoundingClientRect();
  ui.send('menu:shield', { x: r.left - 120, y: r.bottom + 2 });
};
$('night').onclick = () => ui.send('night');
$('vpn').onclick = () => ui.send('warp:toggle');
$('vpn').oncontextmenu = (e) => {
  e.preventDefault();
  ui.send('menu:warp');
};
$('downloads').onclick = () => ui.send('open:internal', 'downloads');
$('sb-add').onclick = () => ui.send('open:internal', 'settings', '#panels');
$('sb-history').onclick = () => ui.send('open:internal', 'history');
$('sb-reading').innerHTML = icon('reader');
$('sb-reading').onclick = () => ui.send('open:internal', 'reading');
$('media').onclick = () => ui.send('menu:media');
$('sb-bookmarks').onclick = () => ui.send('open:internal', 'bookmarks');
$('sb-settings').onclick = () => ui.send('open:internal', 'settings');

// ---------- omnibox ----------
const url = $('url');
let shownText = ''; // what the bar held when it got the focus
let draft = null; // unfinished typing, kept while another window or the page has the focus

url.addEventListener('focus', () => {
  omniFocused = true;
  $('omnibox').classList.add('focus');
  const tab = activeTab();
  const full = tab && tab.url !== NEWTAB ? tab.url : '';
  shownText = full;
  if (draft && tab && draft.tab === tab.id && draft.url === tab.url) {
    url.value = draft.text;
    typedText = draft.text;
  } else {
    url.value = full;
    typedText = full;
    setTimeout(() => {
      if (url.value === full) url.select(); // not over a letter typed in the meantime
    }, 0);
  }
  draft = null;
  renderToolbar();
  // a link waiting on the clipboard is offered right away
  if (state.settings.clipLink !== false) ui.send('suggest:clip', typedText);
});

url.addEventListener('blur', () => {
  omniFocused = false;
  const tab = activeTab();
  draft = tab && typedText.trim() && typedText !== shownText ? { tab: tab.id, url: tab.url, text: typedText } : null;
  $('omnibox').classList.remove('focus');
  setTimeout(() => {
    if (!omniFocused) hideSuggest();
  }, 180);
  renderToolbar();
});

url.addEventListener('input', () => {
  typedText = url.value;
  suggestIndex = -1;
  if (!typedText.trim()) return hideSuggest();
  ui.send('suggest:query', typedText);
});

url.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!suggestItems.length) return;
    e.preventDefault();
    const n = suggestItems.length;
    suggestIndex = e.key === 'ArrowDown' ? (suggestIndex + 1) % n : (suggestIndex - 1 + n) % n;
    const item = suggestItems[suggestIndex];
    url.value = item.type === 'search' ? item.title : item.type === 'calc' ? typedText : item.url;
    showSuggest();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const item = suggestIndex >= 0 ? suggestItems[suggestIndex] : null;
    if (item && item.type === 'calc') return copyAnswer(item);
    go(item ? item.url : null, url.value, e.altKey);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    if (suggestItems.length) {
      hideSuggest();
      url.value = typedText;
    } else {
      leaveBar();
    }
  }
});

// Leaves the bar on purpose: nothing unfinished to keep.
function leaveBar() {
  typedText = shownText;
  url.blur();
  draft = null; // no blur event comes when the window itself is not in front
}

function go(target, text, newTab) {
  hideSuggest();
  let t = (text || '').trim();
  if (!target && /^[\p{L}\p{N}-]+$/u.test(t) && window.__ctrlEnter) t = `www.${t}.com`;
  ui.send('nav:go', t, { url: target || null, newTab });
  leaveBar();
}

// Ctrl+Enter turns "google" into www.google.com, like other browsers.
url.addEventListener('keydown', (e) => {
  window.__ctrlEnter = e.key === 'Enter' && e.ctrlKey;
}, true);

function showSuggest() {
  const r = $('omnibox').getBoundingClientRect();
  const up = document.body.classList.contains('bar-bottom');
  ui.send('suggest:show', {
    rect: up ? { x: r.left, y: r.top - 4, width: r.width, above: true } : { x: r.left, y: r.bottom + 4, width: r.width },
    items: suggestItems,
    selected: suggestIndex,
    query: typedText,
    dark: document.body.classList.contains('dark'),
  });
}

function hideSuggest() {
  suggestItems = [];
  suggestIndex = -1;
  ui.send('suggest:hide');
}

ui.on('suggest:list', (items, forText) => {
  if (!omniFocused || forText !== typedText) return;
  suggestItems = items;
  if (suggestIndex >= items.length) suggestIndex = -1;
  showSuggest();
});

ui.on('suggest:picked', (item) => {
  if (item && item.type === 'calc') copyAnswer(item);
  else if (item) go(item.url, item.title, false);
});

function copyAnswer(item) {
  hideSuggest();
  ui.send('calc:copy', item.value);
  leaveBar();
}

ui.on('focus-omnibox', (prefix) => {
  url.focus();
  if (prefix === '?') {
    url.value = '';
    typedText = '';
  }
});

// ---------- find bar ----------
const find = $('findinput');
ui.on('find:show', () => {
  $('findbar').hidden = false;
  reportLayout();
  find.focus();
  find.select();
  if (find.value) ui.send('find:query', find.value, { forward: true });
});
find.addEventListener('input', () => ui.send('find:query', find.value, { forward: true }));
find.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.ctrlKey) return semantic();
  if (e.key === 'Enter') ui.send('find:query', find.value, { forward: !e.shiftKey, findNext: true });
  else if (e.key === 'Escape') ui.send('find:close');
});
$('findnext').onclick = () => ui.send('find:query', find.value, { forward: true, findNext: true });
$('findprev').onclick = () => ui.send('find:query', find.value, { forward: false, findNext: true });
$('findclose').onclick = () => ui.send('find:close');
// Semantic find: closest paragraphs by meaning (local AI), or by word roots without it.
function semantic() {
  if (!find.value.trim()) return;
  $('findcount').textContent = '…';
  $('findsem').classList.add('busy');
  ui.send('find:semantic', find.value);
}
$('findsem').onclick = semantic;
ui.on('find:semantic', ({ count }) => {
  $('findsem').classList.remove('busy');
  $('findcount').textContent = count ? `≈ ${count}` : '≈ 0';
  find.classList.toggle('nomatch', !count);
});
ui.on('find:next', (forward) => ui.send('find:query', find.value, { forward, findNext: true }));
ui.on('find:result', ({ active, total }) => {
  $('findcount').textContent = find.value ? `${active}/${total}` : '';
  find.classList.toggle('nomatch', !!find.value && total === 0);
});

// ---------- toast ----------
// A toast may carry one action button ("Geri al" after closing a tab); it then
// stays a little longer and takes clicks.
ui.on('toast', (text, action) => {
  const t = $('toast');
  t.querySelector('.msg').textContent = text;
  const b = t.querySelector('.act');
  b.hidden = !action;
  t.classList.toggle('has-act', !!action);
  b.onclick = null;
  if (action) {
    b.textContent = action.label;
    b.onclick = () => {
      ui.send(action.channel, ...(action.args || []));
      t.classList.remove('show');
    };
  }
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), action ? 5000 : 2600);
});
$('toast').addEventListener('mouseenter', () => $('toast').classList.contains('has-act') && clearTimeout(toastTimer));
$('toast').addEventListener('mouseleave', () => {
  if (!$('toast').classList.contains('has-act')) return;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 1500);
});

ui.on('state', (s) => {
  state = s;
  render();
});

// Game mode: tell Rota when this window is completely covered or shown again.
document.addEventListener('visibilitychange', () => ui.send('ui:visibility', document.visibilityState));

// The strip between the side panel and the page: drag it to resize, double-click to reset.
const grip = el('div', 'panel-grip');
grip.hidden = true;
document.body.append(grip);
let gripBox = null;
ui.on('panel:box', (b) => {
  gripBox = b;
  grip.hidden = !b;
  if (b) Object.assign(grip.style, { left: b.x + b.width + 'px', top: b.y + 'px', height: b.height + 'px' });
});
grip.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !gripBox) return;
  grip.setPointerCapture(e.pointerId);
  grip.classList.add('drag');
  const from = gripBox.width - e.clientX;
  let last = 0;
  let moved = false;
  const move = (m) => {
    if (Date.now() - last < 16) return;
    last = Date.now();
    moved = true;
    ui.send('panel:resize', from + m.clientX, false);
  };
  const up = (m) => {
    grip.classList.remove('drag');
    grip.removeEventListener('pointermove', move);
    if (moved) ui.send('panel:resize', from + m.clientX, true);
  };
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', up, { once: true });
});
grip.addEventListener('dblclick', () => ui.send('panel:resize', 0, true));

ui.send('ui:ready');
// Layout changes when classes such as bar-bottom or no-chrome switch.
new MutationObserver(() => state && reportLayout()).observe(document.body, { attributes: true, attributeFilter: ['class'] });
