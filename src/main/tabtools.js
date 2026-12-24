// Tab management helpers: named colour groups (also made by dropping one tab onto
// another), duplicate finder, per-site sleep rules and automatic archiving of tabs
// left untouched for many hours.
const data = require('./data');

const COLORS = ['#8b5cf6', '#3b82f6', '#22c55e', '#f59e0b', '#ef4444', '#ec4899', '#14b8a6', '#94a3b8'];
let groupSeq = Date.now();

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

// ---------------------------------------------------------------- groups
function groupsOf(bw) {
  const seen = new Map();
  for (const t of bw.tabs) if (t.group && !seen.has(t.group.id)) seen.set(t.group.id, t.group);
  return [...seen.values()];
}

function newGroup(bw, name) {
  const used = new Set(groupsOf(bw).map((g) => g.color));
  const color = COLORS.find((c) => !used.has(c)) || COLORS[groupSeq % COLORS.length];
  return { id: String(++groupSeq), name: name || `Grup ${groupsOf(bw).length + 1}`, color, collapsed: false };
}

// Keeps the tabs of a group next to each other (after the first member).
function gather(bw, group) {
  const members = bw.tabs.filter((t) => t.group === group);
  if (members.length < 2) return;
  const first = bw.tabs.indexOf(members[0]);
  const rest = bw.tabs.filter((t) => t.group !== group);
  rest.splice(Math.min(first, rest.length), 0, ...members);
  bw.tabs = rest;
}

// Dropping tab `dragId` onto tab `targetId` stacks them into one group.
function stack(bw, dragId, targetId) {
  const drag = bw.tab(dragId);
  const target = bw.tab(targetId);
  if (!drag || !target || drag === target || drag.pinned || target.pinned) return;
  if (!target.group) target.group = newGroup(bw, hostOf(target.displayUrl()) || null);
  drag.group = target.group;
  gather(bw, target.group);
  bw.sendState();
}

function addToNewGroup(bw, tab) {
  if (tab.pinned) return;
  tab.group = newGroup(bw);
  bw.sendState();
}

function addToGroup(bw, tab, groupId) {
  const g = groupsOf(bw).find((x) => x.id === groupId);
  if (!g || tab.pinned) return;
  tab.group = g;
  gather(bw, g);
  bw.sendState();
}

function findGroup(bw, id) {
  return groupsOf(bw).find((g) => g.id === String(id));
}

function toggleCollapse(bw, id) {
  const g = findGroup(bw, id);
  if (!g) return;
  g.collapsed = !g.collapsed;
  // A collapsed group can't hold the tab on screen: move to a tab outside it.
  if (g.collapsed && bw.active && bw.active.group === g) {
    const other = bw.visible().find((t) => t.group !== g);
    if (other) bw.activate(other.id);
  }
  bw.sendState();
}

function renameGroup(bw, id, name) {
  const g = findGroup(bw, id);
  if (!g) return;
  g.name = String(name || '').trim().slice(0, 40) || g.name;
  bw.sendState();
}

function recolorGroup(bw, id, color) {
  const g = findGroup(bw, id);
  if (g && COLORS.includes(color)) g.color = color;
  bw.sendState();
}

function ungroup(bw, id) {
  for (const t of bw.tabs) if (t.group && t.group.id === String(id)) t.group = null;
  bw.sendState();
}

function closeGroup(bw, id) {
  for (const t of bw.tabs.filter((x) => x.group && x.group.id === String(id))) bw.closeTab(t.id);
}

// Session file <-> shared group objects.
function serializeGroup(g) {
  return g ? { id: g.id, name: g.name, color: g.color, collapsed: !!g.collapsed } : null;
}

function restoreGroups(tabs, saved) {
  const map = new Map();
  tabs.forEach((t, i) => {
    const s = saved[i] && saved[i].group;
    if (!s || !s.id) return;
    if (!map.has(s.id)) map.set(s.id, { id: s.id, name: s.name, color: s.color, collapsed: !!s.collapsed });
    t.group = map.get(s.id);
  });
}

// ---------------------------------------------------------------- duplicates
function closeDuplicates(bw) {
  const seen = new Set();
  let closed = 0;
  // The active tab wins over its copies.
  const order = [bw.active, ...bw.tabs.filter((t) => t !== bw.active)].filter(Boolean);
  for (const t of order) {
    const u = t.displayUrl().replace(/#.*$/, '');
    if (!/^https?:/.test(u)) continue;
    if (seen.has(u) && !t.pinned) {
      bw.closeTab(t.id);
      closed++;
    } else seen.add(u);
  }
  return closed;
}

// ---------------------------------------------------------------- per-site sleep rules
// settings.sleepRules: { "youtube.com": "never" | "fast" }
function sleepRule(url) {
  const rules = data.getSettings().sleepRules || {};
  const host = hostOf(url);
  for (const [site, rule] of Object.entries(rules)) if (host === site || host.endsWith('.' + site)) return rule;
  return null;
}

function setSleepRule(url, rule) {
  const host = hostOf(url);
  if (!host) return;
  const rules = { ...(data.getSettings().sleepRules || {}) };
  if (!rule) delete rules[host];
  else rules[host] = rule;
  data.setSettings({ sleepRules: rules });
}

// ---------------------------------------------------------------- archiving
// Tabs nobody looked at for `tabArchiveHours` hours are closed and kept in the archive.
function archiveOld(windows) {
  const hours = Number(data.getSettings().tabArchiveHours) || 0;
  if (!hours) return 0;
  const limit = hours * 3600000;
  let n = 0;
  for (const bw of windows) {
    if (bw.isPrivate) continue;
    for (const t of [...bw.tabs]) {
      if (t.pinned || t.id === bw.activeId || bw.splits.includes(t.id) || t.audible || !/^https?:/.test(t.displayUrl())) continue;
      if (Date.now() - (t.lastActive || Date.now()) < limit) continue;
      if (sleepRule(t.displayUrl()) === 'never') continue;
      data.addArchive({ url: t.displayUrl(), title: t.title, at: Date.now() });
      bw.closeTab(t.id);
      n++;
    }
  }
  return n;
}

module.exports = {
  COLORS, groupsOf, stack, addToNewGroup, addToGroup, toggleCollapse, renameGroup, recolorGroup, ungroup, closeGroup,
  serializeGroup, restoreGroups, closeDuplicates, sleepRule, setSleepRule, archiveOld, newGroup, gather,
};
