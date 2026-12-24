// Native menus: the main menu, tab menu, page right-click menu and the shield menu.
const { Menu, clipboard } = require('electron');
const data = require('./data');
const shields = require('./shields');
const passwords = require('./passwords');
const extensions = require('./extensions');
const warp = require('./warp');
const tt = require('./tabtools');

let cmd = null; // command table from main.js

function setCommands(c) {
  cmd = c;
}

// Menus open at the mouse pointer. Passing x/y from the page drifts on scaled
// (125% / 150%) Windows displays, the pointer position is always right.
function popup(template, bw) {
  const menu = Menu.buildFromTemplate(template);
  menu.popup({ window: bw.win });
}

function acc(key) {
  return { accelerator: key, registerAccelerator: false };
}

function mainMenu(bw, pos) {
  const tab = bw.active;
  const s = data.getSettings();
  const zoom = tab && tab.wc ? Math.round(tab.wc.getZoomFactor() * 100) : 100;
  popup([
    { label: 'Yeni sekme', ...acc('Ctrl+T'), click: () => bw.newTab() },
    { label: 'Yeni pencere', ...acc('Ctrl+N'), click: () => cmd.newWindow(false) },
    { label: 'Yeni gizli pencere', ...acc('Ctrl+Shift+N'), click: () => cmd.newWindow(true) },
    { type: 'separator' },
    { label: 'Geçmiş', ...acc('Ctrl+H'), click: () => cmd.openInternal(bw, 'history') },
    { label: 'İndirilenler', ...acc('Ctrl+J'), click: () => cmd.openInternal(bw, 'downloads') },
    ...(bw.isPrivate || s.textRescue === false ? [] : [{ label: 'Kurtarılan yazılar', click: () => cmd.openInternal(bw, 'drafts') }]),
    ...(bw.isPrivate ? [] : [{ label: 'Ertelenen sekmeler', click: () => cmd.openInternal(bw, 'snoozed') }]),
    ...(bw.isPrivate ? [] : [{ label: 'İzlenen sayfalar', click: () => cmd.openInternal(bw, 'watched') }]),
    ...(bw.isPrivate || s.siteTime === false ? [] : [{ label: 'Site kullanım süreleri', click: () => cmd.openInternal(bw, 'usage') }]),
    {
      label: 'Yer imleri',
      submenu: [
        { label: 'Bu sayfayı yer imlerine ekle', ...acc('Ctrl+D'), click: () => cmd.toggleBookmark(bw) },
        { label: 'Yer imleri çubuğunu göster', type: 'checkbox', checked: s.bookmarksBar, ...acc('Ctrl+Shift+B'), click: () => data.setSettings({ bookmarksBar: !s.bookmarksBar }) },
        { label: 'Yer imi yöneticisi', ...acc('Ctrl+Shift+O'), click: () => cmd.openInternal(bw, 'bookmarks') },
        { label: 'Başka tarayıcıdan içe aktar…', click: () => cmd.openInternal(bw, 'settings', '#import') },
      ],
    },
    {
      label: 'Son kapatılanlar',
      enabled: bw.closedTabs.length > 0,
      submenu: bw.closedTabs.length
        ? [
          { label: 'Son kapatılan sekmeyi aç', ...acc('Ctrl+Shift+T'), click: () => bw.reopenClosed() },
          { type: 'separator' },
          ...bw.closedTabs.map((c, i) => ({ label: trim(c.title || c.url), click: () => bw.reopenClosed(i) })).reverse().slice(0, 12),
        ]
        : [{ label: '(boş)', enabled: false }],
    },
    { type: 'separator' },
    {
      label: `Yakınlaştırma (%${zoom})`,
      submenu: [
        { label: 'Yakınlaştır', ...acc('Ctrl+Plus'), click: () => cmd.zoom(bw, 1) },
        { label: 'Uzaklaştır', ...acc('Ctrl+-'), click: () => cmd.zoom(bw, -1) },
        { label: 'Sıfırla', ...acc('Ctrl+0'), click: () => cmd.zoom(bw, 0) },
      ],
    },
    { label: 'Komut paleti / sekme ara…', ...acc('F2'), click: () => cmd.palette(bw) },
    { label: 'Sayfada bul…', ...acc('Ctrl+F'), click: () => cmd.find(bw) },
    { label: 'Yazdır…', ...acc('Ctrl+P'), click: () => cmd.print(bw) },
    { label: 'PDF olarak kaydet', click: () => cmd.savePdf(bw) },
    { label: 'Telefona gönder (QR kod)', click: () => cmd.sendToPhone(bw) },
    { label: 'Bu siteyi uygulama olarak yükle', click: () => cmd.installApp(bw) },
    { type: 'separator' },
    { label: 'Okuma modu', ...acc('F9'), click: () => cmd.reader(bw) },
    { label: 'Sayfayı Türkçeye çevir', click: () => cmd.translate(bw) },
    {
      label: 'Yapay zekâ',
      submenu: [
        { label: 'Yapay zekâ paneli', click: () => cmd.aiPanel(bw) },
        { label: 'Sayfayı özetle', click: () => cmd.aiAsk(bw, 'summarize') },
        { label: 'Açık sekmelerimi özetle', click: () => cmd.aiAsk(bw, 'tabs') },
        { label: 'Sayfayı sesli oku / durdur', click: () => cmd.readAloud(bw) },
        { label: 'Çift dilli altyazı (YouTube)', click: () => cmd.dualSubs(bw) },
      ],
    },
    { label: 'Videoyu ayır (resim içinde resim)', ...acc('Ctrl+Shift+V'), click: () => cmd.pip(bw) },
    { label: 'Ekran görüntüsü al', ...acc('Ctrl+Shift+S'), click: () => cmd.screenshot(bw) },
    { label: 'Ekran görüntüsü al ve düzenle', click: () => cmd.screenshotEdit(bw) },
    { label: 'Renk seçici', click: () => cmd.eyedropper(bw) },
    { label: 'İnternetsiz okumak için kaydet', click: () => cmd.saveOffline(bw) },
    { label: 'Tam sayfa ekran görüntüsü', click: () => cmd.screenshotFull(bw) },
    { label: 'Bölünmüş ekran', type: 'checkbox', checked: !!bw.splitId, ...acc('Ctrl+Shift+E'), click: () => bw.toggleSplit() },
    { label: 'Zen modu (bütün çubukları gizle)', ...acc('Ctrl+Shift+Z'), click: () => cmd.zen(bw) },
    { label: 'Bölünmüş ekranda birlikte kaydır', type: 'checkbox', checked: !!bw.syncScroll, enabled: !!bw.splitId, click: () => cmd.toggleSyncScroll(bw) },
    { label: 'Gece modu (siteleri karart)', type: 'checkbox', checked: s.nightMode, click: () => data.setSettings({ nightMode: !s.nightMode }) },
    { type: 'separator' },
    { label: 'Kenar paneli', type: 'checkbox', checked: s.sidebar, click: () => data.setSettings({ sidebar: !s.sidebar }) },
    { label: 'Dikey sekmeler', type: 'checkbox', checked: s.verticalTabs, click: () => data.setSettings({ verticalTabs: !s.verticalTabs }) },
    { label: 'Şifreler', click: () => cmd.openInternal(bw, 'passwords') },
    { label: 'Okuma listesine ekle', click: () => cmd.addToReading(bw) },
    { label: 'Okuma listesi', click: () => cmd.openInternal(bw, 'reading') },
    { label: 'Kayıtlı oturumlar', click: () => cmd.openInternal(bw, 'sessions') },
    { label: 'Eklentiler', click: () => cmd.openInternal(bw, 'extensions') },
    { label: 'Tam ekran', ...acc('F11'), click: () => bw.win.setFullScreen(!bw.win.isFullScreen()) },
    { label: 'Geliştirici araçları', ...acc('F12'), click: () => cmd.devtools(bw) },
    { label: 'Görev yöneticisi', ...acc('Shift+Esc'), click: () => cmd.openInternal(bw, 'tasks') },
    { type: 'separator' },
    { label: 'Ayarlar', click: () => cmd.openInternal(bw, 'settings') },
    { label: 'Tarama verilerini temizle…', ...acc('Ctrl+Shift+Delete'), click: () => cmd.openInternal(bw, 'settings', '#cleardata') },
    { label: 'Yardım ve kısayollar', ...acc('F1'), click: () => cmd.openInternal(bw, 'help') },
    { label: 'Rota hakkında', click: () => cmd.openInternal(bw, 'settings', '#about') },
    { type: 'separator' },
    { label: 'Çıkış', click: () => cmd.quit() },
  ], bw, pos);
}

// Right-click on a group's name in the tab strip.
function groupMenu(bw, id, pos) {
  const g = tt.groupsOf(bw).find((x) => x.id === id);
  if (!g) return;
  popup([
    { label: 'Yeniden adlandır', click: () => bw.ui.send('group:edit', id) },
    { label: g.collapsed ? 'Grubu aç' : 'Grubu daralt', click: () => tt.toggleCollapse(bw, id) },
    { label: 'Renk', submenu: tt.COLORS.map((c, i) => ({ label: ['Mor', 'Mavi', 'Yeşil', 'Turuncu', 'Kırmızı', 'Pembe', 'Turkuaz', 'Gri'][i], type: 'radio', checked: g.color === c, click: () => tt.recolorGroup(bw, id, c) })) },
    { label: 'Grubu yapay zekâ ile karşılaştır', click: () => cmd.research(bw, bw.tabs.filter((t) => t.group && t.group.id === id).map((t) => t.id)) },
    { type: 'separator' },
    { label: 'Grubu çöz', click: () => tt.ungroup(bw, id) },
    { label: 'Gruptaki sekmeleri kapat', click: () => tt.closeGroup(bw, id) },
  ], bw);
}

function tabMenu(bw, tab, pos) {
  const idx = bw.tabs.indexOf(tab);
  popup([
    { label: 'Sağa yeni sekme', click: () => bw.newTab(null, { index: idx + 1 }) },
    { label: 'Yeni pencereye taşı', enabled: bw.tabs.length > 1, click: () => cmd.moveTabToWindow(bw, tab) },
    { label: 'Sekmeleri yapay zekâ ile karşılaştır…', click: () => cmd.research(bw, [tab.id]) },
    {
      label: 'Gruba ekle',
      enabled: !tab.pinned,
      submenu: [
        { label: 'Yeni grup', click: () => tt.addToNewGroup(bw, tab) },
        ...tt.groupsOf(bw).map((g) => ({ label: `● ${g.name}`, type: 'radio', checked: tab.group === g, click: () => tt.addToGroup(bw, tab, g.id) })),
        ...(tab.group ? [{ type: 'separator' }, { label: 'Gruptan çıkar', click: () => { tab.group = null; bw.sendState(); } }] : []),
      ],
    },
    { label: 'Sekmeleri konuya göre grupla', click: () => cmd.sortTabs(bw) },
    ...(bw.tabs.some((t) => t.group) ? [{ label: 'Sekme gruplarını kaldır', click: () => cmd.ungroupTabs(bw) }] : []),
    { label: 'Kopya sekmeleri kapat', click: () => cmd.closeDuplicates(bw) },
    ...(bw.isPrivate ? [] : [{
      label: 'Konteynerde yeniden aç',
      submenu: [
        { label: 'Konteynersiz (normal)', type: 'radio', checked: !tab.container, click: () => bw.newTab(tab.displayUrl(), { index: idx + 1, container: null }) },
        ...(data.getSettings().containers || []).map((c) => ({
          label: `● ${c.name}`, type: 'radio', checked: tab.container === c.id,
          click: () => bw.newTab(tab.displayUrl(), { index: idx + 1, container: c.id }),
        })),
      ],
    }]),
    { type: 'separator' },
    { label: 'Yeniden yükle', click: () => (tab.wc ? tab.wc.reload() : tab.wake()) },
    { label: 'Çoğalt', click: () => bw.newTab(tab.displayUrl(), { index: idx + 1 }) },
    { label: tab.pinned ? 'Sabitlemeyi kaldır' : 'Sabitle', click: () => { tab.pinned = !tab.pinned; bw.sortPinned(); cmd.saveSession(); } },
    { label: tab.muted ? 'Sitenin sesini aç' : 'Sitenin sesini kapat', click: () => cmd.toggleMute(bw, tab) },
    ...(!bw.isPrivate && /^https?:/.test(tab.displayUrl()) ? [{
      label: 'Sonra hatırlat',
      submenu: [
        { label: '1 saat sonra', click: () => cmd.snoozeTab(bw, tab, '1h') },
        { label: '3 saat sonra', click: () => cmd.snoozeTab(bw, tab, '3h') },
        { label: 'Bu akşam (19:00)', click: () => cmd.snoozeTab(bw, tab, 'evening') },
        { label: 'Yarın sabah (09:00)', click: () => cmd.snoozeTab(bw, tab, 'morning') },
        { label: 'Haftaya', click: () => cmd.snoozeTab(bw, tab, 'week') },
        { type: 'separator' },
        { label: 'Ertelenen sekmeler', click: () => cmd.openInternal(bw, 'snoozed') },
      ],
    }] : []),
    ...(bw.tabs.some((t) => t !== tab && t.audible && !t.muted) ? [{ label: 'Diğer sekmelerin sesini kapat', click: () => cmd.muteOthers(bw, tab) }] : []),
    { label: bw.splitId === tab.id ? 'Bölünmüş ekranı kapat' : 'Yan yana göster', enabled: tab.id !== bw.activeId || !!bw.splitId, click: () => bw.toggleSplit(tab.id) },
    ...(bw.splitId && tab.id !== bw.activeId && !bw.splits.includes(tab.id) && bw.splits.length < 3 ? [{ label: 'Bölünmüş ekrana ekle (3’lü / 4’lü)', click: () => bw.addSplit(tab.id) }] : []),
    ...(bw.splits.length > 1 && bw.splits.includes(tab.id) ? [{ label: 'Bölünmüş ekrandan çıkar', click: () => bw.removeSplit(tab.id) }] : []),
    ...(/^https?:/.test(tab.displayUrl()) ? [{
      label: 'Kendini farklı tanıt',
      submenu: [
        { label: 'Normal', type: 'radio', checked: !tab.device, click: () => cmd.device(bw, tab, null) },
        ...['iphone', 'android', 'ipad', 'googlebot'].map((k) => ({ label: { iphone: 'iPhone (mobil görünüm)', android: 'Android (mobil görünüm)', ipad: 'iPad', googlebot: 'Googlebot' }[k], type: 'radio', checked: tab.device === k, click: () => cmd.device(bw, tab, k) })),
      ],
    }, {
      label: 'Bağlantı hızını sınırla',
      submenu: [['off', 'Sınırsız'], ['fast3g', 'Hızlı 3G'], ['slow3g', 'Yavaş 3G'], ['offline', 'Çevrimdışı']].map(([k, n]) => ({ label: n, type: 'radio', checked: (tab.throttle || 'off') === k, click: () => cmd.throttle(bw, tab, k) })),
    }] : []),
    {
      label: 'Ses yükseltici',
      submenu: [1, 1.5, 2, 3].map((v) => ({ label: `%${v * 100}`, type: 'radio', checked: (tab.boost || 1) === v, click: () => cmd.boost(bw, tab, v) })),
    },
    { label: 'Sekmeyi uyut', enabled: !tab.asleep && tab.id !== bw.activeId, click: () => { tab.sleep(); bw.layout(); bw.sendState(); } },
    ...(bw.isPrivate ? [] : [{
      label: 'Çalışma alanına taşı',
      submenu: (data.getSettings().workspaces || []).map((w) => ({
        label: `${w.icon} ${w.name}`,
        type: 'radio',
        checked: tab.ws === w.id,
        click: () => bw.moveToWorkspace(tab.id, w.id),
      })),
    }]),
    { type: 'separator' },
    { label: 'Diğer sekmeleri kapat', click: () => bw.tabs.filter((t) => t !== tab && !t.pinned).forEach((t) => bw.closeTab(t.id)) },
    { label: 'Sağdaki sekmeleri kapat', click: () => bw.tabs.slice(idx + 1).filter((t) => !t.pinned).forEach((t) => bw.closeTab(t.id)) },
    { label: 'Kapat', ...acc('Ctrl+W'), click: () => bw.closeTab(tab.id) },
  ], bw, pos);
}

function shieldMenu(bw, pos) {
  const tab = bw.active;
  const host = tab ? shields.hostOf(tab.displayUrl()) : '';
  const web = tab && /^https?:/.test(tab.displayUrl());
  const s = data.getSettings();
  const on = s.shields && !(host && shields.siteOff(host));
  popup([
    { label: web ? host : 'Bu sayfa', enabled: false },
    { label: `Bu sayfada ${tab ? tab.blocked : 0} reklam/izleyici engellendi`, enabled: false },
    { label: `Toplam engellenen: ${(s.totalBlocked || 0).toLocaleString('tr-TR')}`, enabled: false },
    { type: 'separator' },
    { label: 'Bu sitede koruma açık', type: 'checkbox', checked: on, enabled: !!web && s.shields, click: () => { shields.toggleSite(host); if (tab.wc) tab.wc.reload(); } },
    { label: 'Korumayı her yerde kullan', type: 'checkbox', checked: s.shields, click: () => data.setSettings({ shields: !s.shields }) },
    { label: 'Açılır pencere engelleyici', type: 'checkbox', checked: s.popupBlocker !== false, click: () => data.setSettings({ popupBlocker: s.popupBlocker === false }) },
    ...((tab && tab.blockedPopups) || []).map((u) => ({ label: `Engellenen pencereyi aç: ${trim(u)}`, click: () => bw.newTab(u, { opener: tab }) })),
    { type: 'separator' },
    { label: 'Gizlilik ayarları…', click: () => cmd.openInternal(bw, 'settings', '#privacy') },
  ], bw, pos);
}

function pageMenu(bw, wc, params, { tab, panel } = {}) {
  const t = [];
  const nav = wc.navigationHistory;
  if (params.linkURL) {
    t.push(
      { label: 'Bağlantıyı yeni sekmede aç', click: () => bw.newTab(params.linkURL, { background: true, opener: tab }) },
      { label: 'Bağlantıyı yeni pencerede aç', click: () => cmd.newWindow(false, params.linkURL) },
      { label: 'Bağlantıyı gizli pencerede aç', click: () => cmd.newWindow(true, params.linkURL) },
      ...(bw.isPrivate ? [] : [{
        label: 'Bağlantıyı konteynerde aç',
        submenu: (data.getSettings().containers || []).map((c) => ({ label: `● ${c.name}`, click: () => bw.newTab(params.linkURL, { opener: tab, container: c.id }) })),
      }]),
      { label: 'Bağlantı adresini kopyala', click: () => clipboard.writeText(params.linkURL) },
      { label: 'Bağlantıyı okuma listesine ekle', click: () => cmd.addToReading(bw, params.linkURL, params.linkText) },
      ...(tab ? [{ label: 'Bağlantıyı rafa ekle', click: () => cmd.shelfAdd(bw, wc, { kind: 'link', url: params.linkURL, title: params.linkText }) }] : []),
      { type: 'separator' },
    );
  }
  if (params.mediaType === 'image' && params.srcURL) {
    t.push(
      { label: 'Resmi yeni sekmede aç', click: () => bw.newTab(params.srcURL, { background: true, opener: tab }) },
      { label: 'Resmi kaydet', click: () => wc.downloadURL(params.srcURL) },
      { label: 'Resmi kopyala', click: () => wc.copyImageAt(params.x, params.y) },
      { label: 'Resim adresini kopyala', click: () => clipboard.writeText(params.srcURL) },
      { label: 'Görseldeki QR kodu oku', click: () => cmd.qrFromImage(bw, wc, params.srcURL) },
      ...(/^https?:/.test(params.srcURL) && !bw.isPrivate ? [{ label: 'Bu görseli Google’da ara', click: () => bw.newTab('https://lens.google.com/uploadbyurl?url=' + encodeURIComponent(params.srcURL), { opener: tab }) }] : []),
      ...(tab ? [{ label: 'Resmi rafa ekle', click: () => cmd.shelfAdd(bw, wc, { kind: 'image', src: params.srcURL, title: params.titleText || params.altText || '' }) }] : []),
      ...(tab && cmd.visionReady() ? [{ label: 'Bu görseli AI ile analiz et', click: () => cmd.aiVision(bw, params.srcURL) }] : []),
      { type: 'separator' },
    );
  }
  if ((params.mediaType === 'video' || params.mediaType === 'audio') && params.srcURL && !params.srcURL.startsWith('blob:')) {
    t.push({ label: 'Medyayı kaydet', click: () => wc.downloadURL(params.srcURL) }, { type: 'separator' });
  }
  if (params.isEditable) {
    let origin = '';
    try {
      origin = new URL(wc.getURL()).origin;
    } catch {
      origin = '';
    }
    const saved = tab && origin.startsWith('https:') && passwords.available() ? passwords.usernames(origin) : [];
    if (saved.length) {
      t.push({
        label: 'Kayıtlı girişi doldur',
        submenu: saved.slice(0, 10).map((l) => ({
          label: l.username || '(kullanıcı adı yok)',
          click: () => {
            const c = passwords.get(l.id);
            if (c && c.password != null) wc.send('pw:apply', c);
          },
        })),
      }, { label: 'Şifreleri yönet', click: () => cmd.openInternal(bw, 'passwords') }, { type: 'separator' });
    }
    if (tab && params.formControlType !== 'input-password') t.push({ label: 'Formu profilimle doldur', click: () => cmd.fillForm(bw, wc) }, { type: 'separator' });
    if (tab && params.formControlType === 'input-password') {
      t.push({ label: 'Güçlü şifre oluştur ve doldur', click: () => cmd.generatePassword(bw, wc) }, { type: 'separator' });
    }
    if (params.misspelledWord) {
      for (const sug of params.dictionarySuggestions.slice(0, 5)) t.push({ label: sug, click: () => wc.replaceMisspelling(sug) });
      t.push({ label: 'Sözlüğe ekle', click: () => wc.session.addWordToSpellCheckerDictionary(params.misspelledWord) }, { type: 'separator' });
    }
    t.push(
      { label: 'Geri al', role: 'undo', enabled: params.editFlags.canUndo },
      { label: 'Yinele', role: 'redo', enabled: params.editFlags.canRedo },
      { type: 'separator' },
      { label: 'Kes', role: 'cut', enabled: params.editFlags.canCut },
      { label: 'Kopyala', role: 'copy', enabled: params.editFlags.canCopy },
      { label: 'Yapıştır', role: 'paste', enabled: params.editFlags.canPaste },
      { label: 'Tümünü seç', role: 'selectAll' },
      { type: 'separator' },
    );
  } else if (params.selectionText && params.selectionText.trim()) {
    const sel = params.selectionText.trim();
    const short = sel.length > 24 ? sel.slice(0, 24) + '…' : sel;
    t.push(
      { label: 'Kopyala', role: 'copy' },
      { label: `"${short}" için ara`, click: () => bw.newTab(data.searchUrl(sel), { opener: tab }) },
      { label: 'Seçili metni çevir', click: () => cmd.translateText(bw, sel) },
      { label: 'Sesli oku', click: () => cmd.speakText(wc, sel) },
      ...(tab && /^https?:/.test(wc.getURL()) && !bw.isPrivate ? [{ label: 'Bu bölümü izle (değişince haber ver)', click: () => cmd.watchPage(bw, true) }] : []),
      { label: 'Fosforlu kalemle vurgula', click: () => cmd.highlight(bw, wc) },
      ...(tab ? [{ label: 'Seçili metni rafa ekle', click: () => cmd.shelfAdd(bw, wc, { kind: 'text', text: sel }) }] : []),
      {
        label: 'Yapay zekâ ile',
        submenu: [
          { label: 'Özetle', click: () => cmd.aiAsk(bw, 'summarizeText', sel) },
          { label: 'Resmileştir', click: () => cmd.aiAsk(bw, 'formal', sel) },
          { label: 'Kodu açıkla', click: () => cmd.aiAsk(bw, 'explain', sel) },
          { label: 'Dilbilgisini düzelt', click: () => cmd.aiAsk(bw, 'grammar', sel) },
          { label: 'Çevir', click: () => cmd.aiAsk(bw, 'translate', sel) },
        ],
      },
      {
        label: 'Seçili metni notlara ekle',
        click: () => {
          data.saveNote(null, `${sel}

— ${wc.getTitle()}
${wc.getURL()}`, wc.getURL());
          cmd.notify(bw, 'Notlara eklendi');
        },
      },
    );
    if (data.looksLikeUrl(sel)) t.push({ label: `${short} adresine git`, click: () => bw.newTab(data.inputToUrl(sel), { opener: tab }) });
    t.push({ type: 'separator' });
  }
  if (!params.linkURL && !params.isEditable && !(params.selectionText || '').trim() && params.mediaType === 'none') {
    t.push(
      { label: 'Geri', enabled: nav.canGoBack(), click: () => nav.goBack() },
      { label: 'İleri', enabled: nav.canGoForward(), click: () => nav.goForward() },
      { label: 'Yeniden yükle', click: () => wc.reload() },
      { type: 'separator' },
    );
    if (tab) {
      t.push(
        { label: 'Okuma modu', click: () => cmd.reader(bw) },
        ...(/^https?:/.test(wc.getURL()) && !bw.isPrivate ? [{ label: 'Bu sayfayı izle (değişince haber ver)', click: () => cmd.watchPage(bw, false) }] : []),
        { label: 'Sayfayı Türkçeye çevir', click: () => cmd.translate(bw) },
        { label: 'Bu sayfayı notlara ekle (bağlantı + görüntü)', click: () => cmd.noteFromPage(bw) },
        { label: 'Sayfadaki tüm resim ve videolar…', click: () => cmd.mediaGrab(bw) },
        { label: 'Bu sekmeyi kaydet (görüntü + ses)', click: () => cmd.record(bw) },
        ...(data.getHighlights(wc.getURL()).length ? [{ label: 'Bu sayfadaki vurguları temizle', click: () => cmd.clearHighlights(bw, wc) }] : []),
        { label: 'Ekran görüntüsü al', click: () => cmd.screenshot(bw) },
        { label: 'Ekrandan QR kod tara', click: () => cmd.qrFromScreen(bw) },
        { label: 'Öğe gizleyici (sinir bozucu öğeleri kaldır)', click: () => cmd.zapper(bw) },
        ...(Object.keys((data.getSettings().zapRules || {})).length && require('./zapper').rulesFor(wc.getURL()).length ? [{ label: 'Bu sitede gizlenen öğeleri geri getir', click: () => cmd.zapClear(bw) }] : []),
        { label: 'Yazdır…', click: () => cmd.print(bw) },
        { type: 'separator' },
      );
    }
    if (panel) {
      t.push({ label: 'Paneli kapat', click: () => bw.togglePanel(panel) }, { label: 'Paneli sekmede aç', click: () => bw.newTab(wc.getURL()) }, { type: 'separator' });
    }
  }
  if (tab && cmd.atlasMenu) t.push(...cmd.atlasMenu(bw, wc, params));
  const extItems = tab ? extensions.contextMenuItems(wc, params) : [];
  if (extItems.length) t.push(...extItems, { type: 'separator' });
  t.push({ label: 'İncele', click: () => { wc.inspectElement(params.x, params.y); } });
  popup(t, bw);
}

function bookmarkMenu(bw, bm, pos) {
  popup([
    { label: 'Aç', click: () => bw.active && bw.active.load(bm.url) },
    { label: 'Yeni sekmede aç', click: () => bw.newTab(bm.url, { background: true }) },
    { label: 'Gizli pencerede aç', click: () => cmd.newWindow(true, bm.url) },
    { type: 'separator' },
    { label: 'Düzenle…', click: () => cmd.openInternal(bw, 'bookmarks') },
    { label: 'Sil', click: () => data.removeBookmark(bm.id) },
  ], bw, pos);
}

function folderMenu(bw, folder, pos) {
  const items = data.listBookmarks().filter((b) => b.folder === folder || b.folder.startsWith(folder + ' / '));
  const groups = new Map();
  for (const b of items) {
    const rest = b.folder === folder ? '' : b.folder.slice(folder.length + 3).split(' / ')[0];
    if (!groups.has(rest)) groups.set(rest, []);
    groups.get(rest).push(b);
  }
  const open = (b) => ({ label: trim(b.title), click: () => bw.active && bw.active.load(b.url) });
  const t = [];
  for (const [sub, list] of groups) {
    if (!sub) continue;
    t.push({ label: sub, submenu: list.slice(0, 200).map(open) });
  }
  if (t.length && groups.has('')) t.push({ type: 'separator' });
  for (const b of (groups.get('') || []).slice(0, 300)) t.push(open(b));
  if (!t.length) t.push({ label: '(boş)', enabled: false });
  popup(t, bw, pos);
}

function panelMenu(bw, panelId, pos) {
  const view = bw.panels.get(panelId);
  popup([
    { label: 'Yeniden yükle', enabled: !!view, click: () => view && view.webContents.reload() },
    { label: 'Paneli kapat (oturumu kapat)', enabled: !!view, click: () => bw.removePanelView(panelId) },
    { label: 'Kenar çubuğundan kaldır', click: () => data.setSettings({ panels: data.getSettings().panels.filter((p) => p.id !== panelId) }) },
    { type: 'separator' },
    { label: 'Panelleri düzenle…', click: () => cmd.openInternal(bw, 'settings', '#panels') },
  ], bw, pos);
}

function workspaceMenu(bw, wsId, pos) {
  const list = data.getSettings().workspaces || [];
  const ws = list.find((w) => w.id === wsId);
  if (!ws) return;
  const update = (patch) => data.setSettings({ workspaces: list.map((w) => (w.id === wsId ? { ...w, ...patch } : w)) });
  popup([
    { label: `${ws.icon} ${ws.name}`, enabled: false },
    { type: 'separator' },
    {
      label: 'Adını ve simgesini değiştir',
      submenu: data.WORKSPACE_PRESETS.map((p) => ({ label: `${p.icon} ${p.name}`, click: () => update(p) })),
    },
    {
      label: 'Sil (sekmeleri ilk alana taşınır)',
      enabled: list.length > 1,
      click: () => data.setSettings({ workspaces: list.filter((w) => w.id !== wsId) }),
    },
    { type: 'separator' },
    { label: 'Yeni çalışma alanı', submenu: presetItems(bw, list) },
  ], bw, pos);
}

function addWorkspaceMenu(bw, pos) {
  const list = data.getSettings().workspaces || [];
  popup([{ label: 'Yeni çalışma alanı', enabled: false }, { type: 'separator' }, ...presetItems(bw, list)], bw, pos);
}

function presetItems(bw, list) {
  return data.WORKSPACE_PRESETS.map((p) => ({
    label: `${p.icon} ${p.name}`,
    enabled: list.length < 9,
    click: () => {
      const id = 'ws' + Date.now();
      data.setSettings({ workspaces: [...list, { id, ...p }] });
      bw.switchWorkspace(id);
    },
  }));
}

function warpMenu(bw) {
  const s = data.getSettings();
  const w = warp.snapshot();
  const text = { connected: 'Bağlı', disconnected: 'Kapalı', connecting: 'Bağlanıyor…', missing: 'WARP kurulu değil' };
  popup([
    { label: `Cloudflare WARP: ${text[w.status] || w.status}`, enabled: false },
    { type: 'separator' },
    { label: 'Tüm bilgisayarı korusun', type: 'radio', checked: s.warpScope !== 'rota', click: () => data.setSettings({ warpScope: 'pc' }) },
    { label: 'Sadece Rota’yı korusun', type: 'radio', checked: s.warpScope === 'rota', click: () => data.setSettings({ warpScope: 'rota' }) },
    { type: 'separator' },
    { label: w.status === 'missing' ? 'WARP’ı indir (ücretsiz)' : 'WARP sitesini aç', click: () => bw.newTab('https://one.one.one.one/') },
  ], bw);
}

const PERM_NAMES = {
  'media:audio': 'Mikrofon', 'media:video': 'Kamera', 'media:audio,video': 'Kamera ve mikrofon',
  geolocation: 'Konum', notifications: 'Bildirimler', 'clipboard-read': 'Pano', 'display-capture': 'Ekran paylaşımı',
  midi: 'MIDI cihazları', midiSysex: 'MIDI cihazları', idleDetection: 'Kullanım algılama',
};

// Page info, opened from the lock icon in the address bar.
// Text boxes in Rota's own interface (address bar, find bar, palette).
async function uiEditMenu(bw, wc, params, isMainUi) {
  const clip = (await require('./clip').readText()).trim();
  const t = [
    { label: 'Geri al', role: 'undo', enabled: params.editFlags.canUndo },
    { type: 'separator' },
    { label: 'Kes', role: 'cut', enabled: params.editFlags.canCut },
    { label: 'Kopyala', role: 'copy', enabled: params.editFlags.canCopy },
    { label: 'Yapıştır', role: 'paste', enabled: params.editFlags.canPaste },
  ];
  if (isMainUi && clip) {
    const url = data.inputToUrl(clip);
    t.push({ label: data.looksLikeUrl(clip) || /^https?:/i.test(clip) ? 'Yapıştır ve git' : 'Yapıştır ve ara', click: () => url && bw.active && bw.active.load(url) });
  }
  t.push({ type: 'separator' }, { label: 'Tümünü seç', role: 'selectAll' });
  popup(t, bw);
}

function siteMenu(bw) {
  const tab = bw.active;
  const url = tab ? tab.displayUrl() : '';
  let u;
  try {
    u = new URL(url);
  } catch {
    return;
  }
  if (!/^https?:$/.test(u.protocol)) return;
  const origin = u.origin;
  const s = data.getSettings();
  const perms = data.sitePermissions(origin);
  const permItems = perms.map((p) => ({
    label: `${PERM_NAMES[p.perm] || p.perm}: ${p.allowed ? 'izin verildi' : 'engellendi'}`,
    submenu: [
      { label: 'İzin ver', type: 'radio', checked: p.allowed === true, click: () => data.setPermission(origin, p.perm, true) },
      { label: 'Engelle', type: 'radio', checked: p.allowed === false, click: () => data.setPermission(origin, p.perm, false) },
      { label: 'Her seferinde sor', click: () => data.forgetPermission(origin, p.perm) },
    ],
  }));
  popup([
    { label: u.host, enabled: false },
    { label: u.protocol === 'https:' ? '🔒 Bağlantı güvenli' : '⚠ Bağlantı güvenli değil — şifre veya kart bilgisi girme', enabled: false },
    { type: 'separator' },
    { label: 'İzinler', enabled: false },
    ...(permItems.length ? permItems : [{ label: 'Bu site için kayıtlı izin yok', enabled: false }]),
    { type: 'separator' },
    {
      label: 'Bu sitede reklam koruması', type: 'checkbox', checked: s.shields && !shields.siteOff(u.hostname), enabled: s.shields,
      click: () => {
        shields.toggleSite(u.hostname);
        if (tab.wc) tab.wc.reload();
      },
    },
    ...(tab.price && tab.price.points.length ? [{
      label: (() => {
        const ps = tab.price.points.map((x) => x.p);
        const f = (v) => `${v.toLocaleString('tr-TR')} ${tab.price.currency || ''}`.trim();
        return ps.length > 1 ? `Fiyat geçmişi: en düşük ${f(Math.min(...ps))}, en yüksek ${f(Math.max(...ps))}` : `Fiyat takip ediliyor: ${f(ps[0])}`;
      })(),
      click: () => cmd.openInternal(bw, 'prices'),
    }] : []),
    {
      label: 'Bu sitede gece modu',
      type: 'checkbox',
      enabled: !!s.nightMode,
      checked: !!s.nightMode && !(s.nightOffSites || []).includes(u.hostname.replace(/^www\./, '')),
      click: () => {
        const site = u.hostname.replace(/^www\./, '');
        const cur = s.nightOffSites || [];
        data.setSettings({ nightOffSites: cur.includes(site) ? cur.filter((x) => x !== site) : [...cur, site] });
        if (tab.wc) tab.wc.reload();
      },
    },
    { label: 'Bu site ne ile yapılmış?', click: () => cmd.tech(bw) },
    { label: 'Çerezleri ve depolamayı düzenle…', click: () => cmd.cookieEditor(bw) },
    { label: 'Bu siteye özel betik (JavaScript)…', click: () => cmd.openInternal(bw, 'settings', `#scripts=${encodeURIComponent(u.hostname.replace(/^www\./, ''))}`) },
    { label: 'Bu siteye özel CSS…', click: () => cmd.openInternal(bw, 'settings', `#css=${encodeURIComponent(u.hostname.replace(/^www\./, ''))}`) },
    {
      label: 'Bu sitede sekme uyutma',
      submenu: [
        { label: 'Normal', type: 'radio', checked: !tt.sleepRule(url), click: () => tt.setSleepRule(url, null) },
        { label: 'Hiç uyutma (müzik, sohbet…)', type: 'radio', checked: tt.sleepRule(url) === 'never', click: () => tt.setSleepRule(url, 'never') },
        { label: '5 dakikada uyut', type: 'radio', checked: tt.sleepRule(url) === 'fast', click: () => tt.setSleepRule(url, 'fast') },
      ],
    },
    {
      label: 'Sekmesi kapanınca bu sitenin çerezlerini sil',
      type: 'checkbox',
      checked: (s.clearCookieSites || []).includes(u.hostname.replace(/^www\./, '')),
      click: () => {
        const site = u.hostname.replace(/^www\./, '');
        const cur = s.clearCookieSites || [];
        data.setSettings({ clearCookieSites: cur.includes(site) ? cur.filter((x) => x !== site) : [...cur, site] });
      },
    },
    {
      label: 'Bu sitenin çerezlerini ve verilerini sil',
      click: async () => {
        if (!tab.wc) return;
        await tab.wc.session.clearStorageData({ origin });
        for (const p of perms) data.forgetPermission(origin, p.perm);
        tab.wc.reload();
        cmd.notify(bw, `${u.host} verileri silindi`);
      },
    },
    { label: 'Gizlilik ayarları…', click: () => cmd.openInternal(bw, 'settings', '#privacy') },
  ], bw);
}

function mediaMenu(bw) {
  const items = bw.tabs.filter((t) => t.media && t.wc);
  const t = items.map((tab) => ({
    label: trim(tab.title || tab.displayUrl()),
    submenu: [
      { label: tab.media === 'playing' ? 'Duraklat' : 'Oynat', click: () => cmd.mediaToggle(bw, tab) },
      { label: tab.muted ? 'Sesi aç' : 'Sesi kapat', click: () => cmd.toggleMute(bw, tab) },
      { label: 'Sekmeye git', click: () => bw.activate(tab.id) },
    ],
  }));
  if (!t.length) t.push({ label: 'Şu an çalan bir şey yok', enabled: false });
  else t.push({ type: 'separator' }, { label: 'Hepsini duraklat', click: () => cmd.pauseAllMedia(bw) });
  popup(t, bw);
}

function trim(s) {
  s = s || '';
  return s.length > 60 ? s.slice(0, 60) + '…' : s;
}

module.exports = { groupMenu, uiEditMenu, siteMenu, mediaMenu, warpMenu, setCommands, mainMenu, tabMenu, shieldMenu, pageMenu, bookmarkMenu, folderMenu, panelMenu, workspaceMenu, addWorkspaceMenu };
