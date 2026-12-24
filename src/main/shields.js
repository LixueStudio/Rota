// Ad / tracker blocking, HTTPS upgrades and the Global Privacy Control header.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const data = require('./data');
const privacy = require('./privacy');
const childmode = require('./childmode');

let engine = null;
let RequestClass = null;
let onBlocked = () => {};

// Hosts we upgraded to https, and hosts that turned out to need plain http.
const upgraded = new Set();
const httpAllowed = new Set();

const TYPE_MAP = {
  mainFrame: 'main_frame', subFrame: 'sub_frame', stylesheet: 'stylesheet', script: 'script',
  image: 'image', font: 'font', object: 'object', xhr: 'xmlhttprequest', ping: 'ping',
  cspReport: 'csp_report', media: 'media', webSocket: 'websocket', other: 'other',
};

const ONE_WEEK = 7 * 24 * 3600 * 1000;

// "Full" adds cookie-notice and annoyance lists on top of ads and trackers.
function wantFull() {
  return data.getSettings().hideCookieBanners !== false;
}

function cacheFile() {
  return path.join(app.getPath('userData'), wantFull() ? 'shields-engine-full.bin' : 'shields-engine.bin');
}

async function init(blockedCallback) {
  onBlocked = blockedCallback;
  const { FiltersEngine, Request } = await import('@ghostery/adblocker');
  RequestClass = Request;
  getDomain = (await import('tldts-experimental')).getDomain;
  const file = cacheFile();
  let fresh = false;
  try {
    const stat = fs.statSync(file);
    engine = FiltersEngine.deserialize(new Uint8Array(fs.readFileSync(file)));
    fresh = Date.now() - stat.mtimeMs < ONE_WEEK;
  } catch {
    engine = null;
  }
  if (!engine || !fresh) {
    try {
      const next = wantFull() ? await FiltersEngine.fromPrebuiltFull(fetch) : await FiltersEngine.fromPrebuiltAdsAndTracking(fetch);
      engine = next;
      fs.writeFileSync(file, Buffer.from(next.serialize()));
    } catch (err) {
      console.error('could not download filter lists', err);
    }
  }
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function isLocalHost(host) {
  return host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[');
}

function siteOff(host) {
  const off = data.getSettings().shieldsOffSites || [];
  return off.some((s) => host === s || host.endsWith('.' + s));
}

// Extension network rules (declarativeNetRequest), applied for the normal session only.
let extensionFilter = null;
function setExtensionFilter(fn) {
  extensionFilter = fn;
}

function attach(ses) {
  const normal = ses === require('electron').session.defaultSession;
  ses.webRequest.onBeforeRequest((details, cb) => {
    try {
      const url = details.url;
      if (!/^(https?|wss?):/.test(url)) return cb({});
      const s = data.getSettings();
      if (normal && extensionFilter) {
        const wc0 = details.webContents;
        const page = details.resourceType === 'mainFrame' ? '' : (wc0 && !wc0.isDestroyed() && wc0.getURL()) || details.referrer || '';
        const ext = extensionFilter(details, page);
        if (ext && ext.cancel) {
          onBlocked(wc0);
          return cb({ cancel: true });
        }
        if (ext && ext.redirectURL) return cb({ redirectURL: ext.redirectURL });
      }

      if (details.resourceType === 'mainFrame') {
        // Strip utm_*, fbclid, gclid and friends from addresses you open.
        if (s.urlCleaner !== false) {
          const clean = privacy.cleanUrl(url);
          if (clean) return cb({ redirectURL: clean });
        }
        const safe = childmode.safeSearchUrl(url);
        if (safe) return cb({ redirectURL: safe });
        if (s.httpsOnly && url.startsWith('http://')) {
          const host = hostOf(url);
          if (host && !isLocalHost(host) && !httpOk(host)) {
            upgraded.add(host);
            return cb({ redirectURL: 'https://' + url.slice(7) });
          }
        }
        return cb({});
      }

      const wc = details.webContents;
      const pageUrl = (wc && !wc.isDestroyed() && wc.getURL()) || details.referrer || '';
      if (privacy.isMiner(url)) {
        onBlocked(wc);
        return cb({ cancel: true });
      }
      if (/^https?:/.test(pageUrl) && privacy.lanBlocked(hostOf(url), hostOf(pageUrl))) return cb({ cancel: true });
      if (!engine || !s.shields) return cb({});
      if (!/^https?:/.test(pageUrl) || siteOff(hostOf(pageUrl))) return cb({});

      const req = RequestClass.fromRawDetails({ url, sourceUrl: pageUrl, type: TYPE_MAP[details.resourceType] || 'other' });
      const { match, redirect } = engine.match(req);
      if (redirect && redirect.dataUrl) {
        onBlocked(wc);
        return cb({ redirectURL: redirect.dataUrl });
      }
      if (match) {
        onBlocked(wc);
        return cb({ cancel: true });
      }
      cb({});
    } catch {
      cb({});
    }
  });

  ses.webRequest.onBeforeSendHeaders((details, cb) => {
    if (data.getSettings().gpc) details.requestHeaders['Sec-GPC'] = '1';
    childmode.addHeaders(details.url, details.requestHeaders);
    cb({ requestHeaders: details.requestHeaders });
  });
}

// Called when a main-frame load fails: if we upgraded the host to https and it
// does not work over https, remember that and hand back the http address.
// With commit=false (strict HTTPS mode) the host is only allowed after you agree.
function httpFallback(failedUrl, errorCode, commit = true) {
  if (!failedUrl.startsWith('https://')) return null;
  const host = hostOf(failedUrl);
  if (!upgraded.has(host) || httpOk(host)) return null;
  // Connection / TLS failures, plus sites that answer https with an empty or broken response.
  const tlsOrConnection = errorCode <= -100 && errorCode > -300;
  if (!tlsOrConnection && errorCode !== -324 && errorCode !== -320) return null;
  if (commit) httpAllowed.add(host);
  return 'http://' + failedUrl.slice(8);
}

function allowHttp(host) {
  if (host) httpAllowed.add(host.replace(/^www\./, ''));
}

// An allowed site also covers its subdomains (sites often redirect to one).
function httpOk(host) {
  for (const h of httpAllowed) if (host === h || host.endsWith('.' + h)) return true;
  return false;
}

// Element-hiding rules for a page, so blocked ad slots don't leave empty boxes.
let getDomain = null;
async function cosmeticCss(url) {
  const s = data.getSettings();
  if (!engine || !s.shields || !/^https?:/.test(url)) return '';
  const hostname = hostOf(url);
  if (!hostname || siteOff(hostname)) return '';
  if (!getDomain) getDomain = (await import('tldts-experimental')).getDomain;
  const { styles } = engine.getCosmeticsFilters({
    url, hostname, domain: getDomain(hostname) || hostname,
    getBaseRules: true, getInjectionRules: false, getExtendedRules: false, getRulesFromDOM: false, getRulesFromHostname: true,
  });
  return styles || '';
}

// Scriptlets (uBlock-style snippets) that must run in the page before its own
// scripts, e.g. to strip ads out of YouTube's player data. Called synchronously
// from the page preload, so it must stay fast.
function injectionScripts(url) {
  const s = data.getSettings();
  if (!engine || !getDomain || !s.shields || !/^https?:/.test(url)) return [];
  const hostname = hostOf(url);
  if (!hostname || siteOff(hostname)) return [];
  try {
    const { scripts } = engine.getCosmeticsFilters({
      url, hostname, domain: getDomain(hostname) || hostname,
      getBaseRules: false, getInjectionRules: true, getExtendedRules: false, getRulesFromDOM: false, getRulesFromHostname: true,
    });
    return scripts || [];
  } catch {
    return [];
  }
}

function toggleSite(host) {
  const s = data.getSettings();
  const off = new Set(s.shieldsOffSites || []);
  if (off.has(host)) off.delete(host);
  else off.add(host);
  data.setSettings({ shieldsOffSites: [...off] });
}

// Lists changed in settings: load the other engine and keep blocking with the old one until then.
function reload() {
  return init(onBlocked).catch((err) => console.error('shields reload failed', err));
}

module.exports = { allowHttp, reload, init, attach, httpFallback, siteOff, toggleSite, hostOf, cosmeticCss, injectionScripts, isReady: () => !!engine, setExtensionFilter };
