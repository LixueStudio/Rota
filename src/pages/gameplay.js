// Three small original games for the break drawer. Scores stay in this window's local storage.
const game = new URLSearchParams(location.search).get('g') || 'neon';
const stage = $('#stage');

function getBest() {
  try {
    return Number(localStorage.getItem('best-' + game)) || 0;
  } catch {
    return 0;
  }
}
function setBest(v) {
  try {
    localStorage.setItem('best-' + game, String(v));
  } catch {
    // private storage off
  }
}
const showBest = (unit = '') => ($('#best').textContent = getBest() ? `En iyi: ${getBest()}${unit}` : '');

function message(html, onStart) {
  const m = el('div', { class: 'msg', html });
  m.onclick = () => {
    m.remove();
    onStart();
  };
  stage.append(m);
}

// ---------------------------------------------------------------- Neon Kaçış
function neon() {
  document.title = 'Neon Kaçış';
  const cv = el('canvas');
  stage.append(cv);
  const ctx = cv.getContext('2d');
  let W = 0;
  let H = 0;
  const fit = () => {
    W = cv.width = stage.clientWidth * devicePixelRatio;
    H = cv.height = stage.clientHeight * devicePixelRatio;
  };
  fit();
  addEventListener('resize', fit);
  let player;
  let blocks;
  let t0;
  let running = false;
  let keys = {};
  addEventListener('keydown', (e) => (keys[e.key] = true));
  addEventListener('keyup', (e) => (keys[e.key] = false));
  cv.addEventListener('pointermove', (e) => {
    if (running) player.x = (e.offsetX * devicePixelRatio);
  });
  const hues = [280, 320, 190, 140, 30];
  function reset() {
    player = { x: W / 2, r: 14 * devicePixelRatio };
    blocks = [];
    t0 = performance.now();
    running = true;
    requestAnimationFrame(loop);
  }
  function loop(now) {
    if (!running) return;
    const secs = (now - t0) / 1000;
    const speed = (3 + secs * 0.25) * devicePixelRatio;
    if (keys.ArrowLeft) player.x -= 9 * devicePixelRatio;
    if (keys.ArrowRight) player.x += 9 * devicePixelRatio;
    player.x = Math.max(player.r, Math.min(W - player.r, player.x));
    if (Math.random() < 0.035 + secs * 0.0015) {
      const w = (24 + Math.random() * 70) * devicePixelRatio;
      blocks.push({ x: Math.random() * (W - w), y: -30, w, h: 16 * devicePixelRatio, hue: hues[(Math.random() * hues.length) | 0] });
    }
    ctx.fillStyle = 'rgba(12, 11, 18, .35)';
    ctx.fillRect(0, 0, W, H);
    const py = H - 40 * devicePixelRatio;
    for (const b of blocks) {
      b.y += speed;
      ctx.shadowBlur = 18;
      ctx.shadowColor = `hsl(${b.hue} 90% 60%)`;
      ctx.fillStyle = `hsl(${b.hue} 90% 62%)`;
      ctx.fillRect(b.x, b.y, b.w, b.h);
      const nx = Math.max(b.x, Math.min(player.x, b.x + b.w));
      const ny = Math.max(b.y, Math.min(py, b.y + b.h));
      if ((nx - player.x) ** 2 + (ny - py) ** 2 < player.r ** 2) running = false;
    }
    blocks = blocks.filter((b) => b.y < H + 40);
    ctx.shadowBlur = 24;
    ctx.shadowColor = '#f0abfc';
    ctx.fillStyle = '#fdf4ff';
    ctx.beginPath();
    ctx.arc(player.x, py, player.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    const score = Math.floor(secs * 10);
    $('#score').textContent = score;
    if (running) requestAnimationFrame(loop);
    else {
      if (score > getBest()) setBest(score);
      showBest();
      message(`Çarptın! Puan: ${score}<small>Yeniden başlamak için tıkla</small>`, reset);
    }
  }
  showBest();
  message('Neon Kaçış<small>Düşen bloklardan kaç. Fareyi oynat ya da ← → kullan.<br>Başlamak için tıkla</small>', reset);
}

// ---------------------------------------------------------------- Renk Zinciri
function chain() {
  document.title = 'Renk Zinciri';
  const COLORS = ['#a855f7', '#22d3ee', '#facc15', '#f43f5e'];
  const box = el('div', { class: 'pads' });
  const pads = COLORS.map((c, i) => {
    const p = el('div', { class: 'pad', style: `background:${c};color:${c}` });
    p.onclick = () => press(i);
    box.append(p);
    return p;
  });
  stage.append(box);
  let seq = [];
  let pos = 0;
  let accept = false;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function flashPad(i, ms) {
    pads[i].classList.add('on');
    await sleep(ms);
    pads[i].classList.remove('on');
    await sleep(120);
  }
  async function next() {
    accept = false;
    seq.push((Math.random() * 4) | 0);
    $('#score').textContent = seq.length - 1;
    await sleep(500);
    const ms = Math.max(220, 520 - seq.length * 18);
    for (const i of seq) await flashPad(i, ms);
    pos = 0;
    accept = true;
  }
  async function press(i) {
    if (!accept) return;
    flashPad(i, 160);
    if (i !== seq[pos]) {
      accept = false;
      const score = seq.length - 1;
      if (score > getBest()) setBest(score);
      showBest();
      message(`Zincir koptu! Puan: ${score}<small>Yeniden başlamak için tıkla</small>`, start);
      return;
    }
    pos++;
    if (pos === seq.length) next();
  }
  function start() {
    seq = [];
    next();
  }
  showBest();
  message('Renk Zinciri<small>Yanan renkleri aynı sırayla tıkla. Her turda zincir uzar.<br>Başlamak için tıkla</small>', start);
}

// ---------------------------------------------------------------- Hızlı Parmak
function reflex() {
  document.title = 'Hızlı Parmak';
  const area = el('div', { class: 'reflex' });
  stage.append(area);
  let state = 'idle';
  let timer = null;
  let shownAt = 0;
  const tries = [];
  const set = (bg, text) => {
    area.style.backgroundColor = bg;
    area.innerHTML = text;
  };
  function arm() {
    state = 'wait';
    set('#7f1d1d', 'Bekle… yeşil olunca tıkla');
    timer = setTimeout(() => {
      state = 'go';
      shownAt = performance.now();
      set('#15803d', 'ŞİMDİ!');
    }, 1200 + Math.random() * 2500);
  }
  area.onclick = () => {
    if (state === 'idle' || state === 'done') return arm();
    if (state === 'wait') {
      clearTimeout(timer);
      state = 'done';
      return set('#1f1d2b', 'Erken bastın!<small style="display:block;color:#a1a1aa;font-size:13px">Tekrar denemek için tıkla</small>');
    }
    const ms = Math.round(performance.now() - shownAt);
    tries.push(ms);
    const avg = Math.round(tries.slice(-5).reduce((a, b) => a + b, 0) / Math.min(5, tries.length));
    $('#score').textContent = `${ms} ms`;
    if (!getBest() || ms < getBest()) setBest(ms);
    showBest(' ms');
    state = 'done';
    set('#1f1d2b', `${ms} ms<small style="display:block;color:#a1a1aa;font-size:13px">Son 5 ortalaması: ${avg} ms · tekrar için tıkla</small>`);
  };
  showBest(' ms');
  set('#1f1d2b', 'Hızlı Parmak<small style="display:block;color:#a1a1aa;font-size:13px">Ekran yeşile dönünce hemen tıkla. Başlamak için tıkla</small>');
}

({ neon, chain, reflex }[game] || neon)();
