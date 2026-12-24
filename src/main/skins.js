// Colour themes ("skins"). Each one sets the accent pair and the window colours
// for dark and light mode; the window frame colour must match `bg`.
const SKINS = {
  mor: {
    name: 'Gece Moru', accent: '#8b5cf6', accent2: '#ec4899',
    dark: { bg: '#13121c', bar: '#1e1d2a', tabActive: '#282738', field: '#16151f' },
    light: { bg: '#ebe9f3', bar: '#f9f8fd', tabActive: '#ffffff', field: '#efedf6' },
  },
  okyanus: {
    name: 'Okyanus', accent: '#0ea5e9', accent2: '#6366f1',
    dark: { bg: '#0d1520', bar: '#15202e', tabActive: '#1d2b3d', field: '#101a26' },
    light: { bg: '#e6eef6', bar: '#f6f9fd', tabActive: '#ffffff', field: '#e9f0f7' },
  },
  orman: {
    name: 'Orman', accent: '#22c55e', accent2: '#14b8a6',
    dark: { bg: '#0f1712', bar: '#17221b', tabActive: '#203026', field: '#121b15' },
    light: { bg: '#e8f0ea', bar: '#f7fbf8', tabActive: '#ffffff', field: '#ebf2ed' },
  },
  gunbatimi: {
    name: 'Gün Batımı', accent: '#f97316', accent2: '#e11d48',
    dark: { bg: '#1a1210', bar: '#251a17', tabActive: '#322320', field: '#1d1412' },
    light: { bg: '#f5ebe6', bar: '#fdf8f6', tabActive: '#ffffff', field: '#f6eee9' },
  },
  gul: {
    name: 'Gül', accent: '#ec4899', accent2: '#f43f5e',
    dark: { bg: '#1a1117', bar: '#251922', tabActive: '#33212e', field: '#1d1319' },
    light: { bg: '#f6e9f0', bar: '#fdf7fa', tabActive: '#ffffff', field: '#f7edf2' },
  },
  grafit: {
    name: 'Grafit', accent: '#a1a1aa', accent2: '#e4e4e7',
    dark: { bg: '#111113', bar: '#1b1b1e', tabActive: '#26262a', field: '#141416' },
    light: { bg: '#ebebee', bar: '#fafafa', tabActive: '#ffffff', field: '#efeff2' },
  },
};

// ---------------------------------------------------------------- "Sistem rengi": follows the OS accent
// Windows / macOS: the accent colour from the system settings. Linux (LIXUX / KDE Plasma):
// the selection colour in ~/.config/kdeglobals. Window tones are mixed from that colour.
const fs = require('fs');
const os = require('os');
const path = require('path');

function hexToRgb(h) {
  const n = parseInt(h.replace('#', '').slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex([r, g, b]) {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

function mix(a, b, t) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex(x.map((v, i) => v + (y[i] - v) * t));
}

// Second accent: the same colour turned ~40° around the colour wheel.
function shiftHue(hex, deg) {
  let [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  const l = (max + min) / 2;
  const d = max - min;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  h = (h * 60 + deg + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * sat;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return rgbToHex([(r + m) * 255, (g + m) * 255, (b + m) * 255]);
}

const KDE_FILE = path.join(os.homedir(), '.config', 'kdeglobals');

function kdeAccent() {
  try {
    const text = fs.readFileSync(KDE_FILE, 'utf8');
    const sec = text.split(/^\[/m).find((x) => x.startsWith('Colors:Selection]'));
    const m = sec && sec.match(/^BackgroundNormal=(\d+),(\d+),(\d+)/m);
    return m ? rgbToHex([+m[1], +m[2], +m[3]]) : null;
  } catch {
    return null;
  }
}

function systemAccent() {
  try {
    if (process.platform === 'linux') return kdeAccent();
    const { systemPreferences } = require('electron');
    const c = systemPreferences.getAccentColor && systemPreferences.getAccentColor();
    return c ? '#' + c.slice(0, 6) : null;
  } catch {
    return null;
  }
}

function systemSkin() {
  const a = systemAccent() || '#8b5cf6';
  return {
    name: 'Sistem rengi',
    accent: a,
    accent2: shiftHue(a, 40),
    dark: { bg: mix('#121216', a, 0.05), bar: mix('#1c1c21', a, 0.07), tabActive: mix('#27272d', a, 0.09), field: mix('#151519', a, 0.05) },
    light: { bg: mix('#ececf0', a, 0.06), bar: mix('#fafafc', a, 0.03), tabActive: '#ffffff', field: mix('#efeff3', a, 0.05) },
  };
}

Object.defineProperty(SKINS, 'sistem', { enumerable: true, get: systemSkin });

// Calls back when the OS accent changes (Windows event, or the KDE file changing).
function watchSystem(cb) {
  try {
    if (process.platform === 'linux') {
      if (fs.existsSync(KDE_FILE)) fs.watchFile(KDE_FILE, { interval: 5000 }, cb);
    } else {
      require('electron').systemPreferences.on('accent-color-changed', cb);
    }
  } catch {
    // nothing to watch
  }
}

function skin(id) {
  if (SKINS[id]) return SKINS[id];
  const custom = (require('./data').getSettings().customSkins || {})[id];
  return custom || SKINS.mor;
}

// Built-in skins plus the ones installed from the theme store.
function all() {
  const out = {};
  for (const k of Object.keys(SKINS)) out[k] = SKINS[k];
  Object.assign(out, require('./data').getSettings().customSkins || {});
  return out;
}

module.exports = { SKINS, skin, all, watchSystem, systemAccent };
