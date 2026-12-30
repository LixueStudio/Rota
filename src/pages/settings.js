// Settings page.
let S = null;
let engines = {};
let defaultPanels = [];
let skins = {};

const WALLPAPERS = [
  ['aurora', 'Kuzey Işıkları', 'linear-gradient(135deg, #7c3aed, #db2777 60%, #f59e0b)'],
  ['okyanus', 'Okyanus', 'linear-gradient(135deg, #0ea5e9, #6366f1)'],
  ['orman', 'Orman', 'linear-gradient(135deg, #16a34a, #0d9488)'],
  ['gunbatimi', 'Gün Batımı', 'linear-gradient(135deg, #f97316, #e11d48)'],
  ['gece', 'Yıldızlı Gece', 'radial-gradient(circle at 50% 0%, #312e81, #020617 75%)'],
  ['sade', 'Sade', '#111018'],
  ['canli', 'Canlı (hareketli)', 'linear-gradient(135deg, #7c3aed, #0ea5e9 50%, #db2777)'],
  ['gokyuzu', 'Canlı gökyüzü (saate göre)', 'linear-gradient(180deg, #1e3a8a, #3b82f6 45%, #f59e0b 80%, #7c2d12)'],
];

// Groups on the left; only one is shown at a time. Each group lists its cards.
const GROUPS = [
  ['genel', 'Genel', 'home', 'Açılış, arama, dil ve indirmeler'],
  ['gorunum', 'Görünüm', 'moon', 'Tema, renkler ve kenar çubuğu'],
  ['gezinme', 'Sekmeler ve sayfalar', 'folder', 'Sekmeler, videolar ve sayfalardaki kolaylıklar'],
  ['gizlilik', 'Gizlilik ve güvenlik', 'shield', 'Reklam engelleme, şifreler ve tarama verileri'],
  ['yapayzeka', 'Yapay zekâ', 'sparkle', 'Gemini ya da internetsiz yerel model'],
  ['hiz', 'Performans', 'reload', 'Bellek, pil ve ekran kartı'],
  ['cihaz', 'Profiller ve cihazlar', 'duo', 'Profiller, telefon, çocuk modu ve yedekler'],
  ['gelismis', 'Gelişmiş', 'settings', 'Kısayollar, betikler ve meraklısına ayarlar'],
  ['hakkinda', 'Rota hakkında', 'globe', 'Sürüm ve güncelleme'],
];

async function save(patch) {
  const ok = await rota.call('settings:set', patch);
  if (ok === false) return flash('Çocuk modu açık: ayarları değiştirmek için önce PIN gir');
  Object.assign(S, patch);
  flash('Kaydedildi');
}

function toggleRow(label, hint, key, onChange) {
  const input = el('input', { type: 'checkbox' });
  input.checked = !!S[key];
  input.onchange = () => {
    save({ [key]: input.checked });
    if (onChange) onChange(input.checked);
  };
  return el('label', { class: 'row' },
    el('div', { class: 'grow' }, el('div', { class: 'label' }, label), hint ? el('div', { class: 'hint' }, hint) : null),
    el('span', { class: 'switch' }, input, el('span')));
}

function selectRow(label, hint, key, options) {
  const sel = el('select');
  for (const [v, t] of options) {
    const o = el('option', { value: v }, t);
    if (S[key] === v) o.selected = true;
    sel.append(o);
  }
  sel.onchange = () => save({ [key]: sel.value });
  return el('div', { class: 'row' },
    el('div', { class: 'grow' }, el('div', { class: 'label' }, label), hint ? el('div', { class: 'hint' }, hint) : null), sel);
}

// A card that shows only its title until you open it.
function folded(id, title, ...rows) {
  return el('section', { id }, el('details', { class: 'card fold' }, el('summary', {}, title), ...rows));
}

// Turns a normal card into a folded one.
function fold(section) {
  const box = section.querySelector('.card');
  const title = box.querySelector('h2');
  if (!title) return section;
  const d = el('details', { class: 'card fold' }, el('summary', {}, title.textContent));
  title.remove();
  d.append(...box.childNodes);
  box.replaceWith(d);
  return section;
}

function card(id, title, ...rows) {
  return el('section', { id }, el('div', { class: 'card' }, el('h2', {}, title), ...rows));
}

function general() {
  const home = el('input', { type: 'text', value: S.homepage === 'rota://newtab/' ? '' : S.homepage, placeholder: 'Boş bırakırsan yeni sekme sayfası' });
  home.style.width = '280px';
  home.onchange = () => {
    let v = home.value.trim();
    if (v && !/^(https?|rota):/i.test(v)) v = 'https://' + v;
    save({ homepage: v || 'rota://newtab/' });
  };
  return card('general', 'Temel ayarlar',
    defaultRow(),
    selectRow('Açılışta', 'Rota açıldığında ne gösterilsin?', 'startup', [['restore', 'Kaldığım yerden devam et'], ['newtab', 'Yeni sekme sayfası'], ['home', 'Ana sayfa']]),
    toggleRow('Açılış ekranı', 'Rota açılırken kısa bir LIXUE Studio ekranı göster; tıklayınca ya da yazınca hemen geçer', 'splash'),
    el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Ana sayfa'), el('div', { class: 'hint' }, 'Ev simgesine basınca açılacak adres')), home),
    selectRow('Arama motoru', 'Adres çubuğunda yazdıkların bununla aranır', 'searchEngine', Object.entries(engines).map(([k, e]) => [k, e.name])),
    toggleRow('Arama önerileri', 'Yazarken arama motorundan öneriler getir', 'searchSuggestions'),
    languageRow(),
    toggleRow('Kapatınca arka planda çalış', 'Pencereyi kapatınca Rota saatin yanındaki simgeler alanında bekler, tıklayınca anında açılır', 'trayMode'),
  );
}

function languageRow() {
  const sel = el('select', {}, ...[['tr', 'Türkçe'], ['en', 'English'], ['de', 'Deutsch'], ['es', 'Español']].map(([v, t]) => el('option', { value: v }, t)));
  sel.value = S.language || 'tr';
  const restart = el('button', { class: 'btn', hidden: true }, 'Yeniden başlat');
  restart.onclick = () => rota.call('app:relaunch');
  sel.onchange = async () => {
    await save({ language: sel.value });
    restart.hidden = false;
    flash('Dil değişikliğinin tamamı Rota yeniden başlayınca uygulanır');
  };
  return el('div', { class: 'row' },
    el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Dil'), el('div', { class: 'hint' }, 'Menüler ve sayfalar bu dilde gösterilir')),
    el('div', { style: 'display:flex;gap:6px' }, restart, sel));
}

function defaultRow() {
  const hint = el('div', { class: 'hint' }, 'Bağlantılar ve .html dosyaları Rota ile açılsın');
  const btn = el('button', { class: 'btn primary' }, 'Varsayılan yap');
  btn.onclick = () => rota.call('default:open');
  rota.call('default:status').then((s) => {
    if (s.isDefault) {
      hint.textContent = 'Rota şu anda varsayılan tarayıcın.';
      btn.textContent = 'Windows ayarlarını aç';
      btn.className = 'btn';
    } else if (!s.packaged) {
      hint.textContent = 'Bunun için Rota\'yı kurulum dosyasıyla kurman gerekiyor.';
    }
  });
  return el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Varsayılan tarayıcı'), hint), btn);
}

function appearance() {
  return card('appearance', 'Görünüm',
    selectRow('Tema', 'Açık, koyu, Windows ayarına uy ya da güneşe göre değiş', 'theme', [['system', 'Windows ile aynı'], ['dark', 'Koyu'], ['light', 'Açık'], ['sun', 'Güneşe göre (gündüz açık, gece koyu)']]),
    toggleRow('Gece modu', 'Açık renkli siteleri otomatik olarak karart (Samsung Internet gibi)', 'nightMode'),
    toggleRow('Yer imleri çubuğu', 'Adres çubuğunun altında yer imlerini göster (Ctrl+Shift+B)', 'bookmarksBar'),
    toggleRow('Kenar paneli', 'Soldaki WhatsApp, Telegram, Instagram… panelleri', 'sidebar'),
    toggleRow('Dikey sekmeler', 'Sekmeleri üstte değil, solda alt alta göster (Edge / Vivaldi gibi)', 'verticalTabs'),
    more('İnce ayarlar',
    toggleRow('Ev düğmesini göster', 'Adres çubuğunun solundaki ev simgesi', 'showHome'),
    toggleRow('Kompakt görünüm', 'Araç çubuğunu ve yer imleri çubuğunu inceltir, sayfaya daha çok yer kalır', 'compact'),
    selectRow('Adres çubuğunun yeri', 'Telefon tarayıcıları gibi aşağıda da durabilir', 'addressBar', [['top', 'Üstte'], ['bottom', 'Altta']]),
    selectRow('Animasyonlar', 'Eski bilgisayarlarda “Hızlı” ya da “Kapalı” daha akıcı hissettirir', 'animations', [['normal', 'Normal'], ['fast', 'Hızlı'], ['off', 'Kapalı']]),
    toggleRow('Geri / ileri geçişi', 'Geri ya da ileri gidince sayfa geldiği yönden kayarak açılır', 'pageTransitions'),
    toggleRow('Yükleme çubuğu', 'Sayfa yüklenirken adres çubuğunun altında ince bir çizgi ilerler', 'loadBar'),
    toggleRow('İnce kaydırma çubukları', 'Sitelerde temaya uyan ince, yuvarlak kaydırma çubukları', 'thinScrollbars'),
    toggleRow('Siteye göre araç çubuğu rengi', 'Ziyaret ettiğin sitenin kendi rengi araç çubuğuna hafifçe yansır (Vivaldi gibi)', 'adaptiveColor'),
    ),
  );
}

// Rarely needed rows, folded away until you open them.
function more(title, ...items) {
  return el('details', { class: 'more' }, el('summary', {}, title), ...items);
}

function newtabCard(walls) {
  return card('newtab', 'Yeni sekme sayfası',
    el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Yeni sekme arka planı'), el('div', { class: 'hint' }, 'Hazır arka planlardan birini seç ya da kendi resmini koy'))),
    walls,
    toggleRow('Saati göster', 'Yeni sekmede büyük saat', 'newtabClock'),
    toggleRow('Selamlamayı göster', '"Günaydın", "İyi akşamlar" ve tarih', 'newtabGreeting'),
    toggleRow('Hızlı erişimi göster', 'Yeni sekmedeki site kısayolları', 'newtabDial'),
    toggleRow('Sık ziyaret ettiklerini göster', 'Yeni sekmede geçmişine göre en çok girdiğin siteler', 'newtabTop'),
    weatherRow(),
  );
}

function videoCard() {
  return card('video', 'Videolar',
    toggleRow('Videoyu ayır düğmesi', 'Videoların üstünde, videoyu küçük pencerede açan düğme göster (Opera gibi)', 'videoPopout'),
    toggleRow('Otomatik küçük ekran', 'Video çalan sekmeden çıkınca video küçük pencerede oynamaya devam etsin, geri dönünce yerine otursun', 'autoPip'),
    toggleRow('Videoda kaldığın yer', '3 dakikadan uzun videoları yarıda bırakırsan, aynı videoya dönünce “Kaldığın yerden devam et” düğmesi çıkar (gizli pencerede kapalı)', 'videoResume'),
  );
}

function helpersCard() {
  return card('helpers', 'Kolaylıklar',
    toggleRow('Yakınlaştırmayı hatırla', 'Bir siteyi büyütüp küçülttüğünde (Ctrl + / Ctrl -) Rota o siteyi bir dahaki sefere aynı boyutta açar', 'rememberZoom'),
    toggleRow('Yazı kurtarma', 'Sitelerdeki kutulara yazdığın uzun metinleri bir hafta sakla; sayfa kapanırsa ya da çökerse geri yükleyebilirsin (gizli pencerede kapalı)', 'textRescue'),
    toggleRow('Pano geçmişi', 'Kopyaladığın son 50 yazı ve 10 resim Araçlar panelinde durur (yalnızca bellekte; şifreler hariç)', 'clipboardHistory'),
    more('Diğerleri',
    toggleRow('Göz at (Shift+tık)', 'Bir bağlantıya Shift ile tıklayınca yeni sekme yerine sayfanın ortasında önizleme açılır', 'peekLinks'),
    toggleRow('Kopyalanan bağlantıyı öner', 'Adres çubuğuna tıklayınca panoda bir bağlantı varsa “Kopyaladığın bağlantıya git” önerisi çıkar', 'clipLink'),
    toggleRow('Sayfa izleme', 'İzlemeye aldığın sayfaları arka planda kontrol et, değişince haber ver (sağ tık → “Bu sayfayı izle”)', 'pageWatch'),
    toggleRow('Ürün fiyatlarını kaydet', 'Alışveriş sitelerinde gördüğün ürünlerin fiyatı bu bilgisayarda saklanır; site menüsünde fiyat geçmişi çıkar', 'priceTracker'),
    toggleRow('Site kullanım süreleri', 'Hangi sitede ne kadar vakit geçirdiğini say (yalnızca bu bilgisayarda, 4 hafta; gizli pencereler sayılmaz)', 'siteTime'),
    ),
  );
}

function aiCard() {
  const sel = el('select', {}, el('option', { value: 'gemini' }, 'Google Gemini'), el('option', { value: 'local' }, 'Yerel (internetsiz)'));
  sel.value = S.aiProvider === 'local' ? 'local' : 'gemini';
  sel.onchange = () => save({ aiProvider: sel.value });
  return card('ai', 'Yapay zekâ',
    el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Hangi yapay zekâ kullanılsın?'),
      el('div', { class: 'hint' }, 'Gemini kurulum istemez; özetlettiğin metin Google’a gider. Yerel model bir kez 2,1 GB indirir, yazdıkların bilgisayardan çıkmaz.')), sel),
    el('a', { class: 'row', href: 'rota://ai/', style: 'color:inherit;text-decoration:none' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Yerel yapay zekâ'), el('div', { class: 'hint' }, 'Kur, model seç ya da sil. Araştırma masası da bunu kullanır.')), el('span', { html: icon('forward', 16) })),
  );
}

function assistantsCard() {
  return card('assistants', 'Bağlı asistanlar',
    toggleRow('Elnira köprüsü', 'Elnira masaüstü asistanı Rota’da sekme açabilir, açık sekmeleri listeleyip özetletebilir. Yalnızca bu bilgisayardaki programlar, gizli anahtarla bağlanabilir.', 'elniraBridge'),
    toggleRow('Atlas & Luna köprüsü', 'Bu bilgisayarda Atlas & Luna asistanı çalışıyorsa Rota onu kendiliğinden bulur; komutları F2 paletine ve sağ tık menüsüne eklenir, yorumları yan panelde görünür', 'atlasLuna'),
    more('Atlas & Luna izinleri',
    toggleRow('Atlas & Luna sekmeleri yönetebilsin', 'Sekme açma, kapatma ve sekme grubuna geçme. Gizli pencerelere hiçbir zaman dokunulmaz', 'atlasLunaControl'),
    toggleRow('Atlas & Luna sayfaları okuyabilsin', 'İstediğinde açık sayfanın metnini gönderir (ör. özet için)', 'atlasLunaRead'),
      bridgeTrustRow(),
    ),
  );
}

function performance() {
  const saver = el('select', {},
    el('option', { value: 'off' }, 'Kapalı'),
    el('option', { value: 'balanced' }, 'Dengeli'),
    el('option', { value: 'max' }, 'Güçlü'));
  saver.value = S.sleepingTabs === false ? 'off' : S.memorySaver || 'balanced';
  saver.onchange = () => save({ memorySaver: saver.value, sleepingTabs: saver.value !== 'off' });
  const mins = el('input', { type: 'number', min: '5', max: '1440', value: String(S.sleepAfterMin) });
  mins.style.width = '90px';
  mins.onchange = () => save({ sleepAfterMin: Math.max(5, Number(mins.value) || 30) });
  const restart = el('button', { class: 'btn' }, 'Yeniden başlat');
  restart.onclick = () => rota.call('app:relaunch');
  return card('performance', 'Performans',
    el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Bellek tasarrufu'),
      el('div', { class: 'hint' }, 'Bakmadığın sekmeler uyutulur, bellek boşalır; tıklayınca yeniden yüklenir. Güçlü: 5 dakikada uyutur ve 10 dakikadır kapalı kenar panellerini de kapatır.')), saver),
    toggleRow('Pil tasarrufu', 'Dizüstü bilgisayar pille çalışırken arka plandaki sekmeler 5 dakikada uyur, yeni sekmedeki hareketli arka plan durur', 'batterySaver'),
    toggleRow('Oyun modu', 'Bir oyun ya da tam ekran program Rota’yı tamamen kapatınca arka plan sekmeleri uyutulur ve animasyonlar durur', 'gameMode'),
    toggleRow('Ağır sekme uyarısı', 'Arka plandaki bir sekme tek başına 700 MB’tan fazla bellek kullanırsa haber ver ve uyutmayı öner', 'heavyTabWarn'),
    el('a', { class: 'row', href: 'rota://tasks/', style: 'color:inherit;text-decoration:none' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Görev yöneticisi'), el('div', { class: 'hint' }, 'Hangi sekme ne kadar bellek kullanıyor? (Shift+Esc)')), el('span', { html: icon('forward', 16) })),
    more('Gelişmiş',
      el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Dengeli modda kaç dakika sonra uyusun?')), mins),
    selectRow('Önbellek sınırı', 'Önbellek bu boyutu geçince arka planda temizlenir', 'cacheLimitMB', [['0', 'Sınır yok'], ['500', '500 MB'], ['1000', '1 GB'], ['2000', '2 GB']]),
    toggleRow('Donanım hızlandırma', 'Ekran kartını kullanır. Görüntü bozuluyor ya da titriyorsa kapat (yeniden başlatma gerekir)', 'hardwareAcceleration'),
      el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'hint' }, 'Donanım hızlandırma değişikliği Rota yeniden başlayınca uygulanır.')), restart),
    ),
  );
}

function developerCard() {
  return card('developer', 'Kod yazanlar için',
    toggleRow('Kod bloklarında “NOVA’da aç” düğmesi', 'GitHub ve Stack Overflow’daki kodun köşesinde, kodu editöre gönderen düğme', 'codeButton'),
    editorRow(),
  );
}

async function formsCard() {
  const p = await rota.call('form:get');
  const FIELDS = [['name', 'Ad soyad'], ['email', 'E-posta'], ['tel', 'Telefon'], ['company', 'Şirket'], ['address', 'Adres'], ['district', 'İlçe'], ['city', 'İl / şehir'], ['zip', 'Posta kodu'], ['country', 'Ülke'], ['taxno', 'Vergi / TC kimlik no']];
  const inputs = {};
  const grid = el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;padding:6px 0' });
  for (const [k, label] of FIELDS) {
    inputs[k] = el('input', { type: 'text', placeholder: label, value: p[k] || '', autocomplete: 'off' });
    grid.append(inputs[k]);
  }
  const btn = el('button', { class: 'btn primary' }, 'Kaydet');
  btn.onclick = async () => {
    const out = {};
    for (const k of Object.keys(inputs)) out[k] = inputs[k].value;
    flash((await rota.call('form:save', out)) ? 'Kaydedildi' : 'Bu bilgisayarda şifreleme kullanılamıyor');
  };
  return card('forms', 'Form doldurma',
    el('div', { class: 'row' }, el('div', { class: 'hint' }, 'Bir sitedeki form kutusuna sağ tıkla → "Formu profilimle doldur". Bilgiler bu bilgisayarda Windows şifrelemesiyle saklanır ve sen istemeden hiçbir siteye verilmez.')),
    grid, el('div', { class: 'addpanel' }, btn));
}

function bangsCard() {
  const box = el('div');
  const render = () => {
    box.textContent = '';
    for (const [key, [name, url]] of Object.entries(S.customBangs || {})) {
      box.append(el('div', { class: 'row' },
        el('div', { class: 'grow' }, el('div', { class: 'label' }, `!${key} — ${name}`), el('div', { class: 'hint' }, url)),
        el('button', { class: 'icon-btn', title: 'Kaldır', html: icon('trash', 16), onclick: async () => { const b = { ...S.customBangs }; delete b[key]; await save({ customBangs: b }); render(); } })));
    }
  };
  const key = el('input', { type: 'text', placeholder: 'Kısayol (örn. tdk)', style: 'width:130px' });
  const name = el('input', { type: 'text', placeholder: 'Ad (örn. TDK Sözlük)' });
  const url = el('input', { type: 'text', placeholder: 'Arama adresi, aranan yer için %s (örn. https://sozluk.gov.tr/?ara=%s)' });
  const add = el('button', { class: 'btn' }, 'Ekle');
  add.onclick = async () => {
    const k = key.value.trim().replace(/^!/, '').toLowerCase();
    if (!/^[a-z0-9]{1,6}$/.test(k)) return flash('Kısayol 1–6 harf ya da rakam olmalı');
    if (!/^https?:\/\/.+%s/.test(url.value.trim())) return flash('Adres https:// ile başlamalı ve %s içermeli');
    await save({ customBangs: { ...(S.customBangs || {}), [k]: [name.value.trim() || k, url.value.trim()] } });
    key.value = name.value = url.value = '';
    render();
  };
  render();
  return card('bangs', 'Arama kısayolları',
    el('div', { class: 'row' }, el('div', { class: 'hint' }, 'Adres çubuğuna "!kısayol aranacak şey" yaz, doğrudan o sitede arasın. Hazır olanlar: !y YouTube, !w Vikipedi, !gh GitHub… Kendi sitelerini de ekleyebilirsin.')),
    box, el('div', { class: 'addpanel' }, key, name), el('div', { class: 'addpanel' }, url, add));
}

function cssCard() {
  const cfg = S.userCss || { ui: '', sites: {} };
  const ui = el('textarea', { rows: '5', spellcheck: 'false', placeholder: '/* örn. sekmeleri daha yuvarlak yap */\n.tab { border-radius: 14px 14px 0 0; }', style: 'width:100%;font:12.5px ui-monospace,Consolas,monospace' });
  ui.value = cfg.ui || '';
  const sites = el('div');
  const store = () => save({ userCss: { ui: ui.value, sites: cfg.sites } });
  ui.onchange = store;
  const renderSites = () => {
    sites.textContent = '';
    for (const [host, css] of Object.entries(cfg.sites || {})) {
      const t = el('textarea', { rows: '4', spellcheck: 'false', style: 'width:100%;font:12.5px ui-monospace,Consolas,monospace' });
      t.value = css;
      t.onchange = () => {
        cfg.sites[host] = t.value;
        store();
      };
      const rm = el('button', { class: 'icon-btn', title: 'Kaldır', html: icon('trash', 16), onclick: () => { delete cfg.sites[host]; store(); renderSites(); } });
      sites.append(el('div', { class: 'row', style: 'display:block' }, el('div', { style: 'display:flex;align-items:center;gap:8px;margin-bottom:6px' }, el('b', { class: 'grow' }, host), rm), t));
    }
  };
  const host = el('input', { type: 'text', placeholder: 'Site (örn. youtube.com)' });
  const add = el('button', { class: 'btn' }, 'Site ekle');
  add.onclick = () => {
    const h = host.value.trim().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
    if (!h) return;
    cfg.sites = { ...(cfg.sites || {}), [h]: cfg.sites && cfg.sites[h] ? cfg.sites[h] : '' };
    host.value = '';
    store();
    renderSites();
  };
  // Opened from a site's lock menu: rota://settings/#css=site.com
  const m = location.hash.match(/^#css=(.+)$/);
  if (m) {
    const h = decodeURIComponent(m[1]);
    if (!cfg.sites[h]) cfg.sites[h] = '';
  }
  renderSites();
  return folded('css', 'Özel CSS',
    el('div', { class: 'row' }, el('div', { class: 'hint' }, 'Rota’nın görünümünü ya da istediğin siteleri kendi CSS kodunla değiştir. Değişiklik kaydedilince hemen uygulanır (siteler yenilenince).')),
    el('div', { class: 'row', style: 'display:block' }, el('div', { class: 'label', style: 'margin-bottom:6px' }, 'Rota arayüzü'), ui),
    sites,
    el('div', { class: 'addpanel' }, host, add));
}

function themes() {
  const swatches = el('div', { class: 'swatches' });
  const renderSkins = () => {
    swatches.textContent = '';
    for (const [id, sk] of Object.entries(skins)) {
      const b = el('button', { class: 'swatch' + (S.skin === id ? ' on' : ''), title: sk.name },
        el('span', { class: 'dot', style: `background: linear-gradient(135deg, ${sk.accent}, ${sk.accent2}); box-shadow: 0 0 0 4px ${sk.dark.bar}` }),
        el('span', {}, sk.name));
      b.onclick = async () => {
        await save({ skin: id });
        renderSkins();
      };
      swatches.append(b);
    }
  };
  renderSkins();

  const walls = el('div', { class: 'walls' });
  const renderWalls = () => {
    walls.textContent = '';
    for (const [id, name, bg] of WALLPAPERS) {
      const b = el('button', { class: 'wall' + (S.newtabWallpaper === id ? ' on' : ''), style: `background: ${bg}` }, el('span', {}, name));
      b.onclick = async () => {
        await save({ newtabWallpaper: id });
        renderWalls();
      };
      walls.append(b);
    }
    const own = el('button', { class: 'wall own' + (['resim', 'video'].includes(S.newtabWallpaper) ? ' on' : '') }, el('span', {}, S.newtabWallpaper === 'video' ? 'Kendi videon ✓' : 'Kendi resmin / videon…'));
    if (S.newtabWallpaper === 'resim') own.style.background = `center / cover url("rota://wallpaper/?v=${S.wallpaperVersion || 0}")`;
    own.onclick = async () => {
      if (await rota.call('wallpaper:pick')) {
        const res = await rota.call('settings:get');
        S = res.settings;
        flash('Resim yeni sekme arka planı yapıldı');
        renderWalls();
      }
    };
    walls.append(own);
  };
  renderWalls();

  return [card('themes', 'Renk teması',
    el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Renk teması'), el('div', { class: 'hint' }, 'Rota’nın vurgu rengi ve pencere tonu'))),
    swatches,
  ), newtabCard(walls)];
}

function weatherRow() {
  const input = el('input', { type: 'text', value: S.weatherCity || '', placeholder: 'örn. Burdur, İstanbul' });
  input.style.width = '220px';
  input.onchange = () => save({ weatherCity: input.value.trim() });
  return el('div', { class: 'row' },
    el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Yeni sekmede hava durumu'), el('div', { class: 'hint' }, 'Şehrini yaz; boş bırakırsan gösterilmez (Open-Meteo)')),
    input);
}

function dohRow() {
  const sel = el('select', {}, el('option', { value: 'off' }, 'Kapalı (Windows ayarı)'));
  const custom = el('input', { type: 'text', value: S.dohCustom || '', placeholder: 'https://…/dns-query' });
  custom.style.width = '220px';
  const sync = () => { custom.hidden = sel.value !== 'custom'; };
  rota.call('privacy:doh').then((list) => {
    for (const [k, name] of Object.entries(list)) sel.append(el('option', { value: k }, name));
    sel.append(el('option', { value: 'custom' }, 'Özel sunucu…'));
    sel.value = S.dohProvider || 'off';
    sync();
  });
  sel.onchange = () => { sync(); save({ dohProvider: sel.value }); };
  custom.onchange = () => save({ dohCustom: custom.value.trim() });
  return el('div', { class: 'row' },
    el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Güvenli DNS (DNS-over-HTTPS)'),
      el('div', { class: 'hint' }, 'Hangi siteye girdiğin internet sağlayıcın tarafından görülemesin. Çocuk modu açıkken Aile filtresi kullanılır.')),
    custom, sel);
}

function cookieSitesRow() {
  const box = el('div', { class: 'chips' });
  const render = () => {
    box.textContent = '';
    const list = S.clearCookieSites || [];
    if (!list.length) box.append(el('span', { class: 'hint' }, 'Liste boş. Bir sitede kilit simgesine tıkla → "Sekmesi kapanınca bu sitenin çerezlerini sil".'));
    for (const site of list) {
      box.append(el('span', { class: 'chip' }, site, el('button', {
        title: 'Listeden çıkar',
        html: icon('close', 13),
        onclick: () => { save({ clearCookieSites: S.clearCookieSites.filter((x) => x !== site) }); render(); },
      })));
    }
  };
  render();
  return el('div', {}, el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Kapanınca çerezleri silinen siteler'), el('div', { class: 'hint' }, 'Örneğin banka siteleri: sekmesi kapanınca oturum ve çerezler silinir'))), box);
}

function warpRow() {
  const status = el('div', { class: 'hint' }, 'Durum denetleniyor…');
  const sel = el('select', {},
    el('option', { value: 'pc' }, 'Tüm bilgisayarı korusun'),
    el('option', { value: 'rota' }, 'Sadece Rota’yı korusun'));
  sel.value = S.warpScope === 'rota' ? 'rota' : 'pc';
  sel.onchange = () => save({ warpScope: sel.value });
  rota.call('warp:status').then((w) => {
    if (w.status === 'missing') status.textContent = 'Cloudflare WARP kurulu değil. Ücretsizdir: one.one.one.one adresinden indirebilirsin.';
    else status.textContent = `Cloudflare WARP ${w.status === 'connected' ? 'şu an açık' : 'şu an kapalı'}. Araç çubuğundaki VPN düğmesiyle aç / kapat.`;
  });
  return el('div', { class: 'row' },
    el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Ücretsiz VPN (Cloudflare WARP)'), status), sel);
}

function privacy() {
  const sites = el('div', { class: 'chips' });
  const renderSites = () => {
    sites.textContent = '';
    if (!S.shieldsOffSites.length) sites.append(el('span', { class: 'hint' }, 'Korumanın kapalı olduğu site yok.'));
    for (const host of S.shieldsOffSites) {
      sites.append(el('span', { class: 'chip' }, host, el('button', {
        title: 'Korumayı yeniden aç',
        html: icon('close', 13),
        onclick: () => {
          save({ shieldsOffSites: S.shieldsOffSites.filter((h) => h !== host) });
          renderSites();
        },
      })));
    }
  };
  renderSites();

  const range = el('select', {},
    el('option', { value: '3600000' }, 'Son 1 saat'),
    el('option', { value: '86400000' }, 'Son 24 saat'),
    el('option', { value: '604800000' }, 'Son 7 gün'),
    el('option', { value: '0', selected: true }, 'Tüm zamanlar'));
  const checks = {};
  const box = el('div', { class: 'checks' });
  for (const [k, label, def] of [['history', 'Tarama geçmişi', true], ['cache', 'Önbellekteki dosyalar', true], ['cookies', 'Çerezler ve site verileri (oturumlar kapanır)', false], ['downloads', 'İndirme listesi', false], ['permissions', 'Site izinleri', false], ['passwords', 'Kayıtlı şifreler', false]]) {
    const c = el('input', { type: 'checkbox' });
    c.checked = def;
    checks[k] = c;
    box.append(el('label', {}, c, label));
  }
  const clear = el('button', { class: 'btn danger', html: icon('trash', 16) + 'Verileri temizle' });
  clear.onclick = async () => {
    const what = { since: Number(range.value) };
    for (const [k, c] of Object.entries(checks)) what[k] = c.checked;
    if (what.cookies && !confirm('Çerezler silinince sitelerdeki oturumların (WhatsApp, Instagram…) kapanır. Devam edilsin mi?')) return;
    await rota.call('data:clear', what);
    flash('Seçilen veriler temizlendi');
  };

  return [
    card('privacy', 'Koruma',
    toggleRow('Reklam ve izleyici engelleyici', 'Reklamları, izleyicileri ve kötü amaçlı adresleri engeller (Brave Shields gibi)', 'shields'),
    toggleRow('Çerez uyarılarını gizle', '"Çerezleri kabul et" kutularını ve benzeri rahatsız edici uyarıları gizler (Brave / Opera gibi)', 'hideCookieBanners'),
    toggleRow('Açılır pencere engelleyici', 'Sen tıklamadan açılmaya çalışan pencereleri engeller; kalkan menüsünden yine de açabilirsin', 'popupBlocker'),
    toggleRow('Her zaman HTTPS', 'Siteleri mümkünse güvenli bağlantıyla açar', 'httpsOnly'),
    toggleRow('Kapatırken temizle', 'Rota kapanınca geçmişi, çerezleri ve önbelleği siler (Brave gibi). Sitelerdeki oturumların kapanır.', 'clearOnExit'),
      el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Korumanın kapalı olduğu siteler'), el('div', { class: 'hint' }, 'Kalkan simgesinden site site açıp kapatabilirsin'))),
      sites,
      more('Gelişmiş koruma',
    toggleRow('Sıkı HTTPS', 'Site güvenli bağlantıyı desteklemiyorsa sessizce güvensiz bağlantıya geçmek yerine önce sorar', 'httpsStrict'),
    toggleRow('Takip parametrelerini temizle', 'Bağlantılardaki utm_source, fbclid, gclid gibi takip eklerini siler', 'urlCleaner'),
    toggleRow('Parmak izi koruması', 'Sitelerin tuval, ses ve donanım bilgisinden seni tanımasını zorlaştırır (Brave gibi)', 'fingerprintProtect'),
    toggleRow('WebRTC IP koruması', 'Görüntülü görüşme altyapısı üzerinden yerel/gerçek IP adresinin sızmasını önler', 'webrtcProtect'),
    toggleRow('Yerel ağ koruması', 'İnternet sitelerinin modemine, yazıcına ve bilgisayardaki yerel servislere istek atmasını engeller', 'lanGuard'),
    toggleRow('Kripto madenci kalkanı', 'İşlemcini gizlice kullanıp kripto para kazan betikleri engeller', 'minerShield'),
    toggleRow('Global Privacy Control', 'Sitelere "verilerimi satma/paylaşma" isteği gönderir', 'gpc'),
        cookieSitesRow(),
      ),
    ),
    card('passwords', 'Şifreler',
    toggleRow('Şifre kaydetmeyi öner', 'Giriş yaptığında şifreni kaydetmeyi sorar (şifreler Windows şifrelemesiyle saklanır)', 'offerPasswords'),
      el('a', { class: 'row', href: 'rota://passwords/', style: 'color:inherit;text-decoration:none' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Kayıtlı şifreler'), el('div', { class: 'hint' }, 'Görüntüle, kopyala veya sil')), el('span', { html: icon('forward', 16) })),
    toggleRow('Pano koruması', 'Kopyaladığın şifreler 30 saniye sonra panodan silinir', 'clipboardGuard'),
    ),
    card('cleardata', 'Tarama verilerini temizle',
      el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Hangi zaman aralığı?')), range),
      box,
      el('div', { class: 'row' }, el('span', { class: 'grow' }), clear),
    ),
    card('network', 'VPN ve bağlantı', warpRow(), more('Gelişmiş bağlantı', dohRow(), proxyRow())),
  ];
}

function panels() {
  const list = el('div');
  const render = () => {
    list.textContent = '';
    S.panels.forEach((p, i) => {
      list.append(el('div', { class: 'row panel-row' }, p.url.startsWith('rota:') ? el('span', { html: icon('edit', 20) }) : favImg(p.url),
        el('div', { class: 'grow' }, el('div', { class: 'label' }, p.title), el('div', { class: 'hint ellipsis' }, p.url)),
        el('button', { class: 'icon-btn', title: 'Yukarı', html: icon('up', 16), disabled: i === 0, onclick: () => move(i, -1) }),
        el('button', { class: 'icon-btn', title: 'Aşağı', html: icon('down', 16), disabled: i === S.panels.length - 1, onclick: () => move(i, 1) }),
        el('button', { class: 'icon-btn', title: 'Kaldır', html: icon('trash', 16), onclick: () => { save({ panels: S.panels.filter((x) => x !== p) }); render(); } })));
    });
    const missing = defaultPanels.filter((d) => !S.panels.some((p) => p.id === d.id));
    if (missing.length) {
      const chips = el('div', { class: 'chips' });
      for (const d of missing) {
        chips.append(el('button', { class: 'btn', html: icon('plus', 14) + d.title, onclick: () => { save({ panels: [...S.panels, d] }); render(); } }));
      }
      list.append(chips);
    }
  };
  const move = (i, d) => {
    const arr = [...S.panels];
    [arr[i], arr[i + d]] = [arr[i + d], arr[i]];
    save({ panels: arr });
    render();
  };
  render();
  const name = el('input', { type: 'text', placeholder: 'Ad (örn. ChatGPT)' });
  const url = el('input', { type: 'text', placeholder: 'Adres (örn. chatgpt.com)' });
  const add = el('button', { class: 'btn primary', html: icon('plus', 16) + 'Panel ekle' });
  add.onclick = () => {
    let u = url.value.trim();
    if (!u) return url.focus();
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    let host;
    try {
      host = new URL(u).hostname;
    } catch {
      return flash('Adres geçersiz');
    }
    const p = { id: 'p' + Date.now(), title: name.value.trim() || host.replace(/^www\./, ''), url: u };
    save({ panels: [...S.panels, p] });
    name.value = '';
    url.value = '';
    render();
  };
  return card('panels', 'Kenar paneli', el('div', { class: 'row' }, el('div', { class: 'hint' }, 'Kenar çubuğundaki siteler sekmelerden bağımsız, yan tarafta açılır. Sağ tıklayarak da düzenleyebilirsin.')), list, el('div', { class: 'addpanel' }, name, url, add));
}

function proxyRow() {
  const input = el('input', { type: 'text', value: S.proxy || '', placeholder: 'örn. socks5://127.0.0.1:1080' });
  input.style.width = '260px';
  const btn = el('button', { class: 'btn' }, 'Uygula');
  btn.onclick = async () => {
    const v = input.value.trim();
    if (v && !/^(https?|socks[45]?):\/\/[^\s]+:\d+$|^[\w.-]+:\d+$/i.test(v)) return flash('Adres "socks5://sunucu:port" ya da "sunucu:port" biçiminde olmalı');
    await save({ proxy: v });
    await rota.call('proxy:apply');
    flash(v ? 'Proxy açıldı' : 'Proxy kapatıldı');
  };
  return el('div', { class: 'row' },
    el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Proxy / VPN sunucusu'),
      el('div', { class: 'hint' }, 'Bağlantını bir proxy veya VPN sunucusu üzerinden geçir. Boş bırakırsan Windows ayarı kullanılır.')),
    input, btn);
}


function editorRow() {
  const hint = el('div', { class: 'hint' }, S.codeEditor || 'Seçilmedi — kod panoya kopyalanır');
  const pick = el('button', { class: 'btn' }, 'Seç…');
  pick.onclick = async () => {
    const p = await rota.call('editor:pick');
    if (p) {
      S.codeEditor = p;
      hint.textContent = p;
      flash('Kaydedildi');
    }
  };
  return el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Kod editörü (NOVA)'), hint), pick);
}

// Programs allowed (or refused) to connect through the assistant bridge.
function bridgeTrustRow() {
  const names = [...(S.bridgeTrusted || []), ...(S.bridgeBlocked || [])];
  const reset = el('button', { class: 'btn' }, 'Sıfırla');
  reset.disabled = !names.length;
  reset.onclick = async () => {
    await save({ bridgeTrusted: [], bridgeBlocked: [] });
    reset.disabled = true;
    flash('Bağlantı izinleri sıfırlandı');
  };
  return el('div', { class: 'row' }, el('div', { class: 'grow' },
    el('div', { class: 'label' }, 'Bağlanmasına izin verilen programlar'),
    el('div', { class: 'hint' }, names.length ? [...(S.bridgeTrusted || []).map((n) => n + ' ✓'), ...(S.bridgeBlocked || []).map((n) => n + ' ✕')].join(', ') : 'Henüz hiçbir program bağlanmadı. İlk bağlantıda Rota sana sorar.')), reset);
}


function archiveRow() {
  const sel = el('select', {}, ...[['0', 'Kapalı'], ['12', '12 saat'], ['24', '24 saat'], ['72', '3 gün']].map(([v, t]) => el('option', { value: v }, t)));
  sel.value = String(S.tabArchiveHours || 0);
  sel.onchange = () => save({ tabArchiveHours: Number(sel.value) });
  const open = el('button', { class: 'btn' }, 'Arşivi aç');
  open.onclick = () => (location.href = 'rota://archive/');
  return el('div', { class: 'row' },
    el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Dokunulmayan sekmeleri arşivle'), el('div', { class: 'hint' }, 'Bu süre boyunca hiç bakmadığın sekmeler kapanır ve arşive kaldırılır; sabit ve ses çalan sekmelere dokunulmaz')),
    el('div', { style: 'display:flex;gap:6px' }, open, sel));
}

function tabs() {
  return card('tabs', 'Sekmeler',
    toggleRow('Sekme önizlemesi', 'Fareyle bir sekmenin üstünde durunca sayfanın küçük resmini göster (Edge / Opera gibi)', 'tabPreviews'),
    toggleRow('Görsel sekme değiştirici (Ctrl+Tab)', 'Ctrl basılıyken Tab ile sekmelerin küçük resimleri arasında gez, Ctrl’yi bırakınca geç', 'visualSwitcher'),
    toggleRow('Kapatınca “Geri al”', 'Bir sekmeyi kapatınca kısa süre “Geri al” düğmesi göster', 'undoToast'),
    toggleRow('Sabit sekmeleri koru', 'Sabitlenen sekmeler Ctrl+W ile yanlışlıkla kapanmaz', 'pinProtect'),
    archiveRow(),
  );
}

function downloadsCard(info) {
  return card('downloads', 'İndirmeler',
    el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Konum'), el('div', { class: 'hint' }, info.downloadsDir))),
    toggleRow('Her seferinde nereye kaydedileceğini sor', null, 'downloadAsk'),
    toggleRow('Hızlı indirme (8 parça)', '16 MB’tan büyük dosyalar, sunucu izin veriyorsa 8 parçaya bölünüp aynı anda iner; duraklatıp devam ettirebilirsin', 'fastDownload'),
    toggleRow('Klasörlere ayır', 'İnen dosyalar türüne göre Belgeler, Videolar, Müzik, Resimler, Arşivler, Programlar alt klasörlerine gider', 'organizeDownloads'),
    selectRow('WebP resimleri dönüştür', 'İnen .webp resimleri her programda açılan bir biçime çevrilir', 'webpConvert', [['off', 'Dönüştürme'], ['png', 'PNG’ye'], ['jpg', 'JPG’ye']]),
    selectRow('İndirmeler bitince', 'Bütün indirmeler tamamlanınca 60 saniye sonra yapılır (bir kez); iptal edebilirsin', 'afterDownloads', [['none', 'Hiçbir şey yapma'], ['sleep', 'Uyku moduna geç'], ['shutdown', 'Bilgisayarı kapat']]),
  );
}

function scriptsCard() {
  const box = el('div');
  const cfg = { ...(S.userScripts || {}) };
  const store = () => save({ userScripts: cfg });
  const render = () => {
    box.textContent = '';
    for (const [host, code] of Object.entries(cfg)) {
      const t = el('textarea', { rows: '5', spellcheck: 'false', style: 'width:100%;font:12.5px ui-monospace,Consolas,monospace' });
      t.value = code;
      t.onchange = () => {
        cfg[host] = t.value;
        store();
      };
      const rm = el('button', { class: 'icon-btn', title: 'Kaldır', html: icon('trash', 16), onclick: () => { delete cfg[host]; store(); render(); } });
      box.append(el('div', { class: 'row', style: 'display:block' }, el('div', { style: 'display:flex;align-items:center;gap:8px;margin-bottom:6px' }, el('b', { class: 'grow' }, host), rm), t));
    }
  };
  const host = el('input', { type: 'text', placeholder: 'Site (örn. youtube.com)' });
  const add = el('button', { class: 'btn' }, 'Site ekle');
  add.onclick = () => {
    const h = host.value.trim().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
    if (!h) return;
    if (!(h in cfg)) cfg[h] = '// Bu kod sayfa her açıldığında çalışır\n';
    host.value = '';
    store();
    render();
  };
  const m = location.hash.match(/^#scripts=(.+)$/);
  if (m && !(decodeURIComponent(m[1]) in cfg)) cfg[decodeURIComponent(m[1])] = '// Bu kod sayfa her açıldığında çalışır\n';
  render();
  return folded('scripts', 'Kullanıcı betikleri',
    el('div', { class: 'row' }, el('div', { class: 'hint' }, 'Eklenti kurmadan, seçtiğin sitelerde sayfa açılınca kendi JavaScript kodunu çalıştır. Yalnızca anladığın ve güvendiğin kodları ekle: betik o sitedeki her şeye erişebilir.')),
    box, el('div', { class: 'addpanel' }, host, add));
}

function macrosCard() {
  const box = el('div');
  const list = [...(S.macros || [])];
  const store = () => save({ macros: list });
  const render = () => {
    box.textContent = '';
    list.forEach((m, i) => {
      box.append(el('div', { class: 'row' },
        el('div', { class: 'grow' }, el('div', { class: 'label' }, `⚡ ${m.name}`), el('div', { class: 'hint' }, m.urls.join(' · '))),
        el('button', { class: 'btn', onclick: () => rota.call('macro:run', i) }, 'Çalıştır'),
        el('button', { class: 'icon-btn', title: 'Kaldır', html: icon('trash', 16), onclick: () => { list.splice(i, 1); store(); render(); } })));
    });
  };
  const name = el('input', { type: 'text', placeholder: 'Makro adı (örn. Sabah haberleri)' });
  const urls = el('textarea', { rows: '3', placeholder: 'Her satıra bir site (en çok 4’ü yan yana dizilir)\nörn. bbc.com\nnytimes.com', style: 'width:100%' });
  const add = el('button', { class: 'btn primary' }, 'Makroyu kaydet');
  add.onclick = () => {
    const u = urls.value.split(/\s+/).map((x) => x.trim()).filter(Boolean).slice(0, 8);
    if (!name.value.trim() || !u.length) return flash('Ad ve en az bir site yaz');
    list.push({ name: name.value.trim().slice(0, 40), urls: u, split: true });
    name.value = urls.value = '';
    store();
    render();
  };
  render();
  return card('macros', 'Makrolar',
    el('div', { class: 'row' }, el('div', { class: 'hint' }, 'Tek komutla birkaç siteyi birden aç ve bölünmüş ekrana diz. Makrolar F2 komut paletinde "Makro: …" olarak çıkar.')),
    box, el('div', { class: 'addpanel' }, name), el('div', { class: 'row', style: 'display:block' }, urls), el('div', { class: 'addpanel' }, add));
}

async function keysCard() {
  const cmds = await rota.call('palette:commands');
  const map = { ...(S.keymap || {}) };
  const box = el('div', { style: 'max-height:340px;overflow-y:auto' });
  const search = el('input', { type: 'search', placeholder: 'Komut ara…', style: 'width:100%;margin:6px 0' });
  const render = () => {
    box.textContent = '';
    const q = search.value.toLocaleLowerCase('tr');
    for (const c of cmds.filter((x) => !q || x.label.toLocaleLowerCase('tr').includes(q))) {
      const field = el('input', { type: 'text', readonly: true, value: map[c.id] || c.key || '', placeholder: 'Kısayol yok', style: 'width:150px;text-align:center;cursor:pointer' });
      field.onkeydown = (e) => {
        e.preventDefault();
        if (e.key === 'Escape' || e.key === 'Backspace') {
          delete map[c.id];
          field.value = c.key || '';
        } else if (!['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) {
          const key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
          const combo = [e.ctrlKey ? 'Ctrl' : '', e.shiftKey ? 'Shift' : '', e.altKey ? 'Alt' : '', key].filter(Boolean).join('+');
          if (!e.ctrlKey && !e.altKey && !/^F\d+$/.test(key)) return flash('Kısayolda Ctrl ya da Alt olmalı (F tuşları hariç)');
          map[c.id] = combo;
          field.value = combo;
        }
        save({ keymap: map });
      };
      box.append(el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, c.label)), field));
    }
  };
  search.oninput = render;
  render();

  const ACTIONS = [['back', 'Geri'], ['forward', 'İleri'], ['reload', 'Yenile'], ['close', 'Sekmeyi kapat'], ['newtab', 'Yeni sekme'], ['reopen', 'Kapatılanı geri aç'], ['prevtab', 'Önceki sekme'], ['nexttab', 'Sonraki sekme'], ['top', 'Sayfa başı'], ['bottom', 'Sayfa sonu'], ['none', 'Hiçbir şey']];
  const DEFAULTS = { L: 'back', R: 'forward', U: 'reload', D: 'bottom', DR: 'close', DL: 'reopen', UL: 'prevtab', UR: 'nexttab', LU: 'top', UD: 'reload' };
  const ARROW = { L: '←', R: '→', U: '↑', D: '↓' };
  const gmap = { ...DEFAULTS, ...(S.gestureMap || {}) };
  const gbox = el('div');
  for (const seq of Object.keys(DEFAULTS)) {
    const sel = el('select', {}, ...ACTIONS.map(([v, t]) => el('option', { value: v }, t)));
    sel.value = gmap[seq];
    sel.onchange = () => {
      gmap[seq] = sel.value;
      save({ gestureMap: gmap });
    };
    gbox.append(el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label', style: 'font-size:18px;letter-spacing:4px' }, [...seq].map((x) => ARROW[x]).join(''))), sel));
  }
  return [
    card('keys', 'Klavye kısayolları',
      el('div', { class: 'row' }, el('div', { class: 'hint' }, 'Bir komutun kutusuna tıkla ve istediğin tuş birleşimine bas; silmek için Backspace. Kısayollar F2 paletinde de görünür.')),
      search, box,
    toggleRow('Patron tuşu (Ctrl+Alt+H)', 'Bu kısayol, Rota’nın bütün pencerelerini gizler ve sesini keser; tekrar basınca geri gelir', 'bossKey'),
    toggleRow('Vim modu', 'Klavyeyle gezin: f bağlantılara harf koyar (harfi yaz, tıklansın), j/k kaydır, gg/G baş/son, H/L geri/ileri, x sekmeyi kapat, J/K sekme değiştir', 'vimMode'),
    ),
    card('gestures', 'Fare ve dokunmatik yüzey',
    toggleRow('Fare hareketleri', 'Sağ tuşu basılı tutup sürükle: sola = geri, sağa = ileri, yukarı = yenile (Opera / Vivaldi gibi)', 'mouseGestures'),
    toggleRow('Dokunmatik yüzeyle geri / ileri', 'İki parmakla sola kaydır: geri, sağa kaydır: ileri', 'swipeNav'),
      more('Hangi çizim ne yapsın?', gbox),
    ),
  ];
}

async function storeCard() {
  const box = el('div', { class: 'swatches', style: 'flex-wrap:wrap' });
  const note = el('div', { class: 'hint' }, 'Yükleniyor…');
  const load = async () => {
    const res = await rota.call('themes:index');
    const { settings } = await rota.call('settings:get');
    const installed = settings.customSkins || {};
    note.textContent = res.online ? 'Topluluk temaları GitHub’daki LixueStudio/rota-themes deposundan geliyor.' : 'Tema mağazası şu an çevrimdışı; Rota ile gelen temalar gösteriliyor.';
    box.textContent = '';
    for (const t of res.themes) {
      const on = !!installed[t.id];
      const b = el('button', { class: 'swatch' + (settings.skin === t.id ? ' on' : ''), title: `${t.name} — ${t.author || ''}` },
        el('span', { class: 'dot', style: `background: linear-gradient(135deg, ${t.accent}, ${t.accent2}); box-shadow: 0 0 0 4px ${t.dark.bar}` }),
        el('span', {}, t.name + (on ? ' ✓' : '')));
      b.onclick = async () => {
        flash((await rota.call('themes:install', t)) ? `${t.name} kuruldu` : 'Tema kurulamadı');
        load();
      };
      b.oncontextmenu = async (e) => {
        e.preventDefault();
        if (on && confirm(`${t.name} kaldırılsın mı?`)) {
          await rota.call('themes:remove', t.id);
          load();
        }
      };
      box.append(b);
    }
  };
  load();
  return folded('store', 'Tema mağazası', el('div', { class: 'row' }, note), el('div', { class: 'row' }, box),
    el('div', { class: 'row' }, el('div', { class: 'hint' }, 'Tıkla: kur ve kullan. Sağ tıkla: kaldır. Kendi temanı paylaşmak için deponun index.json dosyasına bir satır ekleyen bir değişiklik isteği (pull request) gönder.')));
}

function importSummary(r) {
  const parts = [];
  if (r.bookmarks) parts.push(`${r.bookmarks} yer imi`);
  if (r.history) parts.push(`${r.history} geçmiş`);
  if (r.passwords) parts.push(`${r.passwords} şifre`);
  if (r.tabs) parts.push(`${r.tabs} sekme`);
  if (r.locked) parts.push(`${r.locked} kilitli şifre`);
  return parts.length ? parts.join(', ') : 'Aktarılacak bir şey yok';
}

async function importCard() {
  const sources = await rota.call('import:sources');
  const job = (label, fn, done) => {
    const b = el('button', { class: 'btn' }, label);
    b.onclick = async () => {
      b.disabled = true;
      try {
        const n = await fn();
        if (n == null) return (b.disabled = false);
        b.textContent = done(n);
        flash(done(n));
      } catch (err) {
        flash(String((err && err.message) || err).replace(/^Error invoking remote method 'internal': (Error: )?/, '') || 'İçe aktarma başarısız oldu');
        b.disabled = false;
      }
    };
    return b;
  };
  const rows = sources.filter((s) => s.bookmarks || s.history).map((s) => {
    const acts = el('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end' });
    const all = el('button', { class: 'btn primary' }, 'Hepsini aktar');
    all.onclick = async () => {
      all.disabled = true;
      all.textContent = 'Aktarılıyor…';
      try {
        const r = await rota.call('import:all', s.id);
        all.textContent = '✓ ' + importSummary(r);
        flash(importSummary(r));
        if (r.errors.length) alert(r.errors.join('\n'));
      } catch (err) {
        all.textContent = 'Hepsini aktar';
        all.disabled = false;
        flash(String((err && err.message) || err).replace(/^Error invoking remote method 'internal': (Error: )?/, ''));
      }
    };
    acts.append(all);
    if (s.bookmarks) acts.append(job('Yer imleri', () => rota.call('import:bookmarks', s.id), (n) => `${n} yer imi alındı`));
    if (s.history) acts.append(job('Geçmiş', () => rota.call('import:history', s.id), (n) => `${n} geçmiş kaydı alındı`));
    if (s.tabs) acts.append(job('Açık sekmeler', () => rota.call('import:tabs', s.id), (n) => `${n} sekme açıldı`));
    if (s.passwords) acts.append(job('Şifreler', () => rota.call('import:browserPasswords', s.id), (r) => (r.locked ? `${r.imported} şifre alındı, ${r.locked} kilitli` : `${r.imported} şifre alındı`)));
    return el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, s.name)), acts);
  });
  if (!rows.length) rows.push(el('div', { class: 'row' }, el('div', { class: 'hint' }, 'Bu bilgisayarda başka tarayıcı bulunamadı.')));
  const pw = job('CSV dosyası seç…', () => rota.call('import:passwords'), (n) => `${n} şifre alındı`);
  rows.push(el('div', { class: 'row' },
    el('div', { class: 'grow' },
      el('div', { class: 'label' }, 'Kilitli şifreler (CSV)'),
      el('div', { class: 'hint' }, 'Chrome ve Edge yeni kaydedilen şifreleri yalnızca kendilerinin açabileceği biçimde kilitler; bunlar “kilitli” diye sayılır. O tarayıcıda Şifreler → Dışa aktar ile bir CSV kaydet, sonra buradan seç. İşin bitince o CSV dosyasını sil: şifreler içinde düz yazıyla durur.')),
    pw));
  rows.push(el('div', { class: 'row' }, el('div', { class: 'hint' }, 'Açık sekmeler yeni bir pencerede açılır. Aktarmadan önce diğer tarayıcıyı kapatman en iyisi.')));
  return card('import', 'Başka tarayıcıdan içe aktar', ...rows);
}

function backupCard() {
  const pass = el('input', { type: 'password', placeholder: 'Yedek şifresi (en az 6 karakter)', autocomplete: 'new-password' });
  const exp = el('button', { class: 'btn primary' }, 'Yedek dosyası oluştur');
  const imp = el('button', { class: 'btn' }, 'Yedekten geri yükle');
  exp.onclick = async () => {
    const r = await rota.call('backup:export', pass.value);
    if (r.ok) flash('Yedek kaydedildi');
    else if (r.error) flash(r.error);
  };
  imp.onclick = async () => {
    if (!pass.value) return flash('Önce yedeğin şifresini yaz');
    if (!confirm('Yedek geri yüklenince şu anki ayarların, yer imlerin ve geçmişin yedektekilerle değişir. Devam edilsin mi?')) return;
    const r = await rota.call('backup:import', pass.value);
    if (r.ok) flash('Yedek yüklendi, Rota yeniden başlıyor…');
    else if (r.error) flash(r.error);
  };
  return card('backup', 'Yedekleme',
    el('div', { class: 'row' }, el('div', { class: 'hint' }, 'Ayarların, yer imlerin, geçmişin, notların, okuma listen ve kayıtlı oturumların şifreli tek bir .rota dosyasına yazılır (AES-256). Başka bilgisayara taşımak ya da yeniden kurulumdan sonra geri almak için kullan. Şifreler güvenlik gereği bu bilgisayara bağlıdır ve yedeğe girmez; onları Şifreler sayfasından CSV ile taşıyabilirsin.')),
    el('div', { class: 'addpanel' }, pass, exp, imp));
}

function devicesCard() {
  const box = el('div');
  const phone = el('div');
  const render = async () => {
    const st = await rota.call('lan:status');
    box.textContent = '';
    box.append(el('div', { class: 'row' }, el('div', { class: 'hint' }, 'Aynı ağdaki iki Rota birbirinin yer imlerini alır ve açık sekmelerini görür. Sunucu yok: cihazlar doğrudan konuşur, her şey eşleştirme kodundan üretilen anahtarla uçtan uca şifrelenir. İlk açışta Windows güvenlik duvarı izin isteyebilir; "Özel ağlar" için izin ver.')));
    if (!st.paired) {
      const code = el('input', { type: 'text', placeholder: 'Diğer cihazdaki kod (ör. ABCD-2345)' });
      const make = el('button', { class: 'btn primary' }, 'Eşleştirme kodu oluştur');
      make.onclick = async () => {
        const c = await rota.call('lan:newCode');
        box.prepend(el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Bu kodu diğer bilgisayardaki Rota’ya yaz:'), el('div', { style: 'font: 700 26px ui-monospace, Consolas, monospace; letter-spacing: .12em; margin-top: 6px' }, c))));
        make.remove();
      };
      const join = el('button', { class: 'btn' }, 'Eşleştir');
      join.onclick = async () => {
        if (await rota.call('lan:pair', code.value)) {
          flash('Eşleştirildi');
          render();
        } else flash('Kod 8 karakter olmalı');
      };
      box.append(el('div', { class: 'addpanel' }, make), el('div', { class: 'addpanel' }, code, join));
      return;
    }
    const ip = el('input', { type: 'text', placeholder: 'Bulamazsa IP ile bağlan (ör. 192.168.1.20)' });
    const go = el('button', { class: 'btn' }, 'Bağlan');
    go.onclick = async () => {
      flash((await rota.call('lan:connect', ip.value)) ? 'Eşitlendi' : 'Bağlanılamadı');
      render();
    };
    const off = el('button', { class: 'btn danger' }, 'Eşleşmeyi kaldır');
    off.onclick = async () => {
      await rota.call('lan:unpair');
      render();
    };
    box.append(el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, '🔒 Eşleşti'), el('div', { class: 'hint' }, `Bu bilgisayar: ${st.address}`)), off));
    if (!st.devices.length) box.append(el('div', { class: 'row' }, el('div', { class: 'hint' }, 'Diğer cihaz bekleniyor… Onda da Rota açık ve aynı kodla eşleşmiş olmalı.')));
    for (const d of st.devices) {
      const list = el('div', { style: 'margin-top:6px' });
      for (const t of d.tabs.slice(0, 30)) list.append(el('div', {}, el('a', { href: '#', onclick: (e) => { e.preventDefault(); rota.call('tab:openUrl', t.url); } }, t.title || t.url)));
      box.append(el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, `💻 ${d.name} · ${d.tabs.length} sekme`), list)));
    }
    box.append(el('div', { class: 'addpanel' }, ip, go));
  };
  const renderPhone = async () => {
    const st = await rota.call('lan:status');
    phone.textContent = '';
    if (!st.companion || !st.phoneUrl) return;
    const img = el('img', { alt: 'QR', style: 'width:180px;height:180px;border-radius:12px;background:#fff;padding:6px' });
    img.src = await rota.call('qr:make', st.phoneUrl);
    const renew = el('button', { class: 'btn' }, 'Bağlantıyı yenile');
    renew.onclick = async () => {
      await rota.call('lan:newLink');
      renderPhone();
    };
    phone.append(el('div', { class: 'row' }, img, el('div', { class: 'grow' },
      el('div', { class: 'label' }, 'Telefonunun kamerasıyla okut'),
      el('div', { class: 'hint' }, 'Telefon aynı Wi-Fi’da olmalı. Bu sayfadan bilgisayara bağlantı gönderebilir ve açık sekmeleri görebilirsin. Bağlantıyı bilen herkes kullanabileceği için paylaşma; gerekirse yenile.'),
      el('div', { class: 'hint', style: 'word-break:break-all;margin-top:6px' }, st.phoneUrl), renew)));
  };
  render();
  renderPhone();
  return card('devices', 'Cihazlar (yerel ağ)', box,
    toggleRow('Telefon eşlikçisi', 'Aynı Wi-Fi’daki telefondan bilgisayara bağlantı gönder, açık sekmeleri gör', 'companion', () => setTimeout(renderPhone, 400)),
    phone);
}

function appsCard() {
  const box = el('div');
  const render = async () => {
    const apps = await rota.call('apps:list');
    box.textContent = '';
    if (!apps.length) box.append(el('div', { class: 'row' }, el('div', { class: 'hint' }, 'Henüz uygulama yok. Bir sitedeyken Menü → "Bu siteyi uygulama olarak yükle" de; site, adres çubuğu olmayan kendi penceresinde ve masaüstü simgesiyle açılır.')));
    for (const a of apps) {
      box.append(el('div', { class: 'row' },
        el('div', { class: 'grow' }, el('div', { class: 'label' }, a.name), el('div', { class: 'hint' }, a.url)),
        el('button', { class: 'btn', onclick: () => rota.call('apps:open', a.id) }, 'Aç'),
        el('button', { class: 'icon-btn', title: 'Kaldır', html: icon('trash', 16), onclick: async () => { await rota.call('apps:remove', a.id); render(); } })));
    }
  };
  render();
  return card('apps', 'Uygulamalar', box);
}

function profilesCard() {
  const box = el('div');
  const name = el('input', { type: 'text', placeholder: 'Profil adı (örn. İş, Okul, Kardeşim)' });
  const emoji = el('select', {}, ...['🙂', '💼', '🎓', '🎮', '🏠', '🧒', '⭐', '🔒'].map((e) => el('option', { value: e }, e)));
  const add = el('button', { class: 'btn primary', html: icon('plus', 16) + 'Profil ekle' });
  const render = async () => {
    const { items, current } = await rota.call('profiles:list');
    box.textContent = '';
    for (const p of items) {
      const acts = el('div', { style: 'display:flex;gap:6px' });
      if (p.id === current) acts.append(el('span', { class: 'hint' }, 'şu an açık'));
      else acts.append(el('button', { class: 'btn primary', onclick: () => rota.call('profiles:open', p.id) }, 'Aç'));
      acts.append(el('button', { class: 'btn', onclick: async () => flash((await rota.call('profiles:shortcut', p.id)) ? 'Masaüstüne kısayol eklendi' : 'Kısayol eklenemedi') }, 'Masaüstü kısayolu'));
      if (p.id !== 'default' && p.id !== current) {
        acts.append(el('button', {
          class: 'icon-btn', title: 'Profili sil', html: icon('trash', 16),
          onclick: async () => {
            if (!confirm(`"${p.name}" profili ve içindeki her şey (yer imleri, şifreler, çerezler) silinsin mi? Bu geri alınamaz.`)) return;
            await rota.call('profiles:remove', p.id);
            render();
          },
        }));
      }
      box.append(el('div', { class: 'row' }, el('span', { style: 'font-size:22px' }, p.emoji || '🙂'), el('div', { class: 'grow' }, el('div', { class: 'label' }, p.name)), acts));
    }
  };
  add.onclick = async () => {
    if (!name.value.trim()) return name.focus();
    await rota.call('profiles:add', name.value, emoji.value);
    name.value = '';
    render();
  };
  render();
  return card('profiles', 'Profiller',
    el('div', { class: 'row' }, el('div', { class: 'hint' }, 'Her profilin yer imleri, geçmişi, şifreleri, çerezleri ve eklentileri tamamen ayrıdır. Profiller ayrı pencerelerde aynı anda açık olabilir.')),
    box,
    el('div', { class: 'addpanel' }, emoji, name, add));
}

function childCard() {
  const box = el('div');
  const render = async () => {
    const st = await rota.call('child:status');
    box.textContent = '';
    if (!st.on) {
      const pin = el('input', { type: 'password', inputmode: 'numeric', placeholder: 'PIN (4–8 rakam)' });
      const pin2 = el('input', { type: 'password', inputmode: 'numeric', placeholder: 'PIN tekrar' });
      const mins = el('input', { type: 'number', min: '10', max: '1440', value: String(st.limit || 120) });
      mins.style.width = '90px';
      const go = el('button', { class: 'btn primary' }, 'Çocuk modunu aç');
      go.onclick = async () => {
        if (!/^\d{4,8}$/.test(pin.value)) return flash('PIN 4–8 rakamdan oluşmalı');
        if (pin.value !== pin2.value) return flash('PIN’ler aynı değil');
        await rota.call('child:enable', pin.value, mins.value);
        flash('Çocuk modu açıldı');
        render();
      };
      box.append(
        el('div', { class: 'row' }, el('div', { class: 'hint' }, 'Açınca: Google, Bing, DuckDuckGo ve YouTube’da güvenli arama zorunlu olur, yetişkin siteler DNS ile engellenir, gizli pencere kapanır ve günlük kullanım süresi sınırlanır. Ayarları değiştirmek PIN ister.')),
        el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Günlük süre (dakika)')), mins),
        el('div', { class: 'addpanel' }, pin, pin2, go));
      return;
    }
    const used = st.usage.minutes || 0;
    const total = (st.limit || 120) + (st.usage.extra || 0);
    box.append(el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, '🧒 Çocuk modu açık'), el('div', { class: 'hint' }, `Bugün ${used} / ${total} dakika kullanıldı`))));
    const pin = el('input', { type: 'password', inputmode: 'numeric', placeholder: 'PIN' });
    if (st.locked) {
      const unlock = el('button', { class: 'btn primary' }, 'Ayarların kilidini aç');
      unlock.onclick = async () => {
        if (await rota.call('child:unlock', pin.value)) { flash('Kilit 10 dakikalığına açıldı'); render(); } else flash('PIN yanlış');
      };
      box.append(el('div', { class: 'addpanel' }, pin, unlock));
      return;
    }
    const mins = el('input', { type: 'number', min: '10', max: '1440', value: String(st.limit || 120) });
    mins.style.width = '90px';
    mins.onchange = async () => flash((await rota.call('child:limit', mins.value)) ? 'Süre güncellendi' : 'Kaydedilemedi');
    const off = el('button', { class: 'btn danger' }, 'Çocuk modunu kapat');
    off.onclick = async () => {
      if (await rota.call('child:disable', pin.value)) { flash('Çocuk modu kapatıldı'); render(); } else flash('PIN yanlış');
    };
    box.append(
      el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Günlük süre (dakika)')), mins),
      el('div', { class: 'addpanel' }, pin, off));
  };
  render();
  return card('child', 'Çocuk modu', box);
}

function about(info) {
  return card('about', 'Rota hakkında',
    el('div', { class: 'about' }, el('span', { class: 'big', html: LOGO_SVG }),
      el('div', {}, el('div', { class: 'label' }, `Rota ${info.version} · Beta`),
        el('div', { class: 'dev' }, 'Geliştirici: ', el('b', {}, 'Lixue')),
        el('div', { class: 'hint' }, `Chromium ${info.chrome} · Electron ${info.electron}`),
        el('div', { class: 'hint' }, `Şimdiye kadar ${info.blocked.toLocaleString('tr-TR')} reklam ve izleyici engellendi`),
        el('div', { class: 'hint' }, info.shieldsReady ? 'Engel listeleri hazır' : 'Engel listeleri indiriliyor…'),
        el('div', { class: 'hint' }, 'Rota özgür yazılımdır: GNU GPL 3.0 (veya sonrası) lisansıyla dağıtılır. © 2026 Lixue'),
        el('a', { href: 'rota://license/', class: 'hint' }, 'Lisans metnini göster'))),
    el('a', { class: 'row', href: 'https://lixuestudio.netlify.app/destek.html', style: 'color:inherit;text-decoration:none' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Hata bildir'), el('div', { class: 'hint' }, 'Bu bir beta sürüm. Bir sorun görürsen buradan yaz')), el('span', { html: icon('forward', 16) })),
    updateRow(),
    drmRow(info),
  );
}

const UPDATE_TEXT = {
  disabled: 'Geliştirme sürümünde güncelleme denetlenmez.',
  portable: 'Taşınabilir sürüm: yeni sürümü indirip klasörün üzerine çıkarman yeterli.',
  idle: 'Henüz denetlenmedi.',
  checking: 'Denetleniyor…',
  latest: 'Rota güncel.',
  'no-releases': 'Henüz yayınlanmış bir sürüm yok.',
  error: 'Güncelleme sunucusuna ulaşılamadı.',
};

function drmRow(info) {
  const d = info.drm || {};
  const text = d.ready
    ? 'Hazır: Netflix, Spotify ve Disney+ gibi korumalı içerikler oynatılabilir.'
    : d.available
      ? `Widevine bileşeni hazırlanamadı${d.error ? ': ' + d.error : ''}.`
      : 'Bu sürümde yok. Korumalı içerik (Netflix, Disney+) için Rota’nın Widevine’lı sürümü gerekir.';
  return el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Widevine (DRM)'), el('div', { class: 'hint' }, text)));
}

function updateRow() {
  const hint = el('div', { class: 'hint' }, '…');
  const btn = el('button', { class: 'btn' }, 'Güncellemeleri denetle');
  const show = (s) => {
    btn.disabled = s.status === 'disabled' || s.status === 'checking' || s.status === 'downloading';
    if (s.status === 'downloading') hint.textContent = `Rota ${s.version} indiriliyor… %${s.progress}`;
    else if (s.status === 'ready') {
      hint.textContent = `Rota ${s.version} indirildi.`;
      btn.textContent = 'Yeniden başlat ve güncelle';
      btn.className = 'btn primary';
      btn.disabled = false;
    } else hint.textContent = UPDATE_TEXT[s.status] || '';
  };
  btn.onclick = async () => {
    const cur = await rota.call('update:status');
    if (cur.status === 'ready') return rota.call('update:install');
    show({ ...cur, status: 'checking' });
    show(await rota.call('update:check'));
  };
  rota.call('update:status').then(show);
  return el('div', { class: 'row' }, el('div', { class: 'grow' }, el('div', { class: 'label' }, 'Otomatik güncelleme'), hint), btn);
}

const lower = (t) => String(t).toLocaleLowerCase('tr');

function setupNav() {
  const nav = $('#nav');
  const search = el('input', { type: 'search', id: 'find', placeholder: 'Ayarlarda ara…', 'aria-label': 'Ayarlarda ara…' });
  nav.append(search);
  const groups = [...document.querySelectorAll('.group')];
  for (const [id, title, ic] of GROUPS) {
    nav.append(el('a', { href: '#' + id, 'data-id': id, html: `<span class="ni">${icon(ic, 17)}</span><span>${title}</span>` }));
  }
  const show = (id) => {
    for (const g of groups) g.hidden = g.dataset.id !== id;
    for (const a of nav.querySelectorAll('a')) a.classList.toggle('active', a.dataset.id === id);
  };
  // #group, or #card: old links such as #privacy or #css=site.com open the right group.
  const open = () => {
    if (search.value) {
      search.value = '';
      find();
    }
    const id = (location.hash || '#genel').slice(1).split('=')[0];
    const target = document.getElementById(id);
    const group = groups.find((g) => g.dataset.id === id) || (target && target.closest('.group')) || groups[0];
    show(group.dataset.id);
    if (!target || group.firstElementChild.nextElementSibling === target) return window.scrollTo(0, 0);
    const fold = target.querySelector('details.fold');
    if (fold) fold.open = true;
    target.scrollIntoView({ block: 'start' });
  };
  // Search looks through every group, folded parts too.
  function find() {
    const q = lower(search.value.trim());
    document.body.classList.toggle('finding', !!q);
    for (const x of document.querySelectorAll('.miss')) x.classList.remove('miss');
    for (const d of document.querySelectorAll('details[data-auto]')) {
      d.open = false;
      delete d.dataset.auto;
    }
    if (!q) {
      const on = nav.querySelector('a.active');
      return show(on ? on.dataset.id : 'genel');
    }
    let any = false;
    for (const g of groups) {
      let inGroup = false;
      for (const sec of g.querySelectorAll('section')) {
        const title = sec.querySelector('h2, .fold > summary');
        let hit = !!title && lower(title.textContent).includes(q);
        if (!hit) {
          for (const row of sec.querySelectorAll('.row')) {
            const ok = lower(row.textContent).includes(q);
            row.classList.toggle('miss', !ok);
            if (ok) {
              hit = true;
              const d = row.closest('details');
              if (d && !d.open) {
                d.open = true;
                d.dataset.auto = '1';
              }
            }
          }
          for (const d of sec.querySelectorAll('details.more')) if (!d.querySelector('.row:not(.miss)')) d.classList.add('miss');
        }
        sec.classList.toggle('miss', !hit);
        inGroup = inGroup || hit;
      }
      g.hidden = !inGroup;
      any = any || inGroup;
    }
    $('#nothing').hidden = any;
  }
  search.oninput = () => {
    $('#nothing').hidden = true;
    find();
  };
  search.onkeydown = (e) => {
    if (e.key === 'Escape') {
      search.value = '';
      search.oninput();
    }
  };
  nav.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (a && location.hash === '#' + a.dataset.id) open();
  });
  window.addEventListener('hashchange', open);
  open();
}

(async () => {
  const res = await rota.call('settings:get');
  S = res.settings;
  engines = res.engines;
  defaultPanels = res.defaultPanels;
  skins = res.skins || {};
  const info = await rota.call('app:info');
  const [theme, newtab] = themes();
  const [priv, pass, clear, network] = privacy();
  const [keys, gestures] = await keysCard();
  const cards = {
    genel: [general(), downloadsCard(info), fold(await importCard())],
    gorunum: [appearance(), theme, newtab, fold(panels()), await storeCard()],
    gezinme: [tabs(), videoCard(), helpersCard()],
    gizlilik: [priv, pass, clear, network],
    yapayzeka: [aiCard(), fold(assistantsCard())],
    hiz: [performance()],
    cihaz: [profilesCard(), backupCard(), devicesCard(), appsCard(), childCard()],
    gelismis: [gestures, ...[keys, await formsCard(), bangsCard(), macrosCard()].map(fold), scriptsCard(), cssCard(), fold(developerCard())],
    hakkinda: [about(info)],
  };
  const content = $('#content');
  for (const [id, title, , hint] of GROUPS) {
    content.append(el('div', { class: 'group', 'data-id': id, hidden: true },
      el('header', { class: 'gh' }, el('h1', {}, title), el('p', {}, hint)), ...cards[id]));
  }
  content.append(el('p', { id: 'nothing', class: 'hint', hidden: true }, 'Bu adla bir ayar bulunamadı.'));
  setupNav();
})();
