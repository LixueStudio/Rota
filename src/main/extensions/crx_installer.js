// Chrome Web Store installer: download a CRX3 package from Google's update server, check its
// signature, unpack it into <userData>/Extensions/<id>/<version>/ and load it.
// Loaded only when something is installed or updated, so it costs nothing at startup.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { app } = require('electron');

const ID_RE = /^[a-p]{32}$/;

function root() {
  return path.join(app.getPath('userData'), 'Extensions');
}

function prodversion() {
  return process.versions.chrome || '140.0.0.0';
}

function downloadUrl(id) {
  return `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=${prodversion()}&acceptformat=crx2,crx3&x=id%3D${id}%26uc`;
}

// An id or any Web Store address ("…/detail/name/<id>") → the 32-letter id.
function parseId(input) {
  const s = String(input || '').trim();
  if (ID_RE.test(s)) return s;
  const m = s.match(/(?:^|[/=])([a-p]{32})(?:[/?#&]|$)/);
  return m ? m[1] : null;
}

// ---------------------------------------------------------------- protobuf (just enough for the CRX3 header)
function readVarint(buf, pos) {
  let result = 0;
  let shift = 0;
  for (;;) {
    if (pos >= buf.length) throw new Error('bad varint');
    const b = buf[pos++];
    result += (b & 0x7f) * 2 ** shift;
    if (!(b & 0x80)) return [result, pos];
    shift += 7;
  }
}

function fields(buf) {
  const out = [];
  let pos = 0;
  while (pos < buf.length) {
    let key;
    [key, pos] = readVarint(buf, pos);
    const num = Math.floor(key / 8);
    const type = key & 7;
    if (type === 0) {
      let v;
      [v, pos] = readVarint(buf, pos);
      out.push([num, v]);
    } else if (type === 2) {
      let len;
      [len, pos] = readVarint(buf, pos);
      out.push([num, buf.subarray(pos, pos + len)]);
      pos += len;
    } else if (type === 5) {
      pos += 4;
    } else if (type === 1) {
      pos += 8;
    } else {
      throw new Error('bad protobuf');
    }
  }
  return out;
}

function idFromKey(key) {
  const hex = crypto.createHash('sha256').update(key).digest('hex').slice(0, 32);
  return [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

// ---------------------------------------------------------------- CRX header
// CRX3: "Cr24" | uint32 version=3 | uint32 header length | CrxFileHeader (protobuf) | ZIP
// CRX2: "Cr24" | uint32 version=2 | uint32 key length | uint32 signature length | key | signature | ZIP
function parseCrx(buf) {
  if (buf.length < 16 || buf.toString('latin1', 0, 4) !== 'Cr24') throw new Error('Bu bir Chrome eklenti paketi değil');
  const version = buf.readUInt32LE(4);
  if (version === 2) {
    const keyLen = buf.readUInt32LE(8);
    const sigLen = buf.readUInt32LE(12);
    const key = buf.subarray(16, 16 + keyLen);
    const sig = buf.subarray(16 + keyLen, 16 + keyLen + sigLen);
    const zip = buf.subarray(16 + keyLen + sigLen);
    const ok = crypto.verify('sha1', zip, { key, format: 'der', type: 'spki' }, sig);
    return { zip, key, id: idFromKey(key), verified: ok };
  }
  if (version !== 3) throw new Error(`Desteklenmeyen paket sürümü (${version})`);
  const headerLen = buf.readUInt32LE(8);
  const header = buf.subarray(12, 12 + headerLen);
  const zip = buf.subarray(12 + headerLen);
  const proofs = [];
  let signedData = null;
  for (const [num, val] of fields(header)) {
    if ((num === 2 || num === 3) && Buffer.isBuffer(val)) {
      const p = { kind: num === 2 ? 'rsa' : 'ecdsa' };
      for (const [n, v] of fields(val)) {
        if (n === 1) p.key = v;
        if (n === 2) p.sig = v;
      }
      if (p.key && p.sig) proofs.push(p);
    } else if (num === 10000 && Buffer.isBuffer(val)) {
      signedData = val;
    }
  }
  if (!signedData) throw new Error('Paket imzasız');
  let crxId = null;
  for (const [n, v] of fields(signedData)) if (n === 1 && Buffer.isBuffer(v)) crxId = v;
  if (!crxId || crxId.length !== 16) throw new Error('Paket kimliği okunamadı');
  const id = [...crxId.toString('hex')].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
  // The developer's own key is the one whose hash is the extension id.
  const own = proofs.find((p) => idFromKey(p.key) === id);
  if (!own) throw new Error('Paketin imza anahtarı eklenti kimliğiyle uyuşmuyor');
  const len = Buffer.alloc(4);
  len.writeUInt32LE(signedData.length);
  const signed = Buffer.concat([Buffer.from('CRX3 SignedData\x00', 'latin1'), len, signedData, zip]);
  const verified = crypto.verify('sha256', signed, { key: own.key, format: 'der', type: 'spki' }, own.sig);
  return { zip, key: own.key, id, verified };
}

// ---------------------------------------------------------------- ZIP (stored + deflate, no ZIP64)
function unzip(zip, dest) {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Paketin içi okunamadı');
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  const base = path.resolve(dest);
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error('Paket bozuk');
    const method = zip.readUInt16LE(p + 10);
    const compSize = zip.readUInt32LE(p + 20);
    const size = zip.readUInt32LE(p + 24);
    const nameLen = zip.readUInt16LE(p + 28);
    const extraLen = zip.readUInt16LE(p + 30);
    const commentLen = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const name = zip.toString('utf8', p + 46, p + 46 + nameLen).replace(/\\/g, '/');
    p += 46 + nameLen + extraLen + commentLen;
    const target = path.resolve(base, name);
    if (target !== base && !target.startsWith(base + path.sep)) throw new Error('Paket güvensiz bir dosya yolu içeriyor');
    if (name.endsWith('/')) {
      fs.mkdirSync(target, { recursive: true });
      continue;
    }
    if (zip.readUInt32LE(local) !== 0x04034b50) throw new Error('Paket bozuk');
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const raw = zip.subarray(start, start + compSize);
    let body;
    if (method === 0) body = raw;
    else if (method === 8) body = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(size, 1) + 1024 });
    else throw new Error('Paket desteklenmeyen bir sıkıştırma kullanıyor');
    total += body.length;
    if (total > 512 * 1024 * 1024) throw new Error('Paket çok büyük');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, body);
  }
}

function readManifest(dir) {
  const text = fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8').replace(/^﻿/, '');
  return JSON.parse(text);
}

// ---------------------------------------------------------------- download + unpack
async function fetchCrx(ses, id) {
  const res = await ses.fetch(downloadUrl(id), { signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`Eklenti indirilemedi (HTTP ${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 100) throw new Error('Bu eklenti indirilemedi — mağazadan kaldırılmış ya da yalnız Chrome’a özel olabilir');
  return buf;
}

// Unpacks into a temporary folder; the caller decides whether to keep it.
async function prepare(ses, input) {
  const id = parseId(input);
  if (!id) throw new Error('Geçerli bir eklenti kimliği ya da mağaza bağlantısı değil');
  const crx = parseCrx(await fetchCrx(ses, id));
  if (crx.id !== id) throw new Error('İndirilen paket başka bir eklentiye ait');
  if (!crx.verified) throw new Error('Paketin imzası doğrulanamadı — kurulmadı');
  const dir = path.join(root(), id);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.tmp-${crypto.randomBytes(4).toString('hex')}`);
  try {
    unzip(crx.zip, tmp);
    const manifest = readManifest(tmp);
    // Keep the store id: Electron derives the id from manifest.key when it is present.
    if (!manifest.key) {
      manifest.key = crx.key.toString('base64');
      fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify(manifest, null, 2));
    }
    return { id, tmp, manifest };
  } catch (err) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw err;
  }
}

// Moves the unpacked folder to <id>/<version>/ and removes older versions.
function commit(prep) {
  const dir = path.join(root(), prep.id);
  const version = String(prep.manifest.version || '0').replace(/[^0-9A-Za-z._-]/g, '_');
  const final = path.join(dir, version);
  fs.rmSync(final, { recursive: true, force: true });
  fs.renameSync(prep.tmp, final);
  for (const name of fs.readdirSync(dir)) {
    if (name !== version) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
  }
  return final;
}

function discard(prep) {
  if (prep && prep.tmp) fs.rmSync(prep.tmp, { recursive: true, force: true });
}

// ---------------------------------------------------------------- update check (Omaha protocol)
function compareVersions(a, b) {
  const pa = String(a).split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b).split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

// installed: [{ id, version }] → [{ id, version: newer }]
async function checkUpdates(ses, installed) {
  const out = [];
  for (let i = 0; i < installed.length; i += 20) {
    const chunk = installed.slice(i, i + 20);
    const qs = chunk.map((x) => `x=${encodeURIComponent(`id=${x.id}&v=${x.version}&uc`)}`).join('&');
    try {
      const res = await ses.fetch(`https://clients2.google.com/service/update2/crx?response=updatecheck&acceptformat=crx2,crx3&prodversion=${prodversion()}&${qs}`, { signal: AbortSignal.timeout(20000) });
      const xml = await res.text();
      for (const m of xml.matchAll(/<app\s+appid="([a-p]{32})"[^>]*>([\s\S]*?)<\/app>/g)) {
        const uc = m[2].match(/<updatecheck\b[^>]*>/);
        if (!uc || !/status="ok"/.test(uc[0])) continue;
        const v = (uc[0].match(/\bversion="([^"]+)"/) || [])[1];
        const cur = chunk.find((x) => x.id === m[1]);
        if (v && cur && compareVersions(v, cur.version) > 0) out.push({ id: m[1], version: v });
      }
    } catch {
      // offline: try again next time
    }
  }
  return out;
}

module.exports = { root, parseId, parseCrx, unzip, prepare, commit, discard, checkUpdates, compareVersions, idFromKey };
