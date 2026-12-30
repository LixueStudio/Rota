// Development helper: runs a scripted check when ROTA_CHECK points at a JSON file.
// Steps: {wait: ms} {open: url} {go: url} {cmd: name, args?} {ui: js} {page: js} {key: {...}} {shot: name}
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow } = require('electron');
let savedClip;

async function capture(bw, dir, name) {
  const out = [];
  const ui = await bw.ui.capturePage(undefined, { stayHidden: true });
  fs.writeFileSync(path.join(dir, `${name}-ui.png`), ui.toPNG());
  out.push(`${name}-ui.png`);
  const views = [];
  if (bw.active && bw.active.view) views.push(['tab', bw.active.view]);
  const split = bw.splitId && bw.tab(bw.splitId);
  if (split && split.view) views.push(['split', split.view]);
  const panel = bw.activePanel && bw.panels.get(bw.activePanel);
  if (panel) views.push(['panel', panel]);
  if (bw.popup && bw.popup.getVisible && bw.popup.getVisible()) views.push(['popup', bw.popup]);
  if (bw.palette && bw.palette.getVisible()) views.push(['palette', bw.palette]);
  if (bw.switcher && bw.switcher.getVisible()) views.push(['switcher', bw.switcher]);
  if (bw.peek) views.push(['peekframe', bw.peek.frame], ['peek', bw.peek.content]);
  for (const [label, v] of views) {
    const img = await v.webContents.capturePage(undefined, { stayHidden: true });
    fs.writeFileSync(path.join(dir, `${name}-${label}.png`), img.toPNG());
    out.push(`${name}-${label}.png ${JSON.stringify(v.getBounds())}`);
  }
  return out;
}

async function run(file, getWindow, commands) {
  const steps = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const dir = path.dirname(file);
  const log = [];
  const say = (s) => {
    log.push(s);
    fs.writeFileSync(path.join(dir, 'check-log.txt'), log.join('\n'));
  };
  say('start');
  // checks may copy things; the user's clipboard text is put back at the end
  savedClip = await require('./clip').readText();
  for (const step of steps) {
    const bw = getWindow();
    say('> ' + JSON.stringify(step));
    try {
      if (step.wait) await new Promise((r) => setTimeout(r, step.wait));
      else if (step.open) bw.newTab(step.open);
      else if (step.go) bw.active.load(step.go);
      else if (step.install) say('install: ' + JSON.stringify(await require('./extensions').install(step.install)));
      else if (step.scripts) {
        const list = require('./shields').injectionScripts(step.scripts);
        fs.writeFileSync(path.join(dir, 'scripts.txt'), list.join('\n\n=====\n\n'));
        say('scripts: ' + list.length);
      }
      else if (step.set) require('./data').setSettings(step.set);
      else if (step.app) await commands[step.app](...(step.args || []));
      else if (step.bw) await bw[step.bw](...(step.args || []));
      else if (step.cmd) await commands[step.cmd](bw, ...(step.args || []));
      else if (step.splash) say(`splash on screen: ${!!bw.splash}, window visible: ${bw.win.isVisible()}`);
      else if (step.ui) say('ui: ' + JSON.stringify(await bw.ui.executeJavaScript(step.ui)));
      else if (step.page) say('page: ' + JSON.stringify(await bw.active.wc.executeJavaScript(step.page, true)));
      else if (step.tabjs) say('tab' + step.index + ': ' + JSON.stringify(await bw.tabs[step.index].wc.executeJavaScript(step.tabjs, true)));
      else if (step.popupJs) say('popup: ' + JSON.stringify(bw.popup ? await bw.popup.webContents.executeJavaScript(step.popupJs) : 'no popup'));
      else if (step.palette) say('palette: ' + JSON.stringify(await bw.palette.webContents.executeJavaScript(step.palette, true)));
      else if (step.panelJs) say('panel: ' + JSON.stringify(await bw.panels.get(bw.activePanel).webContents.executeJavaScript(step.panelJs, true)));
      else if (step.headJs) say('head: ' + JSON.stringify(await bw.panels.get(bw.activePanel).rotaHead.webContents.executeJavaScript(step.headJs, true)));
      else if (step.uiKey) for (const type of ['keyDown', 'char', 'keyUp']) bw.ui.sendInputEvent({ type, keyCode: step.uiKey });
      else if (step.splashClick) for (const type of ['mouseDown', 'mouseUp']) bw.splash.webContents.sendInputEvent({ type, x: 60, y: 200, button: 'left', clickCount: 1 });
      else if (step.key) bw.active.wc.sendInputEvent({ type: 'keyDown', ...step.key });
      else if (step.clip !== undefined) {
        // the user's own clipboard text comes back when the check ends
        const clip = require('./clip');
        clip.writeText(step.clip);
      }
      else if (step.click) {
        const [x, y] = step.click;
        bw.active.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
        bw.active.wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
      }
      else if (step.shot) say('shot: ' + (await capture(bw, dir, step.shot)).join(', '));
      else if (step.winjs) {
        const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().startsWith(step.url));
        say('win: ' + JSON.stringify(w ? await w.webContents.executeJavaScript(step.winjs, true) : 'no window'));
      } else if (step.smoke) {
        // Smoke test: open every internal page, collect console errors and (outside Turkish)
        // visible text that still contains Turkish-only letters.
        const out = [];
        const wc = bw.active.wc;
        let errors = [];
        const onMsg = (e) => {
          if (e.level === 'error') errors.push(String(e.message).slice(0, 300));
        };
        wc.on('console-message', onMsg);
        const lang = require('./data').getSettings().language || 'tr';
        for (const page of step.smoke) {
          errors = [];
          await new Promise((resolve) => {
            const t = setTimeout(resolve, 8000);
            wc.once('did-finish-load', () => {
              clearTimeout(t);
              resolve();
            });
            wc.loadURL(page.includes('://') ? page : `rota://${page}/`).catch(() => {});
          });
          await new Promise((r) => setTimeout(r, step.settle || 1500));
          const turkish = lang === 'tr' ? [] : await wc.executeJavaScript(`(() => {
            const out = new Set();
            const re = /[çğışöüÇĞİŞÖÜ]/;
            const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            for (let n = walk.nextNode(); n; n = walk.nextNode()) {
              const p = n.parentElement;
              if (!p || p.closest('script,style,textarea,[contenteditable]')) continue;
              const cs = getComputedStyle(p);
              if (cs.display === 'none' || cs.visibility === 'hidden') continue;
              const t = n.textContent.trim();
              if (t && re.test(t)) out.add(t.slice(0, 160));
            }
            for (const el of document.querySelectorAll('[title],[placeholder],[aria-label]')) {
              for (const a of ['title', 'placeholder', 'aria-label']) {
                const v = el.getAttribute(a);
                if (v && re.test(v)) out.add('@' + a + ': ' + v.slice(0, 160));
              }
            }
            return [...out].slice(0, 60);
          })()`, true).catch((e) => ['(eval failed) ' + e.message]);
          out.push({ page, errors: [...errors], turkish });
        }
        wc.off('console-message', onMsg);
        fs.writeFileSync(step.out, JSON.stringify(out, null, 2));
        say('smoke: ' + out.map((r) => `${r.page} e${r.errors.length} t${r.turkish.length}`).join(' | '));
      } else if (step.perf) {
        // Performance report: start-up times and memory of every process.
        const metrics = app.getAppMetrics().map((m) => ({ pid: m.pid, type: m.type + (m.serviceName ? ':' + m.serviceName : ''), privateMB: Math.round((m.memory.privateBytes || m.memory.workingSetSize) / 1024), cpu: Math.round(m.cpu.percentCPUUsage * 10) / 10 }));
        const report = { at: new Date().toISOString(), version: app.getVersion(), readyMs: global.rotaPerf.ready, firstWindowMs: global.rotaPerf.firstWindow, totalPrivateMB: metrics.reduce((n, m) => n + m.privateMB, 0), processes: metrics };
        fs.writeFileSync(step.perf, JSON.stringify(report, null, 2));
        say('perf: ' + report.totalPrivateMB + ' MB, window ' + report.firstWindowMs + ' ms');
      }
      else if (step.state === 'win') say('win: ' + JSON.stringify({ content: bw.win.getContentSize(), min: bw.win.isMinimized(), visible: bw.win.isVisible(), tab: bw.active && bw.active.view && bw.active.view.getBounds() }));
      else if (step.state) say('state: ' + JSON.stringify(step.state === 'tabs' ? { ws: bw.ws, active: bw.activeId, tabs: bw.tabs.map((t) => [t.id, t.ws, (t.title || t.url).slice(0, 30)]) } : bw.chromeTop + ',' + bw.chromeLeft));
    } catch (err) {
      say('error in ' + JSON.stringify(step) + ': ' + (err && err.stack));
    }
  }
  if (savedClip) require('./clip').writeText(savedClip);
  say('done');
  if (!steps.keepOpen) app.quit();
}

module.exports = { run };

