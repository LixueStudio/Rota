// Friendly page shown when a site can't be loaded.
const p = new URLSearchParams(location.search);
const code = p.get('code');
const target = p.get('url') || '';
const n = Number(code);

let title = 'Bu sayfaya ulaşılamıyor';
let msg = 'Site şu anda yanıt vermiyor.';
let tips = ['İnternet bağlantını kontrol et', 'Adresi doğru yazdığından emin ol', 'Biraz sonra tekrar dene'];
let ic = 'globe';

if (code === 'crash') {
  title = 'Bu sekme çöktü';
  msg = 'Sayfa beklenmedik şekilde kapandı.';
  tips = ['Sayfayı yeniden yüklemeyi dene', 'Çok sekme açıksa bazılarını kapat'];
  ic = 'warn';
} else if (n === -106 || n === -21) {
  title = 'İnternet bağlantısı yok';
  msg = 'Bilgisayarın internete bağlı görünmüyor.';
  tips = ['Wi-Fi veya kablo bağlantını kontrol et', 'Modemi yeniden başlatmayı dene'];
} else if (n === -105 || n === -137) {
  title = 'Site bulunamadı';
  msg = 'Bu adreste bir site bulunamadı.';
  tips = ['Adreste yazım hatası olabilir', 'İnternet bağlantını kontrol et'];
} else if (n === -102) {
  msg = 'Site bağlantıyı reddetti.';
} else if (n === -118 || n === -7) {
  msg = 'Site çok uzun süre yanıt vermedi.';
} else if (n <= -200 && n > -300) {
  title = 'Bağlantı güvenli değil';
  msg = 'Bu sitenin güvenlik sertifikasında sorun var. Saldırganlar bilgilerini çalmaya çalışıyor olabilir, bu yüzden Rota sayfayı açmadı.';
  tips = ['Bilgisayarının tarih ve saatinin doğru olduğundan emin ol', 'Bu siteye şifre veya kart bilgisi girme'];
  ic = 'lock';
} else if (n === -300) {
  title = 'Adres geçersiz';
  msg = 'Bu adres açılamıyor.';
  tips = [];
} else if (n === -20) {
  title = 'Bu sayfa engellendi';
  msg = 'Bu adres engellendi.';
  tips = [];
  ic = 'shield';
}

$('#ic').innerHTML = icon(ic, 64);
$('#title').textContent = title;
document.title = title;
$('#msg').textContent = msg;
$('#url').textContent = target;
for (const t of tips) $('#tips').append(el('li', {}, t));
$('#code').textContent = `Hata kodu: ${code} ${p.get('desc') || ''}`;
$('#retry').onclick = () => {
  if (/^https?:/.test(target)) location.href = target;
  else history.back();
};

// Connection problems fix themselves: when the internet comes back the page opens on its
// own, and while the tab is on screen Rota tries again now and then (10 s, 20 s, 40 s …
// at most every 2 minutes, 8 times).
const NET = [-106, -21, -105, -137, -118, -7, -100, -101, -102, -104, -109, -130, -324];
if (/^https?:/.test(target) && NET.includes(n)) {
  const auto = $('#auto');
  let wait = 10;
  let left = wait;
  let tries = 0;
  const go = () => {
    location.href = target;
  };
  window.addEventListener('online', () => setTimeout(go, 600));
  const show = () => {
    auto.hidden = false;
    auto.textContent = navigator.onLine ? `${left} saniye sonra yeniden denenecek` : 'İnternet gelince sayfa kendiliğinden açılacak';
  };
  show();
  setInterval(() => {
    if (document.hidden || !navigator.onLine) return show();
    left -= 1;
    if (left <= 0) {
      tries += 1;
      if (tries > 8) {
        auto.hidden = true;
        return;
      }
      sessionStorage.setItem('rota-retry', JSON.stringify({ url: target, tries, at: Date.now() }));
      return go();
    }
    show();
  }, 1000);
  // a retry that failed again comes back here: keep counting, wait longer
  try {
    const last = JSON.parse(sessionStorage.getItem('rota-retry') || 'null');
    if (last && last.url === target && Date.now() - last.at < 5 * 60000) tries = last.tries;
  } catch {
    tries = 0;
  }
  wait = Math.min(120, 10 * 2 ** tries);
  left = wait;
  show();
}
