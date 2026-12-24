// Runs in every tab. Internal rota:// pages get the bridge; web pages get password save/fill.
const { contextBridge, ipcRenderer, webFrame } = require('electron');

if (location.protocol === 'rota:' && window.top === window) {
  try {
    const i18n = ipcRenderer.sendSync('i18n:script');
    if (i18n) webFrame.executeJavaScript(i18n).catch(() => {});
  } catch {
    // no translation
  }
  contextBridge.exposeInMainWorld('rota', {
    call: (name, ...args) => ipcRenderer.invoke('internal', name, ...args),
    on: (channel, fn) => {
      if (!['downloads:changed', 'notes:changed', 'ai:chunk', 'ai:request', 'atlas:changed', 'shelf:changed'].includes(channel)) return;
      ipcRenderer.on(channel, (event, ...args) => fn(...args));
    },
  });
} else if (/^https?:$/.test(location.protocol)) {
  // Ad-blocking scriptlets have to run before the page's own scripts.
  try {
    // Each snippet gets its own function scope: several of them declare the same helpers.
    const scripts = [...new Set(ipcRenderer.sendSync('shields:scripts', location.href) || [])];
    for (const code of scripts) webFrame.executeJavaScript(`(function () { try {\n${code}\n} catch (e) {} })();`).catch(() => {});
  } catch {
    // tab not ready yet
  }
  if (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1') setupPasswords();
  // Tell Rota when you clicked or typed here, so the pop-up blocker lets those windows through.
  let lastPing = 0;
  const ping = (e) => {
    if (!e.isTrusted) return; // a page can fake clicks
    const now = Date.now();
    if (now - lastPing < 250) return;
    lastPing = now;
    ipcRenderer.send('page:activation');
  };
  window.addEventListener('pointerdown', ping, true);
  window.addEventListener('keydown', ping, true);
  ipcRenderer.invoke('page:prefs').then((prefs) => {
    if (!prefs) return;
    L = prefs.labels || {};
    if (prefs.gestures) setupGesturesV2();
    if (prefs.vim && window.top === window) setupVim();
    if (prefs.dataViewer !== false && window.top === window) setupDataViewer();
    if (prefs.popout && window.top === window) setupVideoButton();
    if (prefs.peek) setupPeek();
    if (prefs.drafts && window.top === window) setupDrafts();
    if (prefs.videoResume) setupVideoResume();
    if (prefs.swipe && window.top === window) setupSwipe();
    if (window.top === window) setupSyncScroll();
    if (prefs.webstore && window.top === window) setupWebStore();
    if (prefs.codeButton && /(^|\.)(github\.com|stackoverflow\.com|stackexchange\.com|superuser\.com|serverfault\.com|gitlab\.com)$/.test(location.hostname)) setupCodeButton();
  }).catch(() => {});
}


// Chrome Web Store: a "Rota'ya Ekle" button on every extension page (the store's own button
// only works in Chrome). Rota downloads the CRX3 package itself and asks before installing.
function setupWebStore() {
  let host = null;
  let main = null;
  let side = null;
  let shown = '';
  const make = () => {
    host = document.createElement('rota-webstore');
    host.style.cssText = 'position:fixed;z-index:2147483647;right:28px;bottom:28px';
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = '.bar{display:flex;gap:8px;align-items:center}button{all:initial;font:600 14px "Segoe UI",sans-serif;color:#fff;background:#1a73e8;border-radius:20px;padding:10px 20px;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.25)}button:hover{background:#1765cc}button[disabled]{opacity:.7;cursor:default}button.ok{background:#188038}button.ghost{background:#fff;color:#c5221f;border:1px solid #dadce0;padding:9px 16px}';
    const bar = document.createElement('div');
    bar.className = 'bar';
    main = document.createElement('button');
    side = document.createElement('button');
    side.className = 'ghost';
    side.textContent = tl('Kaldır');
    bar.append(main, side);
    root.append(style, bar);
    document.documentElement.appendChild(host);
  };
  const idNow = () => (location.pathname.match(/\/detail\/(?:[^/]+\/)?([a-p]{32})/) || [])[1];
  const render = async () => {
    const id = idNow();
    if (!id) {
      if (host) host.style.display = 'none';
      shown = '';
      return;
    }
    if (!host) make();
    host.style.display = '';
    shown = id;
    const st = await ipcRenderer.invoke('webstore:status', id);
    if (!st || shown !== id) return;
    main.disabled = st.busy || st.installed;
    main.className = st.installed ? 'ok' : '';
    main.textContent = st.busy ? tl('Kuruluyor…') : st.installed ? '✓ ' + (st.enabled ? tl('Rota’da yüklü') : tl('Kapalı — Eklentiler sayfasından aç')) : '+ ' + tl('Rota’ya Ekle');
    side.style.display = st.installed && !st.busy ? '' : 'none';
    main.onclick = async () => {
      main.disabled = true;
      main.textContent = tl('Kuruluyor…');
      const r = await ipcRenderer.invoke('webstore:install', id);
      if (r && r.error) {
        main.textContent = '⚠ ' + tl('Kurulamadı');
        main.title = r.error;
        setTimeout(render, 4000);
        return;
      }
      render();
    };
    side.onclick = async () => {
      if (await ipcRenderer.invoke('webstore:remove', id)) render();
    };
  };
  let last = '';
  let ticks = 0;
  setInterval(() => {
    // New page in the store's single-page app, or a few seconds passed (installed elsewhere?).
    if (location.pathname !== last || (++ticks % 8 === 0 && !document.hidden && shown)) {
      last = location.pathname;
      render();
    }
  }, 500);
}

// A small "pop out" button over playing videos, like Opera's video pop-out.
// Translated words for things Rota draws inside pages (filled from page:prefs).
let L = {};
const tl = (k) => L[k] || k;

function setupVideoButton() {
  let host = null;
  let button = null;
  let current = null;
  let hideTimer = null;
  let last = 0;

  function make() {
    host = document.createElement('rota-video-popout');
    host.style.cssText = 'position:fixed;z-index:2147483647;top:0;left:0;display:none;pointer-events:auto';
    const root = host.attachShadow({ mode: 'closed' });
    // Built with DOM calls, not innerHTML: sites like YouTube enforce Trusted Types.
    const style = document.createElement('style');
    style.textContent = '.bar{display:flex;gap:6px}button{all:initial;font:600 13px "Segoe UI",sans-serif;color:#fff;background:rgba(20,18,30,.82);border:1px solid rgba(255,255,255,.25);border-radius:16px;padding:6px 13px;cursor:pointer;display:flex;gap:6px;align-items:center;box-shadow:0 4px 14px rgba(0,0,0,.35)}button:hover{background:rgba(139,92,246,.95)}';
    button = document.createElement('button');
    button.type = 'button';
    button.textContent = '⧉ Videoyu ayır';
    // Playback speed: each click moves to the next speed.
    const SPEEDS = [1, 1.25, 1.5, 2, 0.75];
    const speed = document.createElement('button');
    speed.type = 'button';
    speed.title = 'Oynatma hızı';
    speed.textContent = '1x';
    speed.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!current) return;
      const i = SPEEDS.indexOf(current.playbackRate);
      current.playbackRate = SPEEDS[(i + 1) % SPEEDS.length];
      speed.textContent = current.playbackRate + 'x';
    });
    host.syncSpeed = () => {
      if (current) speed.textContent = current.playbackRate + 'x';
    };
    const bar = document.createElement('div');
    bar.className = 'bar';
    bar.append(button, speed);
    root.append(style, bar);
    button.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!current) return;
      try {
        if (document.pictureInPictureElement === current) await document.exitPictureInPicture();
        else {
          current.disablePictureInPicture = false;
          await current.requestPictureInPicture();
        }
      } catch {
        // some players block it
      }
      hide();
    });
    host.addEventListener('mouseenter', () => clearTimeout(hideTimer));
    document.documentElement.appendChild(host);
  }

  function hide() {
    if (host) host.style.display = 'none';
    current = null;
  }

  document.addEventListener('mousemove', (e) => {
    const now = Date.now();
    if (now - last < 150) return;
    last = now;
    const video = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.tagName === 'VIDEO');
    if (!video || video.clientWidth < 240 || video.clientHeight < 140 || video.readyState === 0) {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(hide, 1200);
      return;
    }
    clearTimeout(hideTimer);
    if (!host) make();
    if (!host.isConnected) document.documentElement.appendChild(host);
    current = video;
    host.syncSpeed();
    const r = video.getBoundingClientRect();
    host.style.display = 'block';
    host.style.left = Math.round(r.left + r.width / 2 - 90) + 'px';
    host.style.top = Math.round(Math.max(r.top, 0) + 12) + 'px';
  }, { passive: true, capture: true });
}

function setupPasswords() {
  const USER_TYPES = new Set(['text', 'email', 'tel', '']);
  let lastSent = '';
  let creds = null;
  let asked = false;

  const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);

  function passwordIn(root) {
    return [...(root || document).querySelectorAll('input[type=password]')].find((i) => visible(i) && i.value) || null;
  }

  // The username box is the last visible text-like input before the password box.
  function userFor(pw) {
    const scope = pw.form || document;
    const before = [...scope.querySelectorAll('input')].filter((i) =>
      USER_TYPES.has((i.getAttribute('type') || '').toLowerCase()) && visible(i) &&
      (i.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING));
    return before.pop() || null;
  }

  function capture(root) {
    const pw = passwordIn(root);
    if (!pw) return;
    const user = userFor(pw);
    const username = user ? user.value.trim() : '';
    const key = username + '\u0000' + pw.value;
    if (key === lastSent) return;
    lastSent = key;
    ipcRenderer.send('pw:submitted', { username, password: pw.value });
  }

  document.addEventListener('submit', (e) => capture(e.target), true);
  document.addEventListener('keydown', (e) => {
    const t = e.target;
    if (e.key === 'Enter' && t instanceof HTMLInputElement && t.type === 'password' && t.value) capture(t.form || document);
  }, true);
  document.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('button, input[type=submit], [role=button]') : null;
    if (!b) return;
    const label = (b.textContent || b.value || b.getAttribute('aria-label') || '').trim();
    const submitLike = (b.tagName === 'BUTTON' && b.form && (b.getAttribute('type') || 'submit') === 'submit') ||
      b.type === 'submit' || /giriş|oturum|log ?in|sign ?in|devam|ileri|next|continue|submit|gönder/i.test(label);
    if (submitLike && passwordIn(document)) capture(document);
  }, true);

  function setValue(input, value) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function fill(user, pw, c) {
    if (user && !user.value && c.username) setValue(user, c.username);
    if (pw && !pw.value) setValue(pw, c.password);
  }

  // Fill only after the person clicks or tabs into a login box, never on page load and never
  // because a script focused it (that would hand the password to a hidden form).
  let lastReal = 0;
  const real = (e) => {
    if (e.isTrusted) lastReal = Date.now();
  };
  document.addEventListener('pointerdown', real, true);
  document.addEventListener('keydown', real, true);
  document.addEventListener('focusin', (e) => offer(e.target), true);
  // A box the page focused by itself is filled when you click it.
  document.addEventListener('click', (e) => e.isTrusted && e.target === document.activeElement && offer(e.target), true);
  async function offer(t) {
    if (Date.now() - lastReal > 1500) return;
    if (!(t instanceof HTMLInputElement)) return;
    const pw = t.type === 'password' ? t : [...document.querySelectorAll('input[type=password]')].find(visible);
    if (!pw) return;
    const user = userFor(pw);
    if (t !== pw && t !== user) return;
    if (!asked) {
      asked = true;
      creds = await ipcRenderer.invoke('pw:fill');
    }
    if (!creds || !creds.length) return;
    const c = user && user.value ? creds.find((x) => x.username === user.value) : creds[0];
    if (c) fill(user, pw, c);
  }

  // A generated password goes into the box you right-clicked and any empty "repeat password" box.
  ipcRenderer.on('pw:generated', (e, pw) => {
    const active = document.activeElement;
    const first = active instanceof HTMLInputElement && active.type === 'password' ? active : [...document.querySelectorAll('input[type=password]')].find(visible);
    if (!first) return;
    const scope = first.form || document;
    setValue(first, pw);
    for (const other of scope.querySelectorAll('input[type=password]')) if (other !== first && visible(other) && !other.value) setValue(other, pw);
  });

  ipcRenderer.on('pw:apply', (e, c) => {
    const active = document.activeElement;
    const pw = active instanceof HTMLInputElement && active.type === 'password'
      ? active
      : [...document.querySelectorAll('input[type=password]')].find(visible);
    if (!pw) return;
    const user = userFor(pw);
    if (user) setValue(user, c.username);
    setValue(pw, c.password);
  });
}

// "Open in editor" button on code blocks (GitHub, Stack Overflow…): sends the code to NOVA
// or the editor chosen in settings.
function setupCodeButton() {
  const style = document.createElement('style');
  style.textContent = '.rota-code-btn{position:absolute;top:6px;right:6px;z-index:5;padding:3px 9px;border-radius:7px;border:1px solid rgba(139,92,246,.6);'
    + 'background:rgba(20,18,30,.88);color:#e9d5ff;font:600 11.5px system-ui,sans-serif;cursor:pointer;opacity:0;transition:opacity .15s}'
    + '.rota-code-host:hover>.rota-code-btn{opacity:1}.rota-code-btn:hover{background:#8b5cf6;color:#fff}';
  const langOf = (pre) => {
    const host = pre.closest('[class*="highlight-source-"],[class*="lang-"],[class*="language-"]') || pre.querySelector('code') || pre;
    const m = String(host.className || '').match(/(?:highlight-source-|lang-|language-)([\w+#-]+)/);
    return m ? m[1] : '';
  };
  const add = () => {
    for (const pre of document.querySelectorAll('pre')) {
      if (pre.dataset.rotaCode || (pre.innerText || '').trim().length < 12) continue;
      pre.dataset.rotaCode = '1';
      const host = pre.parentElement && getComputedStyle(pre.parentElement).position !== 'static' ? pre.parentElement : pre;
      if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
      host.classList.add('rota-code-host');
      const b = document.createElement('button');
      b.className = 'rota-code-btn';
      b.textContent = tl('⧉ NOVA’da aç');
      b.title = tl('Bu kodu editörde aç');
      b.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.isTrusted) ipcRenderer.send('code:open', { code: pre.innerText, lang: langOf(pre), url: location.href });
      });
      host.appendChild(b);
    }
  };
  const go = () => {
    document.head.appendChild(style);
    add();
    let t = null;
    new MutationObserver(() => {
      clearTimeout(t);
      t = setTimeout(add, 600);
    }).observe(document.body, { childList: true, subtree: true });
  };
  if (document.body) go();
  else document.addEventListener('DOMContentLoaded', go, { once: true });
}

// Shift+click on a link: preview it in a floating window instead of a new tab.
function setupPeek() {
  document.addEventListener('click', (e) => {
    if (!e.isTrusted || !e.shiftKey || e.button !== 0 || e.ctrlKey || e.altKey) return;
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || !/^https?:/.test(a.href)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    ipcRenderer.send('page:peek', a.href);
  }, true);
}

// Split screen "scroll together": the scroll position is shared as a fraction of the page.
function setupSyncScroll() {
  let on = false;
  let quietUntil = 0;
  let last = 0;
  ipcRenderer.on('rota:syncScroll', (event, value) => {
    on = !!value;
  });
  ipcRenderer.on('rota:scrollTo', (event, ratio) => {
    quietUntil = Date.now() + 250;
    const max = document.documentElement.scrollHeight - innerHeight;
    window.scrollTo({ top: Math.max(0, ratio * max), behavior: 'instant' });
  });
  window.addEventListener('scroll', () => {
    if (!on || Date.now() < quietUntil) return;
    const now = Date.now();
    if (now - last < 30) return;
    last = now;
    const max = document.documentElement.scrollHeight - innerHeight;
    ipcRenderer.send('page:scroll', max > 0 ? scrollY / max : 0);
  }, { passive: true });
}

// Two-finger swipe on a touchpad (or a tilt wheel): left = back, right = forward,
// with an arrow that fills up while swiping. Pages that scroll sideways keep the gesture.
function setupSwipe() {
  let sum = 0;
  let timer = null;
  let arrow = null;
  const LIMIT = 260;
  const canScroll = (el, dx) => {
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      if (n.scrollWidth > n.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(n).overflowX)) {
        if ((dx < 0 && n.scrollLeft > 0) || (dx > 0 && n.scrollLeft + n.clientWidth < n.scrollWidth - 1)) return true;
      }
    }
    const r = document.scrollingElement;
    return (dx < 0 && r.scrollLeft > 0) || (dx > 0 && r.scrollLeft + innerWidth < r.scrollWidth - 1);
  };
  const show = () => {
    if (!arrow) {
      arrow = document.createElement('div');
      arrow.style.cssText = 'position:fixed;top:50%;width:46px;height:46px;margin-top:-23px;border-radius:50%;z-index:2147483647;display:grid;place-items:center;'
        + 'font:700 24px system-ui;color:#fff;background:rgba(20,18,30,.75);pointer-events:none;transition:opacity .15s;';
      document.documentElement.appendChild(arrow);
    }
    const p = Math.min(1, Math.abs(sum) / LIMIT);
    arrow.textContent = sum < 0 ? '←' : '→';
    arrow.style.left = sum < 0 ? `${8 + p * 20}px` : '';
    arrow.style.right = sum > 0 ? `${8 + p * 20}px` : '';
    arrow.style.opacity = String(0.25 + p * 0.75);
    arrow.style.background = p >= 1 ? 'rgba(139,92,246,.95)' : 'rgba(20,18,30,.75)';
  };
  window.addEventListener('wheel', (e) => {
    if (e.ctrlKey || Math.abs(e.deltaX) < Math.abs(e.deltaY) * 1.5 || e.deltaX === 0) return;
    if (canScroll(e.target, e.deltaX)) return;
    sum += e.deltaX;
    show();
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (Math.abs(sum) >= LIMIT) ipcRenderer.send('page:gesture', sum < 0 ? 'back' : 'forward');
      sum = 0;
      if (arrow) {
        arrow.remove();
        arrow = null;
      }
    }, 180);
  }, { passive: true });
}

// Right-button gestures as strokes: L, R, U, D and two-stroke ones such as DR or UL.
// What each one does is chosen in Settings (default: L back, R forward, U reload, DR close tab…).
function setupGesturesV2() {
  let start = null;
  let last = null;
  let seq = '';
  let fired = false;
  let label = null;
  const ARROW = { L: '←', R: '→', U: '↑', D: '↓' };
  const show = () => {
    if (!label) {
      label = document.createElement('div');
      label.style.cssText = 'position:fixed;left:50%;top:40%;transform:translate(-50%,-50%);z-index:2147483647;pointer-events:none;'
        + 'background:rgba(20,18,30,.85);color:#fff;font:700 30px system-ui;padding:10px 18px;border-radius:14px;letter-spacing:4px';
      document.documentElement.appendChild(label);
    }
    label.textContent = [...seq].map((c) => ARROW[c]).join('');
  };
  const hide = () => {
    if (label) label.remove();
    label = null;
  };
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 2) return;
    start = last = { x: e.screenX, y: e.screenY };
    seq = '';
    fired = false;
  }, true);
  document.addEventListener('mousemove', (e) => {
    if (!start || !(e.buttons & 2)) return;
    const dx = e.screenX - last.x;
    const dy = e.screenY - last.y;
    if (Math.abs(dx) < 40 && Math.abs(dy) < 40) return;
    const dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'L' : 'R') : dy < 0 ? 'U' : 'D';
    last = { x: e.screenX, y: e.screenY };
    if (seq[seq.length - 1] !== dir && seq.length < 3) {
      seq += dir;
      show();
    }
  }, true);
  document.addEventListener('mouseup', (e) => {
    if (e.button !== 2 || !start) return;
    start = null;
    hide();
    if (seq) {
      fired = true;
      ipcRenderer.send('page:gesture', seq);
    }
  }, true);
  window.addEventListener('contextmenu', (e) => {
    if (fired) {
      fired = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
}

// Vim mode: f = hints on links (type the letters to click), j/k scroll, d/u half page,
// gg / G top / bottom, H / L back / forward, r reload, x close tab, t new tab, J / K tabs.
function setupVim() {
  const editable = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  let hints = null;
  let typed = '';
  let lastG = 0;
  const LETTERS = 'asdfghjklqwertyuiopzxcvbnm';
  const clearHints = () => {
    if (hints) hints.layer.remove();
    hints = null;
    typed = '';
  };
  const showHints = () => {
    const targets = [...document.querySelectorAll('a[href], button, [role=button], input, textarea, select, summary, [onclick]')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 2 && r.height > 2 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth && getComputedStyle(el).visibility !== 'hidden';
    }).slice(0, 26 * 26);
    const len = targets.length > 26 ? 2 : 1;
    const code = (i) => (len === 1 ? LETTERS[i] : LETTERS[Math.floor(i / 26)] + LETTERS[i % 26]);
    const layer = document.createElement('div');
    layer.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none';
    const list = targets.map((el, i) => {
      const r = el.getBoundingClientRect();
      const tag = document.createElement('span');
      tag.textContent = code(i);
      tag.style.cssText = `position:fixed;left:${Math.max(0, r.left)}px;top:${Math.max(0, r.top)}px;background:#fde047;color:#111;font:700 11px ui-monospace,Consolas,monospace;padding:1px 3px;border-radius:3px;box-shadow:0 1px 3px rgba(0,0,0,.4);text-transform:uppercase`;
      layer.appendChild(tag);
      return { el, code: code(i), tag };
    });
    document.documentElement.appendChild(layer);
    hints = { layer, list };
  };
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (hints) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') return clearHints();
      if (e.key.length !== 1) return;
      typed += e.key.toLowerCase();
      const left = hints.list.filter((h) => h.code.startsWith(typed));
      for (const h of hints.list) h.tag.style.display = h.code.startsWith(typed) ? '' : 'none';
      if (!left.length) return clearHints();
      if (left.length === 1 && left[0].code === typed) {
        const el = left[0].el;
        clearHints();
        if (editable(el)) el.focus();
        else el.click();
      }
      return;
    }
    if (editable(document.activeElement)) return;
    const send = (a) => ipcRenderer.send('page:vim', a);
    const k = e.key;
    let done = true;
    if (k === 'f') showHints();
    else if (k === 'j') scrollBy({ top: 70 });
    else if (k === 'k') scrollBy({ top: -70 });
    else if (k === 'd') scrollBy({ top: innerHeight / 2, behavior: 'smooth' });
    else if (k === 'u') scrollBy({ top: -innerHeight / 2, behavior: 'smooth' });
    else if (k === 'G') scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
    else if (k === 'g') {
      if (Date.now() - lastG < 500) scrollTo({ top: 0, behavior: 'smooth' });
      lastG = Date.now();
    } else if (k === 'H') send('back');
    else if (k === 'L') send('forward');
    else if (k === 'r') send('reload');
    else if (k === 'x') send('close');
    else if (k === 't') send('newtab');
    else if (k === 'J') send('prevtab');
    else if (k === 'K') send('nexttab');
    else done = false;
    if (done) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
  window.addEventListener('scroll', () => hints && clearHints(), { passive: true });
}

// JSON / YAML viewer: API answers shown as a coloured tree that folds open and shut.
function setupDataViewer() {
  const go = () => {
    const type = document.contentType || '';
    // Raw text answers are one <pre> (Chromium may add its own small formatter box next to it).
    const kids = document.body ? [...document.body.children].filter((e) => !e.classList.contains('json-formatter-container')) : [];
    const pre = kids.length === 1 && kids[0].tagName === 'PRE' ? kids[0] : null;
    if (!pre) return;
    const text = pre.textContent;
    let json;
    const isJson = /json/.test(type) || (/^text\/plain/.test(type) && /^\s*[{[]/.test(text));
    const isYaml = /yaml/.test(type) || /\.ya?ml(\?|$)/i.test(location.pathname);
    if (isJson) {
      try {
        json = JSON.parse(text);
      } catch {
        return;
      }
    } else if (!isYaml) return;
    const style = document.createElement('style');
    style.textContent = `
      body{margin:0;background:#16151f;color:#e4e4e7;font:13px/1.55 ui-monospace,Consolas,monospace}
      .rv-bar{position:sticky;top:0;display:flex;gap:6px;padding:8px 12px;background:#1e1d2a;border-bottom:1px solid #2f2d3f;z-index:2}
      .rv-bar button{background:#2a283b;color:#e4e4e7;border:1px solid #3a3850;border-radius:8px;padding:4px 10px;font:12px system-ui;cursor:pointer}
      .rv-bar button.on{background:#8b5cf6;border-color:transparent;color:#fff}
      .rv{padding:10px 14px}.rv details{margin-left:16px}.rv summary{cursor:pointer;list-style:none;margin-left:-16px}
      .rv summary::before{content:'▸';display:inline-block;width:16px;color:#8b8a9c}.rv details[open]>summary::before{content:'▾'}
      .k{color:#c4b5fd}.s{color:#86efac}.n{color:#fdba74}.b{color:#f9a8d4}.z{color:#94a3b8}.c{color:#8b8a9c}
      .rv .row{margin-left:16px}.raw{white-space:pre-wrap;padding:10px 14px;margin:0}`;
    document.head.appendChild(style);
    const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    const val = (v) => {
      if (v === null) return '<span class="z">null</span>';
      if (typeof v === 'string') return `<span class="s">"${esc(v)}"</span>`;
      if (typeof v === 'number') return `<span class="n">${v}</span>`;
      if (typeof v === 'boolean') return `<span class="b">${v}</span>`;
      return '';
    };
    const node = (key, v, depth) => {
      const label = key === null ? '' : `<span class="k">${esc(key)}</span>: `;
      if (v && typeof v === 'object') {
        const arr = Array.isArray(v);
        const entries = arr ? v.map((x, i) => [i, x]) : Object.entries(v);
        const summary = `${label}<span class="c">${arr ? `[${entries.length}]` : `{${entries.length}}`}</span>`;
        return `<details${depth < 2 ? ' open' : ''}><summary>${summary}</summary>${entries.map(([k, x]) => node(arr ? k : k, x, depth + 1)).join('')}</details>`;
      }
      return `<div class="row">${label}${val(v)}</div>`;
    };
    const yamlHtml = () => esc(text).split('\n').map((l) => l
      .replace(/^(\s*#.*)$/, '<span class="c">$1</span>')
      .replace(/^(\s*-?\s*)([\w.-]+)(:)/, '$1<span class="k">$2</span>$3')
      .replace(/(:\s+)(true|false|null|~)\s*$/, '$1<span class="b">$2</span>')
      .replace(/(:\s+)(-?\d[\d.]*)\s*$/, '$1<span class="n">$2</span>')).join('\n');
    const bar = document.createElement('div');
    bar.className = 'rv-bar';
    const tree = document.createElement('div');
    tree.className = 'rv';
    const raw = document.createElement('pre');
    raw.className = 'raw';
    if (json !== undefined) {
      tree.innerHTML = node(null, json, 0);
      raw.textContent = JSON.stringify(json, null, 2);
    } else {
      tree.innerHTML = `<pre class="raw" style="padding:0">${yamlHtml()}</pre>`;
      raw.textContent = text;
    }
    const mk = (name, on, fn) => {
      const b = document.createElement('button');
      b.textContent = name;
      if (on) b.className = 'on';
      b.onclick = () => {
        bar.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b && name !== tl('Kopyala')));
        fn();
      };
      bar.appendChild(b);
      return b;
    };
    mk(tl('Ağaç'), true, () => { tree.style.display = ''; raw.style.display = 'none'; });
    mk(tl('Ham'), false, () => { tree.style.display = 'none'; raw.style.display = ''; });
    if (json !== undefined) {
      mk(tl('Tümünü genişlet'), false, () => tree.querySelectorAll('details').forEach((d) => (d.open = true)));
      mk(tl('Tümünü daralt'), false, () => tree.querySelectorAll('details').forEach((d) => (d.open = false)));
    }
    mk(tl('Kopyala'), false, () => navigator.clipboard.writeText(raw.textContent));
    raw.style.display = 'none';
    for (const box of document.querySelectorAll('.json-formatter-container')) box.remove();
    document.body.replaceChildren(bar, tree, raw);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go, { once: true });
  else go();
}


// Text rescue: longer texts typed into boxes on web pages are kept by Rota for a week.
// When the same box is empty later (tab closed, page crashed, login expired), a small
// "Yazını geri yükle" button offers the text back.
function setupDrafts() {
  const timers = new WeakMap();
  const editable = (t) => {
    if (!t || t.nodeType !== 1) return null;
    if (t.tagName === 'TEXTAREA') {
      if (t.readOnly || t.disabled) return null;
      const ac = (t.getAttribute('autocomplete') || '').toLowerCase();
      if (/cc-|one-time-code|password/.test(ac)) return null;
      return t;
    }
    if (!t.isContentEditable) return null;
    let host = t;
    while (host.parentElement && host.parentElement.isContentEditable) host = host.parentElement;
    return host;
  };
  const textOf = (f) => (f.tagName === 'TEXTAREA' ? f.value : f.innerText || '');
  const fieldKey = (f) => {
    const isArea = f.tagName === 'TEXTAREA';
    const name = f.getAttribute('name') || f.id || f.getAttribute('aria-label') || f.getAttribute('placeholder') || '';
    if (name) return (isArea ? 'ta|' : 'ce|') + name;
    const all = [...document.querySelectorAll(isArea ? 'textarea' : '[contenteditable]')].filter((x) => !isArea ? !(x.parentElement && x.parentElement.isContentEditable) : true);
    return (isArea ? 'ta#' : 'ce#') + all.indexOf(f);
  };
  const labelOf = (f) => {
    const lab = f.id && document.querySelector(`label[for="${CSS.escape(f.id)}"]`);
    return ((lab && lab.innerText) || f.getAttribute('aria-label') || f.getAttribute('placeholder') || f.getAttribute('name') || '').trim().slice(0, 120);
  };
  const push = (f) => {
    clearTimeout(timers.get(f));
    timers.delete(f);
    const text = textOf(f);
    if (text.trim().length < 20) return;
    ipcRenderer.send('draft:put', { field: fieldKey(f), label: labelOf(f), text });
  };
  document.addEventListener('input', (e) => {
    const f = editable(e.target);
    if (!f) return;
    hidePill();
    clearTimeout(timers.get(f));
    timers.set(f, setTimeout(() => push(f), 1200));
  }, true);
  // Leaving the page: send what is still waiting.
  const flush = () => {
    const f = editable(document.activeElement);
    if (f && timers.has(f)) push(f);
  };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());
  document.addEventListener('focusout', (e) => {
    const f = editable(e.target);
    if (f && timers.has(f)) push(f);
  }, true);

  let pill = null;
  let pillFor = null;
  let pillTimer = null;
  function hidePill() {
    clearTimeout(pillTimer);
    if (pill) pill.remove();
    pill = null;
    pillFor = null;
  }
  function restore(f, text) {
    f.focus();
    if (f.tagName === 'TEXTAREA') {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      set.call(f, text);
      f.dispatchEvent(new Event('input', { bubbles: true }));
      f.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      const sel = getSelection();
      sel.selectAllChildren(f);
      if (!document.execCommand('insertText', false, text)) f.innerText = text;
    }
  }
  function showPill(f, text) {
    hidePill();
    const r = f.getBoundingClientRect();
    if (r.width < 60 || r.height < 16) return;
    pill = document.createElement('rota-draft');
    const root = pill.attachShadow({ mode: 'closed' });
    const b = document.createElement('button');
    b.textContent = '↺ ' + (L['Yazını geri yükle'] || 'Yazını geri yükle');
    b.title = text.slice(0, 300) + (text.length > 300 ? '…' : '');
    const st = document.createElement('style');
    st.textContent = 'button{all:initial;font:600 12px/1 "Segoe UI",system-ui,sans-serif;color:#fff;background:linear-gradient(135deg,#7c5cff,#e0559b);padding:7px 11px;border-radius:14px;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.28);animation:in .25s ease-out}button:hover{filter:brightness(1.1)}@keyframes in{from{opacity:0;transform:translateY(4px)}}';
    root.append(st, b);
    Object.assign(pill.style, { position: 'fixed', zIndex: 2147483647, left: Math.max(4, Math.min(innerWidth - 190, r.right - 180)) + 'px', top: Math.max(4, Math.min(innerHeight - 34, r.bottom - 34)) + 'px' });
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const target = pillFor;
      hidePill();
      if (target) restore(target, text);
    });
    document.documentElement.appendChild(pill);
    pillFor = f;
    pillTimer = setTimeout(hidePill, 10000);
  }
  document.addEventListener('focusin', async (e) => {
    const f = editable(e.target);
    if (!f || f === pillFor) return;
    if (textOf(f).trim()) return hidePill();
    let text = null;
    try {
      text = await ipcRenderer.invoke('draft:find', fieldKey(f));
    } catch {
      text = null;
    }
    if (text && document.activeElement && editable(document.activeElement) === f && !textOf(f).trim()) showPill(f, text);
  }, true);
  document.addEventListener('focusout', () => setTimeout(() => {
    if (pill && pillFor && editable(document.activeElement) !== pillFor) hidePill();
  }, 200), true);
  window.addEventListener('scroll', () => pill && hidePill(), { passive: true, capture: true });
}


// Resume long videos: the position of videos over 3 minutes is reported every few
// seconds; when the same video loads again, a "Kaldığın yerden devam et" button appears.
function setupVideoResume() {
  const page = () => location.href.split('#')[0];
  const keyOf = (v) => {
    const src = v.currentSrc || v.src || '';
    const all = [...document.querySelectorAll('video')];
    // blob: / MediaSource sources change on every load: use the page and the video's place
    return /^https?:/.test(src) ? src.split('#')[0] : page() + '|video' + Math.max(0, all.indexOf(v));
  };
  const lastSent = new WeakMap();
  const offered = new WeakSet();
  const fmt = (s) => {
    s = Math.round(s);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const ss = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  };
  const report = (v, force) => {
    if (!(v.duration > 180) || !isFinite(v.duration)) return;
    const now = Date.now();
    if (!force && now - (lastSent.get(v) || 0) < 5000) return;
    lastSent.set(v, now);
    ipcRenderer.send('vpos:put', { key: keyOf(v), t: v.ended ? v.duration : v.currentTime, d: v.duration, title: document.title });
  };
  document.addEventListener('timeupdate', (e) => e.target instanceof HTMLVideoElement && report(e.target, false), true);
  document.addEventListener('pause', (e) => e.target instanceof HTMLVideoElement && report(e.target, true), true);
  document.addEventListener('ended', (e) => e.target instanceof HTMLVideoElement && report(e.target, true), true);
  window.addEventListener('pagehide', () => document.querySelectorAll('video').forEach((v) => report(v, true)));

  async function offer(v) {
    if (offered.has(v) || !(v.duration > 180) || !isFinite(v.duration)) return;
    offered.add(v);
    let pos = null;
    try {
      pos = await ipcRenderer.invoke('vpos:get', keyOf(v));
    } catch {
      pos = null;
    }
    if (!pos || pos.t < 30 || v.currentTime > pos.t - 5) return;
    const r = v.getBoundingClientRect();
    if (r.width < 200 || r.height < 110) return;
    const host = document.createElement('rota-resume');
    const root = host.attachShadow({ mode: 'closed' });
    const st = document.createElement('style');
    st.textContent = 'button{all:initial;font:600 13px/1 "Segoe UI",system-ui,sans-serif;color:#fff;background:linear-gradient(135deg,#7c5cff,#e0559b);padding:9px 14px;border-radius:18px;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,.35);animation:in .3s ease-out}button:hover{filter:brightness(1.1)}span{opacity:.75;margin-left:8px;font-weight:500}@keyframes in{from{opacity:0;transform:translateY(-6px)}}';
    const b = document.createElement('button');
    b.textContent = '▶ ' + (L['Kaldığın yerden devam et'] || 'Kaldığın yerden devam et');
    const tm = document.createElement('span');
    tm.textContent = fmt(pos.t);
    b.append(tm);
    root.append(st, b);
    const place = () => {
      const q = v.getBoundingClientRect();
      Object.assign(host.style, { position: 'fixed', zIndex: 2147483647, left: Math.max(6, q.left + 14) + 'px', top: Math.max(6, q.top + 14) + 'px' });
    };
    place();
    const drop = () => {
      host.remove();
      window.removeEventListener('scroll', place, true);
    };
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      v.currentTime = pos.t;
      v.play().catch(() => {});
      drop();
    });
    window.addEventListener('scroll', place, { passive: true, capture: true });
    document.documentElement.appendChild(host);
    setTimeout(drop, 15000);
    // watching on from somewhere else on purpose: the offer goes away
    v.addEventListener('seeked', () => Math.abs(v.currentTime - pos.t) > 10 && v.currentTime > 20 && drop());
  }
  document.addEventListener('loadedmetadata', (e) => e.target instanceof HTMLVideoElement && offer(e.target), true);
  for (const v of document.querySelectorAll('video')) if (v.readyState >= 1) offer(v);
}
