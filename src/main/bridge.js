// Elnira bridge: lets the Elnira desktop assistant (or any local program the user
// trusts) drive Rota. Off by default. Listens only on 127.0.0.1 and every request
// needs the secret token that Rota writes to <Rota data>\bridge.json.
//
//   POST http://127.0.0.1:<port>/v1/command
//   Authorization: Bearer <token>
//   { "cmd": "open", "url": "https://…" }          open a tab
//   { "cmd": "search", "query": "…" }               search in a new tab
//   { "cmd": "tabs" }                               list open tabs
//   { "cmd": "activate", "id": 3 }                  switch to a tab
//   { "cmd": "summarizeTabs" }                      AI summary of the open tabs
//   { "cmd": "summarizePage" }                      AI summary of the current page
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app } = require('electron');

let server = null;
let token = null;
let handler = null;

function infoFile() {
  return path.join(app.getPath('userData'), 'bridge.json');
}

function reply(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function authorised(req) {
  const got = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token || got.length !== token.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(token));
}

function onRequest(req, res) {
  // Only local programs: no web pages (they send an Origin header), no other host names.
  const host = String(req.headers.host || '').split(':')[0];
  if (req.headers.origin || !['127.0.0.1', 'localhost'].includes(host)) return reply(res, 403, { error: 'forbidden' });
  if (req.method === 'GET' && req.url === '/v1/ping') return reply(res, 200, { app: 'Rota', version: app.getVersion() });
  if (req.method !== 'POST' || req.url !== '/v1/command') return reply(res, 404, { error: 'not found' });
  if (!authorised(req)) return reply(res, 401, { error: 'bad token' });
  let body = '';
  req.on('data', (d) => {
    body += d;
    if (body.length > 65536) req.destroy();
  });
  req.on('end', async () => {
    let msg;
    try {
      msg = JSON.parse(body || '{}');
    } catch {
      return reply(res, 400, { error: 'bad json' });
    }
    try {
      reply(res, 200, await handler(msg));
    } catch (err) {
      reply(res, 400, { error: String((err && err.message) || err) });
    }
  });
}

function start(onCommand) {
  handler = onCommand;
  if (server) return;
  token = crypto.randomBytes(24).toString('hex');
  server = http.createServer(onRequest);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    fs.writeFileSync(infoFile(), JSON.stringify({ port, token, pid: process.pid }), { mode: 0o600 });
  });
  server.on('error', () => stop());
}

function stop() {
  if (server) server.close();
  server = null;
  token = null;
  fs.rmSync(infoFile(), { force: true });
}

function info() {
  if (!server || !server.address()) return null;
  return { port: server.address().port, file: infoFile() };
}

module.exports = { start, stop, info };
