// Interface languages: Türkçe (source), English, Deutsch, Español.
// The code is written in Turkish; src/locales/strings.tsv maps each Turkish text
// to the other languages. Texts with changing parts use {0}, {1}… placeholders.
// Nothing is loaded while the language is Turkish.
const fs = require('fs');
const path = require('path');

const LANGS = ['tr', 'en', 'de', 'es'];
const FILE = path.join(__dirname, '..', 'locales', 'strings.tsv');

let lang = 'tr';
let dict = null; // { turkish: translation }
let patterns = []; // [[RegExp, translation]]
let pageScript = '';

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function load(next) {
  lang = LANGS.includes(next) ? next : 'tr';
  dict = null;
  patterns = [];
  pageScript = '';
  if (lang === 'tr') return;
  const rows = fs.readFileSync(FILE, 'utf8').split(/\r?\n/);
  const col = LANGS.indexOf(lang);
  dict = Object.create(null);
  const pats = [];
  for (const row of rows.slice(1)) {
    const cells = row.split('\t');
    if (cells.length < 4 || !cells[0] || !cells[col]) continue;
    const key = cells[0].replace(/\\n/g, '\n');
    const val = cells[col].replace(/\\n/g, '\n');
    if (/\{\d\}/.test(key)) pats.push([key, val]);
    else dict[key] = val;
  }
  patterns = pats.map(([k, v]) => [new RegExp('^' + k.split(/\{\d\}/).map(escapeRe).join('([\\s\\S]+?)') + '$'), v]);
  pageScript = `(${pageTranslator.toString()})(${JSON.stringify(dict)}, ${JSON.stringify(pats)}, ${JSON.stringify(lang)});`;
}

function t(text) {
  if (!dict || typeof text !== 'string' || !text) return text;
  const s = text.trim();
  if (!s) return text;
  let out = dict[s];
  if (out === undefined) {
    for (const [re, v] of patterns) {
      const m = re.exec(s);
      if (m) {
        out = v.replace(/\{(\d)\}/g, (_, i) => {
          const g = m[Number(i) + 1] || '';
          return dict[g] !== undefined ? dict[g] : g;
        });
        break;
      }
    }
  }
  return out === undefined ? text : text.replace(s, out);
}

// Menus are written in Turkish; translate their labels on the way in.
function menu(template) {
  if (!dict || !Array.isArray(template)) return template;
  return template.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const copy = { ...item };
    if (copy.label) copy.label = t(copy.label);
    if (copy.sublabel) copy.sublabel = t(copy.sublabel);
    if (copy.toolTip) copy.toolTip = t(copy.toolTip);
    if (Array.isArray(copy.submenu)) copy.submenu = menu(copy.submenu);
    return copy;
  });
}

function dialogOptions(o) {
  if (!dict || !o || typeof o !== 'object') return o;
  const c = { ...o };
  for (const k of ['title', 'message', 'detail', 'checkboxLabel', 'buttonLabel']) if (typeof c[k] === 'string') c[k] = c[k].split('\n').map(t).join('\n');
  if (Array.isArray(c.buttons)) c.buttons = c.buttons.map(t);
  if (Array.isArray(c.filters)) c.filters = c.filters.map((f) => ({ ...f, name: t(f.name) }));
  return c;
}

// Wraps Electron's Menu and dialog once, so every menu and message box is translated.
function install(electron) {
  const { Menu, dialog } = electron;
  const build = Menu.buildFromTemplate.bind(Menu);
  Menu.buildFromTemplate = (tpl) => build(menu(tpl));
  for (const name of ['showMessageBox', 'showMessageBoxSync', 'showSaveDialog', 'showSaveDialogSync', 'showOpenDialog', 'showOpenDialogSync']) {
    const orig = dialog[name].bind(dialog);
    dialog[name] = (...args) => {
      const i = args.length > 1 ? 1 : 0; // (window, options) or (options)
      args[i] = dialogOptions(args[i]);
      return orig(...args);
    };
  }
}

// Runs inside rota:// pages: translates text, tooltips and placeholders, also
// whatever the page adds later. Kept as a function so it can be sent as source.
function pageTranslator(D, P, LANG) {
  const pats = P.map(([k, v]) => [new RegExp('^' + k.split(/\{\d\}/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]+?)') + '$'), v]);
  const tr = (text) => {
    if (!text) return text;
    const s = text.trim();
    if (!s) return text;
    let out = D[s];
    if (out === undefined) {
      for (const [re, v] of pats) {
        const m = re.exec(s);
        if (m) {
          out = v.replace(/\{(\d)\}/g, (_, i) => {
            const g = m[Number(i) + 1] || '';
            return D[g] !== undefined ? D[g] : g;
          });
          break;
        }
      }
    }
    return out === undefined ? text : text.replace(s, out);
  };
  const ATTRS = ['title', 'placeholder', 'aria-label'];
  const walk = (n) => {
    if (n.nodeType === 3) {
      const v = n.nodeValue;
      const o = tr(v);
      if (o !== v) n.nodeValue = o;
      return;
    }
    if (n.nodeType !== 1 || n.tagName === 'SCRIPT' || n.tagName === 'STYLE' || n.tagName === 'TEXTAREA' || n.isContentEditable) return;
    for (const a of ATTRS) {
      const v = n.getAttribute(a);
      if (v) {
        const o = tr(v);
        if (o !== v) n.setAttribute(a, o);
      }
    }
    if (n.tagName === 'INPUT' && (n.type === 'button' || n.type === 'submit') && n.value) n.value = tr(n.value);
    for (const c of n.childNodes) walk(c);
  };
  const start = () => {
    document.documentElement.lang = LANG;
    walk(document.documentElement);
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'characterData') walk(m.target);
        else if (m.type === 'attributes') walk(m.target);
        else for (const n of m.addedNodes) walk(n);
      }
    }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  };
  if (document.documentElement) start();
  else document.addEventListener('readystatechange', start, { once: true });
  const confirm0 = window.confirm.bind(window);
  window.confirm = (m) => confirm0(tr(String(m)));
  const alert0 = window.alert.bind(window);
  window.alert = (m) => alert0(tr(String(m)));
  window.rotaT = tr;
}

module.exports = { LANGS, load, t, menu, install, script: () => pageScript, lang: () => lang };
