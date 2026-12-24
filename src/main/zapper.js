// Element zapper: point at an annoying part of a page (banner, sticky video, "subscribe" box),
// click it, and it stays hidden on that site from now on. Rules are CSS selectors per site in
// settings.zapRules; they are applied with insertCSS on every page load (no script in the page).
const data = require('./data');

function siteOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function rulesFor(url) {
  const host = siteOf(url);
  return host ? (data.getSettings().zapRules || {})[host] || [] : [];
}

function cssFor(url) {
  const rules = rulesFor(url).filter((s) => !/[{};@<]|\/\*/.test(s));
  return rules.length ? `${rules.join(',\n')} { display: none !important; }` : '';
}

function save(url, selectors) {
  const host = siteOf(url);
  if (!host || !selectors.length) return 0;
  const all = { ...(data.getSettings().zapRules || {}) };
  const ok = (s) => typeof s === 'string' && s.length < 500 && !/[{};@<]|\/\*/.test(s);
  const set = new Set([...(all[host] || []), ...selectors.filter(ok)]);
  all[host] = [...set].slice(-100);
  data.setSettings({ zapRules: all });
  return selectors.length;
}

function clear(url) {
  const host = siteOf(url);
  const all = { ...(data.getSettings().zapRules || {}) };
  const n = (all[host] || []).length;
  delete all[host];
  data.setSettings({ zapRules: all });
  return n;
}

// Runs inside the page. Resolves with the selectors picked when the user presses Esc / Done.
function picker(labels) {
  if (window.__rotaZap) return Promise.resolve([]);
  return new Promise((resolve) => {
    const L = labels || {};
    const picked = [];
    const host = document.createElement('rota-zapper');
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none';
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = '.box{position:fixed;border:2px solid #ef4444;background:rgba(239,68,68,.18);border-radius:4px;pointer-events:none;transition:all .05s}.tag{position:fixed;font:600 12px "Segoe UI",sans-serif;color:#fff;background:#ef4444;padding:2px 6px;border-radius:4px;pointer-events:none}.bar{position:fixed;left:50%;top:14px;transform:translateX(-50%);display:flex;gap:8px;align-items:center;font:600 13px "Segoe UI",sans-serif;color:#fff;background:rgba(20,18,30,.92);padding:8px 10px 8px 16px;border-radius:99px;box-shadow:0 6px 24px rgba(0,0,0,.4);pointer-events:auto}.bar button{all:initial;font:600 13px "Segoe UI",sans-serif;color:#fff;background:#8b5cf6;padding:6px 14px;border-radius:99px;cursor:pointer}.bar button.ghost{background:transparent;border:1px solid rgba(255,255,255,.3)}';
    const box = document.createElement('div');
    box.className = 'box';
    const tag = document.createElement('div');
    tag.className = 'tag';
    const bar = document.createElement('div');
    bar.className = 'bar';
    const info = document.createElement('span');
    info.textContent = L.hint || 'Gizlemek istediğin öğeye tıkla';
    const undo = document.createElement('button');
    undo.className = 'ghost';
    undo.textContent = L.undo || 'Geri al';
    const done = document.createElement('button');
    done.textContent = L.done || 'Bitti';
    bar.append(info, undo, done);
    root.append(style, box, tag, bar);
    document.documentElement.appendChild(host);
    window.__rotaZap = true;
    let current = null;
    const hidden = [];

    const cssEsc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s.replace(/[^\w-]/g, '\\$&'));
    const stableClass = (c) => c.length < 40 && !/\d{3,}|^(css|sc|jsx|svelte|emotion)-|^_|[A-Z0-9]{6,}|^is-|^has-|active|hover|open|visible/.test(c);
    const selectorFor = (el) => {
      const parts = [];
      let e = el;
      for (let depth = 0; e && e.nodeType === 1 && e !== document.documentElement && depth < 6; depth++) {
        if (e.id && !/\d{3,}/.test(e.id) && document.querySelectorAll('#' + cssEsc(e.id)).length === 1) {
          parts.unshift('#' + cssEsc(e.id));
          break;
        }
        let part = e.tagName.toLowerCase();
        const cls = [...e.classList].filter(stableClass).slice(0, 2);
        if (cls.length) part += cls.map((c) => '.' + cssEsc(c)).join('');
        const parent = e.parentElement;
        if (parent) {
          const same = [...parent.children].filter((c) => c.tagName === e.tagName);
          if (same.length > 1 && !cls.length) part += `:nth-of-type(${same.indexOf(e) + 1})`;
        }
        parts.unshift(part);
        const sel = parts.join(' > ');
        try {
          if (document.querySelectorAll(sel).length === 1) return sel;
        } catch {
          // keep going up
        }
        e = parent;
      }
      return parts.join(' > ');
    };
    const under = (x, y) => {
      host.style.display = 'none';
      const el = document.elementFromPoint(x, y);
      host.style.display = '';
      return el && el !== document.body && el !== document.documentElement ? el : null;
    };
    const move = (ev) => {
      if (ev.composedPath().includes(bar)) return;
      current = under(ev.clientX, ev.clientY);
      if (!current) {
        box.style.display = tag.style.display = 'none';
        return;
      }
      const r = current.getBoundingClientRect();
      Object.assign(box.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
      tag.textContent = current.tagName.toLowerCase() + (current.id ? '#' + current.id : '');
      Object.assign(tag.style, { display: 'block', left: r.left + 'px', top: Math.max(0, r.top - 22) + 'px' });
    };
    const finish = () => {
      document.removeEventListener('mousemove', move, true);
      document.removeEventListener('click', click, true);
      document.removeEventListener('keydown', key, true);
      host.remove();
      window.__rotaZap = false;
      resolve(picked);
    };
    const click = (ev) => {
      if (ev.composedPath().includes(bar)) return;
      ev.preventDefault();
      ev.stopPropagation();
      const el = current || under(ev.clientX, ev.clientY);
      if (!el) return;
      const sel = selectorFor(el);
      picked.push(sel);
      hidden.push([el, el.style.getPropertyValue('display'), el.style.getPropertyPriority('display')]);
      el.style.setProperty('display', 'none', 'important');
      info.textContent = (L.count || '{0} öğe gizlendi').replace('{0}', picked.length);
      current = null;
      box.style.display = tag.style.display = 'none';
    };
    const key = (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        finish();
      }
    };
    undo.addEventListener('click', () => {
      const last = hidden.pop();
      if (!last) return;
      picked.pop();
      last[0].style.setProperty('display', last[1], last[2]);
      info.textContent = picked.length ? (L.count || '{0} öğe gizlendi').replace('{0}', picked.length) : L.hint || 'Gizlemek istediğin öğeye tıkla';
    });
    done.addEventListener('click', finish);
    document.addEventListener('mousemove', move, true);
    document.addEventListener('click', click, true);
    document.addEventListener('keydown', key, true);
  });
}

module.exports = { picker, cssFor, rulesFor, save, clear, siteOf };
