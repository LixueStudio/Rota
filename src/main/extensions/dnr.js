// declarativeNetRequest for extensions. Electron exposes the chrome.declarativeNetRequest API but
// never applies the rules to network requests, so blockers like uBlock Origin Lite load fine yet
// block nothing. Rota applies them itself from the shields request hook:
//  - static rulesets: the ones Chromium has marked enabled (Preferences → dnr_enabled_ruleset_ids,
//    falling back to the manifest defaults),
//  - dynamic rules: <userData>/DNR Extension Rules/<id>/rules.json.
// Supported actions: block, allow, allowAllRequests, redirect (url / extensionPath /
// regexSubstitution), upgradeScheme. modifyHeaders is ignored. Session rules live only inside
// the extension and can't be read here.
// Loaded only when an enabled extension declares DNR rules.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

let tld = null;
const site = (host) => {
  tld ||= require('tldts-experimental');
  return tld.getDomain(host) || host;
};

const TYPES = {
  mainFrame: 'main_frame', subFrame: 'sub_frame', stylesheet: 'stylesheet', script: 'script', image: 'image', font: 'font',
  object: 'object', xhr: 'xmlhttprequest', ping: 'ping', cspReport: 'csp_report', media: 'media', webSocket: 'websocket', other: 'other',
};
// Higher wins when priorities are equal.
const ACTION_RANK = { allow: 5, allowAllRequests: 4, block: 3, upgradeScheme: 2, redirect: 1, modifyHeaders: 0 };

let engines = []; // [{ id, rules: { byDomain: Map, generic: [] } }]
let signature = '';
const allowedPages = new Map(); // webContentsId → priority of a matching allowAllRequests rule

// ---------------------------------------------------------------- url filters
function filterToRegExp(filter, caseSensitive) {
  let s = filter;
  let prefix = '';
  let suffix = '';
  if (s.startsWith('||')) {
    prefix = '^[a-z][a-z0-9+.-]*:\\/\\/(?:[^/?#]*\\.)?';
    s = s.slice(2);
  } else if (s.startsWith('|')) {
    prefix = '^';
    s = s.slice(1);
  }
  if (s.endsWith('|')) {
    suffix = '$';
    s = s.slice(0, -1);
  }
  const body = s.replace(/[.+?${}()[\]\\|]/g, '\\$&').replace(/\*/g, '.*').replace(/\^/g, '(?:[^\\w\\-.%]|$)');
  return new RegExp(prefix + body + suffix, caseSensitive ? '' : 'i');
}

// "||ads.example.com^" → "ads.example.com" (used to index the rule by host).
function anchoredHost(filter) {
  if (!filter || !filter.startsWith('||')) return null;
  const m = filter.slice(2).match(/^[a-z0-9.-]+/i);
  if (!m || !m[0].includes('.') || m[0].endsWith('.')) return null;
  const host = m[0].toLowerCase();
  // Only a full host followed by a separator / path / end can be indexed safely.
  const rest = filter.slice(2 + m[0].length);
  return rest === '' || /^[\^/:|?]/.test(rest) ? host : null;
}

// A whole word of a filter (between separators, not next to *), used as an index key.
function filterToken(filter) {
  if (!filter) return null;
  let best = null;
  const re = /[a-z0-9%]{3,}/gi;
  let m;
  while ((m = re.exec(filter))) {
    const before = filter[m.index - 1];
    const after = filter[m.index + m[0].length];
    const startOk = m.index === 0 ? false : before !== '*';
    const endOk = after !== undefined && after !== '*';
    // at the very start only an anchored filter ("|https", "||host") gives a whole word
    const anchoredStart = m.index > 0 && (filter.slice(0, m.index) === '|' || filter.slice(0, m.index) === '||');
    if ((startOk || anchoredStart) && (endOk || (after === undefined && filter.endsWith('|') === false && false))) {
      const t = m[0].toLowerCase();
      if (!best || t.length > best.length) best = t;
    }
  }
  return best;
}

function eachRule(v, fn) {
  if (Array.isArray(v)) for (const r of v) fn(r);
  else fn(v);
}

function urlTokens(url) {
  return new Set(url.toLowerCase().split(/[^a-z0-9%]+/).filter((t) => t.length >= 3));
}

function domainMatch(host, list) {
  for (const d of list) if (host === d || host.endsWith('.' + d)) return true;
  return false;
}

function compile(rule, extId) {
  const c = rule.condition || {};
  const lower = (a) => {
    if (!Array.isArray(a)) return null;
    for (const x of a) if (typeof x !== 'string' || x !== x.toLowerCase()) return a.map((y) => String(y).toLowerCase());
    return a;
  };
  return {
    id: rule.id,
    ext: extId,
    priority: Number(rule.priority) || 1,
    action: rule.action || {},
    rank: ACTION_RANK[(rule.action || {}).type] ?? 0,
    urlFilter: c.urlFilter || null,
    regexFilter: c.regexFilter || null,
    caseSensitive: !!c.isUrlFilterCaseSensitive,
    re: null,
    types: c.resourceTypes ? new Set(c.resourceTypes) : null,
    notTypes: c.excludedResourceTypes ? new Set(c.excludedResourceTypes) : null,
    reqDomains: lower(c.requestDomains),
    notReqDomains: lower(c.excludedRequestDomains),
    initDomains: lower(c.initiatorDomains),
    notInitDomains: lower(c.excludedInitiatorDomains),
    methods: c.requestMethods ? new Set(c.requestMethods.map((m) => m.toLowerCase())) : null,
    notMethods: c.excludedRequestMethods ? new Set(c.excludedRequestMethods.map((m) => m.toLowerCase())) : null,
    domainType: c.domainType || null,
  };
}

function matches(r, req) {
  // Without resourceTypes a rule skips main frames (Chromium's default).
  if (r.types ? !r.types.has(req.type) : req.type === 'main_frame') return false;
  if (r.notTypes && r.notTypes.has(req.type)) return false;
  if (r.methods && !r.methods.has(req.method)) return false;
  if (r.notMethods && r.notMethods.has(req.method)) return false;
  if (r.reqDomains && !domainMatch(req.host, r.reqDomains)) return false;
  if (r.notReqDomains && domainMatch(req.host, r.notReqDomains)) return false;
  if (r.initDomains && !(req.initiator && domainMatch(req.initiator, r.initDomains))) return false;
  if (r.notInitDomains && req.initiator && domainMatch(req.initiator, r.notInitDomains)) return false;
  if (r.domainType) {
    const third = !!req.initiator && site(req.initiator) !== site(req.host);
    if ((r.domainType === 'thirdParty') !== third) return false;
  }
  if (r.urlFilter) {
    r.re ||= filterToRegExp(r.urlFilter, r.caseSensitive);
    if (!r.re.test(req.url)) return false;
  } else if (r.regexFilter) {
    if (r.re === null) {
      try {
        r.re = new RegExp(r.regexFilter, r.caseSensitive ? '' : 'i');
      } catch {
        r.re = false;
      }
    }
    if (!r.re || !r.re.test(req.url)) return false;
  }
  return true;
}

// ---------------------------------------------------------------- loading
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch {
    return null;
  }
}

function enabledIds(extId) {
  const prefs = readJson(path.join(app.getPath('userData'), 'Preferences'));
  const ids = prefs && prefs.extensions && prefs.extensions.settings && prefs.extensions.settings[extId] && prefs.extensions.settings[extId].dnr_enabled_ruleset_ids;
  return Array.isArray(ids) ? new Set(ids) : null;
}

function buildEngine(ext) {
  const dnr = (ext.manifest || {}).declarative_net_request;
  const resources = (dnr && dnr.rule_resources) || [];
  const fromPrefs = enabledIds(ext.id);
  const byDomain = new Map();
  const byToken = new Map();
  const byInitiator = new Map();
  const generic = [];
  let count = 0;
  const add = (raw) => {
    if (!raw || !raw.action || !raw.condition || raw.action.type === 'modifyHeaders') return;
    const r = compile(raw, ext.id);
    count++;
    const hosts = r.reqDomains || (anchoredHost(r.urlFilter) ? [anchoredHost(r.urlFilter)] : null);
    const push = (map, k) => {
      const v = map.get(k);
      if (v === undefined) map.set(k, r);
      else if (Array.isArray(v)) v.push(r);
      else map.set(k, [v, r]);
    };
    const token = !hosts && r.urlFilter ? filterToken(r.urlFilter) : null;
    if (hosts) for (const h of hosts) push(byDomain, h);
    else if (token) push(byToken, token);
    else if (r.initDomains && !r.regexFilter) for (const h of r.initDomains) push(byInitiator, h);
    else generic.push(r);
  };
  resources.forEach((res, i) => {
    // Chromium numbers static rulesets from 1 in manifest order.
    const on = fromPrefs ? fromPrefs.has(i + 1) : !!res.enabled;
    if (!on || typeof res.path !== 'string') return;
    const rules = readJson(path.join(ext.path, res.path.replace(/^\//, '')));
    if (Array.isArray(rules)) rules.forEach(add);
  });
  const dynamic = readJson(path.join(app.getPath('userData'), 'DNR Extension Rules', ext.id, 'rules.json'));
  if (Array.isArray(dynamic)) dynamic.forEach(add);
  return { id: ext.id, byDomain, byToken, byInitiator, generic, count };
}

function stamp(ext) {
  const files = [path.join(app.getPath('userData'), 'Preferences'), path.join(app.getPath('userData'), 'DNR Extension Rules', ext.id, 'rules.json')];
  return files.map((f) => {
    try {
      return fs.statSync(f).mtimeMs;
    } catch {
      return 0;
    }
  }).join(',');
}

// exts: loaded extensions (Electron Extension objects). Rebuilds only what changed.
function update(exts) {
  const list = exts.filter((e) => e.manifest && e.manifest.declarative_net_request);
  const sig = list.map((e) => `${e.id}@${e.version}:${stamp(e)}`).join('|');
  if (sig === signature) return engines.length;
  signature = sig;
  engines = list.map(buildEngine);
  return engines.length;
}

function active() {
  return engines.length > 0;
}

// ---------------------------------------------------------------- matching
function hostOf(u) {
  try {
    return new URL(u).hostname.toLowerCase();
  } catch {
    return '';
  }
}

// details: Electron webRequest details. Returns null, { cancel: true } or { redirectURL }.
function match(details, pageUrl) {
  if (!engines.length) return null;
  const type = TYPES[details.resourceType] || 'other';
  const host = hostOf(details.url);
  if (!host) return null;
  const initiatorUrl = type === 'main_frame' ? '' : pageUrl || details.referrer || '';
  const req = { url: details.url, host, type, method: String(details.method || 'GET').toLowerCase(), initiator: initiatorUrl ? hostOf(initiatorUrl) : '' };
  const wcId = details.webContentsId;
  if (type === 'main_frame' && wcId != null) allowedPages.delete(wcId);

  let best = null;
  const consider = (r) => {
    if (best && (r.priority < best.priority || (r.priority === best.priority && r.rank <= best.rank))) return;
    if (matches(r, req)) best = r;
  };
  const byParents = (map, start) => {
    let h = start;
    while (h) {
      const v = map.get(h);
      if (v) eachRule(v, consider);
      const dot = h.indexOf('.');
      if (dot < 0) break;
      h = h.slice(dot + 1);
    }
  };
  let tokens = null;
  for (const eng of engines) {
    byParents(eng.byDomain, host);
    if (req.initiator) byParents(eng.byInitiator, req.initiator);
    if (eng.byToken.size) {
      tokens ||= urlTokens(details.url);
      for (const t of tokens) {
        const v = eng.byToken.get(t);
        if (v) eachRule(v, consider);
      }
    }
    for (const r of eng.generic) consider(r);
  }
  // A page allowed with allowAllRequests keeps its sub-requests allowed (same or lower priority).
  const pageAllow = wcId != null ? allowedPages.get(wcId) : undefined;
  if (pageAllow !== undefined && (!best || best.priority <= pageAllow)) return null;
  if (!best) return null;
  const a = best.action;
  if (a.type === 'allowAllRequests') {
    if ((type === 'main_frame' || type === 'sub_frame') && wcId != null) allowedPages.set(wcId, best.priority);
    return null;
  }
  if (a.type === 'allow') return null;
  if (a.type === 'block') return { cancel: true };
  if (a.type === 'upgradeScheme') return details.url.startsWith('http://') ? { redirectURL: 'https://' + details.url.slice(7) } : null;
  if (a.type === 'redirect' && a.redirect) {
    const rd = a.redirect;
    if (rd.extensionPath) return { redirectURL: `chrome-extension://${best.ext}${rd.extensionPath.startsWith('/') ? '' : '/'}${rd.extensionPath}` };
    if (rd.url) return { redirectURL: rd.url };
    if (rd.regexSubstitution && best.re) return { redirectURL: details.url.replace(best.re, rd.regexSubstitution.replace(/\\(\d)/g, '$$$1')) };
  }
  return null;
}

function stats() {
  return engines.map((e) => ({ id: e.id, rules: e.count, generic: e.generic.length, tokens: e.byToken.size }));
}

module.exports = { update, match, active, stats, filterToRegExp, anchoredHost };
