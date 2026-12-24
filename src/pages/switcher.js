// Ctrl+Tab switcher: hold Ctrl, press Tab to move, let go of Ctrl to switch.
let items = [];
let at = 0;
const wrap = document.getElementById('wrap');
function draw() {
  wrap.textContent = '';
  items.forEach((t, i) => {
    const thumb = el('div', { class: 'thumb' });
    if (t.thumb) thumb.style.backgroundImage = `url("${t.thumb}")`;
    else thumb.append(favImg(t.url));
    const c = el('div', { class: 'card' + (i === at ? ' on' : '') }, thumb, el('div', { class: 'name' }, el('img', { src: siteIcon(t.url), alt: '' }), el('span', {}, t.title || t.url)));
    c.onclick = () => ui.send('switcher:pick', t.id);
    wrap.append(c);
  });
  const on = wrap.children[at];
  if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
ui.on('switcher:data', (d) => {
  items = d.tabs;
  at = Math.min(d.start || 1, items.length - 1);
  draw();
});
addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    at = (at + (e.shiftKey ? -1 : 1) + items.length) % items.length;
    draw();
  } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    at = (at + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length;
    draw();
  } else if (e.key === 'Enter') ui.send('switcher:pick', items[at].id);
  else if (e.key === 'Escape') ui.send('switcher:close');
});
addEventListener('keyup', (e) => {
  if (e.key === 'Control' && items[at]) ui.send('switcher:pick', items[at].id);
});
