// First-run wizard: language, look, import, protection level, default browser.
const steps = [...document.querySelectorAll('.step')];
let at = 0;
let S = {};

const set = (patch) => {
  Object.assign(S, patch);
  return rota.call('settings:set', patch);
};

function show(i) {
  at = Math.max(0, Math.min(steps.length - 1, i));
  steps.forEach((s, n) => s.classList.toggle('on', n === at));
  $('#dots').innerHTML = steps.map((_, n) => `<i class="${n === at ? 'on' : ''}"></i>`).join('');
  $('#back').style.visibility = at ? 'visible' : 'hidden';
  $('#next').textContent = at === steps.length - 1 ? 'Gezinmeye başla' : 'İleri';
  $('#skip').style.visibility = at === steps.length - 1 ? 'hidden' : 'visible';
}

// A new language reaches the whole interface after a restart.
const finish = () => (location.search.includes('restart') ? rota.call('app:relaunch') : (location.href = 'rota://newtab/'));
$('#next').onclick = () => (at === steps.length - 1 ? finish() : show(at + 1));
$('#back').onclick = () => show(at - 1);
$('#skip').onclick = finish;
$('#default').onclick = () => rota.call('default:open');
$('#logo').innerHTML = LOGO_SVG;

function choice(title, sub, on, onclick) {
  return el('button', { class: 'choice' + (on ? ' on' : ''), onclick }, el('b', {}, title), el('small', {}, sub));
}

async function init() {
  const { settings, skins } = await rota.call('settings:get');
  S = settings;

  $('#lang').value = S.language || 'tr';
  $('#lang').onchange = async () => {
    await set({ language: $('#lang').value });
    location.href = 'rota://welcome/?restart=1';
  };

  const modes = () => {
    $('#modes').textContent = '';
    for (const [id, t, sub] of [['system', 'Sistemle aynı', 'Windows ayarını izler'], ['light', 'Açık', 'Gündüz için'], ['dark', 'Koyu', 'Göz yormaz']]) {
      $('#modes').append(choice(t, sub, (S.theme || 'system') === id, async () => {
        await set({ theme: id });
        modes();
      }));
    }
  };
  modes();
  const paint = () => {
    $('#skins').textContent = '';
    for (const [id, sk] of Object.entries(skins)) {
      $('#skins').append(el('button', {
        class: 'sw' + (S.skin === id ? ' on' : ''), title: sk.name,
        style: `background: linear-gradient(135deg, ${sk.accent}, ${sk.accent2})`,
        onclick: async () => {
          await set({ skin: id });
          paint();
        },
      }));
    }
  };
  paint();

  const sources = (await rota.call('import:sources')).filter((s) => s.bookmarks || s.history);
  if (!sources.length) $('#sources').append(el('div', { class: 'item' }, 'Başka tarayıcı bulunamadı — bu adımı geçebilirsin.'));
  for (const s of sources) {
    const b = el('button', { class: 'btn' }, 'Getir');
    b.onclick = async () => {
      b.disabled = true;
      b.textContent = 'Aktarılıyor…';
      try {
        const r = await rota.call('import:all', s.id);
        const parts = [];
        if (r.bookmarks) parts.push(`${r.bookmarks} yer imi`);
        if (r.history) parts.push(`${r.history} geçmiş`);
        if (r.passwords) parts.push(`${r.passwords} şifre`);
        if (r.tabs) parts.push(`${r.tabs} sekme`);
        b.textContent = '✓ ' + (parts.join(', ') || 'Aktarılacak bir şey yok');
        if (r.locked) b.title = `${r.locked} kilitli şifre: Ayarlar → Profiller → CSV`;
      } catch {
        b.textContent = 'Tarayıcıyı kapatıp tekrar dene';
        b.disabled = false;
      }
    };
    const what = [s.bookmarks && 'yer imleri', s.history && 'geçmiş', s.tabs && 'açık sekmeler', s.passwords && 'şifreler'].filter(Boolean).join(' + ');
    $('#sources').append(el('div', { class: 'item' }, el('div', { class: 'grow' }, el('b', {}, s.name), el('small', {}, what)), b));
  }

  const LEVELS = [
    ['std', 'Dengeli', 'Reklam, izleyici ve kripto madenci engellenir. Önerilen.', { fingerprintProtect: true, hideCookieBanners: true, httpsStrict: false }],
    ['strict', 'Sıkı', 'Ek olarak şifresiz (HTTP) siteler uyarı ile açılır.', { fingerprintProtect: true, hideCookieBanners: true, httpsStrict: true }],
    ['light', 'Hafif', 'Yalnız reklam ve izleyiciler. Sorunlu sitelerde en uyumlu seçenek.', { fingerprintProtect: false, hideCookieBanners: false, httpsStrict: false }],
  ];
  const current = () => (S.httpsStrict ? 'strict' : S.fingerprintProtect === false ? 'light' : 'std');
  const levels = () => {
    $('#levels').textContent = '';
    for (const [id, t, sub, patch] of LEVELS) {
      $('#levels').append(choice(t, sub, current() === id, async () => {
        await set({ shields: true, ...patch });
        levels();
      }));
    }
  };
  levels();
  show(0);
}

init();
