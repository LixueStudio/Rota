// Automatic updates from the project's GitHub releases (see "publish" in package.json).
const { app } = require('electron');
const { EventEmitter } = require('events');

const events = new EventEmitter();
let updater = null;
const state = { status: 'idle', version: null, progress: 0, error: null, checkedAt: null };

function set(patch) {
  Object.assign(state, patch);
  events.emit('changed', { ...state });
}

function init() {
  // Development runs (npm start) have no update feed.
  if (!app.isPackaged || process.env.ROTA_CHECK) {
    set({ status: 'disabled' });
    return;
  }
  if (require('./appmode').portableDir()) {
    set({ status: 'portable' });
    return;
  }
  ({ autoUpdater: updater } = require('electron-updater'));
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.logger = null;
  updater.on('checking-for-update', () => set({ status: 'checking', error: null }));
  updater.on('update-available', (info) => set({ status: 'downloading', version: info.version, progress: 0 }));
  updater.on('update-not-available', () => set({ status: 'latest', checkedAt: Date.now() }));
  updater.on('download-progress', (p) => set({ progress: Math.round(p.percent || 0) }));
  updater.on('update-downloaded', (info) => set({ status: 'ready', version: info.version, progress: 100, checkedAt: Date.now() }));
  updater.on('error', (err) => {
    // No releases published yet (404) is normal before the first public release.
    const msg = String((err && err.message) || err);
    set({ status: /404|Cannot find|No published versions/i.test(msg) ? 'no-releases' : 'error', error: msg.slice(0, 200), checkedAt: Date.now() });
  });
  setTimeout(check, 30 * 1000);
  setInterval(check, 6 * 3600 * 1000);
}

function check() {
  if (!updater) return Promise.resolve(state);
  return updater.checkForUpdates().then(() => state).catch(() => state);
}

function install() {
  if (updater && state.status === 'ready') updater.quitAndInstall(false, true);
}

function status() {
  return { ...state, current: app.getVersion() };
}

module.exports = { events, init, check, install, status };
