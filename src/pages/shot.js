// Screenshot editor: arrows, pen, frames, text and pixelated (censored) areas.
const cv = $('#cv');
const ctx = cv.getContext('2d');
let tool = 'arrow';
const history = [];
let start = null;
let snapshot = null;
let path = [];

const color = () => $('#color').value;
const size = () => Number($('#size').value);

function pos(e) {
  const r = cv.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * cv.width, y: ((e.clientY - r.top) / r.height) * cv.height };
}

function save() {
  history.push(ctx.getImageData(0, 0, cv.width, cv.height));
  if (history.length > 30) history.shift();
}

function arrow(a, b) {
  const w = size();
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  const head = Math.max(14, w * 4);
  ctx.strokeStyle = ctx.fillStyle = color();
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x - Math.cos(ang) * head * 0.8, b.y - Math.sin(ang) * head * 0.8);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(b.x, b.y);
  ctx.lineTo(b.x - head * Math.cos(ang - 0.45), b.y - head * Math.sin(ang - 0.45));
  ctx.lineTo(b.x - head * Math.cos(ang + 0.45), b.y - head * Math.sin(ang + 0.45));
  ctx.closePath();
  ctx.fill();
}

function pixelate(a, b) {
  const x = Math.round(Math.min(a.x, b.x));
  const y = Math.round(Math.min(a.y, b.y));
  const w = Math.round(Math.abs(b.x - a.x));
  const h = Math.round(Math.abs(b.y - a.y));
  if (w < 2 || h < 2) return;
  const block = Math.max(8, Math.round(Math.min(w, h) / 10));
  const img = ctx.getImageData(x, y, w, h);
  for (let by = 0; by < h; by += block) {
    for (let bx = 0; bx < w; bx += block) {
      const i = (by * w + bx) * 4;
      ctx.fillStyle = `rgb(${img.data[i]},${img.data[i + 1]},${img.data[i + 2]})`;
      ctx.fillRect(x + bx, y + by, Math.min(block, w - bx), Math.min(block, h - by));
    }
  }
}

cv.addEventListener('pointerdown', (e) => {
  if (tool === 'text') return placeText(e);
  cv.setPointerCapture(e.pointerId);
  save();
  start = pos(e);
  snapshot = ctx.getImageData(0, 0, cv.width, cv.height);
  path = [start];
});
cv.addEventListener('pointermove', (e) => {
  if (!start) return;
  const p = pos(e);
  ctx.putImageData(snapshot, 0, 0);
  if (tool === 'pen') {
    path.push(p);
    ctx.strokeStyle = color();
    ctx.lineWidth = size();
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    path.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.stroke();
  } else if (tool === 'arrow') arrow(start, p);
  else if (tool === 'rect') {
    ctx.strokeStyle = color();
    ctx.lineWidth = size();
    ctx.strokeRect(start.x, start.y, p.x - start.x, p.y - start.y);
  } else if (tool === 'blur') {
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(start.x, start.y, p.x - start.x, p.y - start.y);
    ctx.setLineDash([]);
  }
});
cv.addEventListener('pointerup', (e) => {
  if (!start) return;
  const p = pos(e);
  if (tool === 'blur') {
    ctx.putImageData(snapshot, 0, 0);
    pixelate(start, p);
  }
  start = null;
});

function placeText(e) {
  const box = $('#txt');
  const at = pos(e);
  box.style.left = e.clientX + 'px';
  box.style.top = e.clientY - 16 + 'px';
  box.style.color = color();
  box.textContent = '';
  box.style.display = 'block';
  box.focus();
  const done = () => {
    box.removeEventListener('blur', done);
    box.style.display = 'none';
    const text = box.textContent.trim();
    if (!text) return;
    save();
    const scale = cv.width / cv.getBoundingClientRect().width;
    ctx.font = `600 ${Math.round(22 * scale)}px system-ui, sans-serif`;
    ctx.lineWidth = Math.max(3, 4 * scale);
    ctx.strokeStyle = 'rgba(0,0,0,.6)';
    ctx.strokeText(text, at.x, at.y + 8 * scale);
    ctx.fillStyle = color();
    ctx.fillText(text, at.x, at.y + 8 * scale);
  };
  box.addEventListener('blur', done);
  box.onkeydown = (k) => k.key === 'Enter' && (k.preventDefault(), box.blur());
}

for (const b of document.querySelectorAll('.tool')) {
  b.onclick = () => {
    tool = b.dataset.tool;
    document.querySelectorAll('.tool').forEach((x) => x.classList.toggle('on', x === b));
  };
}
function undo() {
  const last = history.pop();
  if (last) ctx.putImageData(last, 0, 0);
}
$('#undo').onclick = undo;
addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === 'z' && document.activeElement !== $('#txt')) {
    e.preventDefault();
    undo();
  }
});
$('#copy').onclick = async () => flash((await rota.call('shot:copy', cv.toDataURL('image/png'))) ? 'Panoya kopyalandı' : 'Kopyalanamadı');
$('#save').onclick = async () => {
  const f = await rota.call('shot:save', cv.toDataURL('image/png'));
  if (f) flash('Kaydedildi');
};

(async () => {
  const url = await rota.call('shot:get');
  if (!url) {
    $('#stage').textContent = 'Düzenlenecek ekran görüntüsü yok.';
    return;
  }
  const img = new Image();
  img.onload = () => {
    cv.width = img.naturalWidth;
    cv.height = img.naturalHeight;
    ctx.drawImage(img, 0, 0);
  };
  img.src = url;
})();
