// A browser window: its tabs, side panels and the layout of their views.
const path = require('path');
const { BrowserWindow, WebContentsView, nativeTheme, session, screen } = require('electron');
const data = require('./data');
const shields = require('./shields');
const { skin } = require('./skins');

const UI_PRELOAD = path.join(__dirname, '..', 'preload', 'ui-preload.js');
const PAGE_PRELOAD = path.join(__dirname, '..', 'preload', 'page-preload.js');
const ICON = path.join(__dirname, '..', '..', 'assets', 'icon.png');
const TAB_STRIP_HEIGHT = 38;
const PANEL_GRIP = 6; // the strip between side panel and page, dragged to resize
const PANEL_HEAD = 92;

const windows = new Set();
let nextTabId = 1;
let nextPrivate = 1;
let hooks = {}; // filled by main.js: wireContents, onClosed, setupSession, saveSession

function setHooks(h) {
  hooks = h;
}

function themeColors(isPrivate) {
  const dark = nativeTheme.shouldUseDarkColors;
  if (isPrivate) return { color: '#1b1230', symbolColor: '#efe9ff', bg: '#1b1230' };
  const c = dark ? skin(data.getSettings().skin).dark : skin(data.getSettings().skin).light;
  return { color: c.bg, symbolColor: dark ? '#ecebf2' : '#1d1c24', bg: c.bg };
}

function isInternal(url) {
  return (url || '').startsWith('rota:');
}

class Tab {
  constructor(win, url, opts = {}) {
    this.win = win;
    this.id = nextTabId++;
    this.url = url || data.NEWTAB;
    this.title = opts.title || '';
    this.favicon = null;
    this.loading = false;
    this.pinned = !!opts.pinned;
    // Container tabs keep their own cookies (a second account on the same site).
    this.container = win.isPrivate ? null : opts.container || null;
    this.muted = false;
    this.audible = false;
    this.media = null; // 'playing' | 'paused' while the page has audio/video
    this.blocked = 0;
    this.lastActive = Date.now();
    this.nightKey = null;
    this.view = null;
    this.asleep = true;
    if (!opts.sleep) this.wake();
  }

  get wc() {
    const wc = this.view && this.view.webContents; // kapatılmış görünümde webContents tanımsız olabiliyor
    return wc && !wc.isDestroyed() ? wc : null;
  }

  partition() {
    if (!this.container) return this.win.partition;
    const p = `persist:rota-ct-${this.container}`;
    hooks.setupSession(session.fromPartition(p), false);
    return p;
  }

  wake() {
    if (this.view) return;
    this.view = new WebContentsView({
      webPreferences: {
        preload: PAGE_PRELOAD,
        partition: this.partition(),
        sandbox: true,
        contextIsolation: true,
        spellcheck: true,
        plugins: true, // built-in PDF viewer
      },
    });
    this.paintBackground(this.url);
    this.view.setVisible(false);
    this.asleep = false;
    this.win.win.contentView.addChildView(this.view);
    this.win.raisePopup();
    hooks.wireContents(this.view.webContents, { tab: this, win: this.win });
    this.view.webContents.setAudioMuted(this.muted);
    this.view.webContents.loadURL(this.url).catch(() => {});
  }

  // Rota's own pages get the window colour behind them, so opening a new tab
  // doesn't flash white; web pages keep the usual white default.
  paintBackground(url) {
    if (!this.view) return;
    this.view.setBackgroundColor((url || '').startsWith('rota:') ? themeColors(this.win.isPrivate).bg : '#ffffff');
  }

  sleep() {
    if (!this.view) return;
    const view = this.view;
    this.view = null;
    this.asleep = true;
    this.loading = false;
    this.audible = false;
    this.media = null;
    if (!this.win.win.isDestroyed()) this.win.win.contentView.removeChildView(view);
    if (view.webContents && !view.webContents.isDestroyed()) view.webContents.close();
  }

  load(url) {
    this.url = url;
    if (this.wc) this.wc.loadURL(url).catch(() => {});
    else this.wake();
  }

  displayUrl() {
    if (this.url.startsWith('rota://error/')) {
      try {
        return new URL(this.url).searchParams.get('url') || this.url;
      } catch {
        return this.url;
      }
    }
    if (this.url.startsWith('rota://reader/')) {
      try {
        return new URL(this.url).searchParams.get('src') || this.url;
      } catch {
        return this.url;
      }
    }
    return this.url;
  }

  info() {
    const wc = this.wc;
    const nav = wc && wc.navigationHistory;
    return {
      id: this.id,
      title: this.title || (this.url === data.NEWTAB ? 'Yeni sekme' : this.displayUrl()),
      url: this.displayUrl(),
      realUrl: this.url,
      favicon: this.favicon,
      loading: this.loading,
      pinned: this.pinned,
      muted: this.muted,
      audible: this.audible,
      asleep: this.asleep,
      blocked: this.blocked,
      canBack: !!(nav && nav.canGoBack()),
      canForward: !!(nav && nav.canGoForward()),
      zoom: wc ? Math.round(wc.getZoomFactor() * 100) : 100,
      reader: this.url.startsWith('rota://reader/'),
      container: this.container,
      group: this.group || null,
      themeColor: this.themeColor || null,
    };
  }
}

class BrowserWin {
  constructor({ isPrivate = false, tabs = null, activeIndex = 0, bounds = null, workspace = null } = {}) {
    this.isPrivate = isPrivate;
    this.partition = isPrivate ? `rota-private-${nextPrivate++}` : undefined;
    this.session = isPrivate ? session.fromPartition(this.partition) : session.defaultSession;
    if (isPrivate) hooks.setupSession(this.session, true);
    this.tabs = [];
    this.activeId = null;
    this.splits = []; // up to three more tabs on screen next to the active one
    this.syncScroll = false;
    this.peek = null;
    this.switcher = null;
    this.closedTabs = [];
    this.panels = new Map(); // panel id -> view
    this.panelUsed = new Map(); // panel id -> last time it was open
    this.activePanel = null;
    this.chromeTop = 120;
    this.chromeLeft = 0;
    this.htmlFullscreen = false;
    this.popup = null;
    this.findOpen = false;
    const spaces = workspaceIds();
    this.ws = spaces.includes(workspace) ? workspace : spaces[0];

    const colors = themeColors(isPrivate);
    bounds = fitToScreen(bounds);
    this.win = new BrowserWindow({
      width: bounds ? bounds.width : 1360,
      height: bounds ? bounds.height : 860,
      x: bounds ? bounds.x : undefined,
      y: bounds ? bounds.y : undefined,
      minWidth: 520,
      minHeight: 360,
      show: false,
      title: 'Rota',
      icon: ICON,
      backgroundColor: colors.bg,
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: colors.color, symbolColor: colors.symbolColor, height: TAB_STRIP_HEIGHT },
      // Not sandboxed so the preload can load the extension toolbar element; the page itself has no Node access.
      webPreferences: { preload: UI_PRELOAD, sandbox: false, nodeIntegration: false, contextIsolation: true, spellcheck: false },
    });
    if (bounds && bounds.maximized) this.win.maximize();
    this.ui = this.win.webContents;
    this.ui.on('will-navigate', (e) => e.preventDefault());
    this.ui.setWindowOpenHandler(() => ({ action: 'deny' }));
    hooks.wireContents(this.ui, { win: this, isUi: true });
    this.ui.loadURL('rota://ui/' + (isPrivate ? '?private=1' : ''));
    this.ui.once('did-finish-load', async () => {
      this.sendState();
      await this.beforeShow; // set by the opening screen, otherwise nothing to wait for
      if (this.win.isDestroyed()) return;
      this.win.show();
      // Ready to type at once, as after Ctrl+T.
      if (this.active && this.active.url === data.NEWTAB) {
        this.ui.focus();
        this.ui.send('focus-omnibox');
      }
    });

    this.win.on('resize', () => this.layout());
    this.win.on('enter-full-screen', () => this.sendState());
    this.win.on('leave-full-screen', () => {
      this.htmlFullscreen = false;
      this.sendState();
      this.layout();
    });
    this.win.on('focus', () => hooks.onFocus && hooks.onFocus(this));
    this.win.on('closed', () => {
      windows.delete(this);
      for (const t of this.tabs) t.sleep();
      const views = [...this.panels.values(), ...[...this.panels.values()].map((v) => v.rotaHead), this.popup, this.palette].filter(Boolean);
      for (const v of views) if (!v.webContents.isDestroyed()) v.webContents.close();
      this.panels.clear();
      this.popup = null;
      hooks.onClosed(this);
    });
    this.win.on('close', () => {
      if (!this.isPrivate) hooks.beforeClose && hooks.beforeClose(this);
    });

    windows.add(this);
    if (tabs && tabs.length) {
      tabs.forEach((t, i) => {
        const tab = new Tab(this, t.url, { pinned: t.pinned, title: t.title, container: t.container, sleep: i !== activeIndex });
        tab.ws = spaces.includes(t.ws) ? t.ws : this.ws;
        this.tabs.push(tab);
      });
      require('./tabtools').restoreGroups(this.tabs, tabs);
      this.activate(this.tabs[Math.min(activeIndex, this.tabs.length - 1)].id);
    } else {
      this.newTab();
    }
  }

  // The first extra tab of the split screen (older code and the UI use this name).
  get splitId() {
    return this.splits[0] || null;
  }

  set splitId(id) {
    this.splits = id == null ? [] : [id];
  }

  // ---- tabs ----
  tab(id) {
    return this.tabs.find((t) => t.id === id);
  }

  get active() {
    return this.tab(this.activeId);
  }

  // Tabs of the workspace on screen.
  visible() {
    return this.tabs.filter((t) => t.ws === this.ws);
  }

  newTab(url, { background = false, index = null, opener = null, container } = {}) {
    // Links opened from a container tab stay in that container.
    const tab = new Tab(this, url || data.NEWTAB, { container: container !== undefined ? container : opener && opener.container });
    tab.ws = this.ws;
    let at = index;
    if (at == null) {
      if (opener) {
        const oi = this.tabs.indexOf(opener);
        at = oi + 1;
        while (at < this.tabs.length && this.tabs[at].openerId === opener.id) at++;
        tab.openerId = opener.id;
      } else {
        at = this.tabs.length;
      }
    }
    this.tabs.splice(at, 0, tab);
    if (!background) this.activate(tab.id);
    else {
      this.layout();
      this.sendState();
    }
    if (!background && (!url || url === data.NEWTAB)) setTimeout(() => this.ui.send('focus-omnibox'), 60);
    return tab;
  }

  activate(id) {
    const tab = this.tab(id);
    if (!tab) return;
    const prev = this.active;
    if (prev && prev !== tab) {
      prev.lastActive = Date.now();
      if (hooks.onTabLeaving) hooks.onTabLeaving(prev, this);
    }
    if (this.findOpen && prev && prev.wc) prev.wc.stopFindInPage('clearSelection');
    this.activeId = id;
    if (tab.ws !== this.ws) {
      this.ws = tab.ws;
      this.splitId = null;
    }
    tab.lastActive = Date.now();
    if (tab.asleep) tab.wake();
    if (hooks.onTabActivated) hooks.onTabActivated(tab, this);
    // Activating a tab that is already on screen in the split swaps it with the previous one.
    const slot = this.splits.indexOf(id);
    if (slot >= 0) {
      if (prev && prev !== tab) this.splits[slot] = prev.id;
      else this.splits.splice(slot, 1);
    }
    this.layout();
    this.sendState();
    if (tab.wc && tab.url !== data.NEWTAB) tab.wc.focus();
    this.win.setTitle((tab.title || 'Yeni sekme') + ' - Rota');
  }

  closeTab(id) {
    const i = this.tabs.findIndex((t) => t.id === id);
    if (i < 0) return;
    const tab = this.tabs[i];
    if (tab.url !== data.NEWTAB) {
      this.closedTabs.push({ url: tab.displayUrl(), title: tab.title, index: i, pinned: tab.pinned });
      if (this.closedTabs.length > 25) this.closedTabs.shift();
    }
    this.tabs.splice(i, 1);
    tab.sleep();
    if (hooks.onTabClosed) hooks.onTabClosed(tab, this);
    this.splits = this.splits.filter((x) => x !== id);
    if (!this.tabs.length) {
      this.win.close();
      return;
    }
    const vis = this.visible();
    if (!vis.length) {
      this.newTab();
    } else if (this.activeId === id) {
      const opener = tab.openerId && this.tab(tab.openerId);
      const after = this.tabs.slice(i).find((t) => t.ws === this.ws);
      const next = (opener && opener.ws === this.ws && opener) || after || vis[vis.length - 1];
      this.activate(next.id);
    } else {
      this.layout();
      this.sendState();
    }
    hooks.saveSession();
  }

  reopenClosed(at = this.closedTabs.length - 1) {
    const [last] = this.closedTabs.splice(at, 1);
    if (!last) return;
    const tab = this.newTab(last.url, { index: Math.min(last.index, this.tabs.length) });
    tab.pinned = last.pinned;
    this.sortPinned();
  }

  // toIndex counts only the tabs of the current workspace.
  moveTab(id, toIndex) {
    const vis = this.visible();
    const i = vis.findIndex((t) => t.id === id);
    if (i < 0) return;
    const [tab] = vis.splice(i, 1);
    vis.splice(Math.max(0, Math.min(toIndex, vis.length)), 0, tab);
    let k = 0;
    this.tabs = this.tabs.map((t) => (t.ws === this.ws ? vis[k++] : t));
    this.sortPinned();
    this.sendState();
    hooks.saveSession();
  }

  sortPinned() {
    const pinned = this.tabs.filter((t) => t.pinned);
    const rest = this.tabs.filter((t) => !t.pinned);
    this.tabs = [...pinned, ...rest];
    this.sendState();
  }

  cycle(dir) {
    const vis = this.visible();
    const i = vis.findIndex((t) => t.id === this.activeId);
    const next = vis[(i + dir + vis.length) % vis.length];
    if (next) this.activate(next.id);
  }

  // ---- workspaces ----
  switchWorkspace(wsId) {
    if (!workspaceIds().includes(wsId) || wsId === this.ws) return;
    if (this.active) this.active.lastActive = Date.now();
    this.ws = wsId;
    this.splitId = null;
    const target = this.visible().sort((a, b) => b.lastActive - a.lastActive)[0];
    if (target) this.activate(target.id);
    else this.newTab();
    hooks.saveSession();
  }

  moveToWorkspace(tabId, wsId) {
    const tab = this.tab(tabId);
    if (!tab || tab.ws === wsId) return;
    tab.ws = wsId;
    this.splits = this.splits.filter((x) => x !== tabId);
    if (this.activeId === tabId) {
      const rest = this.visible().sort((a, b) => b.lastActive - a.lastActive);
      if (rest[0]) this.activate(rest[0].id);
      else this.newTab();
    } else {
      this.layout();
      this.sendState();
    }
    hooks.saveSession();
  }

  // A workspace was deleted: its tabs join the first remaining one.
  dropWorkspace(wsId, fallback) {
    for (const t of this.tabs) if (t.ws === wsId) t.ws = fallback;
    if (this.ws === wsId) {
      this.ws = fallback;
      const target = this.visible().sort((a, b) => b.lastActive - a.lastActive)[0];
      if (target) this.activate(target.id);
    }
    this.sendState();
  }

  toggleSplit(id) {
    if (this.splitId && (id == null || id === this.splitId)) {
      this.splitId = null;
    } else {
      let other = id != null && id !== this.activeId ? this.tab(id) : null;
      if (!other) {
        const candidates = this.visible().filter((t) => t.id !== this.activeId).sort((a, b) => b.lastActive - a.lastActive);
        other = candidates[0] || this.newTab(data.NEWTAB, { background: true });
      }
      if (other.asleep) other.wake();
      this.splitId = other.id;
    }
    this.layout();
    this.sendState();
    if (hooks.onSplitChanged) hooks.onSplitChanged(this);
  }

  // 3 or 4 pages at once on wide screens.
  addSplit(id) {
    const tab = this.tab(id);
    if (!tab || id === this.activeId || this.splits.includes(id) || this.splits.length >= 3) return;
    if (tab.asleep) tab.wake();
    this.splits.push(id);
    this.layout();
    this.sendState();
    if (hooks.onSplitChanged) hooks.onSplitChanged(this);
  }

  removeSplit(id) {
    this.splits = this.splits.filter((x) => x !== id);
    this.layout();
    this.sendState();
  }

  splitTiles() {
    const tabs = [this.active, ...this.splits.map((id) => this.tab(id))].filter((t) => t && t.view);
    return tabs.sort((a, b) => this.tabs.indexOf(a) - this.tabs.indexOf(b));
  }

  // ---- peek: a link opened in a floating preview over the page ----
  openPeek(url, frameUrl) {
    this.closePeek();
    const frame = new WebContentsView({ webPreferences: { preload: UI_PRELOAD, sandbox: true, contextIsolation: true } });
    frame.setBackgroundColor('#00000000');
    const content = new WebContentsView({ webPreferences: { preload: PAGE_PRELOAD, partition: this.partition, sandbox: true, contextIsolation: true } });
    content.setBackgroundColor('#ffffff');
    content.webContents.setWindowOpenHandler(({ url: u }) => {
      this.newTab(u);
      return { action: 'deny' };
    });
    content.webContents.on('before-input-event', (e, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') {
        e.preventDefault();
        this.closePeek();
      }
    });
    this.peek = { frame, content, url };
    this.win.contentView.addChildView(frame);
    this.win.contentView.addChildView(content);
    // The frame page draws its box only once it has loaded and been told where.
    frame.webContents.once('did-finish-load', () => this.layout());
    frame.webContents.loadURL(frameUrl).catch(() => {});
    content.webContents.loadURL(url).catch(() => {});
    content.webContents.on('page-title-updated', (e, t) => !frame.webContents.isDestroyed() && frame.webContents.send('peek:title', t, content.webContents.getURL()));
    this.layout();
    content.webContents.focus();
  }

  closePeek() {
    if (!this.peek) return null;
    const { frame, content } = this.peek;
    const url = content.webContents.isDestroyed() ? this.peek.url : content.webContents.getURL() || this.peek.url;
    this.peek = null;
    for (const v of [content, frame]) {
      this.win.contentView.removeChildView(v);
      if (!v.webContents.isDestroyed()) v.webContents.close();
    }
    const tab = this.active;
    if (tab && tab.wc) tab.wc.focus();
    return url;
  }

  // ---- visual tab switcher (Ctrl+Tab) ----
  showSwitcher(payload, switcherUrl) {
    if (!this.switcher) {
      this.switcher = new WebContentsView({ webPreferences: { preload: UI_PRELOAD, sandbox: true, contextIsolation: true } });
      this.switcher.setBackgroundColor('#00000000');
      this.switcher.webContents.on('will-navigate', (e) => e.preventDefault());
      this.switcher.webContents.on('blur', () => setTimeout(() => this.hideSwitcher(), 80));
      this.switcherReady = this.switcher.webContents.loadURL(switcherUrl).catch(() => {});
    }
    const [w, h] = this.win.getContentSize();
    const width = Math.min(1000, w - 40);
    const height = Math.min(320, h - 60);
    this.switcher.setBounds({ x: Math.round((w - width) / 2), y: Math.round((h - height) / 2.4), width, height });
    this.win.contentView.addChildView(this.switcher);
    this.switcher.setVisible(true);
    this.switcherReady.then(() => {
      if (!this.switcher) return;
      this.switcher.webContents.focus();
      this.switcher.webContents.send('switcher:data', payload);
    });
  }

  hideSwitcher() {
    if (!this.switcher || !this.switcher.getVisible()) return;
    this.switcher.setVisible(false);
    const tab = this.active;
    if (tab && tab.wc) tab.wc.focus();
  }

  // ---- side panels ----
  togglePanel(panelId) {
    if (this.activePanel) this.panelUsed.set(this.activePanel, Date.now());
    // Clicked again while it was sliding shut: open it back up.
    if (this.panelClosing === panelId && this.panelAnim) {
      this.panelAnim.abort();
      this.panelClosing = null;
      this.animatePanel(this.panels.get(panelId), true);
      return;
    }
    const wasOpen = !!this.activePanel;
    if (this.activePanel === panelId) {
      // Slide shut first; the page takes the room back when the panel is gone.
      const view = this.panels.get(panelId);
      this.panelClosing = panelId;
      this.animatePanel(view, false, () => {
        if (this.panelClosing === panelId) this.panelClosing = null;
        if (this.activePanel !== panelId) return;
        this.activePanel = null;
        this.layout();
        this.sendState();
      });
      return;
    } else {
      const panel = (data.getSettings().panels || []).find((p) => p.id === panelId);
      if (!panel) return;
      if (!this.panels.has(panelId)) {
        const view = new WebContentsView({
          webPreferences: { preload: PAGE_PRELOAD, partition: this.partition, sandbox: true, contextIsolation: true, spellcheck: true },
        });
        view.setBackgroundColor(themeColors(this.isPrivate).bg);
        this.win.contentView.addChildView(view);
        hooks.wireContents(view.webContents, { win: this, panel: panelId });
        view.webContents.loadURL(panel.url).catch(() => {});
        this.panels.set(panelId, view);
        if (panelId === 'gemini') this.addPanelHead(view, 'rota://geminibar/');
        if (/^https?:/.test(panel.url)) this.watchPanelFit(view);
        this.raisePopup();
      }
      this.activePanel = panelId;
      this.panelUsed.set(panelId, Date.now());
    }
    if (this.panelAnim) this.panelAnim.finish();
    this.layout();
    this.sendState();
    // Opening from nothing slides the panel in; switching between panels doesn't.
    if (!wasOpen) this.animatePanel(this.panels.get(panelId), true);
    setTimeout(() => this.fitPanel(this.panels.get(panelId)), 400);
  }

  // Side panel motion: its width grows from (or shrinks to) the left edge in ~0.2 s.
  // Only the panel moves, the page is resized once, so heavy sites don't stutter.
  panelMotionMs() {
    const s = data.getSettings();
    if (s.animations === 'off' || require('./gamemode').isActive()) return 0;
    return s.animations === 'fast' ? 110 : 220;
  }

  animatePanel(view, opening, done) {
    if (this.panelAnim) this.panelAnim.finish();
    const dur = view ? this.panelMotionMs() : 0;
    if (!dur || !this.panelTarget || view.webContents.isDestroyed()) {
      if (done) done();
      return;
    }
    const start = Date.now();
    const ease = (t) => 1 - Math.pow(1 - t, 3);
    let timer = null;
    const anim = {
      view,
      abort: () => {
        clearInterval(timer);
        if (this.panelAnim === anim) this.panelAnim = null;
        done = null;
      },
      finish: () => {
        clearInterval(timer);
        if (this.panelAnim === anim) this.panelAnim = null;
        const cb = done;
        done = null;
        if (opening && this.panelTarget && !view.webContents.isDestroyed()) this.placePanel(view, this.panelTarget);
        if (cb) cb();
      },
    };
    const step = () => {
      const target = this.panelTarget;
      if (!target || this.win.isDestroyed() || view.webContents.isDestroyed()) return anim.finish();
      const t = Math.min(1, (Date.now() - start) / dur);
      const k = opening ? ease(t) : 1 - ease(t);
      this.placePanel(view, { x: target.x, y: target.y, width: Math.max(1, Math.round(target.width * k)), height: target.height });
      if (t >= 1) anim.finish();
    };
    this.panelAnim = anim;
    timer = setInterval(step, 16);
    step();
  }

  removePanelView(panelId) {
    const view = this.panels.get(panelId);
    if (!view) return;
    this.panels.delete(panelId);
    if (this.activePanel === panelId) this.activePanel = null;
    for (const v of [view, view.rotaHead].filter(Boolean)) {
      this.win.contentView.removeChildView(v);
      if (v.webContents && !v.webContents.isDestroyed()) v.webContents.close();
    }
    this.layout();
    this.sendState();
  }

  // A strip of Rota's own above a site in the side panel (Gemini's quick actions).
  addPanelHead(view, url) {
    const head = new WebContentsView({ webPreferences: { preload: PAGE_PRELOAD, partition: this.partition, sandbox: true, contextIsolation: true } });
    head.setBackgroundColor('#3b3a99');
    view.rotaHead = head;
    this.win.contentView.addChildView(head);
    hooks.wireContents(head.webContents, { win: this, panel: 'head' });
    head.webContents.loadURL(url).catch(() => {});
  }

  placePanel(view, b) {
    const top = view.rotaHead ? Math.min(PANEL_HEAD, b.height) : 0;
    if (top) view.rotaHead.setBounds({ ...b, height: top });
    view.setBounds({ x: b.x, y: b.y + top, width: b.width, height: b.height - top });
  }

  // The width you dragged a panel to, or one that suits it; the page keeps at least 320 px.
  panelWidth(id, room) {
    const own = (data.getSettings().panelWidths || {})[id];
    const panel = (data.getSettings().panels || []).find((p) => p.id === id);
    const site = panel && /^https?:/.test(panel.url);
    const w = own || (site ? Math.min(520, Math.max(340, room * 0.36)) : Math.min(420, Math.max(300, room * 0.32)));
    return Math.round(Math.max(260, Math.min(w, room - 320)));
  }

  resizePanel(width, done) {
    const id = this.activePanel;
    if (!id) return;
    const all = { ...(data.getSettings().panelWidths || {}) };
    if (width) all[id] = Math.round(Math.max(260, Math.min(1400, Number(width) || 0)));
    else delete all[id];
    // while dragging only the layout follows; the setting is written once at the end
    if (done) data.setSettings({ panelWidths: all });
    else data.getSettings().panelWidths = all;
    this.layout();
    if (done) this.fitPanel(this.panels.get(id));
  }

  sendPanelBox(box) {
    const key = JSON.stringify(box);
    if (key === this.panelBoxKey || !this.ui || this.ui.isDestroyed()) return;
    this.panelBoxKey = key;
    this.ui.send('panel:box', box);
  }

  // Sites made for wide windows (WhatsApp Web…) don't fit in the panel and used to be cut off at
  // the right: measure how much room the page wants and show it smaller, only in this panel.
  watchPanelFit(view) {
    const wc = view.webContents;
    const later = () => [600, 2500, 6000].forEach((ms) => setTimeout(() => this.fitPanel(view), ms));
    wc.on('did-stop-loading', later);
    wc.on('did-navigate-in-page', () => setTimeout(() => this.fitPanel(view), 800));
    let timer = null;
    this.win.on('resize', () => {
      clearTimeout(timer);
      timer = setTimeout(() => this.fitPanel(view), 300);
    });
  }

  async fitPanel(view) {
    if (!view || view.fitting || this.win.isDestroyed() || view.webContents.isDestroyed()) return;
    if (!view.getVisible() || this.panelAnim) return;
    const wc = view.webContents;
    if (!/^https?:/.test(wc.getURL())) return;
    view.fitting = true;
    try {
      const b = view.getBounds();
      const want = await wc.executeJavaScript(`(() => {
        const d = document.documentElement;
        const boxes = [d, document.body, ...(document.body ? document.body.querySelectorAll(':scope > *, :scope > * > *, :scope > * > * > *') : [])];
        let w = 0;
        for (const x of boxes) {
          if (!x) continue;
          const cs = getComputedStyle(x);
          const min = parseFloat(cs.minWidth) || 0;
          if (cs.display !== 'none' && /px$/.test(cs.minWidth) && min < 1200) w = Math.max(w, min);
        }
        let scroll = Math.max(d.scrollWidth, document.body ? document.body.scrollWidth : 0);
        const small = scroll > d.clientWidth && scroll <= d.clientWidth + 24; // a scroll bar's width at most
        scroll = scroll > d.clientWidth + 24 ? scroll + innerWidth - d.clientWidth : 0;
        // Apps such as WhatsApp scroll inside a box that fills the window, not the page itself.
        for (const x of [...document.querySelectorAll('div, main, section')].slice(0, 4000)) {
          if (x.scrollWidth <= x.clientWidth + 4 || x.clientWidth < innerWidth * 0.85 || x.clientHeight < innerHeight * 0.6) continue;
          if (/auto|scroll/.test(getComputedStyle(x).overflowX)) scroll = Math.max(scroll, x.scrollWidth + innerWidth - x.clientWidth);
        }
        return { scroll, small, min: w };
      })()`);
      if (view.webContents.isDestroyed()) return;
      // What the page needs: known from its overflow, remembered so it isn't measured smaller later.
      const { host } = new URL(wc.getURL());
      if (view.needHost !== host) Object.assign(view, { needHost: host, needWidth: 0, needSteps: 0 });
      if (want.small) wc.insertCSS('html { overflow-x: hidden !important; }').catch(() => {});
      const need = Math.min(1000, Math.max(want.scroll, want.min));
      // A page that always overflows a little must not shrink for ever.
      if (need > view.needWidth && view.needSteps < 4) {
        view.needWidth = need;
        view.needSteps++;
        setTimeout(() => this.fitPanel(view), 500);
      }
      const scale = view.needWidth > b.width ? Math.max(0.5, b.width / view.needWidth) : 1;
      const key = scale === 1 ? '1' : `${b.width}x${b.height}@${scale.toFixed(3)}`;
      if (key === view.fitKey) return;
      view.fitKey = key;
      if (scale === 1) wc.disableDeviceEmulation();
      else {
        const size = { width: Math.round(b.width / scale), height: Math.round(b.height / scale) };
        wc.enableDeviceEmulation({ screenPosition: 'desktop', screenSize: size, viewSize: size, viewPosition: { x: 0, y: 0 }, deviceScaleFactor: 0, scale });
      }
    } catch {
      // the page went away while measuring
    } finally {
      view.fitting = false;
    }
  }

  // ---- suggestion popup (drawn above the page views) ----
  ensurePopup() {
    if (this.popup) return this.popup;
    this.popup = new WebContentsView({ webPreferences: { preload: UI_PRELOAD, sandbox: true, contextIsolation: true } });
    this.popup.setBackgroundColor('#00000000');
    this.popup.setVisible(false);
    this.popup.webContents.on('will-navigate', (e) => e.preventDefault());
    hooks.wireContents(this.popup.webContents, { win: this, isUi: true, isPopup: true });
    // Messages sent before the page has loaded are lost, so sends wait for this.
    this.popupReady = this.popup.webContents.loadURL('rota://suggest/').catch(() => {});
    this.win.contentView.addChildView(this.popup);
    return this.popup;
  }

  raisePopup() {
    if (this.popup) this.win.contentView.addChildView(this.popup);
    if (this.palette && this.palette.getVisible()) this.win.contentView.addChildView(this.palette);
    if (this.splash) this.win.contentView.addChildView(this.splash);
  }

  // The opening screen covers the whole window (see splash.js).
  placeSplash() {
    const [width, height] = this.win.getContentSize();
    this.splash.setBounds({ x: 0, y: 0, width, height });
    this.win.contentView.addChildView(this.splash);
  }

  // ---- command palette (search tabs, bookmarks, history and commands) ----
  showPalette(payload) {
    if (!this.palette) {
      this.palette = new WebContentsView({ webPreferences: { preload: UI_PRELOAD, sandbox: true, contextIsolation: true } });
      this.palette.setBackgroundColor('#00000000');
      this.palette.webContents.on('will-navigate', (e) => e.preventDefault());
      this.palette.webContents.on('blur', () => setTimeout(() => this.hidePalette(), 80));
      hooks.wireContents(this.palette.webContents, { win: this, isUi: true });
      this.paletteReady = this.palette.webContents.loadURL('rota://palette/').catch(() => {});
    }
    const [w, h] = this.win.getContentSize();
    const width = Math.min(680, w - 40);
    const height = Math.min(480, h - this.chromeTop - 30);
    this.palette.setBounds({ x: Math.round((w - width) / 2), y: Math.max(40, this.chromeTop - 30), width, height });
    this.win.contentView.addChildView(this.palette);
    this.palette.setVisible(true);
    this.paletteReady.then(() => {
      if (!this.palette) return;
      this.palette.webContents.focus();
      this.palette.webContents.send('palette:data', payload);
    });
  }

  resizePalette(h) {
    if (!this.palette || typeof h !== 'number') return;
    const b = this.palette.getBounds();
    const [, winH] = this.win.getContentSize();
    this.palette.setBounds({ ...b, height: Math.max(80, Math.min(Math.round(h), winH - b.y - 20)) });
  }

  hidePalette() {
    if (!this.palette || !this.palette.getVisible()) return;
    this.palette.setVisible(false);
    const tab = this.active;
    if (tab && tab.wc) tab.wc.focus();
  }

  showSuggestions(payload) {
    const popup = this.ensurePopup();
    const { rect, items } = payload;
    if (!items || !items.length || !rect) return this.hideSuggestions();
    const height = Math.min(items.length * 40 + 12, 460);
    // With the address bar at the bottom the list opens upwards.
    const y = rect.above ? rect.y - height : rect.y;
    popup.setBounds({ x: Math.round(rect.x), y: Math.round(y), width: Math.round(rect.width), height });
    this.raisePopup();
    popup.setVisible(true);
    this.popupReady.then(() => this.popup && popup.webContents.send('suggest:render', payload));
  }

  hideSuggestions() {
    if (this.popup) this.popup.setVisible(false);
  }

  // Tab hover card (title, address and a small picture of the page), drawn in
  // the same small overlay view as the address bar suggestions.
  showHoverCard(payload, rect, vertical) {
    const popup = this.ensurePopup();
    const width = 300;
    const height = payload.thumb ? 262 : 84;
    const [w] = this.win.getContentSize();
    const x = vertical ? rect.x + rect.width + 6 : Math.min(rect.x, w - width - 8);
    const y = vertical ? rect.y : rect.y + rect.height + 4;
    popup.setBounds({ x: Math.round(x), y: Math.round(y), width, height });
    this.raisePopup();
    popup.setVisible(true);
    this.popupReady.then(() => this.popup && popup.webContents.send('hover:render', payload));
  }

  // ---- layout ----
  setChrome(top, left, bottom = 0) {
    this.chromeTop = Math.max(0, Math.round(top));
    this.chromeLeft = Math.max(0, Math.round(left));
    this.chromeBottom = Math.max(0, Math.round(bottom));
    this.layout();
  }

  layout() {
    if (this.win.isDestroyed()) return;
    if (this.splash) this.placeSplash();
    const [w, h] = this.win.getContentSize();
    const active = this.active;
    const split = this.splitId && this.tab(this.splitId);
    const visible = new Set();

    if (this.htmlFullscreen && active && active.view) {
      active.view.setBounds({ x: 0, y: 0, width: w, height: h });
      visible.add(active.view);
    } else {
      const top = this.chromeTop;
      let x = this.chromeLeft;
      let width = w - x;
      const height = Math.max(0, h - top - (this.chromeBottom || 0));
      const panelView = this.activePanel && this.panels.get(this.activePanel);
      if (panelView) {
        const pw = this.panelWidth(this.activePanel, width);
        this.panelTarget = { x, y: top, width: pw, height };
        // while it slides, the animation sets the panel's size
        if (!(this.panelAnim && this.panelAnim.view === panelView)) this.placePanel(panelView, this.panelTarget);
        visible.add(panelView);
        x += pw + PANEL_GRIP;
        width -= pw + PANEL_GRIP;
      }
      const tiles = split ? this.splitTiles() : [];
      if (tiles.length >= 2) {
        // 2 or 3 side by side; 4 as a 2 x 2 grid.
        const cols = tiles.length === 4 ? 2 : tiles.length;
        const rows = tiles.length === 4 ? 2 : 1;
        const cw = Math.floor((width - 2 * (cols - 1)) / cols);
        const ch = Math.floor((height - 2 * (rows - 1)) / rows);
        tiles.forEach((t, i) => {
          const c = i % cols;
          const r = Math.floor(i / cols);
          const tw = c === cols - 1 ? width - c * (cw + 2) : cw;
          const th = r === rows - 1 ? height - r * (ch + 2) : ch;
          t.view.setBounds({ x: x + c * (cw + 2), y: top + r * (ch + 2), width: tw, height: th });
          visible.add(t.view);
        });
      } else if (active && active.view) {
        active.view.setBounds({ x, y: top, width, height });
        visible.add(active.view);
      }
    }
    for (const t of this.tabs) if (t.view) t.view.setVisible(visible.has(t.view));
    for (const v of this.panels.values()) {
      v.setVisible(visible.has(v));
      if (v.rotaHead) v.rotaHead.setVisible(visible.has(v));
    }
    this.sendPanelBox([...this.panels.values()].some((v) => visible.has(v)) ? this.panelTarget : null);
    if (this.peek) {
      const top = this.chromeTop;
      const left = this.chromeLeft;
      this.peek.frame.setBounds({ x: left, y: top, width: w - left, height: h - top });
      const pw = Math.round((w - left) * 0.8);
      const ph = Math.round((h - top) * 0.86);
      const px = left + Math.round((w - left - pw) / 2);
      const py = top + Math.round((h - top - ph) / 2);
      // The frame page draws the header and shadow; the page sits under the header.
      this.peek.content.setBounds({ x: px, y: py + 44, width: pw, height: ph - 44 });
      this.peek.box = { x: px - left, y: py - top, width: pw, height: ph };
      if (!this.peek.frame.webContents.isDestroyed()) this.peek.frame.webContents.send('peek:box', this.peek.box);
    }
  }

  // ---- state for the UI ----
  sendState() {
    clearTimeout(this.stateTimer);
    this.stateTimer = setTimeout(() => {
      if (this.ui.isDestroyed()) return;
      this.ui.send('state', hooks.buildState(this));
    }, 40);
  }

  updateTheme() {
    const colors = themeColors(this.isPrivate);
    try {
      this.win.setTitleBarOverlay({ color: colors.color, symbolColor: colors.symbolColor, height: TAB_STRIP_HEIGHT });
    } catch {
      // not supported on this platform
    }
    this.win.setBackgroundColor(colors.bg);
  }

  serialize() {
    const b = this.win.getNormalBounds();
    return {
      bounds: { ...b, maximized: this.win.isMaximized() },
      active: Math.max(0, this.tabs.findIndex((t) => t.id === this.activeId)),
      ws: this.ws,
      tabs: this.tabs.map((t) => ({ url: t.displayUrl(), title: t.title, pinned: t.pinned, ws: t.ws, container: t.container, group: require('./tabtools').serializeGroup(t.group) })),
    };
  }
}

// Saved bounds may belong to a monitor that is gone or has another scale:
// keep the window fully on a screen so every edge can be grabbed.
function fitToScreen(bounds) {
  if (!bounds || !bounds.width || !bounds.height) return bounds;
  const area = screen.getDisplayMatching(bounds).workArea;
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  const x = Math.min(Math.max(bounds.x, area.x), area.x + area.width - width);
  const y = Math.min(Math.max(bounds.y, area.y), area.y + area.height - height);
  return { ...bounds, x, y, width, height };
}

function workspaceIds() {
  const list = data.getSettings().workspaces || [];
  return list.length ? list.map((w) => w.id) : ['main'];
}

function findByContents(wc) {
  for (const w of windows) {
    if (w.ui === wc || (w.popup && w.popup.webContents === wc) || (w.palette && w.palette.webContents === wc)) return { win: w };
    if ((w.switcher && w.switcher.webContents === wc) || (w.peek && w.peek.frame.webContents === wc)) return { win: w };
    for (const t of w.tabs) if (t.wc === wc) return { win: w, tab: t };
    for (const [id, v] of w.panels) if (v.webContents === wc || (v.rotaHead && v.rotaHead.webContents === wc)) return { win: w, panel: id };
  }
  return null;
}

module.exports = { Tab, BrowserWin, windows, setHooks, findByContents, isInternal, TAB_STRIP_HEIGHT };
