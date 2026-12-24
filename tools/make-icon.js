// Renders assets/icon.svg to assets/icon.png (512x512). Run with: electron tools/make-icon.js
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow } = require('electron');

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(__dirname, '..', 'assets', 'icon.svg'), 'utf8');
  const win = new BrowserWindow({ width: 512, height: 512, show: false, transparent: true, frame: false, webPreferences: { offscreen: true } });
  win.webContents.setFrameRate(10);
  let frames = 0;
  win.webContents.on('paint', (event, dirty, image) => {
    frames++;
    if (frames < 3) return;
    fs.writeFileSync(path.join(__dirname, '..', 'assets', 'icon.png'), image.resize({ width: 512, height: 512 }).toPNG());
    // Windows .ico with PNG-compressed entries.
    const sizes = [16, 24, 32, 48, 64, 128, 256];
    const pngs = sizes.map((s) => image.resize({ width: s, height: s, quality: 'best' }).toPNG());
    const header = Buffer.alloc(6 + 16 * sizes.length);
    header.writeUInt16LE(0, 0);
    header.writeUInt16LE(1, 2);
    header.writeUInt16LE(sizes.length, 4);
    let offset = header.length;
    sizes.forEach((s, i) => {
      const e = 6 + i * 16;
      header.writeUInt8(s === 256 ? 0 : s, e);
      header.writeUInt8(s === 256 ? 0 : s, e + 1);
      header.writeUInt16LE(1, e + 4);
      header.writeUInt16LE(32, e + 6);
      header.writeUInt32LE(pngs[i].length, e + 8);
      header.writeUInt32LE(offset, e + 12);
      offset += pngs[i].length;
    });
    fs.writeFileSync(path.join(__dirname, '..', 'assets', 'icon.ico'), Buffer.concat([header, ...pngs]));
    app.exit(0);
  });
  const html = `<html><body style="margin:0;background:transparent">${svg.replace('<svg ', '<svg width="512" height="512" ')}</body></html>`;
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  setTimeout(() => app.exit(1), 15000);
});
