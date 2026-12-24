// Rota's own local AI, so nobody has to install Ollama or type commands: one button in the
// AI panel downloads a small engine (llama.cpp, MIT) and a language model into Rota's data
// folder. Both are pinned to one exact file and checked with SHA-256 before use.
//
// The engine runs only while it answers: it is started on the first question, listens on
// 127.0.0.1 behind a random key, and is closed after three quiet minutes (all memory back).
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const electron = require('electron');

const ENGINE = {
  file: 'llama-b12893-bin-win-cpu-x64.zip',
  url: 'https://github.com/ggml-org/llama.cpp/releases/download/b12893/llama-b12893-bin-win-cpu-x64.zip',
  size: 25430630,
  sha256: '08931333f211b9210872b3f5ff7a18251947a53ef0aed5a542f8b951b2c4839d',
};
const MODEL = {
  file: 'qwen2.5-3b-instruct-q4_k_m.gguf',
  url: 'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/7dabda4d13d513e3e842b20f0d435c732f172cbe/qwen2.5-3b-instruct-q4_k_m.gguf',
  size: 2104932768,
  sha256: '626b4a6678b86442240e33df819e00132d3ba7dddfe1cdc4fbb18e0a9615c62d',
};
const NAME = 'Rota (Qwen 2.5 3B)';
const TOTAL = ENGINE.size + MODEL.size;
const CONTEXT = 12288;
const IDLE_MS = (process.env.ROTA_CHECK && Number(process.env.ROTA_AI_IDLE)) || 3 * 60000;
const VCRT = ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'];
// The package also carries converters, benchmarks and a tunnel program; only these are kept.
const KEEP = /^(llama-server\.exe|llama-server-impl\.dll|llama\.dll|llama-common\.dll|mtmd\.dll|libomp\.dll|ggml(-base|-cpu-[a-z0-9]+)?\.dll|LICENSE.*)$/i;

function supported() {
  return process.platform === 'win32' && process.arch === 'x64';
}

// Shared by all profiles: nobody wants the 2 GB model twice.
function dir() {
  return path.join(require('./profiles').base(), 'yapay-zeka');
}
const engineDir = () => path.join(dir(), 'motor');
const modelFile = () => path.join(dir(), MODEL.file);
const doneFile = () => path.join(dir(), 'kurulu.json');

function installed() {
  try {
    const j = JSON.parse(fs.readFileSync(doneFile(), 'utf8'));
    return j.engine === ENGINE.sha256 && j.model === MODEL.sha256 &&
      fs.statSync(modelFile()).size === MODEL.size && fs.existsSync(path.join(engineDir(), 'llama-server.exe'));
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- set-up (download, check, unpack)
const state = { phase: 'idle', got: 0, total: TOTAL, error: null }; // idle | download | verify | unpack | error
let ctl = null;

function source(item) {
  // Checks fetch the same files from a small server on this PC.
  const local = process.env.ROTA_CHECK && process.env.ROTA_AI_SOURCE;
  return local ? `${local}/${item.file}` : item.url;
}

async function sha256(file) {
  const h = crypto.createHash('sha256');
  for await (const part of fs.createReadStream(file, { highWaterMark: 4 * 1024 * 1024 })) h.update(part);
  return h.digest('hex');
}

function sizeOf(file) {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

// One attempt; continues a half-finished file.
async function fetchPart(item, part, before, signal) {
  const have = sizeOf(part);
  if (have === item.size) return;
  if (have > item.size) fs.rmSync(part, { force: true });
  const from = have < item.size ? have : 0;
  const stall = new AbortController();
  const stop = () => stall.abort();
  signal.addEventListener('abort', stop, { once: true });
  let timer = setTimeout(stop, 45000);
  try {
    // net.fetch goes through Chromium, so the system proxy and Rota's proxy setting apply.
    const res = await electron.session.defaultSession.fetch(source(item), { signal: stall.signal, headers: from ? { Range: `bytes=${from}-` } : {}, bypassCustomProtocolHandlers: true });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const append = from > 0 && res.status === 206;
    const out = await fs.promises.open(part, append ? 'a' : 'w');
    let at = append ? from : 0;
    try {
      const reader = res.body.getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        clearTimeout(timer);
        timer = setTimeout(stop, 45000);
        at += value.length;
        if (at > item.size) throw new Error('size');
        await out.write(value);
        state.got = before + at;
      }
    } finally {
      await out.close();
    }
    if (at !== item.size) throw new Error('short');
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}

async function download(item, target, before, signal) {
  const part = target + '.part';
  let tries = 0;
  for (;;) {
    const had = sizeOf(part);
    try {
      state.phase = 'download';
      await fetchPart(item, part, before, signal);
      break;
    } catch (err) {
      if (signal.aborted) throw new Error('cancelled');
      if (err && err.code === 'ENOSPC') throw new Error('disk');
      // Progress was made: the connection is just shaky, keep going.
      tries = sizeOf(part) > had ? 1 : tries + 1;
      if (tries > 5) throw new Error('network');
      await new Promise((r) => setTimeout(r, 1500 * tries));
      if (signal.aborted) throw new Error('cancelled');
    }
  }
  state.phase = 'verify';
  if ((await sha256(part)) !== item.sha256) {
    fs.rmSync(part, { force: true });
    throw new Error('hash');
  }
  if (signal.aborted) throw new Error('cancelled');
  fs.renameSync(part, target);
}

function unpack(zipFile) {
  state.phase = 'unpack';
  const tmp = engineDir() + '.yeni';
  fs.rmSync(tmp, { recursive: true, force: true });
  require('./extensions/crx_installer').unzip(fs.readFileSync(zipFile), tmp);
  for (const f of fs.readdirSync(tmp)) if (!KEEP.test(f)) fs.rmSync(path.join(tmp, f), { recursive: true, force: true });
  // Microsoft's C++ runtime: missing on a freshly installed Windows.
  for (const f of VCRT) fs.writeFileSync(path.join(tmp, f), fs.readFileSync(path.join(__dirname, '..', '..', 'assets', 'vcrt', f)));
  fs.rmSync(engineDir(), { recursive: true, force: true });
  fs.renameSync(tmp, engineDir());
  fs.rmSync(zipFile, { force: true });
}

async function freeSpace() {
  try {
    const s = await fs.promises.statfs(dir());
    return s.bavail * s.bsize;
  } catch {
    return Infinity;
  }
}

async function setup() {
  if (ctl || installed()) return;
  if (!supported()) return;
  ctl = new AbortController();
  const { signal } = ctl;
  Object.assign(state, { phase: 'download', got: 0, error: null });
  try {
    fs.mkdirSync(dir(), { recursive: true });
    const zip = path.join(dir(), ENGINE.file);
    const left = TOTAL - sizeOf(zip) - sizeOf(zip + '.part') - sizeOf(modelFile()) - sizeOf(modelFile() + '.part');
    if ((await freeSpace()) < left + 400 * 1024 * 1024) throw new Error('disk');
    const engineOk = fs.existsSync(path.join(engineDir(), 'llama-server.exe'));
    if (!engineOk) {
      await download(ENGINE, zip, 0, signal);
      unpack(zip);
    }
    state.got = ENGINE.size;
    if (sizeOf(modelFile()) !== MODEL.size) await download(MODEL, modelFile(), ENGINE.size, signal);
    fs.writeFileSync(doneFile(), JSON.stringify({ engine: ENGINE.sha256, model: MODEL.sha256 }));
    state.phase = 'idle';
  } catch (err) {
    const m = String((err && err.message) || err);
    state.phase = m === 'cancelled' ? 'idle' : 'error';
    state.error = m === 'cancelled' ? null : ['disk', 'network', 'hash'].includes(m) ? m : err && err.code === 'ENOSPC' ? 'disk' : 'other';
    if (state.error === 'other') console.error('ai setup', err);
  } finally {
    ctl = null;
  }
}

function cancel() {
  if (ctl) ctl.abort();
}

function remove() {
  cancel();
  stop();
  // The program file stays locked for a moment after it is closed.
  return fs.promises.rm(dir(), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).then(() => true, () => false);
}

function setupState() {
  return { ...state, supported: supported(), installed: installed(), running: !!ctl, partial: sizeOf(modelFile() + '.part') > 0, ram: Math.round(os.totalmem() / 1024 ** 3) };
}

// ---------------------------------------------------------------- running it
let server = null; // { child, port, key, ready }
let active = 0;
let idle = null;

const lockFile = () => path.join(dir(), `calisan-${process.pid}.json`);

// After a crash of Rota its engine would stay behind with 2 GB of memory: close it.
async function cleanOrphans() {
  let names = [];
  try {
    names = fs.readdirSync(dir()).filter((n) => /^calisan-\d+\.json$/.test(n));
  } catch {
    return;
  }
  for (const n of names) {
    const owner = Number(n.match(/\d+/)[0]);
    if (owner === process.pid) continue;
    if (await isProcess(owner, path.basename(process.execPath))) continue;
    try {
      const { pid } = JSON.parse(fs.readFileSync(path.join(dir(), n), 'utf8'));
      if (await isProcess(pid, 'llama-server.exe')) process.kill(pid);
    } catch {
      // already gone
    }
    fs.rmSync(path.join(dir(), n), { force: true });
  }
}

function isProcess(pid, name) {
  return new Promise((resolve) => {
    if (!Number.isInteger(pid)) return resolve(false);
    execFile('tasklist.exe', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 8000 }, (err, out) => resolve(!err && String(out).toLowerCase().includes(`"${name.toLowerCase()}"`)));
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

async function launch() {
  await cleanOrphans();
  const port = await freePort();
  const key = crypto.randomBytes(24).toString('hex');
  // Writing is limited by memory speed (4-6 threads were twice as fast as 16), reading by cores.
  // A quarter of the cores stays free: with all of them busy, everything (this too) gets slower.
  const cores = Math.max(2, Math.min(12, Math.floor((os.cpus().length / 2) * 0.75)));
  // Relative paths: the user's folder may contain any letters.
  const child = spawn(path.join(engineDir(), 'llama-server.exe'), [
    '-m', path.join('..', MODEL.file), '--host', '127.0.0.1', '--port', String(port),
    '-c', String(CONTEXT), '-np', '1', '-t', String(Math.min(6, cores)), '-tb', String(cores), '--no-ui', '--no-slots', '--offline',
  ], { cwd: engineDir(), windowsHide: true, stdio: 'ignore', env: { ...process.env, LLAMA_API_KEY: key } });
  const me = { child, port, key, dead: false };
  server = me;
  const gone = () => {
    me.dead = true;
    if (server === me) server = null;
    fs.rmSync(lockFile(), { force: true });
  };
  child.on('error', gone);
  child.on('exit', gone);
  try {
    fs.writeFileSync(lockFile(), JSON.stringify({ pid: child.pid }));
    // Pages stay smooth while it thinks.
    os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // not important
  }
  const until = Date.now() + 120000;
  while (Date.now() < until) {
    if (me.dead) throw new Error('engine-start');
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) });
      if (r.ok) return me;
    } catch {
      // still loading
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  stop();
  throw new Error('engine-start');
}

let starting = null;
function ensure() {
  if (server && !server.dead && !starting) return Promise.resolve(server);
  if (!starting) starting = launch().finally(() => (starting = null));
  return starting;
}

function stop() {
  clearTimeout(idle);
  if (server && !server.dead) server.child.kill();
  server = null;
}

async function request(body, signal) {
  clearTimeout(idle);
  active++;
  try {
    const s = await ensure();
    if (signal && signal.aborted) throw new Error('abort');
    const res = await fetch(`http://127.0.0.1:${s.port}/v1/chat/completions`, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${s.key}` },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`engine-${res.status}`);
    return res;
  } catch (err) {
    release();
    throw err;
  }
}

function release() {
  active = Math.max(0, active - 1);
  if (active) return;
  clearTimeout(idle);
  idle = setTimeout(stop, IDLE_MS);
}

// A processor reads long pages slowly: keep the start of the page and the closing instruction.
function shorten(messages) {
  const LIMIT = 6000;
  return messages.map(({ role, content }) => {
    const c = String(content || '');
    return { role, content: c.length > LIMIT ? c.slice(0, LIMIT - 1000) + '\n…\n' + c.slice(-990) : c };
  });
}

async function chat(messages, onChunk, signal, onRead) {
  const res = await request({ messages: shorten(messages), stream: true, return_progress: true, temperature: 0.4, max_tokens: 1200 }, signal);
  let full = '';
  try {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:') || line === 'data: [DONE]') continue;
        let msg;
        try {
          msg = JSON.parse(line.slice(5));
        } catch {
          continue;
        }
        if (msg.error) throw new Error(msg.error.message || 'engine');
        const pr = msg.prompt_progress;
        if (pr && pr.total > 300 && onRead) onRead(Math.floor((pr.processed / pr.total) * 100));
        const piece = msg.choices && msg.choices[0] && msg.choices[0].delta && msg.choices[0].delta.content;
        if (piece) {
          full += piece;
          onChunk(piece);
        }
      }
    }
  } finally {
    release();
  }
  return full;
}

async function json(messages, signal) {
  const res = await request({ messages, stream: false, temperature: 0.2, max_tokens: 1500, response_format: { type: 'json_object' } }, signal);
  try {
    const j = await res.json();
    return (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
  } finally {
    release();
  }
}

module.exports = { NAME, installed, setup, cancel, remove, setupState, chat, json, stop };
