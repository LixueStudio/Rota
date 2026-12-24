// Cloudflare WARP (free VPN) through its official command line tool.
// Two ways to use it: the whole PC (WARP's normal mode) or only Rota (WARP proxy mode).
const fs = require('fs');
const { execFile } = require('child_process');
const { EventEmitter } = require('events');
const data = require('./data');

const CLI = process.platform === 'win32'
  ? 'C:\\Program Files\\Cloudflare\\Cloudflare WARP\\warp-cli.exe'
  : '/usr/bin/warp-cli'; // Linux (LIXUX): cloudflare-warp paketi kuruluysa
const PROXY_PORT = 40000;
const events = new EventEmitter();
const state = { installed: false, status: 'unknown', busy: false, mode: null };

// warp-cli prints mode names like "WarpWithDnsOverHttps"; the "mode" command wants "warp+doh".
const MODE_ARG = {
  Warp: 'warp', WarpWithDnsOverHttps: 'warp+doh', WarpWithDnsOverTls: 'warp+dot',
  DnsOverHttps: 'doh', DnsOverTls: 'dot', WarpProxy: 'proxy', TunnelOnly: 'tunnel_only',
};

function run(args) {
  return new Promise((resolve) => {
    execFile(CLI, ['--accept-tos', ...args], { windowsHide: true, timeout: 20000 }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: String(stdout || '') + String(stderr || '') });
    });
  });
}

function set(patch) {
  Object.assign(state, patch);
  events.emit('changed', { ...state });
}

async function refresh() {
  state.installed = fs.existsSync(CLI);
  if (!state.installed) return set({ status: 'missing' });
  const st = await run(['status']);
  const m = st.out.match(/Status update:\s*(\w+)/i);
  const status = m ? m[1].toLowerCase() : 'unknown';
  const settings = await run(['settings']);
  const mm = settings.out.match(/Mode:\s*(\w+)/);
  set({ status, mode: mm ? mm[1] : null });
  return state;
}

function onlyRota() {
  return data.getSettings().warpScope === 'rota';
}

// Turns WARP on or off. In "only Rota" mode WARP runs as a local SOCKS proxy and
// Rota's own proxy setting points at it; the rest of the PC is left alone.
async function toggle(applyProxy) {
  if (state.busy) return state;
  await refresh();
  if (!state.installed) return state;
  set({ busy: true });
  try {
    if (state.status === 'connected' || state.status === 'connecting') {
      await run(['disconnect']);
      if (data.getSettings().proxy === `socks5://127.0.0.1:${PROXY_PORT}`) {
        data.setSettings({ proxy: '' });
        await applyProxy();
      }
    } else {
      if (onlyRota()) {
        if (state.mode !== 'WarpProxy') {
          data.setSettings({ warpPrevMode: MODE_ARG[state.mode] || 'warp+doh' });
          await run(['mode', 'proxy']);
        }
        await run(['proxy', 'port', String(PROXY_PORT)]);
        data.setSettings({ proxy: `socks5://127.0.0.1:${PROXY_PORT}` });
      } else if (state.mode === 'WarpProxy') {
        await run(['mode', data.getSettings().warpPrevMode || 'warp+doh']);
      }
      const reg = await run(['registration', 'show']);
      if (!reg.ok || /missing|not found|no registration/i.test(reg.out)) await run(['registration', 'new']);
      await run(['connect']);
      for (let i = 0; i < 15; i++) {
        await new Promise((r) => setTimeout(r, 700));
        await refresh();
        if (state.status === 'connected') break;
      }
      if (onlyRota()) await applyProxy();
    }
  } finally {
    set({ busy: false });
    await refresh();
  }
  return state;
}

function snapshot() {
  return { ...state, scope: onlyRota() ? 'rota' : 'pc' };
}

module.exports = { events, refresh, toggle, snapshot, PROXY_PORT };
