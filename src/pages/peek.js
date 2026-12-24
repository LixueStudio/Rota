document.getElementById('close').innerHTML = icon('close', 16);
document.getElementById('back').onclick = () => ui.send('peek:close');
document.getElementById('close').onclick = () => ui.send('peek:close');
document.getElementById('tab').onclick = () => ui.send('peek:tab');
addEventListener('keydown', (e) => e.key === 'Escape' && ui.send('peek:close'));
ui.on('peek:box', (b) => Object.assign(document.getElementById('box').style, { left: b.x + 'px', top: b.y + 'px', width: b.width + 'px', height: b.height + 'px' }));
ui.on('peek:title', (t, u) => {
  document.getElementById('title').textContent = t || u;
  document.getElementById('url').textContent = u;
});
