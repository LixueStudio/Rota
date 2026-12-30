// Release notes, newest first. Shown once after each update (and from the F2 palette).
const RELEASES = [
  {
    version: '2.8.0',
    date: '2026-12',
    groups: [
      ['Açılış ekranı', [
        'Rota artık LIXUE Studio ekranıyla açılıyor; tıklayınca ya da yazmaya başlayınca hemen geçer',
        'İstemezsen: Ayarlar → Genel → Açılış ekranı',
      ]],
      ['Adres çubuğu', [
        'Rota açılır açılmaz adres çubuğuna yazabilirsin; yarım kalan yazı başka pencereye geçince silinmez',
      ]],
    ],
  },
  {
    version: '2.7.4',
    date: '2026-12',
    groups: [
      ['Güvenlik ve bakım', [
        'Reklam engelleyici ve eklenti desteği güncellendi',
        'Telefon eşlikçisi sayfasına ek koruma',
      ]],
    ],
  },
  {
    version: '2.7.3',
    date: '2026-12',
    groups: [
      ['Kaldırma', [
        'Rota’yı kaldırırken “verilerin de silinsin mi?” diye soruyor; hayır dersen her şey durur',
      ]],
    ],
  },
  {
    version: '2.7.2',
    date: '2026-12',
    groups: [
      ['İlk beta', [
        'Bir sorun görürsen Ayarlar → Rota hakkında → Hata bildir',
      ]],
    ],
  },
  {
    version: '2.7.1',
    date: '2026-12',
    groups: [
      ['Yeni simge', [
        'Rota’nın artık bir pusulası var: masaüstünde, görev çubuğunda ve sayfalarda',
        'Renk teması artık Ayarlar ve öteki Rota sayfalarının zeminini de boyuyor',
      ]],
      ['Gemini yan panelde', [
        'Kenar çubuğundaki yıldıza bas, Gemini açılsın; indirme ya da kurulum yok',
        'Panelin üstündeki düğmeler açık sayfayı ya da videoyu özetletir, çevirtir, basitçe anlattırır',
        'İnternetsiz çalışan yerel yapay zekâ Ayarlar → Yapay zekâ bölümünde duruyor',
      ]],
      ['Yan paneller', [
        'WhatsApp gibi siteler panele sığmayıp kenardan kesiliyordu; artık panele göre küçülüyor',
        'Panelle sayfanın arasındaki çizgiyi sürükleyerek paneli genişletebilirsin; çift tıklayınca eski haline döner',
      ]],
      ['Sade ayarlar', [
        'Ayarlar 9 bölüme ayrıldı, arama kutusu eklendi; az kullanılanlar “Gelişmiş” altında kapalı duruyor',
      ]],
    ],
  },
  {
    version: '2.6.0',
    date: '2026-12',
    groups: [
      ['Yapay zekâ tek tuşla', [
        'Yapay zekâ artık başka bir program istemiyor: panelde “Kur”a bas, gerisini Rota yapıyor. İndirme yarıda kalırsa kaldığı yerden sürer',
        'Kurulduktan sonra internetsiz çalışır, kullanılmadığında bellekten tamamen çıkar',
      ]],
      ['Güvenlik', [
        'Chromium güncellendi; bilinen güvenlik açıkları kapandı',
        'Kayıtlı şifreler yalnızca kutuya gerçekten tıkladığında dolduruluyor; siteler sahte tıklamayla açılır pencere açamıyor',
        'E-posta, Zoom, WhatsApp gibi başka program açan bağlantılar artık çalışıyor ve her seferinde sana soruyor',
      ]],
      ['Düzeltmeler', [
        'Seçtiğin arayüz dili ve yapay zekâ modeli Rota kapanınca unutuluyordu',
        '“Neler yeni” sayfası her açılışta yeniden çıkıyordu',
      ]],
    ],
  },
  {
    version: '2.5.2',
    date: '2026-12',
    groups: [
      ['Sayfa değişince haber ver', [
        'Bir sayfada boş yere sağ tıkla → “Bu sayfayı izle”: Rota sayfayı arka planda ara ara kontrol eder, yeni bir şey eklenince haber verip neyin eklendiğini gösterir (duyurular, not sayfaları, stok, ilanlar)',
        'Yalnızca bir bölümü izlemek için o bölümü seçip sağ tıkla → “Bu bölümü izle”; listeyi Menü → İzlenen sayfalar’da bulursun',
      ]],
      ['Çok sekmeyle rahat', [
        'Sekmeler sığmayınca çubukta “+5” gibi kaç sekmenin görünmediği yazar; tıklayınca bütün sekmelerin listesi açılır',
      ]],
    ],
  },
  {
    version: '2.5.1',
    date: '2026-12',
    groups: [
      ['Kaldığın yerden devam', [
        'Herhangi bir sitede 3 dakikadan uzun bir videoyu yarıda bırakırsan, geri dönünce “Kaldığın yerden devam et” düğmesi çıkıyor (ders videoları için birebir)',
      ]],
      ['Site kullanım süreleri', [
        'Menü → Site kullanım süreleri: bugün ve son 7 günde hangi sitede ne kadar vakit geçirdiğin (yalnızca bu bilgisayarda; gizli pencereler sayılmaz)',
        'İstediğin siteye günlük süre sınırı koyabilirsin; süre dolunca Rota haber verip sekmeyi kapatmayı öneriyor',
      ]],
      ['Küçük eklemeler', [
        'Sekme önizleme kartında o sekmenin ne kadar bellek kullandığı yazıyor',
        'Resimlere sağ tıkla → “Bu görseli Google’da ara”; seçili metne sağ tıkla → “Sesli oku”',
      ]],
    ],
  },
  {
    version: '2.5.0',
    date: '2026-12',
    groups: [
      ['Sekmeyi ertele', [
        'Bir sekmeye sağ tıkla → “Sonra hatırlat”: sekme kapanır, seçtiğin zamanda (1 saat sonra, bu akşam, yarın sabah, haftaya) kendiliğinden geri açılır',
        'Menü → Ertelenen sekmeler sayfasından hepsini görüp istediğini hemen açabilirsin',
      ]],
      ['Kolaylıklar', [
        'Bir siteyi büyütüp küçültünce Rota onu bir dahaki sefere aynı boyutta açıyor',
        'Adres çubuğuna tıklayınca panoda bir bağlantı varsa “Kopyaladığın bağlantıya git” önerisi çıkıyor',
        'Arka plandaki bir sekme çok fazla bellek kullanırsa haber veriliyor; “Uyut” ile tek tıkla rahatlatabilirsin',
        'Sekme menüsünde “Diğer sekmelerin sesini kapat”, komut paletinde “Sayfanın adresini kopyala”',
      ]],
      ['Düzeltmeler', [
        'Pano geçmişi, ekran görüntüsünü panoya kopyalama ve “yapıştır ve git” yeni Electron sürümünde sessizce çalışmıyordu',
        'Şifre kopyalandıktan 30 saniye sonra panodan silinmiyordu',
      ]],
    ],
  },
  {
    version: '2.4.9',
    date: '2026-12',
    groups: [
      ['Yazı kurtarma', [
        'Sitelerdeki kutulara yazdığın uzun metinler bir hafta saklanıyor; sayfa kapanır ya da çökerse aynı kutuya dönünce “Yazını geri yükle” düğmesi çıkıyor',
        'Menü → Kurtarılan yazılar sayfasında hepsi aranabiliyor, kopyalanabiliyor ve silinebiliyor (gizli pencerede hiçbir şey saklanmaz)',
      ]],
      ['Pil ve tema', [
        'Pil tasarrufu: dizüstü bilgisayar pille çalışırken arka plandaki sekmeler 5 dakikada uyuyor, yeni sekmedeki hareketli arka plan duruyor',
        'Yeni tema seçeneği “Güneşe göre”: gündüz açık, güneş batınca koyu',
      ]],
      ['Bağlantı', [
        'İnternet kesilince açılamayan sayfa, bağlantı gelince kendiliğinden açılıyor; arada birkaç kez kendisi yeniden deniyor',
      ]],
    ],
  },
  {
    version: '2.4.8',
    date: '2026-12',
    groups: [
      ['Yükleme çubuğu ve “Geri al”', [
        'Sayfa yüklenirken adres çubuğunun altında ince bir çubuk ilerliyor',
        'Bir sekmeyi kapatınca “Sekme kapatıldı · Geri al” çıkıyor; tıklayınca sekme yerine geri geliyor',
        'İkisi de Ayarlar → Görünüm’den kapatılabilir',
      ]],
      ['Düzeltmeler', [
        'Her güncellemeden sonra bir “Neler yeni?” sekmesi daha ekleniyordu; artık tek sekme kalıyor',
      ]],
    ],
  },
  {
    version: '2.4.7',
    date: '2026-12',
    groups: [
      ['Geri / ileri geçişi ve hava durumlu gökyüzü', [
        'Geri ya da ileri gidince sayfa geldiği yönden kayarak açılıyor (Ayarlar → Görünüm’den kapatılabilir)',
        'Canlı gökyüzü hava durumunu gösteriyor: yağmur, kar, fırtına şimşekleri, sis ve kapalı hava',
        'Hava durumu için şehir seçiliyse güneş o şehrin gerçek doğuş ve batış saatini izliyor',
        'Çok sekme açıkken sekme çubuğu fare tekerleğiyle kayıyor, etkin sekme hep görünür kalıyor (önceden sağdaki sekmeler kayboluyordu)',
        'Canlı gökyüzünde güneş, ay ve yıldızlar görünmüyordu',
      ]],
    ],
  },
  {
    version: '2.4.6',
    date: '2026-11',
    groups: [
      ['Sekme sürükleme, okuma modu ve gökyüzü', [
        'Sürüklenen sekmenin nereye düşeceği gösteriliyor, sekmeler yeni yerlerine kayarak geçiyor',
        'Okuma modu: ilerleme çubuğu, kalan süre, içindekiler, satır aralığı ve kaldığın yerden devam',
        'Sesli okuma paragraf paragraf ilerliyor, okunan yer vurgulanıyor; duraklatma ve hız ayarı var',
        'Yeni sekmeye günün saatine göre değişen canlı gökyüzü arka planı eklendi',
      ]],
    ],
  },
  {
    version: '2.4.5',
    date: '2026-11',
    groups: [
      ['Sekmeler ve kenar paneli', [
        'Sekme önizlemesi yenilendi: daha büyük resim, uyuyan sekmelerde de son görüntü, ses ve grup bilgisi',
        'Önizleme açıkken sekmeler arasında gezinince kart anında geçiyor',
        'Kenar paneli kayarak açılıp kapanıyor',
      ]],
    ],
  },
  {
    version: '2.4.4',
    date: '2026-11',
    groups: [
      ['Animasyonlar', [
        'Etkin sekmenin altında yeni sekmeye kayan renkli çizgi',
        'Yaylı bildirimler, yer imi yıldızında küçük patlama, sayfa yüklenince simgenin belirmesi',
        'Ayarlar ve iç sayfalarda kartların sırayla gelişi, yaylı anahtarlar ve düğmeler',
        'Yeni sekmede kısayolların dalga gibi gelişi, komut paletinin yumuşak açılışı',
      ]],
    ],
  },
  {
    version: '2.4.3',
    date: '2026-11',
    groups: [
      ['Eklentiler', [
        'Eklenti ağ kuralları daha az bellek kullanıyor (uBlock Origin Lite ile yaklaşık 10 MB daha az)',
      ]],
    ],
  },
  {
    version: '2.4.2',
    date: '2026-11',
    groups: [
      ['Eklentiler', [
        'uBlock Origin Lite gibi engelleyiciler artık gerçekten engelliyor: eklentilerin ağ kuralları Rota tarafından uygulanıyor',
        'Arka planı “browser” API’sini kullanan eklentiler (uBlock Origin Lite vb.) artık çökmüyor',
      ]],
    ],
  },
  {
    version: '2.4.1',
    date: '2026-11',
    groups: [
      ['Güvenlik', [
        'Köprüye ilk kez bağlanan program için izin sorusu (Ayarlar → Sistem’den sıfırlanır)',
        'Raf’a yalnızca web adreslerinden resim eklenir',
        'Öğe gizleyici kuralları güvenlik süzgecinden geçer',
      ]],
    ],
  },
  {
    version: '2.4.0',
    date: '2026-11',
    groups: [
      ['Eklentiler ve asistan', [
        'Rota’nın kendi Chrome eklenti kurucusu: mağazada "Rota’ya Ekle", imza denetimi, açma / kapatma, güncelleme',
        'Atlas & Luna köprüsü: kendiliğinden bağlanır, komutları palete ve sağ tık menüsüne canlı eklenir',
      ]],
      ['Yapay zekâ ve araçlar', [
        'Araştırma masası: sekmeleri ya da bir sekme grubunu tek tabloda karşılaştırma',
        'Görseli yapay zekâ ile analiz etme (qwen3-vl, gemma3 gibi görsel modelleriyle)',
        'Kütüphanesiz QR kod okuyucu: resimden ya da ekrandan',
        'Raf: resim, bağlantı ve metinleri biriktir, PDF / ZIP olarak dışa aktar',
        'Öğe gizleyici: sinir bozucu kutuları site bazında kalıcı olarak gizleme',
      ]],
      ['Taşınma ve güvenlik', [
        'Tek tıkla içe aktarma: yer imleri, geçmiş, açık sekmeler ve şifreler (Chrome, Edge, Opera, Brave, Firefox)',
        'Oturum, sekme grupları ve çalışma alanları 30 saniyede bir sessizce yedeklenir',
      ]],
    ],
  },
  {
    version: '2.3.0',
    date: '2026-11',
    groups: [
      ['İndirme ve medya', [
        '8 parçalı hızlı indirme (duraklat / devam), türüne göre klasörlere ayırma',
        'Zamanlanmış indirme, indirmeler bitince uyku ya da kapanma',
        'WebP resimleri PNG / JPG olarak kaydetme',
        'Sayfadaki bütün resim ve videoları listeleyip toplu indirme',
        'YouTube’da sponsor ve giriş bölümlerini atlama (SponsorBlock)',
        'Küçük ekranda ileri / geri sarma, sekmenin görüntüsünü ve sesini kaydetme',
        'Araçlar panelinde internet hız testi ve canlı ping',
      ]],
      ['Güç kullanıcısı ve geliştirici', [
        'F2 makroları: birkaç siteyi tek komutla bölünmüş ekrana dizme',
        'Siteye özel kullanıcı betikleri (JavaScript)',
        'JSON / YAML görüntüleyici',
        'Mobil görünüm (iPhone, Android, iPad, Googlebot) ve ağ hızı simülasyonu (3G, çevrimdışı)',
        'Çerez ve yerel depolama düzenleyici, site teknolojisi dedektörü',
        'Kısayol düzenleyici, Vim modu, fare hareketlerini özelleştirme',
        'Tema mağazası (GitHub tabanlı)',
        'Her derlemeden önce açılış süresi ve bellek raporu',
      ]],
    ],
  },
  {
    version: '2.2.0',
    date: '2026-11',
    groups: [
      ['Sekmeler', [
        'Adlı, renkli ve daraltılabilir sekme grupları; sekmeyi sekmenin üstüne bırakarak yığınlama',
        'Uzun süre bakılmayan sekmelerin otomatik arşivlenmesi, site bazlı uyutma kuralları',
        'Sabit sekmeler Ctrl+W ile kapanmaz, kopya sekme bulucu',
        '3’lü ve 4’lü bölünmüş ekran, birlikte kaydırma',
        'Shift+tık ile göz atma penceresi, Ctrl+Tab ile görsel sekme değiştirici',
        'Sekme ses yükseltici (%300’e kadar)',
      ]],
      ['Görünüm', [
        'Özel CSS (arayüz ve siteler), Zen modu (Ctrl+Shift+Z)',
        'Adres çubuğunu alta alma, animasyon hızı, ince kaydırma çubukları',
        'Siteye göre araç çubuğu rengi, gece modunda site istisnası',
        'Yeni sekmede sürükle-bırak bileşenler: yapılacaklar, döviz kurları; canlı ve video arka plan',
      ]],
      ['Araçlar', [
        'Ekran görüntüsü düzenleyici, renk seçici',
        'Araçlar paneli: pano geçmişi, odak zamanlayıcısı ve site engelleyici, RSS okuyucu',
        'Adres çubuğunda döviz, birim, sıcaklık ve renk kodu dönüştürücü',
        'Fosforlu kalem, form doldurma profili, zengin metinli notlar ve sayfadan not',
        'Fiyat geçmişi, geçmiş zaman çizelgesi, çevrimdışı kaydetme (.mhtml)',
        'PDF’te çizim / imza, dokunmatik yüzeyle geri-ileri, özel arama kısayolları, önbellek sınırı',
      ]],
    ],
  },
  {
    version: '2.1.0',
    date: '2026-11',
    groups: [
      ['Yerel yapay zekâ (Ollama, internetsiz)', [
        'Kenar panelinde yapay zekâ: sayfayı özetle, çevir, sayfa hakkında soru sor',
        'Seçili metne sağ tık: Özetle, Resmileştir, Kodu açıkla, Dilbilgisini düzelt',
        'Hazır komut kütüphanesi; kendi komutlarını kaydet',
        'Anlamca arama: Ctrl+F’de kelime birebir geçmese de yakın paragraflar',
        'Sekmeleri konuya göre otomatik grupla ve renklendir',
        'YouTube videosunu altyazısından özetle, çift dilli altyazı',
        'Sayfayı arka planda sesli okuma, düzeni bozmadan tam sayfa çeviri',
      ]],
      ['Lixue ekosistemi', [
        'Elnira köprüsü: Elnira, Rota’da sekme açıp açık sekmeleri özetletebilir',
        'Kod bloklarında “NOVA’da aç” düğmesi',
        'Mola çekmecesi: üç mini oyun ve LixGames bağlantıları',
        'Sistem vurgu rengini izleyen tema (Windows ve LIXUX / KDE Plasma)',
      ]],
      ['Cihazlar ve uygulamalar', [
        'Yerel ağda uçtan uca şifreli sekme ve yer imi eşitleme (sunucusuz)',
        'Telefon eşlikçisi: QR okut, telefondan bilgisayara bağlantı gönder',
        'Siteleri masaüstü uygulaması olarak yükle',
        'Oyun modu: tam ekran oyun açıkken arka plan sekmeleri uyur',
        'Widevine (Netflix, Disney+) için hazırlık',
      ]],
    ],
  },
  {
    version: '2.0.0',
    date: '2026-11',
    groups: [
      ['Gizlilik ve güvenlik', [
        'Bağlantılardaki takip parametreleri (utm, fbclid, gclid…) otomatik temizlenir',
        'Parmak izi koruması: canvas, WebGL ve ses parmak izleri her sitede farklı görünür',
        'WebRTC IP sızıntısı koruması, yerel ağ (modem, yazıcı) koruması, kripto madenci kalkanı',
        'Sıkı HTTPS modu ve şifreli DNS (Cloudflare, Quad9, Google, AdGuard, aile filtresi)',
        'İzinler 15 dakikalığına ya da yalnız bu oturum için verilebilir',
        'Kopyalanan şifreler 30 saniye sonra panodan silinir',
        'İstediğin sitelerin çerezleri sekme kapanınca silinir',
        'İndirilen dosyaların SHA-256 özeti indirmeler sayfasında',
      ]],
      ['Aile ve profiller', [
        'Profiller: iş, okul, kardeş… her biri tamamen ayrı, aynı anda açık olabilir',
        'Konteyner sekmeler: aynı sitede iki ayrı hesap (İş, Kişisel, Alışveriş, Banka)',
        'Çocuk modu: PIN, zorunlu güvenli arama, yetişkin site filtresi, günlük süre sınırı',
      ]],
      ['Uygulama', [
        'Sistem tepsisinde arka planda çalışma, patron tuşu (Ctrl+Alt+H)',
        'Çökme sonrası sekmeler otomatik geri gelir',
        'Donanım hızlandırma anahtarı',
        'Chrome, Edge, Brave, Opera ve Firefox’tan yer imi + geçmiş, Firefox’tan açık sekme, CSV ile şifre aktarımı',
        'Şifreli .rota yedek dosyası',
        'Karşılama sihirbazı ve bu sayfa',
        'Taşınabilir (kurulumsuz) zip sürümü',
        'Türkçe, English, Deutsch, Español',
      ]],
    ],
  },
  {
    version: '1.1.0',
    date: '2026-11',
    groups: [
      ['Öne çıkanlar', [
        'Açılır pencere engelleyici, sekme önizleme kartları, otomatik resim-içinde-resim',
        'Şifre üreteci, seçili metni çevirme, sekmeyi yeni pencereye taşıma',
        'Yeni sekmede en çok ziyaret edilenler ve hava durumu',
      ]],
    ],
  },
];

async function render() {
  const info = await rota.call('app:info');
  $('#page').append(pageHead('Neler yeni?'));
  for (const r of RELEASES) {
    const box = el('div', { class: 'card rel' },
      el('h2', {}, `Rota ${r.version}`, el('small', {}, r.date), r.version === info.version ? el('span', { class: 'tag' }, 'şu an kullandığın') : null));
    for (const [title, items] of r.groups) {
      box.append(el('div', { class: 'grp' }, el('b', {}, title), el('ul', {}, ...items.map((t) => el('li', {}, t)))));
    }
    $('#page').append(box);
  }
}

render();
