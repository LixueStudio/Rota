// Google Gemini as Rota's AI: the side panel is Gemini's own site, and Rota's quick actions
// (summarise the page, translate a selection…) are typed into its message box and sent.
// Nothing is sent to Google until you press one of these actions; the first time Rota asks.
const { dialog } = require('electron');
const data = require('./data');
const ai = require('./ai');
const aitools = require('./aitools');
const i18n = require('./i18n');

const ID = 'gemini';
const LIMIT = 12000;

function active() {
  return data.getSettings().aiProvider !== 'local';
}

function openPanel(bw) {
  const s = data.getSettings();
  if (!(s.panels || []).some((p) => p.id === ID)) data.setSettings({ panels: [data.GEMINI_PANEL, ...(s.panels || [])] });
  if (bw.activePanel !== ID || bw.panelClosing === ID) bw.togglePanel(ID);
  return bw.panels.get(ID);
}

async function allowed(bw) {
  if (data.getSettings().geminiOk) return true;
  if (!process.env.ROTA_CHECK) {
    const res = await dialog.showMessageBox(bw.win, {
      type: 'question',
      title: 'Gemini',
      message: i18n.t('Bu metin Google Gemini’ye gönderilsin mi?'),
      detail: i18n.t('Özetleme, çeviri ve sorular için sayfanın ya da seçtiğin yazının metni Google’a gider. Banka ya da özel yazışma gibi sayfalarda kullanma. Bu soru bir kez sorulur.'),
      buttons: [i18n.t('Gönder'), i18n.t('Vazgeç')],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (res.response !== 0) return false;
  }
  data.setSettings({ geminiOk: true });
  return true;
}

// Finds Gemini's message box, puts the cursor in it and says whether it is ready.
const FOCUS = `(() => {
  if (location.hostname !== 'gemini.google.com') return 'elsewhere';
  const box = document.querySelector('rich-textarea [contenteditable="true"], .ql-editor[contenteditable="true"], [role="textbox"][contenteditable="true"]');
  if (!box) return 'wait';
  box.focus();
  const r = document.createRange();
  r.selectNodeContents(box);
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(r);
  return 'ready';
})()`;
const LENGTH = `(() => { const b = document.activeElement; return b && b.isContentEditable ? b.innerText.trim().length : 0; })()`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Types the message into Gemini and sends it. When that isn't possible (consent page, Google
// changed the site) the text is left on the clipboard for a manual paste.
async function send(bw, text, toast) {
  const view = openPanel(bw);
  const wc = view.webContents;
  let state = 'wait';
  for (let i = 0; i < 60 && state !== 'ready'; i++) {
    if (wc.isDestroyed()) return false;
    state = await wc.executeJavaScript(FOCUS).catch(() => 'wait');
    if (state === 'elsewhere' && i > 12) break; // consent or sign-in page: yours to answer
    if (state !== 'ready') await sleep(400);
  }
  if (state === 'ready') {
    wc.focus();
    await wc.insertText(text);
    await sleep(350);
    if ((await wc.executeJavaScript(LENGTH).catch(() => 0)) > 0) {
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
      wc.sendInputEvent({ type: 'char', keyCode: '\r' });
      wc.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
      return true;
    }
  }
  if (wc.isDestroyed()) return false;
  await require('./clip').writeText(text);
  toast(bw, 'Metin kopyalandı: Gemini hazır olunca kutuya Ctrl+V ile yapıştır');
  return false;
}

async function ask(bw, task, text, toast) {
  const opts = { text: String(text || '') };
  if (task === 'video') {
    const v = await aitools.videoTranscript(bw);
    if (v.error) return toast(bw, v.error === 'not-youtube' ? 'Önce bir YouTube videosu aç.' : 'Bu videonun altyazısı yok, özet çıkarılamıyor.');
    Object.assign(opts, v);
  } else if (task === 'tabs') {
    opts.text = bw.tabs.filter((t) => /^https?:/.test(t.displayUrl())).map((t) => `- ${t.title} — ${t.displayUrl()}`).join('\n');
    if (!opts.text) return toast(bw, 'Açık bir web sekmesi yok.');
  } else if (!opts.text) {
    const ctx = await aitools.pageContext(bw);
    if (!ctx || !ctx.text) return toast(bw, 'Bu sekmede okunabilir bir sayfa yok. Bir web sayfası açıp tekrar dene.');
    Object.assign(opts, { text: ctx.text, title: ctx.title, url: ctx.url });
  }
  if (!(await allowed(bw))) return false;
  opts.text = opts.text.slice(0, LIMIT);
  const PROMPTS = {
    simple: 'Bu sayfayı 12 yaşındaki birine anlatır gibi basitçe açıkla.',
    quiz: 'Bu sayfadan 5 çoktan seçmeli soru hazırla, cevapları en sonda ver.',
  };
  const messages = PROMPTS[task] ? ai.buildMessages('custom', { ...opts, prompt: PROMPTS[task] }) : ai.buildMessages(task, opts);
  return send(bw, messages[messages.length - 1].content, toast);
}

function newChat(bw) {
  const view = bw.panels.get(ID);
  if (view) view.webContents.loadURL(data.GEMINI_PANEL.url).catch(() => {});
}

module.exports = { ID, active, openPanel, ask, newChat };
