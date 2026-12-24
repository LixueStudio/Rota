// Power-user / developer tools: user-agent and device switcher, network throttling,
// technology detector, per-site user scripts.
const data = require('./data');

// ---------------------------------------------------------------- user agent / device
const DEVICES = {
  iphone: { name: 'iPhone', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', w: 390, h: 844, scale: 3 },
  android: { name: 'Android', ua: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36', w: 412, h: 915, scale: 2.6 },
  ipad: { name: 'iPad', ua: 'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', w: 820, h: 1180, scale: 2 },
  googlebot: { name: 'Googlebot', ua: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' },
};

async function setDevice(tab, key, defaultUa) {
  const wc = tab.wc;
  if (!wc) return;
  const d = DEVICES[key];
  tab.device = d ? key : null;
  wc.setUserAgent(d ? d.ua : defaultUa);
  // Screen size and touch through the DevTools protocol (works for tab views too).
  const dbg = wc.debugger;
  try {
    if (d && d.w) {
      if (!dbg.isAttached()) dbg.attach('1.3');
      await dbg.sendCommand('Emulation.setDeviceMetricsOverride', { width: d.w, height: d.h, deviceScaleFactor: d.scale, mobile: true });
      await dbg.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    } else if (dbg.isAttached()) {
      await dbg.sendCommand('Emulation.clearDeviceMetricsOverride');
      await dbg.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: false });
      if (!tab.throttle) dbg.detach();
    }
  } catch {
    // DevTools open on this tab
  }
  wc.reload();
}

// ---------------------------------------------------------------- network throttling (per tab)
const PROFILES = {
  off: null,
  fast3g: { name: 'Hızlı 3G', latency: 150, download: (1.6 * 1024 * 1024) / 8, upload: (750 * 1024) / 8 },
  slow3g: { name: 'Yavaş 3G', latency: 400, download: (500 * 1024) / 8, upload: (500 * 1024) / 8 },
  offline: { name: 'Çevrimdışı', offline: true },
};

async function throttle(tab, key) {
  const wc = tab.wc;
  if (!wc) return false;
  const p = PROFILES[key];
  const dbg = wc.debugger;
  try {
    if (!p) {
      if (dbg.isAttached()) {
        await dbg.sendCommand('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
        if (!tab.device) dbg.detach();
      }
      tab.throttle = null;
      return true;
    }
    if (!dbg.isAttached()) dbg.attach('1.3');
    await dbg.sendCommand('Network.enable');
    await dbg.sendCommand('Network.emulateNetworkConditions', {
      offline: !!p.offline, latency: p.latency || 0, downloadThroughput: p.download || -1, uploadThroughput: p.upload || -1,
    });
    tab.throttle = key;
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- technology detector (runs in the page)
function detectTech() {
  const found = [];
  const has = (name, cat, test) => {
    try {
      if (test()) found.push([name, cat]);
    } catch {
      // ignore
    }
  };
  const gen = ((document.querySelector('meta[name="generator"]') || {}).content || '').toLowerCase();
  const html = document.documentElement.outerHTML.slice(0, 400000);
  const scripts = [...document.scripts].map((s) => s.src).join(' ');
  has('React', 'Arayüz kütüphanesi', () => !!document.querySelector('[data-reactroot], #__next, #root') && (window.React || Object.keys(document.querySelector('#root, #__next, [data-reactroot]') || {}).some((k) => k.startsWith('__react'))));
  has('Next.js', 'Çatı', () => !!window.__NEXT_DATA__ || /\/_next\//.test(scripts));
  has('Vue', 'Arayüz kütüphanesi', () => !!window.Vue || !!window.__VUE__ || !!document.querySelector('[data-v-app], [data-server-rendered]'));
  has('Nuxt', 'Çatı', () => !!window.__NUXT__ || !!window.$nuxt);
  has('Angular', 'Çatı', () => !!document.querySelector('[ng-version]'));
  has('Svelte', 'Arayüz kütüphanesi', () => /class="[^"]*svelte-[a-z0-9]+/.test(html));
  has('Astro', 'Çatı', () => !!document.querySelector('astro-island') || /astro/.test(gen));
  has('jQuery', 'JavaScript kütüphanesi', () => !!(window.jQuery && window.jQuery.fn));
  has('WordPress', 'İçerik yönetimi', () => /wordpress/.test(gen) || /\/wp-content\//.test(html));
  has('Drupal', 'İçerik yönetimi', () => /drupal/.test(gen) || !!window.Drupal);
  has('Joomla', 'İçerik yönetimi', () => /joomla/.test(gen));
  has('Ghost', 'İçerik yönetimi', () => /ghost/.test(gen));
  has('Shopify', 'E-ticaret', () => !!window.Shopify);
  has('WooCommerce', 'E-ticaret', () => /woocommerce/.test(html));
  has('Wix', 'Site kurucu', () => /wix\.com|wixstatic/.test(html));
  has('Squarespace', 'Site kurucu', () => /squarespace/.test(html));
  has('Webflow', 'Site kurucu', () => !!document.querySelector('html[data-wf-site]'));
  has('Bootstrap', 'CSS çatısı', () => /bootstrap(\.min)?\.(css|js)/.test(html));
  has('Tailwind CSS', 'CSS çatısı', () => /class="[^"]*\b(flex|grid) [^"]*\b(px|py|mt|mb)-\d/.test(html) && /\b(text-(sm|lg|xl)|rounded-(md|lg|xl))\b/.test(html));
  has('Google Analytics', 'Analiz', () => !!window.gtag || !!window.ga || /google-analytics\.com|googletagmanager\.com\/gtag/.test(scripts));
  has('Google Tag Manager', 'Etiket yönetimi', () => !!window.google_tag_manager || /googletagmanager\.com\/gtm/.test(scripts));
  has('Meta Pixel', 'Reklam takibi', () => !!window.fbq);
  has('Yandex Metrica', 'Analiz', () => !!window.ym);
  has('Hotjar', 'Analiz', () => !!window.hj);
  has('reCAPTCHA', 'Güvenlik', () => !!window.grecaptcha);
  has('Cloudflare Turnstile', 'Güvenlik', () => !!window.turnstile);
  has('Stripe', 'Ödeme', () => !!window.Stripe || /js\.stripe\.com/.test(scripts));
  has('Font Awesome', 'Simge', () => /font-?awesome/.test(html));
  has('Google Fonts', 'Yazı tipi', () => /fonts\.googleapis\.com/.test(html));
  has('Service Worker', 'Teknoloji', () => !!(navigator.serviceWorker && navigator.serviceWorker.controller));
  return found;
}

// Server-side hints from the response headers (Cloudflare, nginx, PHP…).
async function serverTech(ses, url) {
  const out = [];
  try {
    const res = await ses.fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
    const h = (k) => (res.headers.get(k) || '').toLowerCase();
    if (h('cf-ray') || h('server').includes('cloudflare')) out.push(['Cloudflare', 'CDN']);
    if (h('x-vercel-id') || h('server').includes('vercel')) out.push(['Vercel', 'Barındırma']);
    if (h('x-nf-request-id') || h('server').includes('netlify')) out.push(['Netlify', 'Barındırma']);
    if (h('x-amz-cf-id')) out.push(['Amazon CloudFront', 'CDN']);
    if (h('x-served-by').includes('cache') || h('x-fastly-request-id')) out.push(['Fastly', 'CDN']);
    if (h('x-github-request-id')) out.push(['GitHub Pages', 'Barındırma']);
    const server = h('server').replace(/\/.*/, '');
    if (server && !['cloudflare', 'vercel', 'netlify'].includes(server)) out.push([server.charAt(0).toUpperCase() + server.slice(1), 'Sunucu']);
    const powered = res.headers.get('x-powered-by');
    if (powered) out.push([powered, 'Sunucu dili / çatı']);
  } catch {
    // offline
  }
  return out;
}

// ---------------------------------------------------------------- user scripts
function userScriptFor(url) {
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
  const scripts = data.getSettings().userScripts || {};
  return Object.entries(scripts)
    .filter(([site, code]) => code && (host === site || host.endsWith('.' + site)))
    .map(([, code]) => code)
    .join('\n;\n');
}

module.exports = { DEVICES, PROFILES, setDevice, throttle, detectTech, serverTech, userScriptFor };
