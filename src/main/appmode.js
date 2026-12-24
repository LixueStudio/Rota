// App-level comforts: GPU switch, crash detection, system tray mode and the boss key.
const fs = require('fs');
const path = require('path');
const { app, Tray, Menu, globalShortcut, nativeImage } = require('electron');

const ICON = path.join(__dirname, '..', '..', 'assets', 'icon.png');
const BOSS_KEY = 'Control+Alt+H';

// Settings are read straight from disk here because the GPU switch must be
// decided before Electron is ready (and before the settings store exists).
function earlySettings() {
  try {
    return JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'settings.json'), 'utf8'));
  } catch {
    return {};
  }
}

function applyGpuSwitch() {
  if (earlySettings().hardwareAcceleration === false) app.disableHardwareAcceleration();
}

// ---------------------------------------------------------------- crash detection
// A marker file exists while Rota runs; finding it at start means the last run
// ended without a clean quit (crash, power cut).
function markerFile() {
  return path.join(app.getPath('userData'), 'running.lock');
}

function startRun() {
  const crashed = fs.existsSync(markerFile());
  try {
    fs.writeFileSync(markerFile(), String(process.pid));
  } catch {
    // read-only profile
  }
  return crashed;
}

function endRun() {
  try {
    fs.rmSync(markerFile(), { force: true });
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------- tray
let tray = null;

function setTray(enabled, handlers) {
  if (!enabled) {
    if (tray) tray.destroy();
    tray = null;
    return;
  }
  if (tray) return;
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip('Rota');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Rota’yı aç', click: handlers.open },
    { label: 'Yeni pencere', click: () => handlers.newWindow(false) },
    { label: 'Yeni gizli pencere', click: () => handlers.newWindow(true) },
    { type: 'separator' },
    { label: 'Çıkış', click: handlers.quit },
  ]));
  tray.on('click', handlers.open);
}

// ---------------------------------------------------------------- boss key
// One shortcut hides every Rota window and silences it; the same shortcut brings everything back.
let hidden = null; // [{ bw, tabs: [tab ids we muted] }]

function toggleBoss(windows) {
  if (hidden) {
    for (const { bw, muted } of hidden) {
      if (bw.win.isDestroyed()) continue;
      for (const t of bw.tabs) if (muted.includes(t.id) && t.wc) t.wc.setAudioMuted(!!t.muted);
      bw.win.show();
    }
    hidden = null;
    return false;
  }
  hidden = [];
  for (const bw of windows) {
    const muted = [];
    for (const t of bw.tabs) {
      if (!t.wc) continue;
      if (t.media === 'playing') t.wc.executeJavaScript('document.querySelectorAll("video,audio").forEach((m) => m.pause())').catch(() => {});
      if (!t.muted) {
        t.wc.setAudioMuted(true);
        muted.push(t.id);
      }
    }
    hidden.push({ bw, muted });
    bw.win.hide();
  }
  return true;
}

function setBossKey(enabled, fn) {
  try {
    globalShortcut.unregister(BOSS_KEY);
    if (enabled) globalShortcut.register(BOSS_KEY, fn);
  } catch {
    // shortcut taken by another app
  }
}

function isBossHidden() {
  return !!hidden;
}

// Portable copy (the .zip): no uninstaller next to Rota.exe, so the data folder
// lives beside the program, e.g. on a USB stick.
let portable;
function portableDir() {
  if (portable !== undefined) return portable;
  portable = null;
  // Only on Windows: on Linux (LIXUX) Rota is installed system-wide in a read-only
  // folder and always keeps its data in the normal per-user folder (~/.config/Rota).
  if (app.isPackaged && process.platform === 'win32') {
    const dir = path.dirname(process.execPath);
    if (!fs.existsSync(path.join(dir, 'Uninstall Rota.exe'))) portable = path.join(dir, 'RotaData');
  }
  return portable;
}

module.exports = {
  portableDir, BOSS_KEY, earlySettings, applyGpuSwitch, startRun, endRun, setTray, toggleBoss, setBossKey, isBossHidden };
