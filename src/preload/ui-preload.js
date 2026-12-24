// Bridge for the browser's own interface (tab strip, toolbar, suggestion list).
const { contextBridge, ipcRenderer, webFrame } = require('electron');

// Interface language other than Turkish: translate the toolbar, menus and lists.
try {
  const i18n = ipcRenderer.sendSync('i18n:script');
  if (i18n) webFrame.executeJavaScript(i18n).catch(() => {});
} catch {
  // no translation
}

const RECEIVE = new Set([
  'state', 'focus-omnibox', 'find:show', 'find:result', 'find:next', 'toast',
  'suggest:list', 'suggest:render', 'suggest:picked', 'palette:data', 'hover:render', 'find:semantic', 'group:edit', 'peek:box', 'peek:title', 'switcher:data', 'panel:box',
]);

// Extension buttons (<browser-action-list>) in the toolbar.
if (location.href.startsWith('rota://ui/')) {
  require('electron-chrome-extensions/browser-action').injectBrowserAction();
}

contextBridge.exposeInMainWorld('ui', {
  send: (channel, ...args) => ipcRenderer.send(channel, ...args),
  on: (channel, fn) => {
    if (!RECEIVE.has(channel)) return;
    ipcRenderer.on(channel, (event, ...args) => fn(...args));
  },
});
