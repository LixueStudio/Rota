// Encrypted .rota backups: settings, bookmarks, history, notes, reading list,
// saved sessions and site permissions. Passwords are not included: they are
// sealed with Windows (DPAPI) to this PC and user account.
//
// File layout: "ROTABAK1" | salt (16) | iv (12) | GCM tag (16) | AES-256-GCM(gzip(JSON))
// The key comes from the user's backup password with scrypt.
const crypto = require('crypto');
const zlib = require('zlib');

const MAGIC = Buffer.from('ROTABAK1');
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function key(pass, salt) {
  return crypto.scryptSync(String(pass), salt, 32, SCRYPT);
}

function encrypt(obj, pass) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(pass, salt), iv);
  const body = Buffer.concat([c.update(zlib.gzipSync(JSON.stringify(obj))), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), body]);
}

function decrypt(buf, pass) {
  if (buf.length < 52 || !buf.subarray(0, 8).equals(MAGIC)) throw new Error('not-rota');
  const salt = buf.subarray(8, 24);
  const iv = buf.subarray(24, 36);
  const tag = buf.subarray(36, 52);
  const d = crypto.createDecipheriv('aes-256-gcm', key(pass, salt), iv);
  d.setAuthTag(tag);
  let plain;
  try {
    plain = Buffer.concat([d.update(buf.subarray(52)), d.final()]);
  } catch {
    throw new Error('bad-password');
  }
  return JSON.parse(zlib.gunzipSync(plain).toString('utf8'));
}

module.exports = { encrypt, decrypt };
