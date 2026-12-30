// The LIXUE Studio opening screen: a see-through view over the first window that plays a
// short animation while Rota loads behind it at its normal speed, then goes away for good.
// A click or a key ends it early; typed letters still reach the address bar.
const { WebContentsView } = require('electron');
const data = require('./data');

const SHOW_MS = 1750; // the animation in src/pages/splash.css: 1.35 s + .35 s fade
const SKIP_MS = 170;
const LOAD_LIMIT_MS = 900; // never hold the window back longer than this

function wanted(openedWithLink) {
  const s = data.getSettings();
  if (process.env.ROTA_CHECK) return process.env.ROTA_SPLASH === '1';
  // Opening a link from another program should show the page, not a logo.
  return s.splash !== false && s.animations !== 'off' && !openedWithLink;
}

// Call right after the window is made, before it is on screen.
function show(bw) {
  const win = bw.win;
  const view = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true } });
  const wc = view.webContents;
  let timer = null;
  let ending = false;
  let over = false;

  const run = (cls) => wc.isDestroyed() || wc.executeJavaScript(`document.documentElement.classList.add('${cls}')`).catch(() => {});
  const remove = () => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    bw.splash = null;
    if (!win.isDestroyed()) {
      const hadFocus = !wc.isDestroyed() && wc.isFocused();
      win.contentView.removeChildView(view);
      if (hadFocus) bw.ui.focus();
    }
    if (!wc.isDestroyed()) wc.close();
  };
  const skip = () => {
    if (ending || over) return;
    ending = true;
    clearTimeout(timer);
    if (!win.isDestroyed()) bw.updateTheme();
    run('skip');
    timer = setTimeout(remove, SKIP_MS);
  };
  const onKey = (_e, input) => input.type === 'keyDown' && skip();

  view.setBackgroundColor('#00000000');
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('input-event', (_e, input) => input.type === 'mouseDown' && skip());
  wc.on('render-process-gone', remove);
  for (const c of [wc, bw.ui, bw.active && bw.active.wc]) if (c) c.on('before-input-event', onKey);
  win.once('closed', remove);

  bw.splash = view;
  bw.placeSplash();
  win.setTitleBarOverlay({ color: '#000000', symbolColor: '#918877' });
  // The window appears together with the screen, so the browser doesn't flash first.
  bw.beforeShow = Promise.race([
    wc.loadURL('rota://splash/').catch(remove),
    new Promise((r) => setTimeout(r, LOAD_LIMIT_MS)),
  ]);
  win.once('show', () => {
    if (over) return;
    run('go');
    // The window buttons get their own colours back as the screen fades.
    timer = setTimeout(() => {
      if (!win.isDestroyed()) bw.updateTheme();
      timer = setTimeout(remove, 350);
    }, SHOW_MS - 350);
  });
}

module.exports = { wanted, show };
