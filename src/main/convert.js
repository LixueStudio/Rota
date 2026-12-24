// Address bar converters: "100 usd to try", "100 dolar kaç tl", "50 km to mil",
// "30 c to f", "rgb(255,0,0) to hex", "#ff8800 to rgb". No network here: currency
// rates are passed in (cached in main.js), everything else is plain arithmetic.

const CUR = {
  usd: 'USD', dolar: 'USD', $: 'USD', eur: 'EUR', euro: 'EUR', avro: 'EUR', '€': 'EUR', gbp: 'GBP', sterlin: 'GBP', '£': 'GBP',
  try: 'TRY', tl: 'TRY', lira: 'TRY', '₺': 'TRY', jpy: 'JPY', yen: 'JPY', chf: 'CHF', frank: 'CHF', rub: 'RUB', ruble: 'RUB',
  cny: 'CNY', yuan: 'CNY', aed: 'AED', sar: 'SAR', riyal: 'SAR', cad: 'CAD', aud: 'AUD', azn: 'AZN', manat: 'AZN',
};

// unit -> [group, factor to the group's base unit]
const UNITS = {
  mm: ['len', 0.001], cm: ['len', 0.01], m: ['len', 1], metre: ['len', 1], km: ['len', 1000],
  in: ['len', 0.0254], inç: ['len', 0.0254], inch: ['len', 0.0254], ft: ['len', 0.3048], feet: ['len', 0.3048], foot: ['len', 0.3048],
  yd: ['len', 0.9144], mi: ['len', 1609.344], mil: ['len', 1609.344], mile: ['len', 1609.344],
  mg: ['mass', 0.000001], g: ['mass', 0.001], gr: ['mass', 0.001], kg: ['mass', 1], ton: ['mass', 1000],
  lb: ['mass', 0.45359237], lbs: ['mass', 0.45359237], pound: ['mass', 0.45359237], oz: ['mass', 0.028349523125], ons: ['mass', 0.028349523125],
  ml: ['vol', 0.001], l: ['vol', 1], lt: ['vol', 1], litre: ['vol', 1], gal: ['vol', 3.785411784], galon: ['vol', 3.785411784],
  kmh: ['speed', 1], 'km/h': ['speed', 1], 'km/s': ['speed', 1], mph: ['speed', 1.609344], 'm/s': ['speed', 3.6],
  b: ['data', 1], kb: ['data', 1024], mb: ['data', 1024 ** 2], gb: ['data', 1024 ** 3], tb: ['data', 1024 ** 4],
};
const TEMP = { c: 'C', '°c': 'C', celsius: 'C', santigrat: 'C', f: 'F', '°f': 'F', fahrenheit: 'F', k: 'K', kelvin: 'K' };

const fmt = (v, max = 4) => Number(v).toLocaleString('tr-TR', { maximumFractionDigits: max });
const num = (s) => parseFloat(String(s).replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));

function color(q) {
  let m = q.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*[\d.]+\s*)?\)(?:\s*(?:to|=|->)?\s*hex)?$/i);
  if (m) {
    const hex = '#' + [m[1], m[2], m[3]].map((x) => Math.min(255, +x).toString(16).padStart(2, '0')).join('');
    return { title: `${q} = ${hex}`, value: hex };
  }
  m = q.match(/^#?([0-9a-f]{6}|[0-9a-f]{3})\s*(?:to|=|->)\s*rgb$/i) || q.match(/^#([0-9a-f]{6}|[0-9a-f]{3})$/i);
  if (m) {
    let h = m[1];
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h, 16);
    const rgb = `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
    return { title: `#${h} = ${rgb}`, value: rgb };
  }
  return null;
}

function convert(text, rates) {
  const q = String(text || '').trim().toLocaleLowerCase('tr');
  if (!q || q.length > 60) return null;
  const c = color(q);
  if (c) return c;
  const m = q.match(/^([\d.,\s]*\d)\s*([^\d\s?]+)(?:\s+(?:(?:to|in|=|->|kaç|ne kadar)\s+)?([^\d\s?]+))?\s*(?:kaç|eder|ediyor|\?|\s)*$/i);
  if (!m) return null;
  const value = num(m[1]);
  if (!Number.isFinite(value)) return null;
  const from = m[2].replace(/[.]$/, '');
  const to = (m[3] || '').replace(/[.?]$/, '');

  // Currency
  if (CUR[from]) {
    const a = CUR[from];
    const b = CUR[to] || (a === 'TRY' ? 'USD' : 'TRY');
    if (!rates || !rates[a] || !rates[b] || a === b) return null;
    const out = (value / rates[a]) * rates[b];
    return { title: `${fmt(value, 2)} ${a} = ${fmt(out, 2)} ${b}`, value: fmt(out, 2), note: 'currency' };
  }
  // Temperature
  if (TEMP[from]) {
    const a = TEMP[from];
    const b = TEMP[to] || (a === 'C' ? 'F' : 'C');
    if (a === b) return null;
    const c0 = a === 'C' ? value : a === 'F' ? (value - 32) * 5 / 9 : value - 273.15;
    const out = b === 'C' ? c0 : b === 'F' ? c0 * 9 / 5 + 32 : c0 + 273.15;
    return { title: `${fmt(value)} °${a} = ${fmt(out, 1)} °${b}`.replace('°K', 'K'), value: fmt(out, 1) };
  }
  // Units
  const u1 = UNITS[from];
  const u2 = UNITS[to];
  if (u1 && u2 && u1[0] === u2[0] && from !== to) {
    const out = (value * u1[1]) / u2[1];
    return { title: `${fmt(value)} ${from} = ${fmt(out)} ${to}`, value: fmt(out) };
  }
  return null;
}

module.exports = { convert };
