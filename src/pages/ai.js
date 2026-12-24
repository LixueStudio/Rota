// AI side panel: local chat about the open page, quick actions and a prompt library.
$('#title').insertAdjacentHTML('afterbegin', icon('sparkle', 18));

const DEFAULT_PROMPTS = [
  { name: 'Ana fikir', prompt: 'Bu sayfanın ana fikrini tek paragrafta anlat.' },
  { name: 'Basitçe anlat', prompt: 'Bu sayfayı 12 yaşındaki birine anlatır gibi basitçe açıkla.' },
  { name: 'Artılar / eksiler', prompt: 'Bu sayfada anlatılan şeyin artılarını ve eksilerini iki ayrı liste olarak yaz.' },
  { name: 'Sınav soruları', prompt: 'Bu sayfadan 5 çoktan seçmeli soru hazırla, cevapları en sonda ver.' },
  { name: 'Yapılacaklar', prompt: 'Bu sayfadan çıkarılabilecek yapılacak işleri madde madde yaz.' },
];

let history = []; // messages sent to the model, page text included
let current = null; // { id, el, text }
let prompts = [];

function render(text) {
  const esc = text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  return esc
    .replace(/```[\w-]*\n?([\s\S]*?)```/g, (_, c) => `<pre>${c}</pre>`)
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/^#{1,4}\s*(.+)$/gm, '<b>$1</b>')
    .replace(/^\s*[-*]\s+/gm, '• ');
}

function add(role, text) {
  $('#empty')?.remove();
  const m = el('div', { class: `msg ${role}` });
  m.innerHTML = render(text);
  $('#log').append(m);
  $('#log').scrollTop = $('#log').scrollHeight;
  return m;
}

function busy(on) {
  $('#send').textContent = on ? 'Durdur' : 'Gönder';
  $('#send').classList.toggle('primary', !on);
}

async function run(label, task, opts = {}) {
  if (current) return flash('Önceki cevap bitmeden yenisi başlatılamaz');
  add('user', label);
  const bot = add('bot', '');
  bot.classList.add('dots');
  const res = await rota.call('ai:run', task, { ...opts, messages: task === 'chat' ? history : undefined });
  if (res.error) {
    bot.classList.remove('dots');
    bot.classList.add('err');
    bot.textContent = res.error;
    return;
  }
  history = res.messages || history;
  current = { id: res.id, el: bot, text: '' };
  busy(true);
}

rota.on('ai:chunk', (msg) => {
  if (!current || msg.id !== current.id) return;
  const c = current;
  if (msg.read !== undefined && !c.text) c.el.textContent = msg.read < 100 ? `Okunuyor… %${msg.read}` : '';
  if (msg.text) {
    c.text += msg.text;
    c.el.classList.remove('dots');
    c.el.innerHTML = render(c.text);
    $('#log').scrollTop = $('#log').scrollHeight;
  }
  if (msg.done) {
    c.el.classList.remove('dots');
    if (!c.text) c.el.textContent = '';
    if (msg.error && !c.text) {
      c.el.classList.add('err');
      c.el.textContent = msg.error;
    } else {
      history.push({ role: 'assistant', content: c.text });
      const copy = el('button', { onclick: () => navigator.clipboard.writeText(c.text).then(() => flash('Kopyalandı')) }, 'Kopyala');
      const note = el('button', { onclick: () => rota.call('notes:save', null, c.text).then(() => flash('Notlara eklendi')) }, 'Notlara ekle');
      c.el.append(el('div', { class: 'tools' }, copy, note));
    }
    current = null;
    busy(false);
  }
});

$('#form').onsubmit = (e) => {
  e.preventDefault();
  if (current) {
    rota.call('ai:stop', current.id);
    return;
  }
  const q = $('#q').value.trim();
  if (!q) return;
  $('#q').value = '';
  // First question: answer about the page. Later ones continue the conversation.
  if (!history.length) run(q, 'ask', { question: q, usePage: true });
  else {
    history.push({ role: 'user', content: q });
    run(q, 'chat', {});
  }
};
$('#q').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    $('#form').requestSubmit();
  }
});

// ---------------------------------------------------------------- quick actions
const QUICK = [
  ['📄 Sayfayı özetle', () => run('Sayfayı özetle', 'summarize', { usePage: true })],
  ['🌐 Sayfayı çevir', () => rota.call('ai:translatePage')],
  ['▶ Videoyu özetle', () => run('Videoyu özetle', 'video', { useVideo: true })],
  ['🔊 Sesli oku', () => rota.call('ai:readAloud')],
  ['🗂 Sekmelerimi özetle', () => run('Açık sekmelerimi özetle', 'tabs', { useTabs: true })],
  ['🧹 Yeni sohbet', () => {
    history = [];
    $('#log').textContent = '';
  }],
];
for (const [label, fn] of QUICK) $('#quick').append(el('button', { class: 'chip', onclick: fn }, label));

// ---------------------------------------------------------------- prompt library
async function loadPrompts() {
  const { settings } = await rota.call('settings:get');
  prompts = Array.isArray(settings.aiPrompts) ? settings.aiPrompts : DEFAULT_PROMPTS;
  $('#lib').textContent = '';
  for (const p of prompts) {
    const x = el('span', { class: 'x', title: 'Kaldır' }, '×');
    const b = el('button', { class: 'chip', title: p.prompt }, p.name, x);
    b.onclick = (e) => {
      if (e.target === x) {
        prompts = prompts.filter((y) => y !== p);
        rota.call('settings:set', { aiPrompts: prompts }).then(loadPrompts);
        return;
      }
      run(p.name, 'custom', { prompt: p.prompt, usePage: true });
    };
    $('#lib').append(b);
  }
  $('#lib').append(el('button', {
    class: 'chip lib',
    onclick: async () => {
      const prompt = $('#q').value.trim();
      if (!prompt) return flash('Önce kutuya kaydetmek istediğin komutu yaz');
      const name = prompt.length > 22 ? prompt.slice(0, 22) + '…' : prompt;
      prompts = [...prompts, { name, prompt }];
      await rota.call('settings:set', { aiPrompts: prompts });
      $('#q').value = '';
      flash('Komut kütüphaneye eklendi');
      loadPrompts();
    },
  }, '+ Komutu kaydet'));
}

// ---------------------------------------------------------------- status + model choice
async function status() {
  const st = await rota.call('ai:status');
  $('#dot').classList.toggle('ok', st.ok && !!st.model);
  const set = await rota.call('ai:setup');
  $('#aidel').hidden = !set.installed;
  const need = !st.ok || !st.model;
  document.body.classList.toggle('need', need);
  $('#setup').hidden = !need;
  if (need) {
    $('#model').hidden = true;
    $('#stxt').textContent = 'Kurulu değil';
    showSetup(set);
    return;
  }
  $('#stxt').textContent = 'Yerel model:';
  const sel = $('#model');
  sel.hidden = !st.chatModels.length;
  sel.textContent = '';
  for (const m of st.chatModels) sel.append(el('option', { value: m }, m));
  if (st.model) sel.value = st.model;
  sel.onchange = () => rota.call('settings:set', { aiModel: sel.value });
  drain();
}

// ---------------------------------------------------------------- one-button set-up
const SETUP_ERRORS = {
  disk: 'Diskte yer yetmiyor. Yaklaşık 2,6 GB boş yer açıp tekrar dene.',
  network: 'İndirme yarıda kaldı. İnternetini kontrol edip tekrar dene; kaldığı yerden sürer.',
  hash: 'İnen dosya bozuk çıktı ve silindi. Tekrar dene.',
  other: 'Kurulum tamamlanamadı. Tekrar dene.',
};
let setupTimer = null;
function showSetup(s) {
  clearTimeout(setupTimer);
  const box = $('#setup');
  box.textContent = '';
  if (!s.supported) {
    box.append(el('b', {}, 'Yapay zekâ bu bilgisayarda kullanılamıyor'), el('p', {}, 'Tek tuşla kurulum yalnızca 64 bit Windows’ta çalışıyor.'));
    return;
  }
  if (s.running) {
    const pct = Math.min(100, (s.got / s.total) * 100);
    const gb = (n) => (n / 1e9).toFixed(1).replace('.', ',');
    const bar = el('i');
    bar.style.width = pct + '%';
    const line = s.phase === 'verify' ? 'Dosya denetleniyor…' : s.phase === 'unpack' ? 'Hazırlanıyor…' : `%${Math.floor(pct)} — ${gb(s.got)} / ${gb(s.total)} GB`;
    box.append(el('b', {}, 'Yapay zekâ kuruluyor'), el('p', {}, 'Bu sırada gezinmeye devam edebilirsin; panel kapansa da indirme sürer.'), el('div', { class: 'bar' }, bar), el('p', {}, line),
      el('button', { class: 'btn', onclick: () => rota.call('ai:setup', 'cancel').then(() => setTimeout(status, 400)) }, 'Durdur'));
    setupTimer = setTimeout(async () => {
      const next = await rota.call('ai:setup');
      if (next.installed) status();
      else showSetup(next);
    }, 700);
    return;
  }
  box.append(el('b', {}, 'Yapay zekâyı kur'), el('p', {}, 'Sayfa özetleme, çeviri ve soru sorma için bir kez 2,1 GB indirilir. Sonrası internetsiz çalışır; yazdıkların ve okudukların bu bilgisayardan çıkmaz.'));
  if (s.error) box.append(el('p', { class: 'err' }, SETUP_ERRORS[s.error] || SETUP_ERRORS.other));
  if (s.ram && s.ram < 7) box.append(el('p', { class: 'err' }, 'Bu bilgisayarın belleği az; yapay zekâ yavaş çalışabilir.'));
  box.append(el('button', { class: 'btn primary', id: 'aiinstall', onclick: () => rota.call('ai:setup', 'start').then(showSetup) }, s.partial ? 'Kuruluma devam et' : 'Kur (2,1 GB)'),
    el('small', {}, 'Model: Qwen 2.5 3B (kişisel, ticari olmayan kullanım için). Motor: llama.cpp.'));
}
$('#aidel').onclick = async () => {
  if (!confirm('İndirilen yapay zekâ dosyaları silinsin mi? Yeniden kurmak için tekrar 2,1 GB indirmen gerekir.')) return;
  await rota.call('ai:setup', 'remove');
  status();
};

// Requests from the right-click menu, the palette or Elnira.
const LABELS = { summarize: 'Sayfayı özetle', summarizeText: 'Özetle', formal: 'Resmileştir', explain: 'Kodu açıkla', grammar: 'Dilbilgisini düzelt', translate: 'Çevir', tabs: 'Açık sekmelerimi özetle', video: 'Videoyu özetle', vision: 'Görseli analiz et' };
async function drain() {
  if (current || document.body.classList.contains('need')) return;
  const list = await rota.call('ai:pending');
  for (const r of list.slice(-1)) {
    const preview = r.text ? `\n\n“${r.text.length > 160 ? r.text.slice(0, 160) + '…' : r.text}”` : '';
    history = [];
    run((LABELS[r.task] || r.task) + preview, r.task, r);
  }
}
rota.on('ai:request', drain);

document.body.classList.add('need');
status();
loadPrompts();
