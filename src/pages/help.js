// Help page: what Rota can do and its keyboard shortcuts.
const FEATURES = [
  ['sparkle', 'Komut paleti', 'F2 veya Ctrl+Shift+A ile aç. Açık sekmeleri, yer imlerini, geçmişi ve tüm komutları tek kutudan ara.'],
  ['split', 'Çalışma alanları', 'Kenar çubuğunun üstündeki 🏠 💼 🎓 simgeleri. İş, okul, oyun sekmelerini birbirinden ayır. Sekmeye sağ tıkla → "Çalışma alanına taşı".'],
  ['shield', 'Reklam engelleyici', 'Reklamları ve izleyicileri kendiliğinden engeller. Kalkan simgesinden site site açıp kapatabilirsin.'],
  ['edit', 'Notlar', 'Kenar çubuğundaki kalem simgesi. Bir sayfada yazı seçip sağ tıkla → "Seçili metni notlara ekle".'],
  ['lock', 'Şifreler', 'Giriş yapınca şifreni kaydetmeyi önerir, giriş kutusuna tıklayınca doldurur. Menü → Şifreler.'],
  ['reader', 'Okuma modu', 'F9 ya da adres çubuğundaki kitap simgesi. Reklamsız, sade okuma; yazı boyutu, renk ve sesli okuma.'],
  ['moon', 'Gece modu', 'Ay simgesi. Açık renkli siteleri karartır.'],
  ['split', 'Bölünmüş ekran', 'Ctrl+Shift+E ya da sekmeye sağ tıkla → "Yan yana göster". İki sekmeyi yan yana gör.'],
  ['globe', 'Kenar paneli', 'WhatsApp, Telegram, Instagram gibi siteleri yan tarafta açık tut. + ile kendi siteni ekle.'],
  ['download', 'Eklentiler', 'Menü → Eklentiler. Chrome Web Mağazası’nda bir eklentinin sayfasında sağ alttaki "Rota’ya Ekle" düğmesine bas; açıp kapatma, güncelleme ve kaldırma Eklentiler sayfasında.'],
  ['search', 'Hesap makinesi', 'Adres çubuğuna 12*(3+4) gibi bir işlem yaz, sonuç önerilerde çıkar; seçince panoya kopyalanır.'],
  ['forward', 'Fare hareketleri', 'Sağ tuşu basılı tutup sürükle: sola = geri, sağa = ileri, yukarı = yenile.'],
  ['sparkle', 'Videoyu ayır', 'Bir videonun üstüne gelince çıkan "⧉ Videoyu ayır" düğmesi videoyu küçük pencerede açar.'],
  ['copy', 'Telefona gönder', 'Menü → "Telefona gönder (QR kod)". Kodu telefonla okut, sayfa telefonda açılsın.'],
  ['book', 'PDF ve ekran görüntüsü', 'Menü → "PDF olarak kaydet" ya da Ctrl+Shift+S ile ekran görüntüsü.'],
  ['incognito', 'Gizli pencere', 'Ctrl+Shift+N. Geçmiş, çerez ve şifre kaydedilmez.'],
  ['folder', 'Profiller', 'Ayarlar → Profiller. Her profilin yer imleri, şifreleri ve çerezleri ayrıdır; masaüstüne kısayol koyabilirsin.'],
  ['split', 'Konteyner sekmeler', 'Sekmeye sağ tıkla → "Konteynerde yeniden aç". Aynı sitede iki ayrı hesap; sekmenin altındaki renkli çizgi konteyneri gösterir.'],
  ['lock', 'Çocuk modu', 'Ayarlar → Çocuk modu. PIN, güvenli arama, yetişkin site filtresi ve günlük süre sınırı.'],
  ['sparkle', 'Yapay zekâ', 'Kenar çubuğundaki yıldıza bas: Gemini yan panelde açılır; üstündeki düğmelerle açık sayfayı ya da videoyu özetletebilir, çevirtebilirsin. Seçili metne sağ tıkla → "Yapay zekâ ile". İnternetsiz çalışan yerel yapay zekâyı Ayarlar → Yapay zekâ bölümünden seçebilirsin.'],
  ['search', 'Anlamca arama', 'Ctrl+F, sonra ✦ düğmesi ya da Ctrl+Enter: kelime birebir geçmese de anlamca yakın paragrafları bulur.'],
  ['split', 'Sekmeleri konuya göre grupla', 'Sekmeye sağ tıkla → "Sekmeleri konuya göre grupla": Yazılım, Video, Alışveriş, Okuma… renkli çizgilerle ayrılır.'],
  ['volume', 'YouTube özeti ve çift dilli altyazı', 'Yapay zekâ panelinde "Videoyu özetle"; Menü → Yapay zekâ → "Çift dilli altyazı" ile videonun altında çeviri satırı.'],
  ['globe', 'Cihazlar ve telefon', 'Ayarlar → Cihazlar: iki bilgisayarı kodla eşleştir, sekmeleri ve yer imlerini şifreli paylaş; telefonla QR okutup bilgisayara bağlantı gönder.'],
  ['game', 'Mola', 'Kenar çubuğundaki oyun kolu simgesi: üç mini oyun ve kendi LixGames bağlantıların.'],
  ['download', 'Uygulama olarak yükle', 'Menü → "Bu siteyi uygulama olarak yükle": site kendi penceresinde ve masaüstü simgesiyle açılır.'],
  ['split', 'Sekme grupları', 'Bir sekmeyi başka bir sekmenin ortasına bırak: ikisi aynı grupta toplanır. Grubun adına tıklayınca daralır, çift tıklayınca yeniden adlandırılır.'],
  ['split', '3’lü / 4’lü bölünmüş ekran', 'Bölünmüş ekran açıkken başka bir sekmeye sağ tıkla → "Bölünmüş ekrana ekle". Menü → "Birlikte kaydır" ile sayfalar beraber kayar.'],
  ['search', 'Göz at ve sekme değiştirici', 'Bir bağlantıya Shift ile tıkla: sayfanın ortasında önizleme açılır. Ctrl+Tab: sekmelerin küçük resimleri arasında gez.'],
  ['moon', 'Zen modu', 'Ctrl+Shift+Z: bütün çubuklar gizlenir, yalnızca sayfa kalır. Tekrar basınca geri gelir.'],
  ['copy', 'Araçlar paneli', 'Kenar çubuğundaki Araçlar: pano geçmişi, 25 dakikalık odak zamanlayıcısı (dikkat dağıtan siteler kapanır) ve reklamsız haber akışı (RSS).'],
  ['search', 'Dönüştürücüler', 'Adres çubuğuna "100 usd to try", "50 km to mil", "30 c to f" ya da "rgb(255,0,0) to hex" yaz; sonuç önerilerde çıkar.'],
  ['edit', 'Fosforlu kalem ve notlar', 'Yazı seç, sağ tıkla → "Fosforlu kalemle vurgula": sayfaya döndüğünde yerinde durur. Sağ tık → "Bu sayfayı notlara ekle" bağlantı ve ekran görüntüsüyle not açar.'],
  ['book', 'Ekran görüntüsü düzenleyici', 'Menü → "Ekran görüntüsü al ve düzenle": ok, kalem, çerçeve, yazı ve sansür (bulanıklaştırma), sonra kopyala ya da kaydet.'],
  ['download', 'Hızlı indirme', 'Büyük dosyalar sunucu izin verirse 8 parçada aynı anda iner. Ayarlar → İndirmeler: klasörlere ayırma, WebP dönüştürme, bitince uyku/kapanma; İndirilenler sayfasında zamanlanmış indirme.'],
  ['volume', 'Kayıt stüdyosu', 'Sayfaya sağ tıkla → "Bu sekmeyi kaydet": sekmenin görüntüsü ve sesi MP4 olarak (ya da yalnız ses) kaydedilir.'],
  ['sparkle', 'Makrolar ve kısayollar', 'Ayarlar → Makrolar: birkaç siteyi tek F2 komutuyla açıp yan yana diz. Ayarlar → Kısayollar ve hareketler: her komuta kendi tuşunu ver, fare hareketlerini değiştir, Vim modunu aç.'],
  ['search', 'Geliştirici araçları', 'Sekmeye sağ tıkla → "Kendini farklı tanıt" (iPhone, Android…) ya da "Bağlantı hızını sınırla". Kilit menüsü: çerez/depolama düzenleyici, "Bu site ne ile yapılmış?", siteye özel betik. JSON yanıtları ağaç olarak açılır.'],
  ['duo', 'Atlas & Luna', 'Atlas & Luna asistanı açıkken Rota onu kendiliğinden bulur: komutları F2 paletinde ve sağ tık menüsünde, yorumları yan paneldeki Atlas & Luna balonlarında. Ayarlar → Sistem’den izinlerini seç.'],
  ['sparkle', 'Araştırma masası', 'F2 → "Sekmeleri yapay zekâ ile karşılaştır" ya da bir sekme grubuna sağ tıkla: seçtiğin sekmeler yerel yapay zekâyla tek tabloda karşılaştırılır. Bir resme sağ tıkla → "Bu görseli AI ile analiz et" (görsel modeli gerekir).'],
  ['shelf', 'Raf ve öğe gizleyici', 'Kenar çubuğundaki Raf’a resim, bağlantı ve metin sürükle; PDF ya da ZIP olarak dışa aktar. Sayfaya sağ tıkla → "Öğe gizleyici": sinir bozucu kutuya tıkla, o sitede hep gizli kalsın. Resimdeki QR kodu sağ tıkla → "Görseldeki QR kodu oku".'],
  ['moon', 'Patron tuşu', 'Ctrl+Alt+H: bütün Rota pencerelerini gizler ve sesini keser; tekrar basınca geri gelir.'],
  ['download', 'Yedekleme', 'Ayarlar → Yedekleme. Her şeyi şifreli tek bir .rota dosyasına kaydet, başka bilgisayarda geri yükle.'],
  ['volume', 'Şu an çalan', 'Bir sekmede müzik/video çalınca araç çubuğunda nota simgesi çıkar: oradan duraklat, sesi kapat ya da sekmeye git.'],
  ['search', 'Hızlı arama kısayolları', 'Adres çubuğuna "!y kedi" yaz: YouTube’da arar. !w Vikipedi, !i görseller, !m harita, !t çeviri, !e Ekşi Sözlük, !ty Trendyol, !hb Hepsiburada, !a Amazon, !gh GitHub, !r Reddit, !x X, !s Spotify.'],
  ['reader', 'Okuma listesi', 'Menü → "Okuma listesine ekle" ya da bağlantıya sağ tıkla. Listeye kenar çubuğundaki kitap simgesinden ulaş.'],
  ['folder', 'Kayıtlı oturumlar', 'Menü → Kayıtlı oturumlar. Açık sekmeleri bir adla kaydet, sonra tek tıkla hepsini yeniden aç.'],
  ['history', 'Son kapatılanlar', 'Menü → Son kapatılanlar: yanlışlıkla kapattığın sekmeyi listeden seçip geri aç.'],
  ['book', 'PDF görüntüleyici', 'PDF bağlantıları indirilmek yerine sekmede açılır.'],
  ['shield', 'Açılır pencere engelleyici', 'Sen tıklamadan açılan pencereler engellenir. Kalkan simgesinden "Engellenen pencereyi aç" diyebilirsin.'],
  ['shield', 'Çerez uyarısı gizleme', '"Çerezleri kabul et" kutuları gösterilmez (Ayarlar → Gizlilik).'],
  ['lock', 'Güçlü şifre oluşturucu', 'Kayıt olurken şifre kutusuna sağ tıkla → "Güçlü şifre oluştur ve doldur".'],
  ['globe', 'Seçili metni çevir', 'Bir yazıyı seç, sağ tıkla → "Seçili metni çevir".'],
  ['edit', 'Adres çubuğunda yapıştır ve git', 'Adres çubuğuna sağ tıkla → "Yapıştır ve git".'],
  ['forward', 'Orta tuşla kaydırma', 'Sayfada fare tekerleğine basıp fareyi oynat: sayfa kendiliğinden kayar.'],
  ['lock', 'Site bilgisi', 'Adres çubuğundaki kilit simgesine tıkla: o sitenin izinleri, reklam koruması ve verilerini silme.'],
  ['split', 'Sekme önizlemesi', 'Fareyle bir sekmenin üstünde bekle: sayfanın küçük resmi çıkar.'],
  ['sparkle', 'Otomatik küçük ekran ve video hızı', 'Video çalan sekmeden çıkınca video küçük pencerede devam eder. Videonun üstündeki düğmeyle hızı 1x / 1.25x / 1.5x / 2x yap.'],
  ['globe', 'Hava durumu', 'Ayarlar → Temalar → şehrini yaz; yeni sekmede hava durumu görünür.'],
  ['book', 'Tam sayfa ekran görüntüsü', 'Menü → "Tam sayfa ekran görüntüsü": sayfanın tamamını, aşağısı dahil tek resim yapar.'],
];

const KEYS = [
  ['Ctrl+T', 'Yeni sekme'], ['Ctrl+W', 'Sekmeyi kapat'], ['Ctrl+Shift+T', 'Son kapatılan sekmeyi geri aç'],
  ['Ctrl+Tab / Ctrl+Shift+Tab', 'Sonraki / önceki sekme'], ['Ctrl+1 … Ctrl+9', 'O sıradaki sekmeye git'],
  ['Ctrl+L / Alt+D / F6', 'Adres çubuğuna git'], ['Ctrl+K', 'Arama yap'], ['Ctrl+Enter', '"rota" yazınca www.rota.com aç'],
  ['F2 / Ctrl+Shift+A', 'Komut paleti'], ['F5 / Ctrl+R', 'Yenile'], ['Ctrl+F5 / Ctrl+Shift+R', 'Önbelleği atlayarak yenile'],
  ['Alt+Sol / Alt+Sağ', 'Geri / ileri'], ['Alt+Home', 'Ana sayfa'], ['Ctrl+F', 'Sayfada bul'], ['F3', 'Sonrakini bul'],
  ['Ctrl+D', 'Yer imi ekle / kaldır'], ['Ctrl+Shift+B', 'Yer imleri çubuğunu göster / gizle'], ['Ctrl+Shift+O', 'Yer imi yöneticisi'],
  ['Ctrl+H', 'Geçmiş'], ['Ctrl+J', 'İndirilenler'], ['Ctrl+N', 'Yeni pencere'], ['Ctrl+Shift+N', 'Yeni gizli pencere'],
  ['Ctrl++ / Ctrl+- / Ctrl+0', 'Yakınlaştır / uzaklaştır / sıfırla'], ['Ctrl+P', 'Yazdır'], ['F9', 'Okuma modu'],
  ['Ctrl+Shift+E', 'Bölünmüş ekran'], ['Ctrl+Shift+V', 'Videoyu ayır'], ['Ctrl+Shift+S', 'Ekran görüntüsü'],
  ['F11', 'Tam ekran'], ['F12', 'Geliştirici araçları'], ['Ctrl+Shift+Delete', 'Tarama verilerini temizle'], ['F1', 'Bu sayfa'],
];

const q = el('input', { type: 'search', id: 'q', placeholder: 'Yardımda ara' });
const feats = el('div', { class: 'grid' });
const table = el('table');
$('#page').append(
  pageHead('Yardım', q),
  el('div', { class: 'card' }, el('h2', {}, 'Neler yapabilirsin?'), feats),
  el('div', { class: 'card' }, el('h2', {}, 'Klavye kısayolları'), table),
);

function keys(text) {
  const span = el('span');
  text.split(/( \/ | … )/).forEach((part) => {
    if (part === ' / ' || part === ' … ') span.append(part);
    else span.append(el('kbd', {}, part));
  });
  return span;
}

function render() {
  const term = q.value.toLocaleLowerCase('tr');
  const hit = (...t) => !term || t.join(' ').toLocaleLowerCase('tr').includes(term);
  feats.textContent = '';
  for (const [ic, title, text] of FEATURES) {
    if (hit(title, text)) feats.append(el('div', { class: 'feat' }, el('h3', { html: icon(ic, 18) }, title), el('p', {}, text)));
  }
  table.textContent = '';
  for (const [k, what] of KEYS) {
    if (hit(k, what)) table.append(el('tr', {}, el('td', {}, keys(k)), el('td', {}, what)));
  }
}

q.addEventListener('input', render);
render();
