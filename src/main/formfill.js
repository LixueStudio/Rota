// Form autofill profile: name, e-mail, phone, address, tax / ID number.
// Stored encrypted with Windows (safeStorage, like saved passwords); filled only when
// the user right-clicks a form field and picks "Fill the form with my profile".
const { safeStorage } = require('electron');
const data = require('./data');

const FIELDS = ['name', 'given', 'family', 'email', 'tel', 'company', 'address', 'district', 'city', 'zip', 'country', 'taxno'];

function load() {
  const enc = data.getSettings().formProfile;
  if (!enc || !safeStorage.isEncryptionAvailable()) return {};
  try {
    return JSON.parse(safeStorage.decryptString(Buffer.from(enc, 'base64')));
  } catch {
    return {};
  }
}

function save(profile) {
  if (!safeStorage.isEncryptionAvailable()) return false;
  const clean = {};
  for (const k of FIELDS) if (profile && typeof profile[k] === 'string' && profile[k].trim()) clean[k] = profile[k].trim().slice(0, 300);
  // A full name without separate first/last names fills those too.
  if (clean.name && !clean.given) {
    const parts = clean.name.split(/\s+/);
    clean.given = parts.slice(0, -1).join(' ') || parts[0];
    if (parts.length > 1) clean.family = parts[parts.length - 1];
  }
  data.setSettings({ formProfile: Object.keys(clean).length ? safeStorage.encryptString(JSON.stringify(clean)).toString('base64') : null });
  return true;
}

// Runs in the page: guesses each field from autocomplete, name, id, placeholder and label.
function fillScript(p) {
  const RULES = [
    ['email', /e-?mail|e-?posta/i, /^email$/],
    ['tel', /phone|tel|gsm|cep|mobile/i, /^tel/],
    ['given', /first.?name|given|^ad[ıi]?$|^isim$|^name_first/i, /^given-name$/],
    ['family', /last.?name|surname|family|soyad/i, /^family-name$/],
    ['name', /full.?name|ad.?soyad|isim.?soyisim|your.?name|customer.?name|cust.?name|contact.?name|(^|[^a-z])name([^a-z]|$)/i, /^name$/],
    ['company', /company|firma|şirket|sirket|organization/i, /^organization$/],
    ['zip', /zip|postal|posta.?kod/i, /^postal-code$/],
    ['district', /district|ilçe|ilce|semt/i, /^address-level2$/],
    ['city', /city|şehir|sehir|^il$|province|town/i, /^address-level1$/],
    ['country', /country|ülke|ulke/i, /^country/],
    ['address', /address|adres|street|sokak|cadde/i, /^(street-address|address-line1)$/],
    ['taxno', /tax|vergi|vkn|tckn|tc.?kimlik|identity/i, null],
  ];
  const setValue = (el, v) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    if (el.tagName === 'SELECT') {
      const opt = [...el.options].find((o) => o.text.toLocaleLowerCase('tr').includes(v.toLocaleLowerCase('tr')) || o.value === v);
      if (!opt) return false;
      v = opt.value;
    }
    setter.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  };
  let n = 0;
  for (const el of document.querySelectorAll('input, textarea, select')) {
    if (el.disabled || el.readOnly || el.offsetParent === null) continue;
    if (el.tagName === 'INPUT' && !/^(text|email|tel|search|number|)$/.test(el.type)) continue;
    if (el.value && el.tagName !== 'SELECT') continue;
    const label = (el.labels && el.labels[0] && el.labels[0].innerText) || '';
    const hay = [el.name, el.id, el.placeholder, el.getAttribute('aria-label'), label].filter(Boolean).join(' ');
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    if (el.type === 'email' && p.email) { n += setValue(el, p.email) ? 1 : 0; continue; }
    if (el.type === 'tel' && p.tel) { n += setValue(el, p.tel) ? 1 : 0; continue; }
    const rule = RULES.find(([, re, acRe]) => (acRe && acRe.test(ac)) || re.test(hay));
    if (rule && p[rule[0]]) n += setValue(el, p[rule[0]]) ? 1 : 0;
  }
  return n;
}

async function fill(wc) {
  const p = load();
  if (!Object.keys(p).length) return -1;
  return wc.executeJavaScript(`(${fillScript.toString()})(${JSON.stringify(p)})`, true).catch(() => 0);
}

module.exports = { FIELDS, load, save, fill };
