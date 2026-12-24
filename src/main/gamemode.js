// Game mode: when every Rota window has been completely covered (a full-screen game or
// program in front) or minimised for a while, Rota puts its background tabs to sleep
// and stops interface animations. It wakes up as soon as a window is seen again.
// Chromium already knows when a window is covered (native occlusion), so no extra
// process or native module is needed; the check runs every 20 s and only when enabled.
const data = require('./data');

const COVERED_FOR = 45 * 1000;
let timer = null;
let active = false;
let getWindows = () => [];
let onChange = () => {};

function covered(bw) {
  if (!bw.win || bw.win.isDestroyed()) return true;
  if (bw.win.isMinimized() || !bw.win.isVisible()) return true;
  return bw.uiHiddenSince ? Date.now() - bw.uiHiddenSince >= COVERED_FOR : false;
}

function enter(windows) {
  active = true;
  for (const bw of windows) {
    for (const t of bw.tabs) {
      if (t === bw.active || t.asleep || t.audible || t.pinned) continue;
      try {
        t.sleep();
      } catch {
        // tab already gone
      }
    }
    if (!bw.ui.isDestroyed()) bw.ui.executeJavaScript("document.body.classList.add('calm')").catch(() => {});
  }
  onChange(true);
}

function leave(windows) {
  active = false;
  for (const bw of windows) if (!bw.ui.isDestroyed()) bw.ui.executeJavaScript("document.body.classList.remove('calm')").catch(() => {});
  onChange(false);
}

function check() {
  const windows = getWindows();
  if (!windows.length) return;
  const all = windows.every(covered);
  if (all && !active) enter(windows);
  else if (!all && active) leave(windows);
}

// The interface page reports when its window is covered or shown again.
function visibility(bw, state) {
  bw.uiHiddenSince = state === 'hidden' ? bw.uiHiddenSince || Date.now() : 0;
  if (state !== 'hidden' && active) leave(getWindows());
}

function start(windowsFn, changed) {
  getWindows = windowsFn;
  if (changed) onChange = changed;
  if (timer) clearInterval(timer);
  timer = null;
  if (data.getSettings().gameMode === false) {
    if (active) leave(getWindows());
    return;
  }
  timer = setInterval(check, 20000);
}

module.exports = { start, visibility, check, isActive: () => active };
