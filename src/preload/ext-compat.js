// Runs in extension service workers and chrome-extension:// pages.
// Chromium now also exposes a native `browser` namespace, but it only has the APIs Chromium
// itself implements; electron-chrome-extensions adds the rest (commands, tabs, windows,
// contextMenus…) to `chrome` only. Extensions that prefer `self.browser || self.chrome`
// (uBlock Origin Lite, many cross-browser ones) then crash. Point `browser` at `chrome`.
const { contextBridge } = require('electron');

if (process.type === 'service-worker' || (typeof location !== 'undefined' && location.protocol === 'chrome-extension:')) {
  const fix = () => {
    if (!self.chrome) return;
    try {
      Object.defineProperty(self, 'browser', { get: () => self.chrome, configurable: true });
    } catch {
      // not configurable here: leave it
    }
  };
  try {
    if (contextBridge.executeInMainWorld) contextBridge.executeInMainWorld({ func: fix });
    else require('electron').webFrame.executeJavaScript(`(${fix})()`);
  } catch {
    // no main world (shouldn't happen)
  }
}
