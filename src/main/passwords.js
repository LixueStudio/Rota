// Saved logins. Passwords are encrypted with the operating system's key store (DPAPI on Windows).
const { safeStorage } = require('electron');
const { JsonStore } = require('./store');

let store = null;
let nextId = Date.now();

function init() {
  store = new JsonStore('logins', []);
}

function available() {
  return safeStorage.isEncryptionAvailable();
}

function encrypt(text) {
  return safeStorage.encryptString(text).toString('base64');
}

function decrypt(b64) {
  try {
    return safeStorage.decryptString(Buffer.from(b64, 'base64'));
  } catch {
    return null;
  }
}

function list() {
  return store.data
    .map(({ id, origin, username, created, used }) => ({ id, origin, username, created, used }))
    .sort((a, b) => a.origin.localeCompare(b.origin) || a.username.localeCompare(b.username));
}

function forOrigin(origin) {
  return store.data
    .filter((l) => l.origin === origin)
    .sort((a, b) => (b.used || 0) - (a.used || 0))
    .map((l) => ({ id: l.id, username: l.username, password: decrypt(l.password) }))
    .filter((l) => l.password != null);
}

function usernames(origin) {
  return store.data.filter((l) => l.origin === origin).map((l) => ({ id: l.id, username: l.username }));
}

// Returns 'same' when this exact login is already stored, 'update' when the user
// exists with another password, 'new' otherwise.
function compare(origin, username, password) {
  const hit = store.data.find((l) => l.origin === origin && l.username === username);
  if (!hit) return 'new';
  return decrypt(hit.password) === password ? 'same' : 'update';
}

function save(origin, username, password) {
  const now = Date.now();
  const hit = store.data.find((l) => l.origin === origin && l.username === username);
  if (hit) {
    hit.password = encrypt(password);
    hit.used = now;
  } else {
    store.data.push({ id: String(nextId++), origin, username, password: encrypt(password), created: now, used: now });
  }
  store.save();
}

function touch(origin, username) {
  const hit = store.data.find((l) => l.origin === origin && l.username === username);
  if (hit) {
    hit.used = Date.now();
    store.save();
  }
}

function reveal(id) {
  const hit = store.data.find((l) => l.id === id);
  return hit ? decrypt(hit.password) : null;
}

function get(id) {
  const hit = store.data.find((l) => l.id === id);
  return hit ? { username: hit.username, password: decrypt(hit.password) } : null;
}

function remove(id) {
  store.data = store.data.filter((l) => l.id !== id);
  store.save();
}

function clear() {
  store.data = [];
  store.save();
}

function flush() {
  if (store) store.saveNow();
}

module.exports = { init, available, list, forOrigin, usernames, compare, save, touch, reveal, get, remove, clear, flush };
