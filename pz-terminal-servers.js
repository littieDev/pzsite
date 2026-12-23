/* pz-terminal-servers.js — 鼠服终端 · 服务器模块（基础信息 + 在线人数/名单 + 只读活点地图）
 * 归属：pz-app（App 端 + 服务器模块）；pz-design 的 terminal.html 仅需引入本文件 + CSS 并放容器：
 *   <div id="pz-term-servers" data-pz-term-servers></div>
 * 契约：
 *   - 自动挂载 [data-pz-term-servers] / #pz-term-servers（也支持手动 PZTerminalServers.mount(el)）
 *   - mount(el) 幂等；refresh() 可随时调用（会挂载尚未挂载的容器并强制拉取）；unmount(el) 清理
 *   - pz-design 切到 server tab 时派发 document 事件 'pz-term-tab' detail:{tab:'server'} → 自动刷新
 *   - 数据：server-status.json（只读）；复用 window.__pzStatusFetch（若 pz-status 在场）及同源 locations 口径
 *   - 没有 x/y 的玩家不画点，在名单/地图/说明中照实标注「位置待接入 / Position pending」；
 *     只有上报模组提供 0–1 的 x/y 时才会在地图上出现位置点。本组件不提供任何移动/传送/写操作。
 *   - 事件：pz-term-servers:ready / :update / :error（在容器与 document 上派发）
 */
(function () {
  'use strict';
  
  var ADMIN_NAMES = window.PZ_ADMIN_NAMES || (window.PZ_ADMIN_NAMES = [{ name: '魔丸腐竹少年游', role: '服主' }, { name: '服主', role: '管理员' }]);
  function adminRole(name) { for (var ai = 0; ai < ADMIN_NAMES.length; ai++) { if (ADMIN_NAMES[ai].name === name) return ADMIN_NAMES[ai].role || '管理员'; } return ''; }
if (window.PZTerminalServers && window.PZTerminalServers.__pzts) return;

  var VERSION = '1.0.0';
  var STATUS_URL = 'server-status.json';
  var REFRESH_MS = 1000;          /* 可见时每 1 秒同步（共享数据；隐藏/切走暂停，不跟 pz-status 抢 60ms 高频） */
  var FAIL_BACKOFF = 5000;        /* 连续失败退避 5 秒；有旧数据则保留并标注 */
  var STALE_MS = 10 * 60 * 1000;  /* updated 超过 10 分钟视为最近上报/可能已过期 */
  var LOCATIONS = [
    { id: 'riverside', zh: '河畔镇', en: 'Riverside', x: 0.40, y: 0.17 },
    { id: 'rosewood', zh: '玫瑰木', en: 'Rosewood', x: 0.50, y: 0.63 },
    { id: 'muldraugh', zh: '穆德拉夫', en: 'Muldraugh', x: 0.44, y: 0.45 },
    { id: 'westpoint', zh: '西点', en: 'West Point', x: 0.61, y: 0.23 },
    { id: 'louisville', zh: '路易斯维尔', en: 'Louisville', x: 0.76, y: 0.31 }
  ];

  /* 自动补引组件样式（若 terminal.html 已在 head 引入则跳过；避免漏引导致裸样式） */
  (function ensureCss() {
    try {
      if (document.querySelector('link[href*="pz-terminal-servers.css"]')) return;
      var se = document.currentScript || document.querySelector('script[src*="pz-terminal-servers.js"]');
      var base = (se && se.src) ? new URL('./', se.src) : new URL('./', window.location.href);
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = new URL('pz-terminal-servers.css', base).href;
      (document.head || document.documentElement).appendChild(link);
    } catch (err) { /* ignore */ }
  })();

  /* ---------- 基础工具 ---------- */
  function isEN() {
    try {
      return localStorage.getItem('pz_lang') === 'en' ||
        document.documentElement.lang === 'en' ||
        document.documentElement.classList.contains('lang-en');
    } catch (err) { return false; }
  }
  function T(zh, en) { return isEN() ? en : zh; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    return (isFinite(n) && n >= 0 && n <= 1) ? n : null;
  }
  function finiteNum(v) {
    var n = Number(v);
    return (isFinite(n) && n >= 0) ? n : null;
  }
  function fmtTime(v) {
    if (!v) return '—';
    var d = new Date(v);
    if (isNaN(d.getTime())) return '—';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function serverLabel(s) {
    if (!s) return T('未知服务器', 'Unknown server');
    if (!isEN()) return s.name || (s.id === 'bao' ? '宝贝一服' : s.id === 'ace' ? '血十字二服' : (s.id || T('服务器', 'Server')));
    /* EN：服务器名是中文数据 → 用固定英文名，避免 EN 页面混入中文 */
    if (s.id === 'bao') return 'Bao Server 1';
    if (s.id === 'ace') return 'Blood Cross Server 2';
    if (s.name && !/[\u4e00-\u9fff]/.test(s.name)) return s.name;
    return s.id || T('服务器', 'Server');
  }
  function playerName(p) {
    if (p == null) return '';
    if (typeof p === 'string') return p.trim();
    return String(p.name || p.n || '').trim();
  }
  function normalize(data) {
    var servers = (data && Array.isArray(data.servers)) ? data.servers.filter(Boolean) : [];
    var players = [];
    var perServer = [];
    servers.forEach(function (s, si) {
      var raw = Array.isArray(s.players) ? s.players : [];
      var count = 0;
      raw.forEach(function (p, pi) {
        var name = playerName(p);
        if (!name) return;
        var x = (typeof p === 'object' && p) ? num(p.x) : null;
        var y = (typeof p === 'object' && p) ? num(p.y) : null;
        var located = x !== null && y !== null;
        var loc = (typeof p === 'object' && p && p.loc && String(p.loc).trim() !== '—') ? String(p.loc).trim() : '';
        players.push({
          key: (s.id || s.name || 'srv') + '::' + name + '::' + pi,
          name: name, serverId: s.id || '', serverName: serverLabel(s), serverIndex: si,
          x: x, y: y, located: located, loc: loc
        });
        count++;
      });
      perServer.push({ server: s, count: count });
    });
    var locatedN = players.filter(function (p) { return p.located; }).length;
    var online = 0, max = 0, hasMax = false;
    servers.forEach(function (s) {
      var playersOn = Array.isArray(s.players) ? s.players.filter(function (p) { return playerName(p); }).length : 0;
      var on = finiteNum(s.online);
      online += (on !== null ? on : playersOn);
      var mx = finiteNum(s.max);
      if (mx !== null) { max += mx; hasMax = true; }
    });
    var updated = data && data.updated ? String(data.updated) : '';
    var updatedMs = updated ? new Date(updated).getTime() : NaN;
    var stale = !isFinite(updatedMs) || (Date.now() - updatedMs > STALE_MS);
    return {
      servers: servers, perServer: perServer, players: players,
      online: online, max: max, hasMax: hasMax,
      located: locatedN, pending: players.length - locatedN,
      updated: updated, updatedMs: updatedMs, stale: stale,
      source: data && data.source ? String(data.source) : ''
    };
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  /* ---------- 静态地图底图（只读，无外部资源） ---------- */
  function mapBgHtml() {
    var grid = '';
    for (var gx = 40; gx < 640; gx += 40) grid += '<path d="M' + gx + ' 0V400"/>';
    for (var gy = 40; gy < 400; gy += 40) grid += '<path d="M0 ' + gy + 'H640"/>';
    return '<svg class="pzts-mapbg" viewBox="0 0 640 400" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
      '<path d="M-10 250 C90 210 130 290 210 262 S320 200 390 245 S500 310 660 255 L660 280 C520 330 430 290 350 270 S200 320 120 300 S30 270 -10 280 Z" fill="#1a3e4b" opacity=".55"/>' +
      '<path d="M-10 262 C100 225 140 300 220 274 S330 214 396 257 S510 320 660 268" fill="none" stroke="#4d8a98" stroke-opacity=".38" stroke-width="3"/>' +
      '<path d="M-10 280 C40 300 60 330 120 345 S250 350 330 325 S470 340 660 290" fill="none" stroke="#4d8a98" stroke-opacity=".22" stroke-width="2"/>' +
      '<path d="M-10 262 C100 225 140 300 220 274 S330 214 396 257 S510 320 660 268" fill="none" stroke="#7fb4bc" stroke-opacity=".18" stroke-width="1" stroke-dasharray="2 6"/>' +
      '<g fill="none" stroke="#b9a06a" stroke-opacity=".35" stroke-width="2" stroke-linecap="round">' +
        '<path d="M60 360 C160 330 190 250 256 180 S380 150 486 124"/>' +
        '<path d="M110 70 C210 130 280 200 282 270 S350 340 520 352"/>' +
        '<path d="M256 180 C330 230 390 260 486 252"/>' +
        '<path d="M60 360 C140 370 200 350 282 320 S420 250 486 252"/>' +
      '</g>' +
      '<g fill="none" stroke="#f3ecd9" stroke-opacity=".08" stroke-width="1">' + grid + '</g>' +
      '<g fill="none" stroke="#f3ecd9" stroke-opacity=".07" stroke-width="1"><path d="M320 0V400M0 200H640"/></g>' +
    '</svg>';
  }
  function townsHtml() {
    return LOCATIONS.map(function (l) {
      return '<span class="pzts-town' + (l.x > 0.66 ? ' is-right' : '') + '" style="left:' + (l.x * 100).toFixed(1) + '%;top:' + (l.y * 100).toFixed(1) + '%" aria-hidden="true">' + esc(isEN() ? l.en : l.zh) + '</span>';
    }).join('');
  }

  /* ---------- 模板 ---------- */
  function loadingHtml() {
    return '<div class="pzts-root" data-pzts-state="loading"><div class="pzts-state" role="status" aria-live="polite">' +
      '<b>' + esc(T('正在同步服务器数据…', 'Syncing server data…')) + '</b>' +
      esc(T('只读 · 数据来自 server-status.json', 'Read-only · data from server-status.json')) +
      '</div></div>';
  }
  function errorHtml() {
    return '<div class="pzts-root" data-pzts-state="error"><div class="pzts-state" role="status" aria-live="polite">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8v5"/><circle cx="12" cy="16.5" r=".6" fill="currentColor" stroke="none"/><path d="M10.3 3.8 2.5 17.5a1.6 1.6 0 0 0 1.4 2.4h16.2a1.6 1.6 0 0 0 1.4-2.4L13.7 3.8a2 2 0 0 0-3.4 0Z"/></svg>' +
      '<b>' + esc(T('暂时无法获取服务器数据', 'Unable to load server data')) + '</b>' +
      esc(T('离线或上报源暂不可用；可稍后重试。在线数据只读，不会缓存旧名单。', 'You are offline or the status feed is unavailable. Try again in a moment. Live data is read-only.')) +
      '<br><button type="button" class="pzts-retry" data-pzts-retry>' + esc(T('重新加载', 'Reload')) + '</button>' +
      '</div></div>';
  }

  function srvCardHtml(s, entry) {
    var online = finiteNum(s.online);
    var count = entry ? entry.count : 0;
    if (online === null) online = count;
    var max = finiteNum(s.max);
    var pct = max ? clamp(Math.round(online / Math.max(1, max) * 100), 1, 100) : 0;
    var cls = s.id === 'ace' ? ' pzts-srv--ace' : '';
    var host = s.host ? (String(s.host) + (s.port ? ':' + s.port : '')) : '—';
    var map = s.map ? String(s.map) : '—';
    return '<article class="pzts-srv' + cls + '" data-pzts-server="' + esc(s.id || '') + '">' +
      '<div class="pzts-srv-head"><span class="pzts-dot" aria-hidden="true"></span>' +
        '<h3 class="pzts-srv-name">' + esc(serverLabel(s)) + '</h3>' +
        '<span class="pzts-srv-online"><b>' + esc(online) + '</b><small> / ' + (max !== null ? esc(max) : '—') + '</small></span>' +
      '</div>' +
      '<div class="pzts-srv-bar" role="presentation"><i style="width:' + pct + '%"></i></div>' +
      '<dl class="pzts-meta">' +
        '<dt>' + esc(T('地址', 'Address')) + '</dt><dd class="is-mono">' + esc(host) + '</dd>' +
        '<dt>' + esc(T('地图', 'Map')) + '</dt><dd>' + esc(map) + '</dd>' +
      '</dl>' +
    '</article>';
  }

  function mapCardHtml(d) {
    var pending = d.pending, located = d.located, total = d.players.length;
    var dots = d.players.filter(function (p) { return p.located; }).map(function (p) {
      var left = clamp(p.x * 100, 3, 97).toFixed(2);
      var top = clamp(p.y * 100, 7, 86).toFixed(2);
      var cls = p.serverId === 'ace' ? ' pzts-pt--ace' : '';
      var label = p.loc ? (p.loc + ' · ' + p.name) : p.name;
      return '<span class="pzts-pt' + cls + '" style="left:' + left + '%;top:' + top + '%" title="' + esc(label) + '" aria-hidden="true"></span>' +
        '<span class="pzts-ptlabel" style="left:' + left + '%;top:' + top + '%" aria-hidden="true">' + esc(p.name) + '</span>';
    }).join('');
    var overlay = '';
    if (!total) {
      overlay = '<div class="pzts-mapempty"><b>' + esc(T('当前暂无在线玩家', 'No players online right now')) + '</b>' + esc(T('等有人进服后，这里会出现在线名单与位置点。', 'The online roster and map dots will appear once someone joins.')) + '</div>';
    } else if (!located) {
      overlay = '<div class="pzts-mapempty"><b>' + esc(T('位置待接入 · 暂无位置点', 'Position pending · no map dots yet')) + '</b>' +
        esc(T('玩家坐标需安装上报模组（待接入）；当前 ' + pending + ' 人在线但无坐标，先列在在线名单。', 'Player coordinates need the reporting Mod (pending). ' + pending + ' players are online without coordinates; see the online roster.')) + '</div>';
    }
    var aria = T('诺克斯县在线玩家只读地图：' + located + ' 个已定位，' + pending + ' 个位置待接入，共 ' + total + ' 人在线',
      'Knox County read-only player map: ' + located + ' located, ' + pending + ' position pending, ' + total + ' online');
    /* 坐标口径：有 livemap 真实 x/y 时照实写「活点地图采集」；无坐标时写「上报模组（待接入）」 */
    var liveCoords = located > 0;
    var mapNote = liveCoords
      ? T('只显示位置，不可移动 / 不可传送；坐标来自活点地图采集（livemap，已定位 ' + located + ' 人' + (pending ? '，' + pending + ' 人待接入' : '') + '）。',
        'Positions only — no movement or teleport. Coordinates come from the live map feed (livemap; ' + located + ' located' + (pending ? ', ' + pending + ' pending' : '') + ').')
      : T('只显示位置，不可移动 / 不可传送；玩家坐标需上报模组（待接入）。',
        'Positions only — no movement or teleport. Player coordinates need the reporting Mod (pending).');
    var coordNote = liveCoords
      ? T('已定位 ' + located + ' 人：坐标来自活点地图采集（livemap 上报，0–1 相对坐标），只读展示、不会移动玩家' + (pending ? '；另有 ' + pending + ' 人位置待接入。' : '；名单内玩家均已定位。'),
        'Located ' + located + ' player(s): coordinates come from the live map feed (livemap, 0–1 relative), shown read-only and never move players' + (pending ? '; ' + pending + ' more pending.' : '; all listed players are located.'))
      : T('当前 A2S 只提供昵称 / 分数 / 时长，拿不到位置；玩家坐标需安装上报模组（待接入）后才会在地图上出现位置点。',
        'A2S only reports nicknames, score and play time — not positions. Dots will appear once the reporting Mod is connected (pending).');
    var legend = '';
    d.servers.forEach(function (s) {
      legend += '<span><i class="' + (s.id === 'ace' ? 'lg-ace' : 'lg-bao') + '"></i>' + esc(serverLabel(s)) + '</span>';
    });
    legend += '<span><i class="lg-loc"></i>' + esc(T('城镇坐标', 'Town marker')) + '</span>';
    legend += '<span class="pzts-legend-aside">' + esc(T('已定位', 'Located')) + ' ' + located + ' · ' + esc(T('待接入', 'Pending')) + ' ' + pending + '</span>';
    return '<section class="pzts-card pzts-mapcard" aria-label="' + esc(T('在线游戏地图（只读）', 'Online game map (read-only)')) + '">' +
      '<div class="pzts-cardhead"><div><span class="pzts-kicker">' + esc(T('诺克斯县 · 玩家追踪', 'KNOX COUNTY · PLAYER TRACKER')) + '</span>' +
        '<h3 class="pzts-cardtitle">' + esc(T('在线游戏地图', 'Online game map')) + '</h3></div>' +
        '<span class="pzts-readonly">' + esc(T('只读', 'Read only')) + '</span></div>' +
      '<p class="pzts-mapnote">' + esc(mapNote) + '</p>' +
      '<div class="pzts-map" role="img" aria-label="' + esc(aria) + '">' + mapBgHtml() +
        '<span class="pzts-maptop">' + esc(T('诺克斯县 · KNOX COUNTY', 'KNOX COUNTY · READ ONLY')) + '</span>' +
        townsHtml() + dots + overlay +
      '</div>' +
      '<div class="pzts-legend">' + legend + '</div>' +
      '<p class="pzts-coords"><b>' + esc(T('关于坐标：', 'About coordinates: ')) + '</b>' +
        esc(coordNote) + '</p>' +
    '</section>';
  }

  function playerRowHtml(p) {
    var cls = p.serverId === 'ace' ? ' pzts-player--ace' : '';
    var initial = p.name ? p.name.slice(0, 1).toUpperCase() : '?';
    var posTxt = p.located ? ('x ' + p.x.toFixed(2) + ' · y ' + p.y.toFixed(2)) : '';
    if (p.loc) posTxt += (posTxt ? ' · ' : '') + p.loc;
    var subHtml = posTxt ? '<span class="pzts-psub">' + esc(posTxt) + '</span>' : '';
    var tag = p.located
      ? '<span class="pzts-tag is-loc">' + esc(T('已定位', 'Located')) + '</span>'
      : '<span class="pzts-tag">' + esc(T('位置待接入', 'Position pending')) + '</span>';
    return '<div class="pzts-player' + cls + '" role="listitem" data-pzts-player="' + esc(p.name) + '">' +
      '<span class="pzts-avatar" aria-hidden="true">' + esc(initial) + '</span>' +
      '<span class="pzts-playerinfo"><span class="pzts-pname' + (adminRole(p.name)?' pz-admin-name':'') + '">' + esc(p.name) + '</span>' + (adminRole(p.name)?'<span class="pz-admin-badge">' + esc(adminRole(p.name)) + '</span>':'') + subHtml + '</span>' +
      tag +
    '</div>';
  }

  function rosterCardHtml(d) {
    var groups = '';
    d.perServer.forEach(function (entry) {
      if (!entry.count) return;
      var s = entry.server;
      var cls = s.id === 'ace' ? ' is-ace' : '';
      var rows = d.players.filter(function (p) { return p.serverId === (s.id || ''); }).map(playerRowHtml).join('');
      groups += '<div class="pzts-group"><div class="pzts-grouphead' + cls + '"><i aria-hidden="true"></i>' + esc(serverLabel(s)) +
        '<span class="pzts-group-count">' + esc(T('在线', 'Online')) + ' ' + entry.count + '</span></div>' +
        '<div class="pzts-players" role="list">' + rows + '</div></div>';
    });
    var body = groups || '<div class="pzts-roster-empty">' + esc(T('当前没有在线玩家；等有人进服后，这里会出现在线名单。', 'No players online right now. The online roster will appear once someone joins.')) + '</div>';
    var pendingNote = '';
    if (d.pending > 0) {
      pendingNote = '<div class="pzts-pending-note"><b>' + esc(T('位置待接入（' + d.pending + ' 人）', 'Position pending (' + d.pending + ')')) + '</b> · ' +
        esc(T('名单照实列出全部在线玩家；只有带 x/y 坐标的玩家才会画在地图上。', 'The roster lists every online player; only players with x/y coordinates are drawn on the map.')) + '</div>';
    }
    return '<section class="pzts-card pzts-roster" aria-label="' + esc(T('在线玩家名单（只读）', 'Online players (read-only)')) + '">' +
      '<div class="pzts-cardhead"><div><span class="pzts-kicker">' + esc(T('在线 · 只读', 'ONLINE · READ ONLY')) + '</span>' +
        '<h3 class="pzts-cardtitle">' + esc(T('在线玩家', 'Online players')) + ' <span class="pzts-count">' + d.players.length + '</span></h3></div></div>' +
      body + pendingNote +
    '</section>';
  }

  function readyHtml(d) {
    var sourceBadge = /livemap/i.test(String(d.source || '')) ? T('A2S + 活点地图', 'A2S + live map') : T('A2S 实时', 'A2S live');
    var summary = '<div class="pzts-summary" role="status" aria-live="polite">' +
      '<span class="pzts-summary-main"><b>' + esc(d.online) + '</b>' +
        (d.hasMax ? '<span class="pzts-slash">/</span><small>' + esc(d.max) + ' ' + esc(T('人在线', 'online')) + '</small>' : '<small>' + esc(T('人在线', 'online')) + '</small>') +
      '</span>' +
      '<span class="pzts-badge">' + esc(T('只读', 'Read only')) + '</span>' +
      '<span class="pzts-badge pzts-badge--muted">' + esc(sourceBadge) + '</span>' +
      '<span class="pzts-summary-meta">' +
        '<span>' + esc(T('数据更新于', 'Data updated')) + ' ' + esc(fmtTime(d.updated)) + '</span>' +
        (d.stale ? '<span class="is-stale">' + esc(T('最近上报 · 可能已过期', 'last report · may be stale')) + '</span>' : '') +
        '<span>' + esc(T('名单', 'Roster')) + ' ' + d.players.length + ' ' + esc(T('人', 'players')) + '</span>' +
      '</span>' +
    '</div>';
    var cards = d.servers.map(function (s, i) { return srvCardHtml(s, d.perServer[i]); }).join('');
    return '<div class="pzts-root" data-pzts-state="ready" data-pzts-online="' + d.online + '" data-pzts-players="' + d.players.length + '">' +
      summary +
      '<div class="pzts-servers">' + (cards || '') + '</div>' +
      '<div class="pzts-live">' + mapCardHtml(d) + rosterCardHtml(d) + '</div>' +
    '</div>';
  }

  /* ---------- 实例状态 ---------- */
  var instances = [];
  var globalBound = false;

  function isVisible(el) {
    try {
      if (!el || !el.isConnected) return false;
      if (!el.getClientRects || el.getClientRects().length === 0) return false;
      var cs = window.getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden';
    } catch (err) { return true; }
  }
  function emit(inst, name, detail) {
    var payload = detail || {};
    try { inst.el.dispatchEvent(new CustomEvent(name, { detail: payload, bubbles: true })); } catch (err) {}
    try { document.dispatchEvent(new CustomEvent(name, { detail: payload })); } catch (err) {}
  }
  function summaryOf(inst) {
    var d = inst.data ? normalize(inst.data) : null;
    return {
      name: inst.el && inst.el.id ? inst.el.id : 'pz-term-servers',
      mounted: true,
      loading: !!inst.fetching,
      hasData: !!d,
      error: inst.lastError || '',
      online: d ? d.online : null,
      max: d && d.hasMax ? d.max : null,
      players: d ? d.players.length : 0,
      located: d ? d.located : 0,
      pending: d ? d.pending : 0,
      updated: d ? d.updated : '',
      stale: d ? d.stale : false,
      lastFetch: inst.lastFetch || 0,
      refreshMs: REFRESH_MS
    };
  }

  function renderLoading(inst) {
    if (inst.data) return; /* 有旧数据时不退回加载态 */
    inst.el.innerHTML = loadingHtml();
  }
  function renderReady(inst, force) {
    var d = normalize(inst.data);
    var sig = JSON.stringify({
      en: isEN(), u: d.updated, s: d.source,
      sv: d.servers.map(function (s) { return [s.id, s.name, s.host, s.port, s.online, s.max, s.map, Array.isArray(s.players) ? s.players.length : 0]; }),
      p: d.players.map(function (p) { return [p.name, p.serverId, p.x, p.y, p.loc]; })
    });
    if (!force && sig === inst.lastSig) return false;
    inst.lastSig = sig;
    inst.el.innerHTML = readyHtml(d);
    return true;
  }
  function renderError(inst) {
    if (inst.data) return; /* 失败但对旧数据保留 */
    inst.lastSig = '';
    inst.el.innerHTML = errorHtml();
  }

  function fetchStatus() {
    try {
      if (typeof window.__pzStatusFetch === 'function') return Promise.resolve(window.__pzStatusFetch());
    } catch (err) { /* fallthrough */ }
    return fetch(STATUS_URL + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      if (!r || !r.ok) throw new Error('HTTP ' + (r ? r.status : '?'));
      return r.json();
    });
  }

  function load(inst, force) {
    if (!inst || !inst.mounted) return Promise.resolve(null);
    if (inst.fetching && inst.pending) return inst.pending;
    if (!force && inst.lastFailAt && (Date.now() - inst.lastFailAt) < FAIL_BACKOFF) return Promise.resolve(null);
    inst.fetching = true;
    var p = fetchStatus().then(function (data) {
      inst.fetching = false;
      if (!data || !Array.isArray(data.servers)) throw new Error('bad server data');
      inst.lastFailAt = 0;
      inst.lastError = '';
      inst.data = data;
      inst.lastFetch = Date.now();
      var changed = renderReady(inst, false);
      inst.pending = null;
      var detail = summaryOf(inst);
      emit(inst, changed ? (inst.everReady ? 'pz-term-servers:update' : 'pz-term-servers:ready') : 'pz-term-servers:update', detail);
      inst.everReady = true;
      return data;
    }).catch(function (err) {
      inst.fetching = false;
      inst.pending = null;
      inst.lastFailAt = Date.now();
      inst.lastError = (err && err.message) ? err.message : 'network';
      if (inst.data) {
        /* 保留上次数据，仅标注同步失败 / 过期；下一次定时会按退避重试 */
        try { renderReady(inst, true); } catch (e) {}
      } else {
        renderError(inst);
      }
      emit(inst, 'pz-term-servers:error', summaryOf(inst));
      return null;
    });
    inst.pending = p;
    return p;
  }

  function onElClick(e) {
    var inst = instances.filter(function (x) { return x.el === e.currentTarget; })[0];
    if (!inst) return;
    if (e.target && e.target.closest && e.target.closest('[data-pzts-retry]')) {
      inst.lastFailAt = 0;
      load(inst, true);
    }
  }

  function bindGlobals() {
    if (globalBound) return;
    globalBound = true;
    document.addEventListener('pz-term-tab', function (e) {
      var tab = e && e.detail && e.detail.tab;
      if (tab !== 'server') return;
      instances.forEach(function (inst) {
        if (!inst.mounted) return;
        inst.lastFailAt = 0;
        load(inst, false);
      });
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      instances.forEach(function (inst) {
        if (inst.mounted && isVisible(inst.el) && Date.now() - (inst.lastFetch || 0) > REFRESH_MS) load(inst, false);
      });
    });
    window.addEventListener('online', function () {
      instances.forEach(function (inst) {
        if (inst.mounted && isVisible(inst.el)) { inst.lastFailAt = 0; load(inst, false); }
      });
    });
  }

  /* ---------- 公共 API ---------- */
  function resolveEl(el) {
    if (el && typeof el === 'string') {
      try { el = document.querySelector(el); } catch (err) { el = null; }
    }
    if (el && el.nodeType === 1) return el;
    return document.querySelector('[data-pz-term-servers], #pz-term-servers');
  }

  function mount(el) {
    el = resolveEl(el);
    if (!el) return null;
    var existing = instances.filter(function (x) { return x.el === el && x.mounted; })[0];
    if (existing) return api;
    try { el.setAttribute('data-pzts-mounted', '1'); } catch (err) {}
    var inst = { el: el, mounted: true, data: null, lastFetch: 0, lastFailAt: 0, lastError: '', lastSig: '', fetching: false, pending: null, everReady: false, timer: 0 };
    inst._click = onElClick;
    inst._timer = setInterval(function () {
      if (!inst.mounted || document.hidden) return;
      if (!isVisible(inst.el)) return;
      if (inst.fetching) return;
      load(inst, false);
    }, REFRESH_MS);
    el.addEventListener('click', inst._click);
    instances.push(inst);
    bindGlobals();
    renderLoading(inst);
    /* 隐藏时也先拉一次，切到 tab 即有数据；失败则进入离线/重试态 */
    inst.lastFailAt = 0;
    load(inst, true);
    return api;
  }

  function unmount(el) {
    var targets = [];
    if (el === undefined || el === null) targets = instances.slice();
    else {
      el = resolveEl(el);
      targets = instances.filter(function (x) { return x.el === el; });
    }
    targets.forEach(function (inst) {
      inst.mounted = false;
      try { clearInterval(inst._timer); } catch (err) {}
      try { inst.el.removeEventListener('click', inst._click); } catch (err) {}
      try { inst.el.removeAttribute('data-pzts-mounted'); } catch (err) {}
      try { inst.el.innerHTML = ''; } catch (err) {}
      var idx = instances.indexOf(inst);
      if (idx !== -1) instances.splice(idx, 1);
    });
  }

  function refresh() {
    /* 若页面已有容器但还没挂载，先挂载（幂等） */
    var nodes = document.querySelectorAll('[data-pz-term-servers], #pz-term-servers');
    for (var i = 0; i < nodes.length; i++) {
      var mounted = instances.some(function (x) { return x.el === nodes[i] && x.mounted; });
      if (!mounted) mount(nodes[i]);
    }
    var runs = [];
    instances.forEach(function (inst) {
      if (!inst.mounted) return;
      inst.lastFailAt = 0;
      runs.push(load(inst, true));
    });
    return Promise.all(runs).then(function (arr) { return arr; });
  }

  function getState() {
    if (!instances.length) {
      return { mounted: false, loading: false, hasData: false, error: '', online: null, max: null, players: 0, located: 0, pending: 0, updated: '', stale: false, lastFetch: 0, refreshMs: REFRESH_MS };
    }
    return summaryOf(instances[0]);
  }

  var api = {
    __pzts: true,
    version: VERSION,
    refreshMs: REFRESH_MS,
    locations: LOCATIONS,
    mount: mount,
    unmount: unmount,
    refresh: refresh,
    getState: getState
  };
  window.PZTerminalServers = api;

  /* 自动挂载（兜底；pz-design 也会显式 mount/refresh） */
  function autoMount() {
    try {
      var nodes = document.querySelectorAll('[data-pz-term-servers], #pz-term-servers');
      for (var i = 0; i < nodes.length; i++) {
        if (!nodes[i].hasAttribute('data-pzts-mounted')) mount(nodes[i]);
      }
    } catch (err) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(autoMount, 0); });
  else setTimeout(autoMount, 0);
  /* 终端 JS 可能在 DOMContentLoaded 后才创建 tab3 容器 → 兜底再查两次（只挂载尚未挂载的容器） */
  setTimeout(autoMount, 350);
  setTimeout(autoMount, 1300);
})();
