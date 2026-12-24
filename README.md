# Rota Tarayıcı (Beta)

Windows için ücretsiz, açık kaynaklı, Türkçe bir internet tarayıcısı. Chromium (Electron) üzerine kurulu.

> **Bu bir beta sürümdür.** Hatalar olabilir. Bulduklarını [destek sayfasından](https://lixuestudio.netlify.app/destek.html) yazabilirsin.

## İndir

[Son sürüm](https://github.com/LixueStudio/Rota/releases/latest) sayfasında iki seçenek var:

- **Rota-Setup-…exe**: bilgisayara kurar, yeni sürüm çıkınca kendini günceller.
- **Rota-…-win.zip**: kurulum istemez. "Tümünü ayıkla" de, klasördeki `Rota.exe`'yi aç.

64 bit Windows 10 ya da 11 gerekir. Windows "bilgisayarınızı korudu" derse: "Ek bilgi" → "Yine de çalıştır". Rota'nın ücretli bir geliştirici imzası olmadığı için bu uyarı çıkar.

## Neler var?

- Reklam ve izleyici engelleme, çerez uyarılarını gizleme, parmak izi koruması
- WhatsApp, Telegram, Instagram ve Google Gemini için yan paneller
- Sekme grupları, çalışma alanları, bölünmüş ekran, dikey sekmeler, uyuyan sekmeler
- Okuma modu, gece modu, video ayırma, sayfa çevirisi
- Chrome Web Mağazası'ndan eklenti kurma (her eklenti çalışmayabilir)
- Şifre yöneticisi, şifreli yedek, profiller, çocuk modu
- İsteğe bağlı, internetsiz çalışan yerel yapay zekâ (2,1 GB, bir kez iner; modelin kendi lisansı ticari kullanıma izin vermez)
- 6 renk teması; Türkçe, İngilizce, Almanca ve İspanyolca arayüz

## Bilmen gerekenler

- Gemini düğmeleri sayfanın metnini Google'a gönderir; Rota ilk kullanımda sorar.
- VPN düğmesi için bilgisayarda Cloudflare WARP kurulu olmalı.
- Netflix ve Disney+ gibi korumalı yayınlar bu sürümde oynamaz.
- Güvenliği bağımsız bir kurum tarafından denetlenmedi.

## Kaynaktan çalıştırma

```
npm install
npm start
```

Kurulum dosyası ve ZIP için: `npm run dist`

## Lisans

GNU GPL 3.0 ya da sonrası; tam metin [LICENSE](LICENSE) dosyasında. Copyright © 2026 Lixue

| Kullanılan kütüphane | Lisans |
| --- | --- |
| Electron / Chromium | MIT / BSD |
| electron-chrome-extensions | GPL-3.0 |
| @ghostery/adblocker | MPL-2.0 |
| @mozilla/readability | Apache-2.0 |
| tldts-experimental, electron-updater, qrcode | MIT |
