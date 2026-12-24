// Local AI. Everything stays on this PC: no account, no internet needed once the model is
// downloaded. Rota brings its own engine (engine.js, one button in the AI panel); if Ollama
// (http://127.0.0.1:11434) is there with a model, that is used as well. Nothing here runs
// until the AI panel or an AI command is used.
const data = require('./data');
const engine = require('./engine');

const BASE = (process.env.ROTA_CHECK && process.env.ROTA_OLLAMA) || 'http://127.0.0.1:11434';
// Preferred chat models, best first. Vision and embedding models are skipped for chat.
const PREFER = [/^qwen2\.5/, /^gemma3/, /^llama3/, /^qwen3(?!-vl)/, /^gemma2/, /^mistral/, /^phi/];
const LANG_NAME = { tr: 'Türkçe', en: 'English', de: 'Deutsch', es: 'Español' };

const TASKS = {
  summarize: 'Aşağıdaki web sayfasını özetle. Önce tek cümlelik ana fikri yaz, sonra 5-7 kısa madde.',
  translate: 'Aşağıdaki metni anlamını koruyarak doğal bir dile çevir. Yalnızca çeviriyi yaz.',
  formal: 'Aşağıdaki metni anlamını değiştirmeden resmî ve kibar bir dille yeniden yaz. Metnin kendi dilini koru. Yalnızca yeni metni yaz.',
  explain: 'Aşağıdaki kodu sade bir dille açıkla: ne yaptığı, adım adım nasıl çalıştığı ve dikkat edilmesi gereken olası hatalar.',
  grammar: 'Aşağıdaki metindeki yazım ve dilbilgisi hatalarını düzelt. Metnin dilini değiştirme. Önce düzeltilmiş metni yaz, sonra kısa bir değişiklik listesi ver.',
  summarizeText: 'Aşağıdaki metni kısa ve anlaşılır biçimde özetle (en fazla 5 madde).',
  ask: 'Aşağıdaki web sayfasının içeriğine dayanarak kullanıcının sorusunu cevapla. Cevap sayfada yoksa bunu açıkça söyle. Kullanıcı yalnızca selam veriyor ya da sayfayla ilgisi olmayan bir şey söylüyorsa sayfadan söz etmeden normal sohbet et.',
  video: 'Aşağıda bir YouTube videosunun zaman damgalı altyazısı var. 1) Tek cümlelik özet, 2) 5-8 maddelik ana noktalar, 3) "mm:ss — başlık" biçiminde 4-8 bölüm yaz.',
  tabs: 'Aşağıda kullanıcının açık sekmelerinin başlıkları ve adresleri var. Hangi konularla uğraştığını 3-6 maddede özetle ve gerekirse hangilerinin kapatılabileceğini öner.',
};

let cache = { at: 0, value: null };

async function status(force = false) {
  if (!force && cache.value && Date.now() - cache.at < 15000) return cache.value;
  let value;
  try {
    const res = await fetch(`${BASE}/api/tags`, { signal: AbortSignal.timeout(2500) });
    const json = await res.json();
    const models = (json.models || []).map((m) => m.name);
    value = { ok: true, models, chatModels: models.filter((m) => !/embed|bge-/i.test(m)), model: pickModel(models), embed: models.find((m) => /embed/i.test(m)) || null, vision: visionModel(models) };
  } catch {
    value = { ok: false, models: [], chatModels: [], model: null, embed: null, vision: null };
  }
  if (engine.installed()) {
    value.ok = true;
    value.models.push(engine.NAME);
    value.chatModels.push(engine.NAME);
    value.model = pickModel(value.models);
  }
  value.builtin = value.model === engine.NAME;
  cache = { at: Date.now(), value };
  return value;
}

function pickModel(models) {
  const chosen = data.getSettings().aiModel;
  if (chosen && models.includes(chosen)) return chosen;
  const chat = models.filter((m) => !/embed|bge-/i.test(m) && !/-vl/i.test(m));
  for (const re of PREFER) {
    const m = chat.find((x) => re.test(x));
    if (m) return m;
  }
  return chat[0] || models.find((m) => !/embed|bge-/i.test(m)) || null;
}

// Models that can look at pictures (Qwen-VL, LLaVA, Gemma 3, MiniCPM-V, Moondream, Llama 3.2 Vision…).
const VISION = [/-vl\b|-vl:/i, /llava/i, /minicpm-v/i, /moondream/i, /llama3\.2-vision/i, /^gemma3:(4b|12b|27b)/i, /vision/i];
function visionModel(models) {
  for (const re of VISION) {
    const m = models.find((x) => re.test(x) && !/embed/i.test(x));
    if (m) return m;
  }
  return null;
}

function systemPrompt() {
  const lang = LANG_NAME[data.getSettings().language] || 'Türkçe';
  return `Sen Rota tarayıcısının yerel yardımcısısın. Kısa, doğru ve düzenli cevap ver. Cevabını ${lang} yaz. Uydurma bilgi verme.`;
}

// Streams a chat answer; onChunk gets each new piece of text.
async function chat(messages, onChunk, signal, opts = {}) {
  const st = await status();
  if (!st.ok) throw new Error('ollama-off');
  const model = opts.model || st.model;
  if (!model) throw new Error(opts.vision ? 'no-vision' : 'no-model');
  if (model === engine.NAME) return engine.chat([{ role: 'system', content: systemPrompt() }, ...messages], onChunk, signal, opts.onRead);
  const res = await fetch(`${BASE}/api/chat`, {
    method: 'POST',
    signal,
    body: JSON.stringify({ model, messages: [{ role: 'system', content: systemPrompt() }, ...messages], stream: true, keep_alive: '3m', ...(opts.numCtx ? { options: { num_ctx: opts.numCtx } } : {}) }),
  });
  if (!res.ok) throw new Error(`ollama-${res.status}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let full = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (msg.error) throw new Error(msg.error);
      const piece = msg.message && msg.message.content;
      if (piece) {
        full += piece;
        onChunk(piece);
      }
    }
  }
  return full;
}

// One-shot answer without streaming (used for tab grouping).
async function complete(prompt, signal) {
  let out = '';
  await chat([{ role: 'user', content: prompt }], (p) => (out += p), signal);
  return out;
}

// One JSON answer (Ollama's JSON mode), not streamed. Used by the research desk.
async function json(prompt, opts = {}) {
  const st = await status();
  if (!st.ok) throw new Error('ollama-off');
  if (!st.model) throw new Error('no-model');
  if (st.builtin) return engine.json([{ role: 'system', content: systemPrompt() }, { role: 'user', content: prompt }], opts.signal || AbortSignal.timeout(300000));
  const res = await fetch(`${BASE}/api/chat`, {
    method: 'POST',
    signal: opts.signal || AbortSignal.timeout(300000),
    body: JSON.stringify({
      model: st.model, stream: false, format: 'json', keep_alive: '3m',
      options: { num_ctx: opts.numCtx || 8192, temperature: 0.2 },
      messages: [{ role: 'system', content: systemPrompt() }, { role: 'user', content: prompt }],
    }),
  });
  if (!res.ok) throw new Error(`ollama-${res.status}`);
  const j = await res.json();
  if (j.error) throw new Error(j.error);
  return (j.message && j.message.content) || '';
}

async function embed(texts) {
  const st = await status();
  if (!st.ok || !st.embed) return null;
  const out = [];
  for (let i = 0; i < texts.length; i += 64) {
    const res = await fetch(`${BASE}/api/embed`, {
      method: 'POST',
      body: JSON.stringify({ model: st.embed, input: texts.slice(i, i + 64), keep_alive: '2m' }),
      signal: AbortSignal.timeout(60000),
    });
    const json = await res.json();
    if (!json.embeddings) return null;
    out.push(...json.embeddings);
  }
  return out;
}

function cosine(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na * nb) || 1);
}

// Builds the user message for a task.
function buildMessages(task, opts = {}) {
  const msgs = buildRaw(task, opts);
  // Models follow the language of a long English text unless told again at the end.
  const lang = LANG_NAME[data.getSettings().language] || 'Türkçe';
  if (task !== 'translate' && msgs.length) msgs[msgs.length - 1].content += `

(Cevabını ${lang} yaz.)`;
  return msgs;
}

function buildRaw(task, { text = '', question = '', title = '', url = '', prompt = '' } = {}) {
  const head = title || url ? `Sayfa: ${title}\n${url}\n\n` : '';
  const body = String(text).slice(0, 14000);
  // The page comes first and the job last: small models follow it better, and a second
  // question about the same page is answered much faster.
  const page = (job) => [{ role: 'user', content: `${head}${body}\n\n---\n${job.replace('Aşağıdaki', 'Yukarıdaki').replace('Aşağıda ', 'Yukarıda ')}` }];
  if (task === 'custom') return page(prompt);
  if (task === 'chat') return [{ role: 'user', content: question }];
  if (task === 'ask') return page(`${TASKS.ask}\n\nSoru: ${question}`);
  if (task === 'translate') {
    const lang = LANG_NAME[data.getSettings().language] || 'Türkçe';
    return [{ role: 'user', content: `${TASKS.translate} Hedef dil: ${lang}.\n\n---\n${body}` }];
  }
  return page(TASKS[task] || TASKS.summarizeText);
}

module.exports = { status, chat, complete, json, embed, cosine, buildMessages, visionModel, TASKS };
