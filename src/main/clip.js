// Clipboard helpers. Electron 45 made the clipboard asynchronous (readText / writeText
// return promises, pictures go through ClipboardItem). Everything in Rota that reads the
// clipboard or puts a picture on it goes through here; older Electron versions with the
// synchronous API work too.
const electron = require('electron');

const { clipboard, nativeImage } = electron;

async function readText() {
  try {
    return String((await clipboard.readText()) || '');
  } catch {
    return '';
  }
}

function writeText(text) {
  try {
    const p = clipboard.writeText(String(text));
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {
    // clipboard busy
  }
}

// img: a NativeImage
async function writeImage(img) {
  if (!img || img.isEmpty()) return false;
  if (electron.ClipboardItem && typeof Blob === 'function') {
    try {
      const png = img.toPNG();
      await clipboard.write([new electron.ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]);
      return true;
    } catch {
      // fall through to the old API
    }
  }
  try {
    clipboard.write({ image: img });
    return true;
  } catch {
    return false;
  }
}

// The picture on the clipboard as a NativeImage, or null.
async function readImage() {
  if (typeof clipboard.readImage === 'function' && typeof clipboard.availableFormats === 'function') {
    try {
      if (!clipboard.availableFormats().some((f) => f.startsWith('image/'))) return null;
      const img = clipboard.readImage();
      return img && !img.isEmpty() ? img : null;
    } catch {
      return null;
    }
  }
  try {
    for (const item of await clipboard.read()) {
      const type = item.types.find((t) => t.startsWith('image/'));
      if (!type) continue;
      const blob = await item.getType(type);
      const img = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()));
      return img.isEmpty() ? null : img;
    }
  } catch {
    // nothing readable
  }
  return null;
}

module.exports = { readText, writeText, writeImage, readImage };
