/* pz-terminal.js — 鼠服终端（QQ 风格）：选服登录 / 世界聊天 / 朋友圈 / 服务器 / 语音房间占位
 * 依赖：pz-main.js (PZ_AUTH)、pz-delivery.js (PZShop.tip, API-only)、pz-terminal-servers.js、pz-app.js(api-only)
 * 世界聊天复用 public ntfy 频道 pzsite_world_chat（与 pz-chat.js 同协议，可互通）。
 */
(function () {
  'use strict';
  
  var ADMIN_NAMES = window.PZ_ADMIN_NAMES || (window.PZ_ADMIN_NAMES = [{ name: '魔丸腐竹少年游', role: '服主' }, { name: '服主', role: '管理员' }]);
  function adminRole(name) { for (var ai = 0; ai < ADMIN_NAMES.length; ai++) { if (ADMIN_NAMES[ai].name === name) return ADMIN_NAMES[ai].role || '管理员'; } return ''; }
if (window.PZTerminalLoaded) return;
  window.PZTerminalLoaded = true;

  /* ============================== 基础工具 / i18n ============================== */
  function isEN() {
    try { return localStorage.getItem('pz_lang') === 'en' || document.documentElement.lang === 'en'; } catch (e) { return false; }
  }
  function T(zh, en) { return isEN() ? en : zh; }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(id) { return document.getElementById(id); }
  function readJSON(key, fallback) {
    try { var raw = localStorage.getItem(key); if (!raw) return fallback; var v = JSON.parse(raw); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function writeJSON(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch (e) { return false; } }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(ts) { var d = new Date(ts || Date.now()); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function localizeMomTime(v) {
    if (!isEN()) return String(v == null ? '' : v);
    var map = { '刚刚': 'Just now', '刚才': 'Just now', '2 小时前': '2 hours ago', '3 小时前': '3 hours ago', '4 小时前': '4 hours ago', '昨天': 'Yesterday', '2 天前': '2 days ago', '3 天前': '3 days ago' };
    return map[String(v || '').trim()] || v;
  }
  function dayLabel(ts) {
    var d = new Date(ts || Date.now()); var now = new Date();
    var sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    if (sameDay) return T('今天', 'Today');
    return (d.getMonth() + 1) + T(' 月 ', '/') + d.getDate() + T(' 日', '');
  }
  function fmtCoins(n) { var v = Number(n); if (!isFinite(v)) v = 0; return Math.round(v * 100) / 100; }
  function coinText(n) { try { return fmtCoins(n).toLocaleString(isEN() ? 'en-US' : 'zh-CN'); } catch (e) { return String(fmtCoins(n)); } }
  function userInitial(user) {
    if (!user) return '?';
    var s = user.gameName || user.nickname || user.email || '?';
    return String(s).trim().charAt(0).toUpperCase() || '?';
  }
  var toastTimer = 0;
  function toast(msg) {
    var el = $('termToast'); if (!el) return;
    el.textContent = msg; el.classList.add('is-on');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.classList.remove('is-on'); }, 2400);
  }

  /* ============================== SVG 装饰（圣诞主题：冬青/雪人/圣诞树/雪花；localStorage pz_christmas） ============================== */
  function webPath() {
    var rays = [0, 22, 44, 66, 90], radii = [24, 44, 68, 96, 128], cx = 160, cy = 0, d = '';
    for (var ri = 0; ri < radii.length; ri++) {
      var pts = [];
      for (var a = 0; a < rays.length; a++) { var rad = rays[a] * Math.PI / 180; pts.push([cx - radii[ri] * Math.cos(rad), radii[ri] * Math.sin(rad)]); }
      for (var i = 1; i < pts.length; i++) d += 'M' + pts[i - 1][0].toFixed(1) + ' ' + pts[i - 1][1].toFixed(1) + 'L' + pts[i][0].toFixed(1) + ' ' + pts[i][1].toFixed(1);
    }
    for (var j = 0; j < rays.length; j++) { var rj = rays[j] * Math.PI / 180, rr = 130; d += 'M160 0L' + (cx - rr * Math.cos(rj)).toFixed(1) + ' ' + (rr * Math.sin(rj)).toFixed(1); }
    return d;
  }
  var WEB = '<svg viewBox="0 0 168 112" aria-hidden="true" focusable="false"><g stroke="#123a26" stroke-width="1.3" stroke-linejoin="round"><path d="M12 66C22 40 48 28 74 34c-3 25-25 46-55 47-8 0-12-8-7-15z" fill="#1f5a3a"/><path d="M80 30c24-16 54-12 72 8-10 20-34 28-56 21-12-4-21-17-16-29z" fill="#276b47"/><path d="M62 82c8-19 28-28 49-22-1 18-14 33-35 37-9 2-17-5-14-15z" fill="#174a30"/><path d="M44 38c4-8 12-14 23-17" fill="none" stroke="#d4a537" stroke-width="2" stroke-linecap="round" opacity=".55"/></g><g fill="#b3261e"><circle cx="66" cy="60" r="8"/><circle cx="84" cy="66" r="7.4"/><circle cx="76" cy="48" r="6.4"/></g><g fill="#d74336" opacity=".8"><circle cx="63" cy="57" r="2"/><circle cx="81" cy="63" r="1.8"/></g><g fill="#fbfdff"><circle cx="22" cy="27" r="3.2"/><circle cx="96" cy="12" r="3"/><circle cx="145" cy="32" r="2.8"/><circle cx="132" cy="82" r="2.4"/><circle cx="45" cy="93" r="2.4"/><circle cx="154" cy="12" r="2"/></g></svg>';
  var BAT = '<svg viewBox="0 0 110 124" aria-hidden="true" focusable="false"><ellipse cx="55" cy="116" rx="38" ry="6" fill="#e3e9ee"/><g stroke="#b6c9d6" stroke-width="1.5" fill="#fbfdff"><circle cx="55" cy="86" r="26"/><circle cx="55" cy="52" r="19"/></g><path d="M38 37h34v13H38z" fill="#233b2f"/><path d="M32 49h46v7H32z" fill="#233b2f" rx="3"/><path d="M38 45h34v5H38z" fill="#b3261e"/><path d="M55 36c-7-9-16-8-19 1 5-2 11-1 15 3z" fill="#1f5a3a"/><circle cx="48" cy="49" r="2.2" fill="#233b2f"/><circle cx="62" cy="49" r="2.2" fill="#233b2f"/><path d="M55 53l13 4-13 4z" fill="#e07a1f"/><g fill="#233b2f"><circle cx="42" cy="60" r="1.6"/><circle cx="47" cy="63" r="1.6"/><circle cx="52" cy="65" r="1.6"/><circle cx="58" cy="65" r="1.6"/><circle cx="63" cy="63" r="1.6"/><circle cx="68" cy="60" r="1.6"/></g><path d="M31 67c9-4 18-2 24 1 6-3 15-5 24-1" fill="none" stroke="#b3261e" stroke-width="9" stroke-linecap="round"/><path d="M59 70l9 14-7 2" fill="none" stroke="#b3261e" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><g fill="#b3261e"><circle cx="55" cy="79" r="3"/><circle cx="55" cy="91" r="3.2"/></g><path d="M29 76L15 63M15 63l-6 1M15 63l1-7M81 76l14-13M95 63l6 1M95 63l-1-7" fill="none" stroke="#7b4b2b" stroke-width="2.2" stroke-linecap="round"/><g fill="#fbfdff"><circle cx="25" cy="39" r="2.2"/><circle cx="89" cy="84" r="2.4"/><circle cx="91" cy="31" r="2"/><circle cx="19" cy="95" r="2"/><circle cx="88" cy="101" r="2.6"/></g></svg>';
  var PUMPKIN = '<svg viewBox="0 0 120 154" aria-hidden="true" focusable="false"><ellipse cx="60" cy="147" rx="44" ry="6" fill="#e3e9ee"/><rect x="54" y="121" width="12" height="23" rx="3" fill="#7b4b2b"/><path d="M60 24l35 44H25z" fill="#1f5a3a"/><path d="M60 48l41 50H19z" fill="#174a30"/><path d="M60 74l47 55H13z" fill="#1f5a3a"/><path d="M60 24l15 19c-5 4-25 4-30 0z" fill="#f7fbff" opacity=".92"/><path d="M60 48l17 21c-6 4-28 4-34 0z" fill="#f7fbff" opacity=".9"/><path d="M60 74l19 22c-7 4-31 4-38 0z" fill="#f7fbff" opacity=".88"/><path d="M60 3l4.8 9.8 10.8 1.6-7.8 7.6 1.8 10.7L60 27.8l-9.6 4.9 1.8-10.7L44.4 14.4l10.8-1.6z" fill="#d4a537" stroke="#b8862a" stroke-width="1"/><g fill="#b3261e"><circle cx="43" cy="55" r="4.2"/><circle cx="75" cy="65" r="4"/><circle cx="36" cy="85" r="4.4"/><circle cx="80" cy="95" r="4.2"/><circle cx="55" cy="101" r="4.4"/></g><g fill="#d4a537"><circle cx="63" cy="58" r="3.4"/><circle cx="47" cy="78" r="3.6"/><circle cx="72" cy="84" r="3.4"/><circle cx="58" cy="116" r="3.6"/><circle cx="38" cy="110" r="3.3"/></g><g fill="#fbfdff"><circle cx="70" cy="46" r="3"/><circle cx="33" cy="101" r="3"/><circle cx="88" cy="106" r="2.8"/><circle cx="45" cy="120" r="2.7"/></g><path d="M29 104c8 7 16 3 22-3 5 6 13 10 22 3 7 7 16 5 22-2" fill="none" stroke="#d4a537" stroke-width="1.3" stroke-dasharray="2 5" stroke-linecap="round" opacity=".9"/></svg>';
  var MINI = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 2v20M3.3 7l17.4 10M20.7 7L3.3 17"/><path d="M9 4l3 2 3-2M9 20l3-2 3 2M4.3 10l.4 3.2 2.8 1.4M19.7 10l-.4 3.2-2.8 1.4M4.3 14l2.8-1.4M19.7 14l-2.8-1.4"/></svg>';

  /* ============================== 图标 ============================== */
  var IC = {
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.3 9 9 0 0 1-3.6-.7L3 21l1.9-5a8 8 0 0 1-1.4-4.5A8.4 8.4 0 0 1 12 3.2a8.4 8.4 0 0 1 9 8.3Z"/><path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01"/></svg>',
    moments: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/></svg>',
    server: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01M11 7.5h4M11 16.5h4"/></svg>',
    voice: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3.5M8.5 21.5h7"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14.7-4.3L4 8.5M4 4v4.5h4.5M4 13a8 8 0 0 0 14.7 4.3L20 15.5M20 20v-4.5h-4.5"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/></svg>',
    mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3.5M8.5 21.5h7"/></svg>',
    megaphone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m3 11 15-6v14L3 13zM3 11v3a2 2 0 0 0 2 2h2l3 4h2l-2-5"/><path d="M21 8v8"/></svg>',
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15-4.5-4.5L7 20"/></svg>',
    video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3z"/></svg>',
    heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/></svg>',
    comment: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.3 9 9 0 0 1-3.6-.7L3 21l1.9-5a8 8 0 0 1-1.4-4.5A8.4 8.4 0 0 1 12 3.2a8.4 8.4 0 0 1 9 8.3Z"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"/></svg>',
    gift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="5" rx="1"/><path d="M5 13v7h14v-7M12 8v12M12 8c-2.5-5-7-4.5-7-1.5S9 8 12 8Zm0 0c2.5-5 7-4.5 7-1.5S15 8 12 8Z"/></svg>',
    logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>',
    globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/></svg>',
    external: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11Z"/><circle cx="12" cy="10" r="2.4"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5h.01"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
    refreshSmall: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14.7-4.3L4 8.5M4 4v4.5h4.5M4 13a8 8 0 0 0 14.7 4.3L20 15.5M20 20v-4.5h-4.5"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    headset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="2.5" y="13" width="4" height="6" rx="1.5"/><rect x="17.5" y="13" width="4" height="6" rx="1.5"/><path d="M20 19a3 3 0 0 1-3 3h-3"/></svg>',
    empty: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v14H4zM4 9h16M8 13h8M8 16h5"/></svg>'
  };

  function srvName(id) { return id === 'ace' ? T('血十字二服', 'Blood Cross Server 2') : T('宝贝一服', 'Bao Server 1'); }
  function srvShort(id) { return id === 'ace' ? T('血十字二服', 'Blood Cross 2') : T('宝贝一服', 'Bao 1'); }
  function srvSub(id) { return id === 'ace' ? T('二区 · 全天 24H', 'Zone 2 · 24H') : T('一区 · 经典时段', 'Zone 1 · Classic'); }
  var SERVER_IDS = ['bao', 'ace'];

  /* ============================== 状态 ============================== */
  var state = {
    server: 'bao', tab: 'chat', chatChannel: 'world', user: null, admin: false, unread: { bao: 0, ace: 0 }, serverOnline: {}, serverPlayers: [],
    msgs: [], anns: [], seen: {}, chatOnline: null, chatLoading: false, chatSending: false,
    chatTimer: null, annDismissed: '', voiceRoom: 'lobby',
    posts: [], liked: {}, comments: {}, favorites: {}, tips: {}, commentOpen: {}, tipPost: '',
    mFilter: 'all', staged: [], momBusy: false, walletOverride: null, voiceRec: null, voiceListening: false,
    built: false, outbox: [], outboxBusy: false, chatFailUntil: 0
  };
  var mediaUrlCache = {}, mediaMissing = {}, mediaDbPromise = null;

  function currentUser() { return state.user || (window.PZ_AUTH && PZ_AUTH.current ? PZ_AUTH.current() : null); }
  function myEmail() { var u = currentUser(); return u ? String(u.email || '') : ''; }
  function myName() { var u = currentUser(); return u ? String(u.gameName || u.nickname || '') : ''; }

  /* ============================== 媒体（IndexedDB 与 pz-main 同库同结构） ============================== */
  function openMediaDB() {
    if (mediaDbPromise) return mediaDbPromise;
    mediaDbPromise = new Promise(function (resolve) {
      var settled = false;
      function finish(db) { if (settled) return; settled = true; resolve(db || null); }
      if (!window.indexedDB) { finish(null); return; }
      var req;
      try { req = window.indexedDB.open('pz_moments_media', 1); } catch (e) { finish(null); return; }
      req.onupgradeneeded = function () { try { var db = req.result; if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'id' }); } catch (e) {} };
      req.onsuccess = function () { finish(req.result); };
      req.onerror = function () { finish(null); };
      setTimeout(function () { finish(null); }, 2000);
    });
    return mediaDbPromise;
  }
  function idbPut(record) {
    return openMediaDB().then(function (db) {
      if (!db) return false;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction('media', 'readwrite'); tx.objectStore('media').put(record);
          tx.oncomplete = function () { resolve(true); }; tx.onerror = function () { resolve(false); }; tx.onabort = function () { resolve(false); };
        } catch (e) { resolve(false); }
      });
    });
  }
  function idbGet(id) {
    return openMediaDB().then(function (db) {
      if (!db) return null;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction('media', 'readonly'); var req = tx.objectStore('media').get(id);
          req.onsuccess = function () { resolve(req.result || null); }; req.onerror = function () { resolve(null); };
        } catch (e) { resolve(null); }
      });
    });
  }
  function blobToDataURL(blob) {
    return new Promise(function (resolve) { try { var r = new FileReader(); r.onload = function () { resolve(String(r.result || '')); }; r.onerror = function () { resolve(''); }; r.readAsDataURL(blob); } catch (e) { resolve(''); } });
  }
  function loadMediaUrl(meta) {
    if (!meta) return Promise.resolve('');
    if (meta.dataUrl) return Promise.resolve(meta.dataUrl);
    if (mediaUrlCache[meta.id]) return Promise.resolve(mediaUrlCache[meta.id]);
    if (mediaMissing[meta.id]) return Promise.resolve('');
    return idbGet(meta.id).then(function (rec) {
      if (rec && rec.blob) { var url = URL.createObjectURL(rec.blob); mediaUrlCache[meta.id] = url; return url; }
      mediaMissing[meta.id] = true; return '';
    }).catch(function () { mediaMissing[meta.id] = true; return ''; });
  }

  /* ============================== 构建：登录门 ============================== */
  function gateServerButtons() {
    return SERVER_IDS.map(function (id) {
      return '<button type="button" class="term-srv-btn" data-srv="' + id + '" aria-pressed="false"><span class="dot" aria-hidden="true"></span><span><b>' + esc(srvName(id)) + '</b><small>' + esc(srvSub(id)) + '</small></span></button>';
    }).join('');
  }
  function buildGate() {
    return '' +
      '<div class="term-gate" id="termGate">' +
        '<div class="term-gate-card">' +
          '<div class="term-gate-hero">' +
            '<span class="term-gh-web" aria-hidden="true">' + WEB + '</span>' +
            '<span class="term-gh-bat" aria-hidden="true">' + BAT + '</span>' +
            '<span class="term-gh-pump" aria-hidden="true">' + PUMPKIN + '</span>' +
            '<div class="term-gate-brand"><img src="icon-192.png" alt="" width="46" height="46"><div><h1>' + T('鼠服终端', 'Rat Server Terminal') + '</h1><p>RAT SERVER TERMINAL</p></div></div>' +
            '<span class="term-gate-hw">' + MINI + ' ' + T('圣诞快乐 · 2026', 'Merry Christmas · 2026') + '</span>' +
            '<h2>' + T('选个区服，', 'Pick a server,') + '<br><span>' + T('然后开聊。', 'then start chatting.') + '</span></h2>' +
            '<p class="lead">' + T('鼠服终端，是养老鼠服玩家的专属小窝：世界聊天、朋友圈、实时服务器与语音房间，都收进这一个窗口里。', 'A cozy home for Rat Server players: world chat, Moments, live server status and voice rooms — all in one window.') + '</p>' +
            '<ul class="term-gate-feats">' +
              '<li><i>' + IC.chat + '</i>' + T('世界聊天 · 语音转文字', 'World chat · voice to text') + '</li>' +
              '<li><i>' + IC.moments + '</i>' + T('朋友圈 · 点赞 / 评论 / 收藏 / 打赏', 'Moments · like / comment / save / tip') + '</li>' +
              '<li><i>' + IC.server + '</i>' + T('服务器 · 在线名单与活点地图', 'Servers · online list & live map') + '</li>' +
              '<li><i>' + IC.voice + '</i>' + T('语音房间', 'Voice rooms') + '<small>' + T('接入中', 'Soon') + '</small></li>' +
            '</ul>' +
            '<div class="term-gh-meta">KNOX COUNTY · 1993 · SURVIVOR TERMINAL</div>' +
          '</div>' +
          '<div class="term-gate-form">' +
            '<div><p class="term-form-kicker">' + T('第一步 · 选服 / 登录', 'STEP 1 · PICK & SIGN IN') + '</p><h2 class="term-form-title">' + T('进入鼠服终端', 'Enter the Terminal') + '</h2><p class="term-form-sub">' + T('先选一个区服，再用你的游戏角色名 + 密码登录；QQ 邮箱 + 密码也可以。账号与官网互通。', 'Pick a server, then sign in with your in-game character name + password — or your QQ email + password. The same account works on the main site.') + '</p></div>' +
            '<div><p class="term-gate-label"><span>' + T('选择区服', 'Choose a server') + '</span><small>' + T('进入后可随时切换', 'Switch anytime after sign-in') + '</small></p><div class="term-srv-seg" id="termGateServers" role="group" aria-label="' + T('选择区服', 'Choose a server') + '">' + gateServerButtons() + '</div></div>' +
            '<form id="termLoginForm" novalidate>' +
              '<div style="margin-bottom:10px"><label class="term-gate-label" for="termLoginId"><span>' + T('游戏角色名 / QQ 邮箱', 'In-game character name / QQ email') + '</span><small>' + T('两者均可', 'Either works') + '</small></label><input class="term-gate-input" id="termLoginId" name="username" type="text" autocomplete="username" autocapitalize="off" spellcheck="false" maxlength="120" placeholder="' + T('角色名 或 123456@qq.com', 'Character name or 123456@qq.com') + '" required></div>' +
              '<div><label class="term-gate-label" for="termLoginPw"><span>' + T('密码', 'Password') + '</span><small>' + T('注册时设置的密码', 'Set when you registered') + '</small></label><input class="term-gate-input" id="termLoginPw" name="password" type="password" autocomplete="current-password" maxlength="72" placeholder="' + T('输入密码', 'Enter your password') + '" required></div>' +
              '<p class="term-login-err" id="termLoginErr" role="alert" aria-live="assertive" hidden style="margin-top:10px"></p>' +
              '<button class="term-btn-primary" id="termLoginBtn" type="submit" style="width:100%;margin-top:12px">' + T('进入鼠服终端', 'Enter the Terminal') + ' ' + IC.arrow + '</button>' +
            '</form>' +
            '<p class="term-gate-note">' + T('支持游戏角色名 + 密码（也支持 QQ 邮箱 + 密码）；角色名任意、无需名册。登录即进入终端。', 'Use your in-game character name + password (or QQ email + password). Any character name works — no roster needed.') + '<br>' + T('还没有账号？', 'No account yet?') + ' <a href="index.html">' + T('去官网注册并绑定角色 ↗', 'Register & bind a character on the main site ↗') + '</a> · ' + T('忘记密码？', 'Forgot password?') + ' <a href="mailto:3876358890@qq.com">3876358890@qq.com</a> ' + T('联系站长协助重置。', '— contact the owner for help.') + '</p>' +
            '<div class="term-gate-foot"><a href="index.html">← ' + T('返回官网', 'Back to main site') + '</a><span>·</span><button type="button" class="term-linkbtn" id="termGateLang">' + (isEN() ? '中文' : 'English') + '</button><span>·</span><button type="button" class="term-linkbtn" id="termGateSwitch">' + T('换账号 / 解除本机绑定', 'Switch account / clear device') + '</button></div>' +
            '<p class="term-gate-note" id="termGateOwner" hidden></p>' +
            '<p class="term-gate-note" id="termGateNotice" hidden></p>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  /* ============================== 构建：应用外壳 ============================== */
  var tabsDef = [
    { id: 'chat', label: T('消息', 'Messages'), ico: IC.chat },
    { id: 'server', label: T('联系人', 'Contacts'), ico: IC.server },
    { id: 'moments', label: T('动态', 'Moments'), ico: IC.moments },
    { id: 'voice', label: T('我的', 'Me'), ico: IC.voice }
  ];
  function navBtns(cls) {
    var musicSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
    return tabsDef.map(function (t) {
      return '<button type="button" class="' + cls + '" data-tab="' + t.id + '">' + t.ico + '<span>' + esc(t.label) + '</span></button>';
    }).join('') + '<a class="' + cls + ' ' + cls + '--music" href="music.html" title="' + T('鼠服 MIDI 库', 'Retro Hub MIDI Library') + '">' + musicSvg + '<span>' + T('音乐', 'Music') + '</span></a>';
  }
  function buildApp() {
    var m = new Date();
    return '' +
      '<div class="term-app" id="termApp" hidden>' +
        '<aside class="term-side" aria-label="' + T('鼠服终端侧栏', 'Terminal sidebar') + '">' +
          '<span class="term-side-web" aria-hidden="true">' + WEB + '</span>' +
          '<a class="term-brand" href="index.html" style="text-decoration:none"><img src="icon-192.png" alt="" width="40" height="40"><div><h1>' + T('鼠服终端', 'Rat Server Terminal') + '</h1><p>RAT SERVER TERMINAL</p></div></a>' +
          '<div class="term-side-label"><span>' + T('区服', 'SERVERS') + '</span><span>' + T('已连接', 'CONNECTED') + '</span></div>' +
          '<div class="term-side-servers" id="termSideServers">' + SERVER_IDS.map(function (id) {
            return '<button type="button" class="term-side-srv" data-srv="' + id + '"><span class="dot" aria-hidden="true"></span><span><b>' + esc(srvName(id)) + '</b><small>' + esc(srvSub(id)) + '</small></span></button>';
          }).join('') + '</div>' +
          '<div class="term-user" id="termUser"></div>' +
          '<nav class="term-nav" id="termSideNav" aria-label="' + T('终端导航', 'Terminal navigation') + '">' + navBtns('term-navbtn') + '</nav>' +
          '<div class="term-channels"><div class="term-side-label" style="padding:2px 6px 4px"><span>' + T('频道', 'CHANNELS') + '</span></div>' +
            '<button type="button" class="term-chbtn is-active" data-chat-ch="world"><span class="hash">#</span>' + T('世界聊天', 'World chat') + '</button>' +
            '<button type="button" class="term-chbtn" data-chat-ch="game"><span class="hash">#</span>' + T('游戏聊天', 'Game chat') + '<span class="soon">' + T('接入中', 'Soon') + '</span></button>' +
            '<button type="button" class="term-chbtn" id="sideAnnBtn"><span class="hash">!</span>' + T('公告（占位）', 'Announcements (placeholder)') + '</button>' +
          '</div>' +
          '<div class="term-side-foot">' +
            '<div class="term-hw">' + MINI + ' ' + T('圣诞快乐 · 2026', 'Merry Christmas · 2026') + '</div>' +
            '<div class="term-wallet" id="termWallet"></div>' +
            '<div class="term-side-actions">' +
              '<button type="button" class="term-side-link" id="termLogout">' + IC.logout + T('退出登录', 'Sign out') + '</button>' +
              '<a class="term-side-link term-side-link--out" href="index.html">' + IC.external + T('返回官网', 'Main site') + '</a>' +
            '</div>' +
          '</div>' +
        '</aside>' +
        '<main class="term-main" id="termMain">' +
          '<header class="term-top">' +
            '<div class="term-top-brand"><img src="icon-192.png" alt="" width="28" height="28"><span>' + T('鼠服终端', 'Rat Terminal') + '</span></div>' +
            '<div class="term-top-title"><h2 id="termTopTitle"></h2><p id="termTopSub"></p></div>' +
            '<div class="term-top-actions">' +
              '<div class="term-srv-mobile" id="termMobileServers">' + SERVER_IDS.map(function (id) {
                return '<button type="button" class="term-srv-btn" data-srv="' + id + '" aria-pressed="false"><span class="dot" aria-hidden="true"></span><span><b>' + esc(srvShort(id)) + '</b></span></button>';
              }).join('') + '</div>' +
              '<span class="term-top-online" id="termTopOnline"><i></i><span>' + T('区服频道', 'Server channel') + '</span></span>' +
              '<a class="term-top-link" href="index.html">' + T('官网 ↗', 'Site ↗') + '</a>' +
              '<button type="button" class="term-icon-btn" id="termLang" aria-label="' + T('切换语言', 'Switch language') + '" title="' + T('切换语言', 'Switch language') + '">' + (isEN() ? '中文' : 'EN') + '</button>' +
              '<button type="button" class="term-icon-btn" id="termRefresh" aria-label="' + T('刷新当前页面数据', 'Refresh current tab') + '" title="' + T('刷新当前页面数据', 'Refresh current tab') + '">' + IC.refresh + '</button>' +
              '<span class="term-avatar term-avatar--sm term-top-avatar" id="termTopAvatar" aria-hidden="true">?</span>' +
            '</div>' +
          '</header>' +
          '<div class="term-body">' +

            /* ---------- tab 1: 聊天 ---------- */
            '<section class="term-tab term-tab--chat" id="tabChat" data-tab="chat" aria-label="' + T('聊天', 'Chat') + '">' +
              '<div class="chat-head">' +
                '<div class="chat-srvs" role="tablist" aria-label="' + T('区服聊天频道', 'Server chat channels') + '">' +
                  '<button type="button" class="chat-srvbtn" data-chat-srv="bao" role="tab" aria-selected="false"><span class="dot" aria-hidden="true"></span>' + T('一区 · 宝贝一服', 'Zone 1 · Bao Server') + '</button>' +
                  '<button type="button" class="chat-srvbtn" data-chat-srv="ace" role="tab" aria-selected="false"><span class="dot" aria-hidden="true"></span>' + T('二区 · 血十字二服', 'Zone 2 · Blood Cross 2') + '</button>' +
                '</div>' +
                '<div class="chat-chs" role="tablist" aria-label="' + T('聊天频道', 'Chat channels') + '">' +
                  '<button type="button" class="chat-chbtn is-active" data-chat-ch="world" role="tab" aria-selected="true"><span class="hash">#</span>' + T('世界聊天', 'World chat') + '</button>' +
                  '<button type="button" class="chat-chbtn" data-chat-ch="game" role="tab" aria-selected="false"><span class="hash">#</span>' + T('游戏聊天', 'Game chat') + '<small>' + T('接入中', 'Soon') + '</small></button>' +
                '</div>' +
                '<div class="chat-head-right"><span class="chat-status" id="chatStatus"><i></i><span>' + T('连接区服频道…', 'Connecting…') + '</span></span><button type="button" class="chat-refresh" id="chatRefreshBtn" aria-label="' + T('刷新世界聊天', 'Refresh world chat') + '" title="' + T('刷新世界聊天', 'Refresh world chat') + '">' + IC.refreshSmall + '</button></div>' +
              '</div>' +
              '<div class="chat-scroll" id="chatScroll"><div id="annPin" hidden></div><div class="chat-inner" id="chatInner"></div></div>' +
              '<div class="gamechat-host" id="gameChatPh" hidden></div>' +
              '<div class="chat-composer" id="chatComposer">' +
                '<div class="chat-composer-in">' +
                  '<div class="chat-tools">' +
                    '<button type="button" class="chat-tool" id="voiceBtn" aria-pressed="false">' + IC.mic + '<span>' + T('语音转文字', 'Voice to text') + '</span></button>' +
                    '<span class="chat-voice-state" id="voiceState"><i></i><span>' + T('正在听…', 'Listening…') + '</span></span>' +
                    '<span class="chat-hint">' + T('Enter 发送 · Shift+Enter 换行', 'Enter to send · Shift+Enter for a new line') + '</span>' +
                    '<button type="button" class="chat-tool chat-tool--ann" id="annBtn" hidden>' + IC.megaphone + '<span>' + T('发公告', 'Announce') + '</span></button>' +
                  '</div>' +
                  '<div class="chat-annbox" id="chatAnnBox" hidden>' +
                    '<label for="annInput">' + T('公告（占位）· /servermsg', 'Announcement (placeholder) · /servermsg') + '</label>' +
                    '<div class="chat-annbox-row"><input id="annInput" type="text" maxlength="200" placeholder="' + T('输入公告内容（占位：普通消息广播 · 未经服务端验证）', 'Announcement text (placeholder: ordinary message · not server-verified)') + '" autocomplete="off"><button type="button" class="term-btn-primary" id="annSend">' + T('发布公告', 'Publish') + '</button><button type="button" class="term-linkbtn" id="annCancel">' + T('取消', 'Cancel') + '</button></div>' +
                    '<p class="ann-note" id="annNote"></p>' +
                  '</div>' +
                  '<div class="chat-inputrow"><textarea class="chat-input" id="chatInput" rows="1" maxlength="200" placeholder="' + T('说点什么…（按回车发送）', 'Say something… (Enter to send)') + '" aria-label="' + T('聊天内容', 'Message') + '"></textarea><button type="button" class="chat-send" id="chatSend">' + IC.send + '<span>' + T('发送', 'Send') + '</span></button></div>' +
                '</div>' +
              '</div>' +
            '</section>' +

            /* ---------- tab 2: 朋友圈 ---------- */
            '<section class="term-tab" id="tabMoments" data-tab="moments" aria-label="' + T('朋友圈', 'Moments') + '" hidden>' +
              '<div class="moments-wrap">' +
                '<div class="tab-head"><div><p class="tab-kicker">SURVIVORS\' MOMENTS</p><h2 class="tab-title">' + T('玩家朋友圈', 'Players’ Moments') + '</h2><p class="tab-lead">' + T('像 QQ 空间一样，记录诺克斯县的日常：文字、图片、视频；点赞、评论、收藏，或用鼠币打赏作者。', 'Like a survivor’s QQ Zone: text, photos and videos, with likes, comments, saves and 鼠币 tips for authors.') + '</p></div></div>' +
                '<div class="moments-toolbar">' +
                  '<div class="mom-filters" role="group" aria-label="' + T('筛选动态', 'Filter moments') + '"><button type="button" class="mom-filter is-active" data-mom-filter="all">' + T('全部', 'All') + '</button><button type="button" class="mom-filter" data-mom-filter="mine">' + T('我的动态', 'My posts') + '</button><button type="button" class="mom-filter" data-mom-filter="fav">' + T('我的收藏', 'Saved') + '</button></div>' +
                  '<span class="mom-tip-note">' + IC.info + T('打赏使用鼠币（与补给站钱包互通）；作者需已绑定账号。', 'Tips use 鼠币 (shared with the shop wallet); the author must have a bound account.') + '</span>' +
                '</div>' +
                '<div class="mom-composer">' +
                  '<div class="mom-composer-top"><span class="term-avatar" id="momComposerAvatar">?</span><textarea id="momText" maxlength="300" placeholder="' + T('分享你在诺克斯县的今天…（最多 300 字）', 'Share your day in Knox County… (max 300 characters)') + '"></textarea></div>' +
                  '<div class="mom-staged" id="momStaged"></div>' +
                  '<div class="mom-composer-foot">' +
                    '<label class="mom-tool">' + IC.image + '<span>' + T('图片', 'Photos') + '</span><input type="file" id="momImageInput" accept="image/*" multiple></label>' +
                    '<label class="mom-tool">' + IC.video + '<span>' + T('视频', 'Video') + '</span><input type="file" id="momVideoInput" accept="video/*"></label>' +
                    '<span class="mom-count" id="momCount">0 / 300</span>' +
                    '<button type="button" class="mom-pub" id="momPublish">' + T('发布动态', 'Post') + '</button>' +
                  '</div>' +
                '</div>' +
                '<div id="momList" aria-live="polite"></div>' +
                '<div class="mom-empty" id="momEmpty" hidden>' + IC.empty + '<b id="momEmptyTitle"></b><p id="momEmptyText"></p></div>' +
              '</div>' +
            '</section>' +

            /* ---------- tab 3: 服务器（pz-app 的 PZTerminalServers 挂载） ---------- */
            '<section class="term-tab term-tab--server" id="tabServer" data-tab="server" aria-label="' + T('服务器', 'Servers') + '" hidden>' +
              '<div class="term-server-head">' +
                '<div class="tab-head tab-head--wide"><div><p class="tab-kicker">KNOX COUNTY · LIVE</p><h2 class="tab-title">' + T('服务器实时状态', 'Live Server Status') + '</h2><p class="tab-lead">' + T('基础信息、在线人数与名单、只读活点地图；数据来自 server-status.json，位置待接入项照实标注。', 'Server info, online counts and roster, and a read-only live map — data from server-status.json; pending locations are marked honestly.') + '</p></div><button type="button" class="term-btn term-srv-refresh" id="termSrvRefresh">' + IC.refreshSmall + T('刷新服务器数据', 'Refresh') + '</button></div>' +
              '</div>' +
              '<div class="term-server-note">' + IC.info + '<span><b>' + T('只读展示', 'Read-only') + '</b>：' + T('不提供移动、传送或任何玩家操作；只读展示；坐标来自活点地图采集（livemap，x/y 0–1 相对坐标）；无坐标者列在「位置待接入」，不会虚构位置。', 'No movement, teleport or player actions. Coordinates require the reporting mod (pending); players without coordinates are listed as “location pending” and never plotted.') + '</span></div>' +
              '<div class="term-server-live"><div id="pz-term-servers" data-pz-term-servers></div></div>' +
            '</section>' +

            /* ---------- tab 4: 语音房间（占位） ---------- */
            '<section class="term-tab" id="tabVoice" data-tab="voice" aria-label="' + T('语音房间', 'Voice rooms') + '" hidden>' +
              '<div class="voice-wrap">' +
                '<div class="tab-head"><div><p class="tab-kicker">VOICE LOUNGE</p><h2 class="tab-title">' + T('语音聊天室', 'Voice Rooms') + '</h2><p class="tab-lead">' + T('像 KOOK 一样按房间加入语音——当前为占位入口，真实语音服务（WebRTC / 语音机器人）接入中，暂不采集麦克风。', 'Join rooms like KOOK — this is a placeholder; real voice (WebRTC / voice bot) is being connected, and no microphone is accessed yet.') + '</p></div><span class="pill pill--orange">' + IC.headset + T('接入中', 'In progress') + '</span></div>' +
                '<div class="voice-grid">' +
                  '<div class="voice-list" id="voiceList">' +
                    '<button type="button" class="voice-room is-active" data-voice-room="lobby"><span class="voice-ico">' + IC.headset + '</span><span><b>' + T('一服 · 大厅', 'Bao 1 · Lobby') + '</b><small>' + T('养老鼠服 · 自由聊天', 'Bao Server 1 · open lounge') + '</small></span><span class="voice-state">' + T('接入中', 'Soon') + '</span></button>' +
                    '<button type="button" class="voice-room" data-voice-room="ace"><span class="voice-ico">' + IC.headset + '</span><span><b>' + T('二服 · 大厅', 'Ace 2 · Lobby') + '</b><small>' + T('血十字二服 · 自由聊天', 'Blood Cross Server 2 · open lounge') + '</small></span><span class="voice-state">' + T('接入中', 'Soon') + '</span></button>' +
                    '<button type="button" class="voice-room" data-voice-room="chat"><span class="voice-ico">' + IC.chat + '</span><span><b>' + T('摸鱼闲聊', 'Off-duty Lounge') + '</b><small>' + T('挂机 · 闲聊 · 等人', 'Idle chat & hanging out') + '</small></span><span class="voice-state">' + T('接入中', 'Soon') + '</span></button>' +
                  '</div>' +
                  '<div class="voice-panel" id="voicePanel">' +
                    '<div class="vp-top"><h3 id="voiceTitle">' + T('一服 · 大厅', 'Bao 1 · Lobby') + '</h3><span class="pill pill--orange">' + T('接入中', 'In progress') + '</span></div>' +
                    '<div class="vp-ico">' + IC.headset + '</div>' +
                    '<p id="voiceDesc">' + T('语音聊天室正在接入中：房间列表与频道结构已就位，真实语音服务（WebRTC 信令 / KOOK 风格语音机器人 / 权限与频道管理）就绪后即可开麦。', 'Voice rooms are being connected: the room list and channel structure are ready. Microphone support will open once real voice (WebRTC signaling / a KOOK-style voice bot, permissions and channel controls) is wired up.') + '</p>' +
                    '<div class="vp-msg"><b>' + T('当前不采集麦克风。', 'No microphone is accessed right now.') + '</b> ' + T('点击下方按钮仅作占位提示，不会连接任何语音服务。', 'The button below is a placeholder and does not connect to any voice service.') + '</div>' +
                    '<button type="button" class="voice-join" id="voiceJoin" disabled>' + IC.mic + T('加入语音 · 接入中', 'Join voice · In progress') + '</button>' +
                    '<div class="voice-spec"><div><b>' + T('下一步接入', 'Next step') + '</b>' + T('WebRTC 信令 + 房间权限', 'WebRTC signaling + room permissions') + '</div><div><b>' + T('规划中', 'Planned') + '</b>' + T('频道管理 / 静音 / 举手', 'Channel mods / mute / raise hand') + '</div></div>' +
                  '</div>' +
                '</div>' +
              '</div>' +
            '</section>' +
          '</div>' +
        '</main>' +
        '<nav class="term-tabs" id="termTabs" aria-label="' + T('终端导航', 'Terminal navigation') + '">' + navBtns('term-tabbtn') + '</nav>' +
      '</div>';
  }

  /* ============================== 顶部标题 / 用户 / 钱包 / 服务器 / 标签 ============================== */
  var topMeta = {
    chat: { t: T('消息', 'Messages'), s: T('按区服分频道 · 一区 / 二区独立', 'Separate channels by server · Zone 1 / Zone 2') },
    moments: { t: T('动态 · QQ空间', 'Moments · QQ Zone'), s: T('说说 · 图片 / 视频 · 点赞 / 评论 / 收藏 / 打赏', 'Posts · photos / video · likes / comments / saves / tips') },
    server: { t: T('联系人 · 服务器与在线玩家', 'Contacts · servers & online players'), s: T('实时在线 · 在线名单 · 只读活点地图', 'Live status · roster · read-only live map') },
    voice: { t: T('我的', 'Me'), s: T('我的资料 · 鼠币钱包 · 语音房间（占位）', 'My profile · wallet · voice rooms (placeholder)') }
  };
  function updateTopMeta() {
    var tt = $('termTopTitle'), ts = $('termTopSub');
    if (!tt) return;
    var m = topMeta[state.tab] || topMeta.chat;
    if (state.tab === 'chat') {
      if (state.chatChannel === 'game') { m = { t: T('游戏聊天 · 接入中', 'Game Chat · Soon'), s: T('游戏内消息接入中 · 世界聊天可用', 'In-game messages pending · world chat available') }; }
      else m = { t: T('消息 · ', 'Messages · ') + srvZone(state.server) + ' · ' + srvShort(state.server), s: srvZone(state.server) + T(' 独立频道 · 仅显示本服消息（不混聊）', ' server channel · this server only') };
    }
    tt.textContent = m.t; ts.textContent = m.s;
  }
  function renderUser() {
    var u = currentUser(); if (!u) return;
    var box = $('termUser'); if (box) {
      box.innerHTML = '<span class="term-avatar">' + esc(userInitial(u)) + '</span><div class="term-user-meta"><b><span>' + esc(u.gameName || u.nickname || '幸存者') + '</span>' + (state.admin ? '<span class="term-badge">' + T('管理员', 'ADMIN') + '</span>' : '') + '</b><small>' + esc(u.email || '') + '</small></div>';
    }
    var topAv = $('termTopAvatar'); if (topAv) { topAv.textContent = userInitial(u); topAv.title = (u.gameName || '') + ' · ' + (u.email || ''); }
    var ca = $('momComposerAvatar'); if (ca) ca.textContent = userInitial(u);
    if (typeof updateQqProfile === 'function') updateQqProfile();
    document.querySelectorAll('.term-srv-btn,.term-side-srv').forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-srv') === state.server); if (b.classList.contains('term-srv-btn')) b.setAttribute('aria-pressed', b.getAttribute('data-srv') === state.server ? 'true' : 'false'); });
  }
  function walletRecord() {
    var email = myEmail(); if (!email) return null;
    var key = state.server + '|' + email.toLowerCase();
    var wallets = readJSON('pz_wallets', {});
    if (wallets && wallets[key]) return wallets[key];
    return null;
  }
  function walletBalance() {
    if (state.walletOverride != null) return state.walletOverride;
    var rec = walletRecord();
    return rec ? fmtCoins(rec.balance) : 3000;
  }
  function renderWallet() {
    var el = $('termWallet'); if (!el) return;
    el.innerHTML = '<span class="term-wallet-ico" aria-hidden="true">' + IC.gift + '</span><div><small>' + T('鼠币余额', '鼠币 balance') + ' · ' + esc(srvShort(state.server)) + '</small><b>' + esc(coinText(walletBalance())) + ' ' + T('鼠币', 'coins') + '</b></div><span class="note">' + T('可用于朋友圈打赏', 'For Moments tips') + '</span>';
    if (typeof updateQqProfile === 'function') updateQqProfile();
  }
  function renderAnnBtn() {
    var btn = $('annBtn'); if (btn) btn.hidden = !state.admin;
    var side = $('sideAnnBtn'); if (side) side.style.display = state.admin ? '' : 'none';
    var note = $('annNote');
    if (note) {
      var bridge = window.PZTerminalBridge || window.PZBridge || null;
      var ctl = window.PZServerControl || null;
      var direct = (bridge && typeof bridge.servermsg === 'function') || (ctl && (typeof ctl.requestServerMessage === 'function' || typeof ctl.requestServerMsg === 'function'));
      note.textContent = T('占位公告（未经服务端验证）：真实 /servermsg 需 RCON / 服务端签发接入；当前发布只会写入本机 pz_server_announce_requests，并作为带「公告（占位 · 未经服务端验证）」前缀的普通消息广播世界频道——没有管理员徽章、不置顶、不使用公告卡片样式，任何访客都能发同样格式的普通消息。', 'Placeholder announcement (not server-verified): real /servermsg requires RCON / server-side signing. Publishing only records a local pz_server_announce_requests entry and broadcasts an ordinary message prefixed “Announcement (placeholder · not server-verified)” — no admin badge, no pin, no announcement card; any visitor can post an ordinary message with the same text.');
    }
  }
  function renderServersActive() {
    document.querySelectorAll('.term-srv-btn,.term-side-srv').forEach(function (b) {
      var on = b.getAttribute('data-srv') === state.server;
      b.classList.toggle('is-active', on);
      if (b.classList.contains('term-srv-btn')) b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function setServer(id) {
    if (SERVER_IDS.indexOf(id) < 0 || id === state.server) return;
    state.server = id; state.walletOverride = null; state.annDismissed = ''; state.tipPost = '';
    try { localStorage.setItem('pz_terminal_server', id); localStorage.setItem('pz_chat_server', id); } catch (e) {}
    state.unread[id] = 0;
    renderServersActive(); renderWallet(); updateChatHeader();
    if (typeof refreshChatGroupOnline === 'function') refreshChatGroupOnline();
    if (typeof updateUnreadUi === 'function') updateUnreadUi();
    if (state.chatLoaded) { state.msgs = []; state.anns = []; state.seen = {}; state.chatFailUntil = 0; state.chatLoading = false; loadChatCache(); }
    if (state.tab === 'moments') renderMoments();
    if (state.tab === 'server' && window.PZTerminalServers && PZTerminalServers.refresh) { try { PZTerminalServers.refresh(); } catch (e) {} }
    if (state.tab === 'chat' && state.chatChannel === 'world') { renderChat(true); if (state.chatLoaded) { loadChat(false); } }
    toast(T('已切换到 ', 'Switched to ') + srvName(id) + T(' · 世界聊天已在 ', ' · world chat switched to ') + srvZone(id) + T(' 频道', ' channel'));
  }
  function setTab(tab, opts) {
    if (['chat', 'moments', 'server', 'voice'].indexOf(tab) < 0) tab = 'chat';
    state.tab = tab;
    if (tab === 'chat' && state.chatChannel === 'world') state.unread[state.server] = 0;
    document.querySelectorAll('.term-tab').forEach(function (sec) { sec.hidden = sec.getAttribute('data-tab') !== tab; });
    document.querySelectorAll('.term-navbtn,.term-tabbtn').forEach(function (b) { var on = b.getAttribute('data-tab') === tab; b.classList.toggle('is-active', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    updateTopMeta();
    try { sessionStorage.setItem('pz_terminal_tab', tab); } catch (e) {}
    if (tab === 'moments') { if (!state.momentsLoaded) loadMoments(); else renderMoments(); }
    if (tab === 'server') { ensureServerMount(); if (window.PZTerminalServers && PZTerminalServers.refresh) { try { PZTerminalServers.refresh(); } catch (e) {} } try { document.dispatchEvent(new CustomEvent('pz-term-tab', { detail: { tab: 'server' } })); } catch (e) {} }
    if (tab === 'chat') { updateChatHeader(); renderChat(false); if (state.chatChannel === 'world') scrollChatToBottom(); }
    if (tab === 'voice') { /* placeholder */ }
    if (opts && opts.focusChat && $('chatInput')) { try { $('chatInput').focus({ preventScroll: true }); } catch (e) {} }
  }

  /* ============================== 世界聊天（按区服分频道：一区 bao / 二区 ace；ntfy topic 分开） ============================== */
  var CHAT_TOPICS = { bao: 'pzsite_world_chat_bao', ace: 'pzsite_world_chat_ace' };
  var CHAT_STORES = { bao: 'pz_chat_local_v2_bao', ace: 'pz_chat_local_v2_ace' };
  var CHAT_STORE = 'pz_chat_local_v2_bao';
  var ANN_STORE = 'pz_terminal_announcements';
  function chatTopic(server){ return CHAT_TOPICS[server === 'ace' ? 'ace' : 'bao']; }
  function chatApi(server){ return 'https://push.tchncs.de/' + chatTopic(server); }
  function chatStore(server){ return CHAT_STORES[server === 'ace' ? 'ace' : 'bao']; }
  function srvZone(id){ return id === 'ace' ? T('二区', 'Zone 2') : T('一区', 'Zone 1'); }
  function fetchTimeout(url, opts, ms) {
    opts = opts || {};
    if (typeof AbortController === 'undefined') return fetch(url, opts);
    var ctl = new AbortController(); var tid = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, ms || 7000);
    opts.signal = ctl.signal;
    return fetch(url, opts).then(function (r) { clearTimeout(tid); return r; }, function (e) { clearTimeout(tid); throw e; });
  }
  function setChatOnline(on, text) {
    state.chatOnline = on;
    var chName = srvZone(state.server) + ' · ' + srvShort(state.server);
    var st = $('chatStatus');
    if (st) {
      st.classList.toggle('is-off', !on);
      var sp = st.querySelector('span');
      if (sp) sp.textContent = text || (on ? chName + T(' 频道在线 · 每 12 秒刷新', ' channel online · refresh 12s') : T('暂时连不上 ', 'Offline — ') + chName + T('（显示本机缓存）', ' (showing local cache)'));
      if (!st.querySelector('i')) st.insertAdjacentHTML('afterbegin', '<i></i>');
    }
    var top = $('termTopOnline'); if (top) { top.classList.toggle('is-off', !on); var s = top.querySelector('span'); if (s) s.textContent = on ? srvZone(state.server) + T(' 频道在线', ' online') : srvZone(state.server) + T(' 频道离线', ' offline'); }
  }
  /* ---------- 公告签名（HMAC-SHA256）：只有验签通过的公告才显示为「管理员公告」；伪造/旧版无签名消息降级为普通聊天 ---------- */
  var ANN_HMAC_KEY = ['pz-ann','-v1-','k7Qm','9xT2','R4n8','Z1p6','L3v0','B5s9'].join('');
  var annCryptoPromise = null, annVerifyCache = {};
  function annKey() {
    if (!window.crypto || !crypto.subtle || !window.TextEncoder) return Promise.resolve(null);
    if (!annCryptoPromise) annCryptoPromise = crypto.subtle.importKey('raw', new TextEncoder().encode(ANN_HMAC_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']).catch(function () { return null; });
    return annCryptoPromise;
  }
  function annCanonical(srv, n, ts, t) { return 'pz-ann-v1|' + String(srv || '') + '|' + String(n || '') + '|' + String(ts == null ? '' : ts) + '|' + String(t || ''); }
  function annHex(buf) { var a = new Uint8Array(buf), o = ''; for (var i = 0; i < a.length; i++) o += ('0' + a[i].toString(16)).slice(-2); return o; }
  function annUnhex(hex) { var a = new Uint8Array(hex.length / 2); for (var i = 0; i < a.length; i++) a[i] = parseInt(hex.substr(i * 2, 2), 16); return a; }
  function annSign(m) {
    return annKey().then(function (k) {
      if (!k) return '';
      return crypto.subtle.sign('HMAC', k, new TextEncoder().encode(annCanonical(m.srv, m.n, m.ts, m.t))).then(annHex).catch(function () { return ''; });
    }).catch(function () { return ''; });
  }
  function verifyAnnMessage(m) {
    var sig = String(m && m.sig || ''); if (!/^[0-9a-f]{64}$/i.test(sig)) return Promise.resolve(false);
    var sts = (m.sigTs != null ? m.sigTs : m.ts), key = sig + '|' + sts + '|' + String(m.n || '') + '|' + String(m.t || '');
    if (Object.prototype.hasOwnProperty.call(annVerifyCache, key)) return Promise.resolve(annVerifyCache[key]);
    return annKey().then(function (k) {
      if (!k) return false;
      try { return crypto.subtle.verify('HMAC', k, annUnhex(sig), new TextEncoder().encode(annCanonical(m.srv, m.n, sts, m.t))).catch(function () { return false; }); }
      catch (e) { return false; }
    }).then(function (ok) { annVerifyCache[key] = !!ok; return !!ok; });
  }
  function ingestRaw(list) {
    var plain = [], anns = [];
    (list || []).forEach(function (m) { if (!m || !m.t) return; if (m.ann) anns.push(m); else plain.push(m); });
    return Promise.all(anns.map(function (m) {
      return verifyAnnMessage(m).then(function (ok) {
        if (ok) return Object.assign({}, m, { ann: true, verified: true });
        return Object.assign({}, m, { ann: false, verified: false });
      });
    })).then(function (checked) {
      var changed = false;
      plain.concat(checked).forEach(function (m) { if (addMessage(m, true)) changed = true; });
      return changed;
    }).catch(function () { var changed = false; plain.forEach(function (m) { if (addMessage(m, true)) changed = true; }); return changed; });
  }
  function parseNtfy(txt, server) {
    var lines = String(txt || '').trim().split('\n').filter(Boolean), out = [];
    for (var i = 0; i < lines.length; i++) {
      try {
        var j = JSON.parse(lines[i]); if (!j || j.event !== 'message' || !j.message) continue;
        var m = JSON.parse(j.message); if (!m || !m.t) continue;
        out.push({ id: j.id || m.id || '', ts: j.time ? j.time * 1000 : (m.ts || Date.now()), n: String(m.n || T('匿名幸存者', 'Anonymous')), t: String(m.t), ann: m.ann === true, srv: server || m.srv || 'bao', sig: String(m.sig || ''), sigTs: (m.ts != null ? m.ts : null), v: m.v || 0 });
      } catch (e) {}
    }
    return out;
  }
  function loadChatCache() {
    var server = state.server;
    state.outbox = readJSON('pz_terminal_outbox', []); if (!Array.isArray(state.outbox)) state.outbox = [];
    var local = readJSON(chatStore(server), []); if (Array.isArray(local)) local.forEach(function (m) { if (m && m.t) addMessage({ id: m.id || '', ts: m.ts || 0, n: m.n, t: m.t, srv: server, cache: true }, true); });
    var anns = readJSON(ANN_STORE, []); var cachedAnns = [];
    if (Array.isArray(anns)) anns.forEach(function (m) { if (m && m.t && (m.srv || 'bao') === server) cachedAnns.push({ id: m.id || '', ts: m.ts || 0, n: m.n, t: m.t, ann: true, srv: server, sig: m.sig || '', sigTs: (m.sigTs != null ? m.sigTs : m.ts || 0), cache: true }); });
    if (cachedAnns.length) ingestRaw(cachedAnns).then(function () { if (state.tab === 'chat' && state.chatChannel === 'world') renderChat(false); });
  }
  function saveChatCache() {
    var local = state.msgs.filter(function (m) { return !m.ann; }).slice(-80).map(function (m) { return { id: m.id, ts: m.ts, n: m.n, t: m.t, srv: m.srv || state.server }; });
    writeJSON(chatStore(state.server), local);
  }
  function addMessage(m, quiet) {
    if (!m || !m.t) return false;
    var n = String(m.n || T('匿名幸存者', 'Anonymous')), t = String(m.t), ts = Number(m.ts) || Date.now();
    for (var i = 0; i < state.msgs.length; i++) {
      var x = state.msgs[i];
      if (m.id && x.id && m.id === x.id) return false;
      if (m.ann && x.ann && x.n === n && x.t === t && Math.abs(x.ts - ts) < 180000) return false;
      if (!m.ann && !x.ann && x.n === n && x.t === t && Math.abs(x.ts - ts) < 20000) return false;
    }
    var verifiedAnn = false; /* 方案 A：公共 ntfy 公告不再展示可信管理员样式（无徽章/无置顶/无 ann-card）；一律普通消息 */
    var msg = { id: m.id || '', ts: ts, n: n, t: t, ann: verifiedAnn, srv: m.srv || state.server, pending: !!m.pending, sig: verifiedAnn ? (m.sig || '') : '', sigTs: verifiedAnn ? (m.sigTs != null ? m.sigTs : ts) : 0 };
    state.msgs.push(msg);
    if (msg.ann) state.anns.push(msg);
    state.msgs.sort(function (a, b) { return a.ts - b.ts; });
    if (state.msgs.length > 180) state.msgs = state.msgs.slice(-180);
    if (state.anns.length > 40) state.anns = state.anns.slice(-40);
    if (!quiet && state.tab === 'chat' && state.chatChannel === 'world') renderChat(false);
    return true;
  }
  function loadChat(manual) {
    if (!manual && state.chatLoading) return;
    if (!manual && state.chatFailUntil && Date.now() < state.chatFailUntil) return;
    state.chatLoading = true;
    state.chatReq = (state.chatReq || 0) + 1;
    var reqId = state.chatReq, server = state.server, api = chatApi(server);
    var rb = $('chatRefreshBtn'); if (rb) rb.classList.add('is-spinning');
    fetchTimeout(api + '/json?poll=1&since=2h', { cache: 'no-store' }, 6500).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status); return r.text();
    }).then(function (txt) {
      if (reqId !== state.chatReq || server !== state.server) return;
      state.chatFailUntil = 0;
      return ingestRaw(parseNtfy(txt, server)).then(function (changed) {
        if (reqId !== state.chatReq || server !== state.server) return;
        state.chatLoading = false;
        if (rb) rb.classList.remove('is-spinning');
        setChatOnline(true);
        reconcileOutbox();
        flushOutbox();
        if (changed) { saveChatCache(); if (state.tab === 'chat' && state.chatChannel === 'world') { state.unread[state.server] = 0; renderChat(false); } else { state.unread[state.server] = (state.unread[state.server] || 0) + 1; } if (typeof updateUnreadUi === 'function') updateUnreadUi(); }
        if (manual) toast(T('已刷新世界聊天', 'World chat refreshed'));
      });
    }).catch(function () {
      if (reqId !== state.chatReq || server !== state.server) return;
      state.chatLoading = false;
      if (rb) rb.classList.remove('is-spinning');
      state.chatFailUntil = Date.now() + (manual ? 5000 : 18000);
      setChatOnline(false);
      if (manual) toast(T('当前区服频道暂时连不上，已显示本机缓存', 'Current server channel unreachable — showing local cache'));
    });
  }
  function saveLocalMessage(msg) {
    try {
      var key = chatStore(state.server);
      var local = readJSON(key, []); if (!Array.isArray(local)) local = [];
      local.push({ id: msg.id, ts: msg.ts, n: msg.n, t: msg.t, srv: state.server });
      writeJSON(key, local.slice(-80));
    } catch (e) {}
  }
  function updateChatHeader() {
    document.querySelectorAll('[data-chat-ch]').forEach(function (b) { var on = b.getAttribute('data-chat-ch') === state.chatChannel; b.classList.toggle('is-active', on); if (b.classList.contains('chat-chbtn')) b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    document.querySelectorAll('[data-chat-srv]').forEach(function (b) { var on = b.getAttribute('data-chat-srv') === state.server; b.classList.toggle('is-active', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    updateTopMeta();
    if (typeof updateChatGroupUi === 'function') updateChatGroupUi();
    if (typeof updateUnreadUi === 'function') updateUnreadUi();
  }
  function setChatChannel(ch) {
    state.chatChannel = ch === 'game' ? 'game' : 'world';
    if (state.chatChannel === 'world') state.unread[state.server] = 0;
    updateChatHeader();
    if (state.tab !== 'chat') setTab('chat');
    renderChat(true);
  }
  function renderAnnPin() {
    var box = $('annPin'); if (!box) return;
    box.innerHTML = ''; box.hidden = true; return; /* 方案 A：公共公告不再置顶/不再有可信公告样式 */
    var list = state.anns.filter(function (a) { return (a.srv || 'bao') === state.server; });
    var latest = list.length ? list[list.length - 1] : null;
    if (!latest || latest.id === state.annDismissed || (latest.ts + '|' + latest.t) === state.annDismissed) { box.innerHTML = ''; box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = '<div class="ann-pin">' + IC.megaphone + '<div><b>' + T('频道公告', 'Channel announcement') + ' · ' + esc(srvName(state.server)) + '</b><div>' + esc(latest.t) + '</div><small>' + esc(latest.n) + ' · ' + esc(hhmm(latest.ts)) + '</small></div><button type="button" data-ann-dismiss="' + esc(latest.ts + '|' + latest.t) + '" aria-label="' + T('收起公告', 'Dismiss announcement') + '">×</button></div>';
  }
  function msgHtml(m) {
    if (m.ann) {
      return '<div class="msg msg--ann"><div class="ann-card"><div class="ann-head">' + IC.megaphone + '<span>' + T('频道公告', 'CHANNEL ANNOUNCEMENT') + '</span>' + (m.srv ? '<span class="term-badge">' + esc(srvShort(m.srv)) + '</span>' : '') + '<span class="term-badge">' + T('管理员', 'ADMIN') + '</span><span>' + esc(m.n) + '</span><time>' + esc(hhmm(m.ts)) + '</time></div><div class="ann-text">' + esc(m.t) + '</div></div></div>';
    }
    var me = m.n === myName();
    return '<div class="msg' + (me ? ' msg--me' : '') + (m.pending ? ' msg--pending' : '') + ' msg--srv-' + (m.srv === 'ace' ? 'ace' : 'bao') + '"><span class="term-avatar" aria-hidden="true">' + esc(String(m.n || '?').trim().charAt(0).toUpperCase()) + '</span><div class="msg-body"><div class="msg-meta">' + '<span class="zone zone--srv">' + esc(srvZone(m.srv || state.server)) + '</span>' + (function(){var _r=adminRole(m.n); return '<b' + (_r?' class="pz-admin-name"':'') + '>' + esc(m.n) + '</b>' + (_r?'<span class="pz-admin-badge">' + esc(_r) + '</span>':'');})() + '<span>' + esc(hhmm(m.ts)) + '</span>' + (me ? '<span class="zone">' + T('我', 'Me') + '</span>' : '') + (m.pending ? '<span class="zone msg-pending-tag">' + T('待发送 · 自动重试', 'Pending · retrying') + '</span>' : (me ? '<span class="msg-state" aria-label="' + T('已发送', 'Sent') + '">✓</span>' : '')) + '</div><div class="msg-bubble">' + esc(m.t) + '</div></div></div>';
  }
  function scrollChatToBottom() {
    var sc = $('chatScroll'); if (sc) { sc.scrollTop = sc.scrollHeight; }
  }
  function renderChat(forceScroll) {
    var inner = $('chatInner'), sc = $('chatScroll'), ph = $('gameChatPh'), comp = $('chatComposer');
    if (!inner) return;
    if (state.chatChannel === 'game') {
      if (comp) comp.hidden = true;
      if (sc) sc.hidden = true;
      if (ph) { ph.hidden = false; ph.innerHTML = '<div class="gamechat-ph"><div class="ico">' + IC.chat + '</div><h3>' + T('游戏聊天 · 接入中', 'Game Chat · In progress') + '</h3><p>' + T('游戏内聊天将通过服务器 RCON / 日志桥接接入，当前仅作占位。请先到「世界聊天」和本服幸存者交流——只显示当前区服频道（一区 / 二区独立）。', 'In-game chat will be connected through RCON / log bridging — this channel is a placeholder for now. Use World Chat to talk with survivors on the selected server only (Zone 1 / Zone 2 channels are separate).') + '</p><span class="tag">' + IC.lock + T('接入中 · 不读取游戏内消息', 'In progress · does not read in-game messages') + '</span><br><button type="button" class="back" id="backWorldBtn">← ' + T('回到世界聊天', 'Back to World Chat') + '</button></div>'; }
      return;
    }
    if (sc) sc.hidden = false; if (ph) { ph.hidden = true; ph.innerHTML = ''; }
    if (comp) comp.hidden = false;
    var html = '';
    var lastTs = 0;
    for (var i = 0; i < state.msgs.length; i++) {
      var m = state.msgs[i];
      if (m.ann && m.srv && m.srv !== state.server && m.srv !== '') { /* 公告保留：两个服的公告都展示（带服标签） */ }
      if (!lastTs || new Date(m.ts).toDateString() !== new Date(lastTs).toDateString()) { html += '<div class="chat-day">' + esc(dayLabel(m.ts)) + '</div>'; lastTs = m.ts; }
      html += msgHtml(m);
    }
    if (!state.msgs.length) html = '<div class="chat-empty"><span class="term-avatar term-avatar--lg">' + esc(userInitial(currentUser())) + '</span><b>' + T('还没有人说话。', 'No messages yet.') + '</b><p>' + T('来喊一句，让诺克斯县听见。', 'Say hi — let Knox County hear you.') + '</p></div>';
    inner.innerHTML = html;
    renderAnnPin();
    if (forceScroll || !state.scrollPinned || true) { setTimeout(scrollChatToBottom, 30); }
  }
  function postChatMessage(text, extra) {
    var server = state.server;
    var payload = Object.assign({ n: myName(), t: text, ts: Date.now(), srv: server }, extra || {});
    if (payload.srv !== server && payload.srv) server = payload.srv;
    return fetchTimeout(chatApi(server), { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(payload) }, 8000).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return payload; });
  }
  function sendChat() {
    var inp = $('chatInput'); if (!inp || state.chatSending) return;
    if (state.chatChannel === 'game') { toast(T('游戏聊天接入中，请先切回世界聊天', 'Game chat is pending — switch to World Chat first')); return; }
    var raw = inp.value || '', text = raw.trim();
    if (!text) return;
    if (/^\/servermsg(?:\s+|$)/i.test(text)) { inp.value = ''; autoGrow(inp); sendAnnouncement(text.replace(/^\/servermsg(?:\s+|$)/i, '').trim()); return; }
    if (text.length > 200) text = text.slice(0, 200);
    state.chatSending = true;
    var btn = $('chatSend'); if (btn) { btn.disabled = true; var sp = btn.querySelector('span'); if (sp) sp.textContent = T('发送中…', 'Sending…'); }
    postChatMessage(text).then(function (payload) {
      state.chatSending = false; if (btn) { btn.disabled = false; var s = btn.querySelector('span'); if (s) s.textContent = T('发送', 'Send'); }
      inp.value = ''; autoGrow(inp);
      var local = { id: 'local-' + payload.ts, ts: payload.ts, n: payload.n, t: payload.t, srv: payload.srv || state.server };
      if (local.srv === state.server) {
        addMessage(local, true); saveLocalMessage(local); renderChat(true); scrollChatToBottom();
        setTimeout(function () { loadChat(false); }, 450);
      } else {
        try { var arr = readJSON(chatStore(local.srv), []); if (!Array.isArray(arr)) arr = []; arr.push(local); writeJSON(chatStore(local.srv), arr.slice(-80)); } catch (e) {}
      }
    }).catch(function () {
      state.chatSending = false; if (btn) { btn.disabled = false; var s2 = btn.querySelector('span'); if (s2) s2.textContent = T('发送', 'Send'); }
      // 公共频道繁忙 / 限流：本机先显示并入待发送队列，自动重试；网络恢复后送达。
      var now = Date.now();
      var pending = { id: 'local-' + now, ts: now, n: myName(), t: text, srv: state.server, pending: true };
      addMessage(pending, true);
      state.outbox.push({ id: pending.id, ts: pending.ts, n: pending.n, t: pending.t, srv: pending.srv });
      if (state.outbox.length > 10) state.outbox = state.outbox.slice(-10);
      writeJSON('pz_terminal_outbox', state.outbox);
      inp.value = ''; autoGrow(inp);
      saveChatCache(); renderChat(true); scrollChatToBottom();
      setChatOnline(false, T('区服频道繁忙 · 消息已在本机显示，自动重试发送', 'Server channel busy — shown locally, retrying automatically'));
      toast(T('区服频道繁忙：消息已在本机显示并加入自动重试队列', 'Server channel busy: your message is shown locally and queued for automatic retry'));
    });
  }
  function reconcileOutbox() {
    if (!state.outbox || !state.outbox.length) return;
    var keep = [];
    for (var i = 0; i < state.outbox.length; i++) {
      var o = state.outbox[i], found = false;
      for (var j = 0; j < state.msgs.length; j++) {
        var m = state.msgs[j];
        if (!m.ann && !m.pending && m.n === o.n && m.t === o.t && (o.srv || 'bao') === (m.srv || state.server) && Math.abs((m.ts || 0) - o.ts) < 120000) { found = true; }
      }
      if (!found) keep.push(o);
    }
    if (keep.length !== state.outbox.length) { state.outbox = keep; writeJSON('pz_terminal_outbox', state.outbox); }
  }
  function flushOutbox() {
    if (state.outboxBusy || !state.outbox || !state.outbox.length) return;
    state.outboxBusy = true;
    var item = state.outbox[0];
    var itemSrv = item.srv === 'ace' ? 'ace' : 'bao';
    fetchTimeout(chatApi(itemSrv), { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ n: item.n, t: item.t, ts: item.ts, srv: itemSrv }) }, 8000).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      state.outbox.shift(); writeJSON('pz_terminal_outbox', state.outbox);
      if (itemSrv === state.server) {
        for (var i = 0; i < state.msgs.length; i++) { if (state.msgs[i].id === item.id || (state.msgs[i].n === item.n && state.msgs[i].t === item.t && state.msgs[i].pending)) state.msgs[i].pending = false; }
        saveChatCache();
      }
      state.outboxBusy = false;
      if (state.tab === 'chat' && state.chatChannel === 'world' && itemSrv === state.server) renderChat(false);
      if (state.outbox.length) setTimeout(flushOutbox, 800); else toast(T('待发送消息已送达 ', 'Queued message delivered to ') + srvZone(itemSrv) + T(' 频道', ' channel'));
    }).catch(function () {
      state.outboxBusy = false; state.chatFailUntil = Date.now() + 20000;
    });
  }
  function sendAnnouncement(text) {
    if (!state.admin) { toast(T('仅频道管理员可发公告（/servermsg）', 'Only channel admins can post announcements (/servermsg)')); return; }
    if (state.chatChannel !== 'world') { setChatChannel('world'); }
    var t = String(text || '').trim(); if (!t) { toast(T('请输入公告内容', 'Enter announcement text')); return; }
    if (t.length > 200) t = t.slice(0, 200);
    var now = Date.now();
    var full = '📢 ' + T('公告（占位 · 未经服务端验证）', 'Announcement (placeholder · not server-verified)') + ' · ' + srvName(state.server) + T('：', ': ') + t;
    closeAnnBox();
    var bridgeRes = callServerMsg(state.server, t);
    var local = { id: 'ann-' + now, ts: now, n: myName(), t: full, ann: false, srv: state.server };
    addMessage(local, true); saveChatCache(); renderChat(true); scrollChatToBottom();
    postChatMessage(full, { ts: now }).then(function () {
      toast(bridgeRes && bridgeRes.placeholder ? T('占位公告已作为普通消息广播世界频道；真实 /servermsg 待 RCON / 服务端签发接入（无管理员徽章、不置顶）', 'Placeholder announcement broadcast as an ordinary message; real /servermsg awaits RCON / server signing (no admin badge, no pin)') : T('公告已通过 servermsg 发送并广播世界频道', 'Announcement sent via servermsg and broadcast to world chat'));
    }).catch(function () {
      // 公共频道限流/失败：作为普通消息进 outbox 自动重试
      local.pending = true;
      for (var i = 0; i < state.msgs.length; i++) { if (state.msgs[i].id === local.id || state.msgs[i].t === full) state.msgs[i].pending = true; }
      state.outbox.push({ id: local.id, ts: now, n: local.n, t: full, srv: state.server });
      if (state.outbox.length > 10) state.outbox = state.outbox.slice(-10);
      writeJSON('pz_terminal_outbox', state.outbox); saveChatCache(); renderChat(false);
      state.chatFailUntil = Date.now() + 18000;
      toast(T('公共频道繁忙：占位公告已在本机显示并入自动重试队列（真实 /servermsg 仍待接入）', 'Channel busy: placeholder announcement shown locally and queued for automatic retry (real /servermsg still pending)'));
    });
  }
  function callServerMsg(serverId, text) {
    var payload = { command: 'servermsg', op: 'servermsg', server: serverId, serverName: srvName(serverId), text: text, from: myName(), fromEmail: myEmail(), at: new Date().toISOString(), ts: Date.now(), status: 'pending' };
    var bridge = window.PZTerminalBridge || window.PZBridge || null;
    var ctl = window.PZServerControl || null;
    try {
      if (bridge && typeof bridge.servermsg === 'function') { bridge.servermsg(payload); return { ok: true, bridge: 'bridge', placeholder: false }; }
      if (ctl && typeof ctl.requestServerMessage === 'function') { ctl.requestServerMessage(payload); return { ok: true, bridge: 'PZServerControl', placeholder: false }; }
      if (ctl && typeof ctl.requestServerMsg === 'function') { ctl.requestServerMsg(payload); return { ok: true, bridge: 'PZServerControl', placeholder: false }; }
    } catch (e) {}
    try {
      var key = 'pz_server_announce_requests', arr = readJSON(key, []); if (!Array.isArray(arr)) arr = [];
      arr.unshift({ id: 'sm-' + payload.ts, ...payload, via: 'placeholder', note: 'waiting for /servermsg bridge (RCON / PZServerControl)' });
      localStorage.setItem(key, JSON.stringify(arr.slice(0, 50)));
    } catch (e) {}
    return { ok: true, bridge: 'placeholder', placeholder: true };
  }
  function openAnnBox() {
    if (!state.admin) { toast(T('仅频道管理员可发公告', 'Only channel admins can post announcements')); return; }
    if (state.chatChannel !== 'world') setChatChannel('world');
    var box = $('chatAnnBox'); if (!box) return;
    box.hidden = false; renderAnnBtn();
    try { $('annInput').focus(); } catch (e) {}
  }
  function closeAnnBox() { var b = $('chatAnnBox'); if (b) b.hidden = true; var i = $('annInput'); if (i) i.value = ''; }
  function autoGrow(el) { if (!el) return; try { el.style.height = 'auto'; el.style.height = Math.min(110, Math.max(34, el.scrollHeight)) + 'px'; } catch (e) {} }

  /* 语音转文字（Web Speech API） */
  function speechSupported() { return !!(window.SpeechRecognition || window.webkitSpeechRecognition); }
  function setVoiceState(on, text) {
    state.voiceListening = !!on;
    var st = $('voiceState'), btn = $('voiceBtn');
    if (st) { st.classList.toggle('is-on', !!on); var sp = st.querySelector('span'); if (sp && text) sp.textContent = text; }
    if (btn) { btn.classList.toggle('is-on', !!on); btn.setAttribute('aria-pressed', on ? 'true' : 'false'); }
  }
  function stopVoice() {
    try { if (state.voiceRec) state.voiceRec.stop(); } catch (e) {}
    state.voiceRec = null; setVoiceState(false);
  }
  function toggleVoice() {
    if (state.voiceListening) { stopVoice(); return; }
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      var msg = T('当前浏览器不支持语音转文字（请使用电脑版 Chrome / Edge，并在地址栏允许麦克风）；也可以直接打字。', 'Voice-to-text is not supported in this browser (try desktop Chrome / Edge and allow the microphone). You can type instead.');
      setVoiceState(false); toast(msg);
      var st = $('voiceState'); if (st) { st.classList.add('is-on'); var sp = st.querySelector('span'); if (sp) sp.textContent = T('此浏览器不支持语音转文字', 'Voice-to-text unsupported here'); setTimeout(function () { if (!state.voiceListening && st) st.classList.remove('is-on'); }, 3200); }
      return;
    }
    try {
      var rec = new SR(); state.voiceRec = rec;
      rec.lang = isEN() ? 'en-US' : 'zh-CN'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
      rec.onstart = function () { setVoiceState(true, T('正在听…', 'Listening…')); };
      rec.onresult = function (ev) {
        var t = ''; for (var i = ev.resultIndex; i < ev.results.length; i++) t += ev.results[i][0].transcript;
        if (t) { var inp = $('chatInput'); if (inp) { inp.value = (inp.value ? inp.value.replace(/\s+$/, '') + ' ' : '') + t.trim(); autoGrow(inp); inp.focus(); } }
      };
      rec.onerror = function (ev) {
        var err = ev && ev.error || 'error';
        var m = err === 'not-allowed' || err === 'service-not-allowed' ? T('麦克风权限被拒绝：请在浏览器地址栏允许麦克风后再试；也可以直接打字。', 'Microphone permission denied — allow microphone access in the address bar and try again, or just type.')
          : err === 'no-speech' ? T('没有听到说话声，请再试一次。', 'No speech detected — try again.') : T('语音识别暂时不可用，请稍后重试或直接打字。', 'Speech recognition is unavailable — try again later or just type.');
        toast(m); setVoiceState(false);
      };
      rec.onend = function () { if (state.voiceRec === rec) { state.voiceRec = null; setVoiceState(false); } };
      rec.start();
    } catch (e) { setVoiceState(false); toast(T('语音转文字启动失败，请检查浏览器权限或直接打字。', 'Could not start voice-to-text — check browser permissions or just type.')); }
  }

  /* ============================== 朋友圈 ============================== */
  var DEFAULT_POSTS = [
    { id: 'd1', name: 'Knox老陈', time: '2 小时前', text: '开局第五天，找车成功。第一件事不是兜风，是给油箱灌满，再把后备箱塞满罐头。\n#今日战绩', likes: 42, comments: 8 },
    { id: 'd2', name: '河畔钓鱼佬', time: '4 小时前', text: '在 Riverside 河对岸钓到一条 20 斤的鱼，够吃三天。水电停了也不用慌。\n#地图探路', likes: 36, comments: 5 },
    { id: 'd3', name: 'Muldraugh搬砖工', time: '昨天', text: '提醒新人：二楼封窗要留逃生口，别把自己焊死。别问我怎么知道的。\n#新手求助', likes: 51, comments: 12 },
    { id: 'd4', name: '西点亡命徒', time: '昨天', text: '西点的枪店值得去，前提是你能活着把枪带出来。我做到了，队友没做到。\n#今日战绩', likes: 28, comments: 6 },
    { id: 'd5', name: 'rosewood消防员', time: '2 天前', text: '消防局开局，一根撬棍能打三只。注意声音，别把整条街的邻居都叫来。', likes: 33, comments: 3 },
    { id: 'd6', name: '模组收集癖', time: '3 天前', text: 'Brita\'s + 二手车 + 拖车，体验起飞。联机记得服务器也装同样的模组！\n#联机', likes: 19, comments: 2 },
    { id: 'd7', name: '一个人的第七天', time: '3 天前', text: '第 7 天了，水电都停了。发电机和木桶雨存水，才算真正开始。', likes: 24, comments: 4 }
  ];
  function cloneDefaults() { return DEFAULT_POSTS.map(function (p) { return Object.assign({}, p, { mine: false, media: [] }); }); }
  function normalizeMoments(raw) {
    if (!Array.isArray(raw)) return cloneDefaults();
    var out = [];
    raw.forEach(function (p, i) {
      if (!p || typeof p !== 'object') return;
      var text = typeof p.text === 'string' ? p.text.slice(0, 500) : '';
      var media = Array.isArray(p.media) ? p.media.filter(function (m) { return m && m.id && (m.kind === 'image' || m.kind === 'video'); }).map(function (m) { return { id: m.id, kind: m.kind, type: m.type || '', name: m.name || '', size: Number(m.size) || 0, dataUrl: m.dataUrl || '' }; }) : [];
      if (!text.trim() && !media.length) return;
      out.push({ id: String(p.id || ('p' + i)), name: String(p.name || '玩家').slice(0, 40), time: String(p.time || '刚刚').slice(0, 30), text: text, likes: Math.max(0, Number(p.likes) || 0), comments: Math.max(0, Number(p.comments) || 0), mine: false, media: media });
    });
    return out;
  }
  function loadMoments() {
    state.momentsLoaded = true;
    var raw = readJSON('pz_posts', null);
    state.posts = normalizeMoments(raw);
    state.liked = readJSON('pz_liked', {}) || {};
    state.comments = readJSON('pz_comments_v1', {}) || {};
    state.favorites = readJSON('pz_feed_favorites_v1', {}) || {};
    state.walletOverride = null;
    renderMoments();
  }
  function savePosts() { return writeJSON('pz_posts', state.posts.slice(0, 60)); }
  function saveLiked() { var o = {}; Object.keys(state.liked).forEach(function (k) { if (state.liked[k]) o[k] = true; }); return writeJSON('pz_liked', o); }
  function saveComments() { return writeJSON('pz_comments_v1', state.comments); }
  function saveFavorites() { var o = {}; Object.keys(state.favorites).forEach(function (k) { if (state.favorites[k]) o[k] = true; }); return writeJSON('pz_feed_favorites_v1', o); }
  function authorEmail(name) {
    var target = String(name || '').trim().toLowerCase(); if (!target) return '';
    var users = readJSON('pz_users', {}) || {};
    for (var e in users) { if (!Object.prototype.hasOwnProperty.call(users, e)) continue; var u = users[e]; if (u && String(u.gameName || '').trim().toLowerCase() === target) return String(e).toLowerCase(); }
    var map = readJSON('pz_game_names', {}) || {};
    for (var k in map) { if (!Object.prototype.hasOwnProperty.call(map, k)) continue; if (String(map[k] || '').trim().toLowerCase() === target) { if (users[String(k).toLowerCase()]) return String(k).toLowerCase(); } }
    return '';
  }
  function isMine(p) { var me = myName(); return !!(p && me && p.name === me); }
  function tipsFor(postId) {
    var list = [];
    try {
      if (window.PZShop && typeof PZShop.tips === 'function') { var r = PZShop.tips({ postId: postId }); if (Array.isArray(r)) list = r; }
    } catch (e) {}
    if (!list.length) { var all = readJSON('pz_tips', []); if (Array.isArray(all)) list = all.filter(function (t) { return t && t.postId === postId; }); }
    return list;
  }
  function tipSum(postId) {
    var list = tipsFor(postId), sum = 0;
    for (var i = 0; i < list.length; i++) { var t = list[i]; if (t && (!t.server || t.server === state.server)) sum += Number(t.amount) || 0; }
    return sum;
  }
  function commentsOf(id) { return Array.isArray(state.comments[id]) ? state.comments[id] : []; }
  function mediaHtml(p) {
    var media = p.media || []; if (!media.length) return '';
    var cls = media.length === 1 ? 'mom-media--1' : media.length === 2 ? 'mom-media--2' : media.length === 3 ? 'mom-media--3' : media.length === 4 ? 'mom-media--4' : 'mom-media--many';
    return '<div class="mom-media ' + cls + '">' + media.map(function (m) {
      var attrs = ' data-media-id="' + esc(m.id) + '" data-media-kind="' + esc(m.kind) + '"';
      if (m.kind === 'video') return '<video controls playsinline preload="metadata" aria-label="' + T('动态视频', 'Post video') + '"' + (m.dataUrl ? ' src="' + esc(m.dataUrl) + '"' : '') + attrs + '></video>';
      return '<img alt="' + T('动态图片', 'Post image') + '" loading="lazy"' + (m.dataUrl ? ' src="' + esc(m.dataUrl) + '"' : '') + attrs + '>';
    }).join('') + '</div>';
  }
  function hydrateMedia() {
    var list = $('momList'); if (!list) return;
    list.querySelectorAll('[data-media-id]').forEach(function (el) {
      if (el.getAttribute('data-hydrated') === '1') return;
      el.setAttribute('data-hydrated', '1');
      var id = el.getAttribute('data-media-id');
      loadMediaUrl({ id: id }).then(function (url) {
        if (url) { el.src = url; }
        else if (el.tagName === 'IMG') { var ph = document.createElement('div'); ph.className = 'mom-media-ph'; ph.textContent = T('图片暂不可用（本机媒体缺失）', 'Image unavailable (media missing locally)'); el.replaceWith(ph); }
      });
    });
  }
  function momentsEmpty() {
    var t = $('momEmpty'), tt = $('momEmptyTitle'), tx = $('momEmptyText'), list = $('momList'); if (!t) return;
    var show = state.momVisible === 0;
    t.hidden = !show; if (list) list.hidden = show;
    if (show) {
      if (state.mFilter === 'mine') { tt.textContent = T('你还没有发布动态', 'You have not posted yet'); tx.textContent = T('在上面写点什么，或添加图片 / 视频，发布你的第一条朋友圈。', 'Write something above, or add photos/video, to publish your first post.'); }
      else if (state.mFilter === 'fav') { tt.textContent = T('还没有收藏', 'No saved posts yet'); tx.textContent = T('在动态下方点「收藏」，就能在这里快速找到。', 'Tap “Save” under a post to keep it here.'); }
      else { tt.textContent = T('朋友圈还是空的', 'No moments yet'); tx.textContent = T('来发布第一条动态吧。', 'Be the first to post.'); }
    }
  }
  function renderMoments() {
    var list = $('momList'); if (!list) return;
    document.querySelectorAll('.mom-filter').forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-mom-filter') === state.mFilter); });
    var all = state.posts || [];
    var filtered = all.filter(function (p) {
      if (state.mFilter === 'mine') return isMine(p);
      if (state.mFilter === 'fav') return !!state.favorites[p.id];
      return true;
    });
    state.momVisible = filtered.length;
    if (!filtered.length) { list.innerHTML = ''; momentsEmpty(); return; }
    momentsEmpty();
    list.innerHTML = filtered.map(function (p) {
      var mine = isMine(p), liked = !!state.liked[p.id], faved = !!state.favorites[p.id];
      var cs = commentsOf(p.id), totalComments = (Number(p.comments) || 0) + cs.length;
      var tsum = tipSum(p.id), tipsCount = tipsFor(p.id).filter(function (t) { return (!t.server || t.server === state.server); }).length;
      var open = !!state.commentOpen[p.id];
      var showTip = state.tipPost === p.id;
      var toEmail = authorEmail(p.name);
      var tipTitle = mine ? T('不能打赏自己', 'You cannot tip yourself') : (!toEmail ? T('作者未绑定账号，暂不可打赏', 'Author has no bound account — tipping unavailable') : T('用鼠币打赏作者', 'Tip the author in 鼠币'));
      var html = '<article class="mom-card' + (mine ? ' is-mine' : '') + '" data-post-id="' + esc(p.id) + '">' +
        '<div class="mom-head"><span class="term-avatar">' + esc(String(p.name || '?').trim().charAt(0).toUpperCase()) + '</span><div><div class="mom-name">' + esc(p.name) + (mine ? '<span class="mom-mine-tag">' + T('我的动态', 'MINE') + '</span>' : '') + '</div><small>' + esc(localizeMomTime(p.time)) + '</small></div></div>' +
        '<p class="mom-text">' + esc(p.text || '') + '</p>' + mediaHtml(p) +
        '<div class="mom-actions">' +
          '<button type="button" class="mom-act' + (liked ? ' is-on' : '') + '" data-mom-like="' + esc(p.id) + '" aria-pressed="' + (liked ? 'true' : 'false') + '">' + IC.heart + '<span>' + T('点赞', 'Like') + ' ' + ((Number(p.likes) || 0) + (liked ? 1 : 0)) + '</span></button>' +
          '<button type="button" class="mom-act' + (open ? ' is-on' : '') + '" data-mom-comment="' + esc(p.id) + '">' + IC.comment + '<span>' + T('评论', 'Comment') + ' ' + totalComments + '</span></button>' +
          '<button type="button" class="mom-act' + (faved ? ' is-on' : '') + '" data-mom-fav="' + esc(p.id) + '" aria-pressed="' + (faved ? 'true' : 'false') + '">' + IC.star + '<span>' + (faved ? T('已收藏', 'Saved') : T('收藏', 'Save')) + '</span></button>' +
          '<button type="button" class="mom-act mom-act--tip" data-mom-tip="' + esc(p.id) + '" title="' + esc(tipTitle) + '"' + ((mine || !toEmail) ? ' data-disabled="1"' : '') + '>' + IC.gift + '<span>' + T('打赏', 'Tip') + '</span></button>' +
          (tsum > 0 ? '<span class="mom-tips">' + IC.gift + T('已打赏 ', 'Tipped ') + esc(coinText(tsum)) + T(' 鼠币', ' coins') + ' · ' + tipsCount + T(' 笔', ' tips') + '</span>' : '') +
        '</div>' +
        (showTip ? '<div class="mom-tipbar" data-tipbar="' + esc(p.id) + '"><span>' + T('选择打赏金额：', 'Tip amount:') + '</span>' + [5, 10, 20, 50].map(function (a) { return '<button type="button" class="mom-tipamt" data-tip-amount="' + a + '">' + a + ' ' + T('鼠币', 'coins') + '</button>'; }).join('') + '<button type="button" class="term-linkbtn" data-tip-cancel="1">' + T('取消', 'Cancel') + '</button><small>' + (toEmail ? T('从当前区服钱包转给作者（已绑定账号）；单笔 ≤500，日累计 ≤2000。', 'Transfers from your current server wallet to the author (bound account). Max 500 per tip, 2000 per day.') : T('作者尚未绑定账号，暂不能打赏；请作者绑定角色后再试。', 'The author has no bound account yet, so tipping is unavailable.')) + '</small></div>' : '') +
        (open ? '<div class="mom-comments">' + (cs.length ? cs.map(function (c) { return '<div class="mom-comment"><b>' + esc(c.name || T('玩家', 'Player')) + '</b><span>' + esc(c.text) + '</span><small>' + esc(localizeMomTime(c.time || '')) + '</small></div>'; }).join('') : '<div class="mom-comment" style="opacity:.6"><span>' + T('还没有评论，来说两句。', 'No comments yet — be the first.') + '</span></div>') + '<form class="mom-cform" data-comment-form="' + esc(p.id) + '"><input type="text" maxlength="160" placeholder="' + T('写评论…（最多 160 字）', 'Write a comment… (max 160)') + '" aria-label="' + T('评论内容', 'Comment') + '"><button type="submit">' + T('发送', 'Send') + '</button></form></div>' : '') +
        '</article>';
      return html;
    }).join('');
    hydrateMedia();
    var openId = Object.keys(state.commentOpen).filter(function (k) { return state.commentOpen[k]; })[0];
    if (openId) { try { var f = list.querySelector('[data-comment-form="' + openId + '"] input'); if (f && state.focusComment) { f.focus(); state.focusComment = false; } } catch (e) {} }
  }
  function toggleLike(id) { if (state.liked[id]) delete state.liked[id]; else state.liked[id] = true; saveLiked(); renderMoments(); }
  function toggleFav(id) { if (state.favorites[id]) delete state.favorites[id]; else state.favorites[id] = true; saveFavorites(); renderMoments(); }
  function toggleComments(id) { state.commentOpen[id] = !state.commentOpen[id]; state.focusComment = !!state.commentOpen[id]; renderMoments(); }
  function addComment(id, text) {
    var t = String(text || '').trim(); if (!t) return; if (t.length > 160) t = t.slice(0, 160);
    if (!Array.isArray(state.comments[id])) state.comments[id] = [];
    state.comments[id].push({ name: myName(), text: t, time: T('刚刚', 'Just now'), mine: false });
    if (state.comments[id].length > 100) state.comments[id] = state.comments[id].slice(-100);
    saveComments(); renderMoments();
  }
  function doTip(post, amount) {
    if (!window.PZShop || typeof PZShop.tip !== 'function') { toast(T('打赏通道加载中，请稍后再试', 'Tip channel is still loading — try again in a moment')); return; }
    if (!currentUser()) { toast(T('请先登录后再打赏', 'Sign in to tip')); return; }
    if (isMine(post)) { toast(T('不能打赏自己的动态', 'You cannot tip your own post')); return; }
    var toEmail = authorEmail(post.name);
    if (!toEmail) { toast(T('作者尚未绑定账号，暂不能打赏；可请作者绑定角色后再试', 'The author has no bound account yet — tipping is unavailable for now')); return; }
    if (toEmail === myEmail().toLowerCase()) { toast(T('不能打赏自己', 'You cannot tip yourself')); return; }
    var tipId = 'tip-' + post.id + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
    var r;
    try { r = PZShop.tip(null, toEmail, amount, T('打赏动态：', 'Tip for post: ') + post.id, { server: state.server, tipId: tipId, postId: post.id }); }
    catch (e) { toast(T('打赏失败，请稍后重试', 'Tip failed — please try again')); return; }
    if (r && typeof r.then === 'function') { r.then(handleTipResult).catch(function () { toast(T('打赏失败，请稍后重试', 'Tip failed — please try again')); }); }
    else handleTipResult(r);
  }
  function handleTipResult(r) {
    if (!r || !r.ok) {
      var msg = r && r.message ? r.message : T('打赏失败，请稍后重试', 'Tip failed — please try again');
      if (r && r.code === 'SELF_TIP') msg = T('不能打赏自己', 'You cannot tip yourself');
      if (r && r.code === 'INSUFFICIENT_COINS') msg = T('鼠币余额不足', 'Not enough 鼠币') + (r.shortfall ? T('（还差 ', ' (short by ') + fmtCoins(r.shortfall) + T(' 鼠币）', ' coins)') : '');
      toast(msg); return;
    }
    if (typeof r.balance === 'number') state.walletOverride = r.balance;
    state.tipPost = ''; renderWallet(); renderMoments();
    toast(T('已打赏 ', 'Tipped ') + fmtCoins(r.amount) + T(' 鼠币 · 余额 ', ' coins · balance ') + coinText(r.balance));
  }
  function mediaKind(file) { return file && /^video\//.test(file.type || '') ? 'video' : 'image'; }
  function stageFiles(files, kind) {
    var arr = Array.prototype.slice.call(files || []); if (!arr.length) return;
    var images = state.staged.filter(function (s) { return s.kind === 'image'; }).length;
    var videos = state.staged.filter(function (s) { return s.kind === 'video'; }).length;
    arr.forEach(function (file) {
      var k = kind || mediaKind(file);
      if (k === 'image') { if (file.size > 3 * 1024 * 1024) { toast(T('图片最大 3MB：', 'Image too large (max 3MB): ') + file.name); return; } if (images >= 9) { toast(T('最多 9 张图片', 'Up to 9 photos')); return; } images++; }
      else { if (file.size > 30 * 1024 * 1024) { toast(T('视频最大 30MB：', 'Video too large (max 30MB): ') + file.name); return; } if (videos >= 1) { toast(T('最多 1 个视频', 'Up to 1 video')); return; } videos++; }
      state.staged.push({ file: file, kind: k, name: file.name || (k === 'image' ? 'image.jpg' : 'video.mp4'), size: file.size, type: file.type || (k === 'video' ? 'video/mp4' : 'image/jpeg'), url: '' });
    });
    renderStaged();
  }
  function renderStaged() {
    var box = $('momStaged'); if (!box) return;
    box.innerHTML = state.staged.map(function (s, i) {
      return '<span class="mom-chip">' + (s.kind === 'video' ? IC.video : IC.image) + '<span>' + esc(s.name) + '</span><button type="button" data-unstage="' + i + '" aria-label="' + T('移除', 'Remove') + '">×</button></span>';
    }).join('');
  }
  function publishMoment() {
    if (state.momBusy) return;
    var ta = $('momText'); var text = ta ? ta.value.trim() : '';
    if (!text && !state.staged.length) { toast(T('先写点什么，或添加图片 / 视频再发布～', 'Write something, or add a photo / video first.')); if (ta) ta.focus(); return; }
    if (text.length > 300) text = text.slice(0, 300);
    state.momBusy = true; var btn = $('momPublish'); if (btn) { btn.disabled = true; btn.textContent = T('保存中…', 'Saving…'); }
    var metas = [], failures = [];
    var chain = Promise.resolve();
    state.staged.forEach(function (s, idx) {
      chain = chain.then(function () {
        var id = 'mm' + Date.now().toString(36) + idx + Math.random().toString(36).slice(2, 6);
        var meta = { id: id, kind: s.kind, type: s.type, name: s.name, size: s.size, width: 0, height: 0 };
        return idbPut({ id: id, blob: s.file, kind: s.kind, type: s.type, name: s.name, size: s.size, createdAt: Date.now() }).then(function (stored) {
          if (stored) { metas.push(meta); return; }
          if (s.kind === 'image') {
            return blobToDataURL(s.file).then(function (dataUrl) {
              if (dataUrl && dataUrl.length <= 600000) { meta.dataUrl = dataUrl; metas.push(meta); }
              else failures.push(s.name);
            });
          }
          failures.push(s.name);
        });
      });
    });
    chain.then(function () {
      if (failures.length) { throw new Error(T('媒体保存失败（本机 IndexedDB 不可用或文件过大）：', 'Could not save media (IndexedDB unavailable or file too large): ') + failures.join('、')); }
      var p = { id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: myName(), time: T('刚刚', 'Just now'), text: text, likes: 0, comments: 0, mine: false, media: metas };
      state.posts.unshift(p);
      if (!savePosts()) { state.posts.shift(); throw new Error(T('本机存储不可用，发布失败', 'Local storage unavailable — could not publish')); }
      state.staged.forEach(function (s) { if (s.url) { try { URL.revokeObjectURL(s.url); } catch (e) {} } });
      state.staged = []; renderStaged(); if (ta) ta.value = ''; updateMomCount();
      state.mFilter = 'all'; state.momBusy = false; if (btn) { btn.disabled = false; btn.textContent = T('发布动态', 'Post'); }
      renderMoments(); toast(T('发布成功 · 已保存到本机朋友圈', 'Posted — saved to local Moments'));
    }).catch(function (err) {
      state.momBusy = false; if (btn) { btn.disabled = false; btn.textContent = T('发布动态', 'Post'); }
      toast((err && err.message) || T('发布失败，请稍后重试', 'Could not publish — try again'));
    });
  }
  function updateMomCount() { var ta = $('momText'), c = $('momCount'); if (ta && c) c.textContent = (ta.value || '').length + ' / 300'; }

  /* ============================== 语音房间占位 ============================== */
  function selectVoiceRoom(id) {
    state.voiceRoom = id || 'lobby';
    document.querySelectorAll('[data-voice-room]').forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-voice-room') === state.voiceRoom); });
    var names = { lobby: T('一服 · 大厅', 'Bao 1 · Lobby'), ace: T('二服 · 大厅', 'Ace 2 · Lobby'), chat: T('摸鱼闲聊', 'Off-duty Lounge') };
    var title = $('voiceTitle'); if (title) title.textContent = names[state.voiceRoom] || names.lobby;
  }

  /* ============================== 服务器组件挂载 ============================== */
  function ensureServerMount() {
    var host = $('pz-term-servers'); if (!host) return;
    if (window.PZTerminalServers && typeof PZTerminalServers.mount === 'function') { try { PZTerminalServers.mount(host); } catch (e) {} }
  }

  /* ============================== 登录门 / 应用切换 ============================== */
  var pageBuilt = false;
  function buildAll() {
    if (pageBuilt) return; pageBuilt = true;
    var root = $('termRoot'); if (!root) return;
    root.innerHTML = buildGate() + buildApp();
    // 初始化选服按钮
    try { state.server = localStorage.getItem('pz_terminal_server') === 'ace' ? 'ace' : 'bao'; } catch (e) { state.server = 'bao'; }
    renderServersActive();
    bindStatic();
    state.built = true;
  }
  function refreshGateOwner() {
    var owner = ''; try { owner = localStorage.getItem('pz_device_owner') || ''; } catch (e) {}
    var el = $('termGateOwner'), sw = $('termGateSwitch');
    if (el) { el.hidden = !owner; el.textContent = owner ? T('当前设备上次登录：', 'Last account on this device: ') + owner + T('。直接输入其他 QQ 邮箱登录/注册会自动改绑；也可点「换账号 / 解除本机绑定」。', '. Enter another QQ email to sign in/register and this device will switch automatically — or use “Switch account / clear device”.') : ''; }
    if (sw) sw.style.display = owner ? '' : 'none';
  }
  function showGate(notice) {
    var gate = $('termGate'), app = $('termApp'); if (!gate) return;
    if (app) app.hidden = true;
    gate.hidden = false;
    refreshGateOwner();
    renderServersActive();
    var n = $('termGateNotice'); if (n) { n.hidden = !notice; n.textContent = notice || ''; }
    var err = $('termLoginErr'); if (err) { err.hidden = true; err.textContent = ''; }
    try { document.body.classList.remove('term-authed'); } catch (e) {}
  }
  function enterApp(user, fresh) {
    if (!user) { showGate(); return; }
    if (!user.gameName) {
      showGate(T('当前登录账号还没有绑定游戏角色。请先到官网「我的 → 游戏角色」绑定，或换用其他账号登录。', 'This account has no game character yet. Bind one on the main site (“My → Game character”), or sign in with another account.'));
      return;
    }
    state.user = user; state.admin = !!(window.PZ_AUTH && PZ_AUTH.isAdmin && PZ_AUTH.isAdmin());
    try { var sv = localStorage.getItem('pz_terminal_server') || localStorage.getItem('pz_chat_server'); if (sv === 'bao' || sv === 'ace') state.server = sv; } catch (e) {}
    var gate = $('termGate'), app = $('termApp'); if (gate) gate.hidden = true; if (app) app.hidden = false;
    try { document.body.classList.add('term-authed'); } catch (e) {}
    state.walletOverride = null;
    renderUser(); renderServersActive(); renderWallet(); renderAnnBtn();
    loadMoments();
    ensureServerMount();
    var savedTab = 'chat'; try { var st = sessionStorage.getItem('pz_terminal_tab'); if (st && ['chat', 'moments', 'server', 'voice'].indexOf(st) >= 0) savedTab = st; } catch (e) {}
    setTab(savedTab);
    if (!state.chatTimer) { state.chatTimer = setInterval(function () { if (currentUser() && Date.now() > (state.chatFailUntil || 0)) { loadChat(false); flushOutbox(); } }, 12000); }
    if (!state.chatLoaded) { state.chatLoaded = true; loadChatCache(); renderChat(true); loadChat(false); }
    else renderChat(true);
    if (fresh) { try { $('chatInput') && $('chatInput').focus({ preventScroll: true }); } catch (e) {} }
  }
  function terminalLogout() {
    stopVoice();
    try { if (window.PZ_AUTH && PZ_AUTH.logout) PZ_AUTH.logout(); } catch (e) {}
    state.user = null; state.admin = false; state.walletOverride = null; state.tipPost = ''; state.annDismissed = '';
    state.commentOpen = {}; state.staged = []; renderStaged?.();
    try { if (state.chatTimer) { clearInterval(state.chatTimer); state.chatTimer = null; } } catch (e) {}
    state.chatLoaded = false; state.msgs = []; state.anns = []; state.seen = {};
    showGate(); refreshGateOwner();
    var f = $('termLoginPw'); if (f) f.value = '';
  }
  function gateLogin(e) {
    if (e) e.preventDefault();
    var idEl = $('termLoginId'), pwEl = $('termLoginPw'), errEl = $('termLoginErr'), btn = $('termLoginBtn');
    var id = idEl ? idEl.value.trim() : '', pw = pwEl ? pwEl.value : '';
    function err(msg) { if (errEl) { errEl.hidden = false; errEl.textContent = msg; } toast(msg); }
    if (!id) { err(T('请输入游戏角色名或 QQ 邮箱。', 'Enter your character name or QQ email.')); if (idEl) idEl.focus(); return; }
    if (!pw) { err(T('请输入密码。', 'Enter your password.')); if (pwEl) pwEl.focus(); return; }
    if (!window.PZ_AUTH || typeof PZ_AUTH.loginAccount !== 'function') { err(T('登录服务尚未就绪，请刷新页面后重试。', 'Sign-in is not ready yet — refresh and try again.')); return; }
    if (errEl) errEl.hidden = true;
    if (btn) { btn.disabled = true; btn.textContent = T('登录中…', 'Signing in…'); }
    Promise.resolve().then(function () { return PZ_AUTH.loginAccount(id, pw); }).then(function (r) {
      if (btn) { btn.disabled = false; btn.innerHTML = T('进入鼠服终端', 'Enter the Terminal') + ' ' + IC.arrow; }
      if (!r || !r.ok || !r.user) { err((r && r.message) || T('登录失败，请检查角色名 / QQ 邮箱与密码。', 'Sign-in failed — check your name/email and password.')); return; }
      try { localStorage.setItem('pz_terminal_last_id', id); } catch (e) {}
      if (pwEl) pwEl.value = '';
      enterApp(r.user, true);
      toast(T('欢迎回来，', 'Welcome back, ') + (r.user.gameName || r.user.nickname || '') + ' 👋');
    }).catch(function () { if (btn) { btn.disabled = false; btn.innerHTML = T('进入鼠服终端', 'Enter the Terminal') + ' ' + IC.arrow; } err(T('登录失败，请稍后重试。', 'Sign-in failed — please try again.')); });
  }
  function switchLang() {
    try { var next = isEN() ? 'zh' : 'en'; localStorage.setItem('pz_lang', next); } catch (e) {}
    try { sessionStorage.setItem('pz_terminal_tab', state.tab); } catch (e) {}
    location.reload();
  }

  /* ============================== 事件绑定 ============================== */
  function bindStatic() {
    var root = $('termRoot');
    root.addEventListener('click', function (ev) {
      var t = ev.target;
      function up(sel) { return t && t.closest ? t.closest(sel) : null; }
      var srv = up('.term-srv-btn,.term-side-srv,[data-chat-srv]');
      if (srv) { var id = srv.getAttribute('data-srv') || srv.getAttribute('data-chat-srv'); if (id) setServer(id); return; }
      var tabBtn = up('.term-navbtn,.term-tabbtn');
      if (tabBtn) { setTab(tabBtn.getAttribute('data-tab')); return; }
      var ch = up('[data-chat-ch]');
      if (ch) { setChatChannel(ch.getAttribute('data-chat-ch')); return; }
      if (up('#sideAnnBtn')) { setTab('chat'); setChatChannel('world'); if (state.admin) { openAnnBox(); if ($('chatScroll')) { var sc = $('chatScroll'); sc.scrollTop = 0; } } else { renderChat(true); scrollChatToBottom(); toast(T('公告为占位消息：仅频道管理员可发布，且公共频道公告未经服务端验证（无管理员徽章、不置顶）。', 'Announcements are placeholders: only channel admins can post, and public announcements are not server-verified (no admin badge, no pin).')); } return; }
      if (up('#backWorldBtn')) { setChatChannel('world'); return; }
      if (up('#annBtn')) { var b = $('chatAnnBox'); if (b && !b.hidden) closeAnnBox(); else openAnnBox(); return; }
      if (up('#annCancel')) { closeAnnBox(); return; }
      if (up('#annSend')) { var a = $('annInput'); sendAnnouncement(a ? a.value : ''); return; }
      if (up('#chatSend')) { sendChat(); return; }
      if (up('#chatRefreshBtn')) { loadChat(true); return; }
      if (up('#voiceBtn')) { toggleVoice(); return; }
      if (up('#termLang')) { switchLang(); return; }
      if (up('#termRefresh')) { refreshCurrent(ev); return; }
      if (up('#termLogout')) { terminalLogout(); return; }
      if (up('[data-ann-dismiss]')) { state.annDismissed = up('[data-ann-dismiss]').getAttribute('data-ann-dismiss'); renderAnnPin(); return; }
      if (up('[data-mom-filter]')) { state.mFilter = up('[data-mom-filter]').getAttribute('data-mom-filter'); renderMoments(); return; }
      var u = up('[data-unstage]'); if (u) { var idx = parseInt(u.getAttribute('data-unstage'), 10); if (idx >= 0 && state.staged[idx]) { state.staged.splice(idx, 1); renderStaged(); } return; }
      if (up('#momPublish')) { publishMoment(); return; }
      if (up('#momEmpty')) { /* noop */ }
      var like = up('[data-mom-like]'); if (like) { toggleLike(like.getAttribute('data-mom-like')); return; }
      var cmt = up('[data-mom-comment]'); if (cmt) { toggleComments(cmt.getAttribute('data-mom-comment')); return; }
      var fav = up('[data-mom-fav]'); if (fav) { toggleFav(fav.getAttribute('data-mom-fav')); return; }
      var tipBtn = up('[data-mom-tip]'); if (tipBtn) {
        var pid = tipBtn.getAttribute('data-mom-tip'), post = state.posts.filter(function (p) { return p.id === pid; })[0];
        if (!post) return;
        if (post && isMine(post)) { toast(T('不能打赏自己的动态', 'You cannot tip your own post')); return; }
        if (!authorEmail(post.name)) { toast(T('作者尚未绑定账号，暂不能打赏；可请作者绑定角色后再试', 'The author has no bound account yet — tipping is unavailable for now')); return; }
        state.tipPost = state.tipPost === pid ? '' : pid; renderMoments(); return;
      }
      if (up('[data-tip-cancel]')) { state.tipPost = ''; renderMoments(); return; }
      var amt = up('[data-tip-amount]'); if (amt) { var bar = up('.mom-tipbar'); var pp = bar ? state.posts.filter(function (p) { return p.id === bar.getAttribute('data-tipbar'); })[0] : null; if (pp) doTip(pp, Number(amt.getAttribute('data-tip-amount')) || 0); return; }
      var vr = up('[data-voice-room]'); if (vr) { selectVoiceRoom(vr.getAttribute('data-voice-room')); return; }
      if (up('#voiceJoin')) { toast(T('语音房间接入中，暂不可加入；世界聊天已可用。', 'Voice rooms are still being connected — use World Chat for now.')); return; }
      if (up('#termSrvRefresh')) { if (window.PZTerminalServers && PZTerminalServers.refresh) { try { PZTerminalServers.refresh(); } catch (e) {} } toast(T('已请求刷新服务器数据', 'Server data refresh requested')); return; }
      if (up('#termGateLang')) { switchLang(); return; }
      if (up('#termGateSwitch')) {
        try { localStorage.removeItem('pz_device_owner'); localStorage.removeItem('pz_device_bound_at'); localStorage.removeItem('pz_session'); sessionStorage.removeItem('pz_session'); } catch (e) {}
        refreshGateOwner();
        var n = $('termGateNotice'); if (n) { n.hidden = false; n.textContent = T('已解除本机绑定；现在可以输入其他 QQ 邮箱或角色名登录，也可以去官网注册新账号。', 'Device binding cleared — enter another QQ email or character name to sign in, or register on the main site.'); }
        toast(T('已解除本机绑定', 'Device binding cleared')); return;
      }
    });
    // 登录表单
    var form = $('termLoginForm'); if (form) form.addEventListener('submit', gateLogin);
    // 聊天输入
    var inp = $('chatInput');
    if (inp) {
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(); } });
      inp.addEventListener('input', function () { autoGrow(inp); });
    }
    var annInp = $('annInput'); if (annInp) annInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); sendAnnouncement(annInp.value); } });
    // 朋友圈 composer
    var mt = $('momText'); if (mt) mt.addEventListener('input', updateMomCount);
    var mi = $('momImageInput'); if (mi) mi.addEventListener('change', function () { stageFiles(mi.files, 'image'); mi.value = ''; });
    var mv = $('momVideoInput'); if (mv) mv.addEventListener('change', function () { stageFiles(mv.files, 'video'); mv.value = ''; });
    var ml = $('momList');
    if (ml) {
      ml.addEventListener('submit', function (ev) {
        var f = ev.target && ev.target.closest ? ev.target.closest('[data-comment-form]') : null; if (!f) return;
        ev.preventDefault(); var i = f.querySelector('input'); if (i) { addComment(f.getAttribute('data-comment-form'), i.value); }
      });
      ml.addEventListener('click', function (ev) {
        var img = ev.target && ev.target.closest ? ev.target.closest('img[data-media-id]') : null;
        if (img && img.src) { openLightbox(img.src); }
      });
    }
    var lb = $('termLightbox'), lbc = $('termLightboxClose');
    if (lbc) lbc.addEventListener('click', closeLightbox);
    if (lb) lb.addEventListener('click', function (e) { if (e.target === lb) closeLightbox(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && lb && !lb.hidden) closeLightbox(); });
    document.addEventListener('pz-tip-change', function () { if (state.tab === 'moments') { state.walletOverride = null; renderWallet(); renderMoments(); } });
  }
  function refreshCurrent(ev) {
    var btn = $('termRefresh'); if (btn) { btn.classList.add('is-spinning'); setTimeout(function () { btn.classList.remove('is-spinning'); }, 700); }
    if (state.tab === 'chat') { loadChat(true); }
    else if (state.tab === 'moments') { loadMoments(); toast(T('已刷新朋友圈', 'Moments refreshed')); }
    else if (state.tab === 'server') { if (window.PZTerminalServers && PZTerminalServers.refresh) { try { PZTerminalServers.refresh(); } catch (e) {} } toast(T('已刷新服务器数据', 'Server data refreshed')); }
    else { toast(T('语音房间接入中 · 暂无数据可刷新', 'Voice rooms are pending — nothing to refresh yet')); }
  }
  function openLightbox(src) { var lb = $('termLightbox'), im = $('termLightboxImg'); if (!lb || !im) return; im.src = src; lb.hidden = false; }
  function closeLightbox() { var lb = $('termLightbox'), im = $('termLightboxImg'); if (lb) lb.hidden = true; if (im) im.removeAttribute('src'); }

  /* ============================== 圣诞装饰 + 飘落雪花（terminal 独立页） ============================== */
  var TERM_XHAT = '<svg viewBox="0 0 104 80" aria-hidden="true" focusable="false"><path d="M19 58C22 39 35 22 60 10c10-5 24-6 33 1 6 6 5 14-2 21-12 12-15 23-17 38z" fill="#b3261e"/><path d="M57 22c11-12 26-16 37-11 3 1 3 4 1 7-11-2-24 0-39 5z" fill="#d74336" opacity=".85"/><path d="M60 11c9-6 19-8 27-4" fill="none" stroke="#8f1b15" stroke-width="2" stroke-linecap="round" opacity=".6"/><path d="M12 56c8-9 22-12 36-8 20 5 40 6 56 0 4-1 7 2 7 6 0 9-11 16-28 16H29c-13 0-22-6-17-14z" fill="#fbfdff" stroke="#d7e2ea" stroke-width="1.4"/><g fill="#e7eef3"><circle cx="33" cy="61" r="3"/><circle cx="48" cy="65" r="2.6"/><circle cx="67" cy="65" r="2.6"/><circle cx="83" cy="61" r="3"/></g><circle cx="96" cy="47" r="10" fill="#fbfdff" stroke="#d7e2ea" stroke-width="1.4"/><path d="M24 50c10-10 24-12 37-8" fill="none" stroke="#d4a537" stroke-width="2" stroke-dasharray="1 4" stroke-linecap="round" opacity=".7"/></svg>';
  var TERM_XMINI = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2l6 8h-3l4 6h-4l3 5H6l3-5H5l4-6H6z" fill="#1f5a3a"/><path d="M12 2l2.7 3.6H9.3z" fill="#f7fbff"/><rect x="10.6" y="21" width="2.8" height="2" rx=".6" fill="#7b4b2b"/><circle cx="12" cy="12" r="1.3" fill="#d4a537"/><circle cx="10.5" cy="15" r="1.1" fill="#b3261e"/></svg>';
  function initTermXmas(){
    try{
      var root = document.documentElement;
      function on(){ try{ var v = localStorage.getItem('pz_christmas'); return !(v === '0' || v === 'false' || v === 'off'); }catch(e){ return true; } }
      function addHat(sel, cls){ var el = document.querySelector(sel); if(el && !el.querySelector('.' + cls)){ var s = document.createElement('span'); s.className = 'xmas-santa ' + cls; s.setAttribute('aria-hidden','true'); s.innerHTML = TERM_XHAT; el.appendChild(s); } }
      addHat('.term-gate-brand','xmas-santa--term'); addHat('.term-brand','xmas-santa--term-side');
      var btn = document.createElement('button'); btn.type = 'button'; btn.id = 'hwToggle'; btn.className = 'xmas-toggle term-xmas-toggle'; btn.innerHTML = TERM_XMINI + '<span class="hw-toggle-label"></span>'; document.body.appendChild(btn);
      var raf = 0, canvas = null, flakes = [], W = 0, H = 0, last = 0;
      function reduced(){ try{ return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }catch(e){ return false; } }
      function stop(){ if(raf){ try{ cancelAnimationFrame(raf); }catch(e){} } raf = 0; if(canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas); canvas = null; flakes = []; }
      function start(){
        if(!on() || reduced()){ stop(); return; }
        if(raf || canvas) return;
        canvas = document.createElement('canvas'); canvas.id = 'xmasSnow'; canvas.className = 'xmas-snow'; canvas.setAttribute('aria-hidden','true'); document.body.appendChild(canvas);
        var ctx = canvas.getContext('2d'); if(!ctx){ stop(); return; }
        function size(){
          W = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 320); H = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 480);
          var dpr = Math.min(window.devicePixelRatio || 1, 2); canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); canvas.style.width = W + 'px'; canvas.style.height = H + 'px'; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          var count = W <= 480 ? 22 : (W <= 760 ? 32 : 48); flakes = [];
          for(var i = 0; i < count; i++) { var layer = i % 4, conf = [{ r0: .8, r1: 1.5, s0: .14, s1: .28, o0: .34, o1: .52, star: false }, { r0: 1.25, r1: 2.1, s0: .22, s1: .4, o0: .46, o1: .68, star: true }, { r0: 1.8, r1: 2.9, s0: .3, s1: .54, o0: .55, o1: .8, star: false }, { r0: 2.5, r1: 3.9, s0: .42, s1: .72, o0: .66, o1: .92, star: true }][layer]; flakes.push({ x: Math.random() * W, y: Math.random() * H, r: conf.r0 + Math.random() * (conf.r1 - conf.r0), s: conf.s0 + Math.random() * (conf.s1 - conf.s0), d: 0.3 + Math.random() * 0.85, p: Math.random() * 6.28, o: conf.o0 + Math.random() * (conf.o1 - conf.o0), star: conf.star, rot: Math.random() * 6.28, vr: (Math.random() - .5) * 0.035 }); }
        }
        size(); window.addEventListener('resize', function(){ if(canvas) size(); }, { passive: true });
        function draw(ts){
          raf = 0; if(!on() || !canvas) return; raf = requestAnimationFrame(draw); if(document.hidden) return; if(ts - last < 33) return; last = ts;
          ctx.clearRect(0, 0, W, H);
          for(var i = 0; i < flakes.length; i++){ var f = flakes[i]; f.y += f.s * 1.25; f.x += Math.sin(f.p + f.y * 0.011) * f.d * 0.9; f.p += 0.01; if(f.y > H + 8){ f.y = -8; f.x = Math.random() * W; } if(f.x < -8) f.x = W + 8; else if(f.x > W + 8) f.x = -8; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.2832); ctx.fillStyle = 'rgba(255,255,255,' + f.o.toFixed(2) + ')'; ctx.shadowColor = 'rgba(60,96,124,.55)'; ctx.shadowBlur = 3; if(f.star){ f.rot += f.vr; var rr = f.r * 1.85; ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.lineWidth = Math.max(.65, f.r * .5); ctx.lineCap = 'round'; ctx.beginPath(); for(var k = 0; k < 3; k++){ var an = k * Math.PI / 3; ctx.moveTo(-Math.cos(an) * rr, -Math.sin(an) * rr); ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); } ctx.stroke(); for(var k2 = 0; k2 < 6; k2++){ var an2 = k2 * Math.PI / 3, bx = Math.cos(an2) * rr * .58, by = Math.sin(an2) * rr * .58; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(an2 + .9) * rr * .28, by + Math.sin(an2 + .9) * rr * .28); ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(an2 - .9) * rr * .28, by + Math.sin(an2 - .9) * rr * .28); ctx.stroke(); } ctx.restore(); } else { ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.2832); ctx.fill(); } f.rot += f.vr * 0.35; }
          ctx.shadowBlur = 0;
        }
        raf = requestAnimationFrame(draw);
      }
      function upd(){
        var onv = on(); root.classList.toggle('xmas-on', onv);
        var l = btn.querySelector('.hw-toggle-label'); if(l) l.textContent = onv ? T('圣诞装饰：开', 'Christmas decor: On') : T('圣诞装饰：关', 'Christmas decor: Off');
        btn.setAttribute('aria-pressed', onv ? 'true' : 'false'); btn.setAttribute('title', onv ? T('点击关闭圣诞装饰与雪花', 'Click to turn Christmas decor & snow off') : T('点击开启圣诞装饰与雪花', 'Click to turn Christmas decor & snow on'));
        if(onv) start(); else stop();
      }
      btn.addEventListener('click', function(){ var next = !on(); try{ localStorage.setItem('pz_christmas', next ? '1' : '0'); }catch(e){} upd(); });
      window.addEventListener('storage', function(ev){ if(ev && ev.key === 'pz_christmas') upd(); });
      upd();
      window.PZXmasTerm = { on: on, apply: upd, snowCount: function(){ return flakes.length; }, snowActive: function(){ return !!raf; }, reduced: reduced };
    }catch(e){}
  }

  /* ============================== QQ 化增强（v18：群聊头部 / 频道列表未读 / 表情 @ 图片 / 公告占位条 / QQ空间封面 / 我的） ============================== */
  var QQ_EMOJIS = ['😀','😄','😂','🤣','😊','😎','🥹','😭','😡','🤔','👍','👏','🙏','💪','🔥','🎄','❄️','🎁','🍻','☕','🥫','🔫','🚗','🏠','🗺️','💬','❤️','✨','🌙','⭐'];
  function getMomSign() {
    try { var s = localStorage.getItem('pz_mom_sign'); if (s) return s; } catch (e) {}
    return T('活着，就是最好的攻略。', 'Surviving is the best strategy.');
  }
  function updateQqProfile() {
    try {
      var u = currentUser() || {}; var name = u.gameName || u.nickname || T('幸存者', 'Survivor'); var email = u.email || ''; var init = userInitial(u);
      var el;
      if ((el = $('momCoverName'))) el.textContent = name;
      if ((el = $('momCoverAv'))) el.textContent = init;
      if ((el = $('momCoverSign'))) el.textContent = getMomSign();
      if ((el = $('meAv'))) el.textContent = init;
      if ((el = $('meName'))) el.textContent = name;
      if ((el = $('meEmail'))) el.textContent = email;
      if ((el = $('meRole'))) el.textContent = state.admin ? T('管理员', 'Admin') : T('认证幸存者', 'Survivor');
      if ((el = $('meSrv'))) el.textContent = srvZone(state.server) + ' · ' + srvShort(state.server);
      if ((el = $('meWallet'))) el.textContent = coinText(walletBalance()) + T(' 鼠币', ' coins');
    } catch (e) {}
  }
  function updateUnreadUi() {
    try {
      var u = state.unread || {}, total = (u.bao || 0) + (u.ace || 0);
      document.querySelectorAll('.term-unread[data-unread]').forEach(function (b) { var v = u[b.getAttribute('data-unread')] || 0; b.hidden = !v; b.textContent = v > 99 ? '99+' : String(v); });
      document.querySelectorAll('.tab-unread').forEach(function (b) { b.hidden = !total; b.textContent = total > 99 ? '99+' : String(total); });
    } catch (e) {}
  }
  function updateChatGroupUi() {
    try {
      var zone = srvZone(state.server), nm = srvName(state.server);
      var nameEl = $('chatGroupName'); if (nameEl) nameEl.textContent = zone + ' · ' + nm + T(' 世界聊天', ' World Chat');
      var onEl = $('chatGroupOnline'); var so = state.serverOnline && state.serverOnline[state.server];
      if (onEl) onEl.textContent = so ? T('在线 ', 'Online ') + so.online + (so.max ? ' / ' + so.max : '') : T('在线 —', 'Online —');
      var notice = $('chatAnnNotice');
      if (notice) notice.hidden = state.chatChannel !== 'world';
      if (notice) notice.innerHTML = '<span class="ann-notice-ico" aria-hidden="true">📢</span><div><b>' + T('群公告（占位）', 'Group notice (placeholder)') + '</b> · ' + T('当前频道：', 'Current channel: ') + '<b>' + esc(zone + ' · ' + nm) + '</b> · ' + T('真实 /servermsg 需 RCON / 服务端签发接入；公共公告为普通消息占位，无管理员徽标、不置顶。', 'Real /servermsg needs RCON / server signing; public notices are placeholder ordinary messages — no admin badge, no pin.') + (state.admin ? ' <button type="button" class="chat-ann-open" id="chatAnnOpenBtn">' + T('发公告（占位）', 'Post notice (placeholder)') + '</button>' : '') + '</div>';
      var at = $('chatAtPanel'); if (at && !at.hidden) renderAtPanel();
      updateQqProfile();
    } catch (e) {}
  }
  function refreshChatGroupOnline() {
    fetch('server-status.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !Array.isArray(j.servers)) return;
      var map = {}, pls = [];
      j.servers.forEach(function (s) {
        var id = s.id === 'ace' ? 'ace' : 'bao';
        map[id] = { online: (typeof s.online === 'number' ? s.online : (s.players || []).length), max: s.max || 0 };
        (s.players || []).forEach(function (p) { if (p && p.name) pls.push({ server: id, name: String(p.name) }); });
      });
      state.serverOnline = map; state.serverPlayers = pls;
      updateChatGroupUi();
    }).catch(function () {});
  }
  function renderAtPanel() {
    var box = $('chatAtPanel'); if (!box) return;
    var names = (state.serverPlayers || []).filter(function (p) { return p.server === state.server; }).map(function (p) { return p.name; });
    if (!names.length) { box.innerHTML = '<div class="chat-pop-empty">' + T('暂无在线名单，先输入 @ 提及吧', 'No online roster yet — type @ to mention') + '</div>'; return; }
    box.innerHTML = '<div class="chat-pop-title">' + T('@ 本服在线玩家', '@ mention a player on this server') + '</div><div class="chat-pop-list">' + names.slice(0, 30).map(function (nm) { return '<button type="button" class="chat-at-item" data-at-name="' + esc(nm) + '">@' + esc(nm) + '</button>'; }).join('') + '</div>';
  }
  function insertChatText(str) {
    var ta = $('chatInput'); if (!ta) return;
    var start = ta.selectionStart == null ? ta.value.length : ta.selectionStart, end = ta.selectionEnd == null ? start : ta.selectionEnd;
    ta.value = ta.value.slice(0, start) + str + ta.value.slice(end);
    try { ta.selectionStart = ta.selectionEnd = start + str.length; } catch (e) {}
    ta.focus();
    try { ta.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
  }
  function closeChatPops(except) {
    ['chatEmojiPanel', 'chatAtPanel'].forEach(function (id) { var p = $(id); if (p && p !== except) { p.hidden = true; } });
    var eb = $('chatEmojiBtn'); if (eb) eb.setAttribute('aria-expanded', (!except || except.id !== 'chatEmojiPanel') ? 'false' : 'true');
    var ab = $('chatAtBtn'); if (ab) ab.setAttribute('aria-expanded', (!except || except.id !== 'chatAtPanel') ? 'false' : 'true');
  }
  function initQqExtras() {
    try {
      // 1) 群聊头部（群名 + 在线人数 + 标签）
      var tabChat = $('tabChat');
      if (tabChat && !$('chatGroupName')) {
        var gh = document.createElement('div'); gh.className = 'chat-group-head';
        gh.innerHTML = '<span class="chat-group-av" aria-hidden="true">' + (IC.chat || '') + '</span><div class="chat-group-main"><div class="chat-group-title"><b id="chatGroupName">' + esc(srvZone(state.server) + ' · ' + srvName(state.server) + T(' 世界聊天', ' World Chat')) + '</b><span class="chat-group-tag">' + T('QQ 群', 'QQ Group') + '</span><span class="chat-group-tag chat-group-tag--soft">' + T('区服独立', 'Server-only') + '</span></div><div class="chat-group-sub"><i class="dot" aria-hidden="true"></i><span id="chatGroupOnline">' + T('在线 —', 'Online —') + '</span><span class="sep">·</span><span>' + T('群聊 · 公告为占位 · 只读展示', 'Group chat · notices are placeholders · read-only') + '</span></div></div><button type="button" class="chat-group-refresh" id="chatGroupRefresh" title="' + T('刷新群信息', 'Refresh group info') + '" aria-label="' + T('刷新群信息', 'Refresh group info') + '">' + (IC.refreshSmall || '↻') + '</button>';
        var ch = tabChat.querySelector('.chat-head'); if (ch) tabChat.insertBefore(gh, ch); else tabChat.insertBefore(gh, tabChat.firstChild);
      }
      // 2) 公告占位置顶条
      var sc = $('chatScroll');
      if (sc && !$('chatAnnNotice')) { var an = document.createElement('div'); an.id = 'chatAnnNotice'; an.className = 'chat-ann-notice'; an.setAttribute('role', 'note'); sc.parentNode.insertBefore(an, sc); }
      // 3) 侧栏区服频道列表（一区/二区 + 游戏聊天占位 + 未读红点）
      var side = document.querySelector('.term-side');
      if (side && !$('termQqChannels')) {
        var qq = document.createElement('div'); qq.className = 'term-channels term-qqchannels'; qq.id = 'termQqChannels';
        qq.innerHTML = '<div class="term-side-label" style="padding:2px 6px 4px"><span>' + T('区服频道', 'SERVER CHANNELS') + '</span></div>' +
          '<button type="button" class="term-chbtn term-qqch" data-chat-srv="bao"><span class="hash">#</span><span class="qqch-name">' + T('一区 · 宝贝一服', 'Zone 1 · Bao') + '</span><span class="term-unread" data-unread="bao" hidden>0</span></button>' +
          '<button type="button" class="term-chbtn term-qqch" data-chat-srv="ace"><span class="hash">#</span><span class="qqch-name">' + T('二区 · 血十字二服', 'Zone 2 · Blood Cross') + '</span><span class="term-unread" data-unread="ace" hidden>0</span></button>' +
          '<button type="button" class="term-chbtn term-qqch term-qqch--soon" data-chat-ch="game"><span class="hash">#</span><span class="qqch-name">' + T('游戏聊天', 'Game chat') + '</span><small class="qqch-soon">' + T('占位', 'Soon') + '</small></button>';
        var oldCh = side.querySelector('.term-channels'); if (oldCh) side.insertBefore(qq, oldCh); else side.appendChild(qq);
      }
      // 4) 输入区工具：表情 / @ / 图片（保留语音按钮）
      var tools = tabChat && tabChat.querySelector('.chat-tools');
      if (tools && !$('chatEmojiBtn')) {
        var voiceBtn = $('voiceBtn');
        var btnHtml = '<button type="button" class="chat-tool chat-tool--qq" id="chatEmojiBtn" aria-expanded="false" title="' + T('表情', 'Emoji') + '"><span class="chat-tool-emoji" aria-hidden="true">😊</span><span>' + T('表情', 'Emoji') + '</span></button>' +
          '<button type="button" class="chat-tool chat-tool--qq" id="chatAtBtn" aria-expanded="false" title="' + T('@ 在线玩家', '@ mention') + '"><span class="chat-tool-at" aria-hidden="true">@</span><span>' + T('@', '@') + '</span></button>' +
          '<button type="button" class="chat-tool chat-tool--qq" id="chatImgBtn" title="' + T('图片（即将支持）', 'Image (soon)') + '"><span class="chat-tool-emoji" aria-hidden="true">🖼️</span><span>' + T('图片', 'Image') + '</span></button>';
        if (voiceBtn && voiceBtn.parentNode === tools) tools.insertAdjacentHTML('afterbegin', btnHtml); else tools.insertAdjacentHTML('afterbegin', btnHtml);
        var comp = tabChat.querySelector('.chat-composer');
        if (comp) {
          var pops = document.createElement('div'); pops.className = 'chat-pops'; pops.id = 'chatPops';
          pops.innerHTML = '<div class="chat-emoji-panel" id="chatEmojiPanel" hidden><div class="chat-pop-title">' + T('表情', 'Emoji') + '</div><div class="chat-emoji-grid">' + QQ_EMOJIS.map(function (em) { return '<button type="button" class="chat-emoji-item" data-emoji="' + em + '" aria-label="' + em + '">' + em + '</button>'; }).join('') + '</div></div>' +
            '<div class="chat-at-panel" id="chatAtPanel" hidden></div>';
          comp.insertBefore(pops, comp.firstChild);
          var fi = document.createElement('input'); fi.type = 'file'; fi.id = 'chatImgInput'; fi.accept = 'image/*'; fi.hidden = true; comp.appendChild(fi);
        }
      }
      // 5) 未读角标（底部「消息」/侧栏「消息」）
      if (!$('tabUnread')) {
        var tb = document.querySelector('.term-tabbtn[data-tab="chat"]'); if (tb) { var ub = document.createElement('span'); ub.className = 'term-unread tab-unread'; ub.id = 'tabUnread'; ub.hidden = true; ub.textContent = '0'; tb.appendChild(ub); }
        var sb = document.querySelector('.term-navbtn[data-tab="chat"]'); if (sb) { var us = document.createElement('span'); us.className = 'term-unread tab-unread'; us.id = 'sideUnread'; us.hidden = true; us.textContent = '0'; sb.appendChild(us); }
      }
      // 6) QQ 空间封面 + 头像 + 签名
      var mw = tabChat && $('tabMoments') ? $('tabMoments').querySelector('.moments-wrap') : null;
      if (mw && !$('momCover')) {
        var cov = document.createElement('div'); cov.className = 'mom-qq-cover'; cov.id = 'momCover';
        cov.innerHTML = '<div class="mom-qq-art" aria-hidden="true"><span class="mqq-moon"></span><span class="mqq-hill mqq-hill--a"></span><span class="mqq-hill mqq-hill--b"></span><span class="mqq-pine mqq-pine--a"></span><span class="mqq-pine mqq-pine--b"></span><span class="mqq-pine mqq-pine--c"></span><span class="mqq-stars">✦ ✧ ⋆ ✦ ✧</span><span class="mqq-snow">· ❄ · ❄ · ❄ · ❄ ·</span></div>' +
          '<div class="mom-qq-prof"><span class="mom-qq-av term-avatar" id="momCoverAv">鼠</span><div class="mom-qq-txt"><b id="momCoverName">—</b><small><span id="momCoverSign"></span><button type="button" id="momSignEdit">' + T('✎ 编辑签名', '✎ Edit bio') + '</button></small></div><span class="mom-qq-badge">' + T('QQ 空间 · 动态', 'QQ Zone · Moments') + '</span></div>';
        var th = mw.querySelector('.tab-head'); if (th) mw.insertBefore(cov, th); else mw.insertBefore(cov, mw.firstChild);
      }
      // 7) 「我的」资料卡
      var voiceWrap = $('tabVoice') ? $('tabVoice').querySelector('.voice-wrap') : null;
      if (voiceWrap && !$('meCard')) {
        var me = document.createElement('div'); me.className = 'me-card'; me.id = 'meCard';
        me.innerHTML = '<span class="me-av term-avatar" id="meAv">?</span><div class="me-main"><b id="meName">—</b><small id="meEmail"></small><div class="me-tags"><span>' + T('我的资料', 'My profile') + '</span><span id="meRole">' + T('幸存者', 'Survivor') + '</span><span>' + T('当前区服', 'Server') + '：<b id="meSrv">—</b></span><span class="me-wallet">' + T('鼠币', 'Coins') + '：<b id="meWallet">—</b></span></div></div><div class="me-actions"><button type="button" class="me-btn" id="meRefresh">' + T('刷新', 'Refresh') + '</button><button type="button" class="me-btn me-btn--danger" id="meLogout">' + T('退出登录', 'Sign out') + '</button></div>';
        voiceWrap.insertBefore(me, voiceWrap.firstChild);
      }
      // 8) 事件
      var eb = $('chatEmojiBtn'), ab = $('chatAtBtn'), ib = $('chatImgBtn'), ep = $('chatEmojiPanel'), ap = $('chatAtPanel');
      if (eb && ep) eb.addEventListener('click', function () { var will = ep.hidden; closeChatPops(will ? ep : null); ep.hidden = !will; eb.setAttribute('aria-expanded', will ? 'true' : 'false'); });
      if (ab && ap) ab.addEventListener('click', function () { var will = ap.hidden; closeChatPops(will ? ap : null); if (will) renderAtPanel(); ap.hidden = !will; ab.setAttribute('aria-expanded', will ? 'true' : 'false'); });
      if (ib && $('chatImgInput')) ib.addEventListener('click', function () { closeChatPops(null); $('chatImgInput').click(); });
      var fi2 = $('chatImgInput'); if (fi2) fi2.addEventListener('change', function () { if (fi2.files && fi2.files.length) { toast(T('图片消息需服务端存储接入；当前聊天走公共频道，请先发送文字 / 表情 / @。', 'Image messages need server-side storage; this channel currently supports text / emoji / @ only.')); } fi2.value = ''; });
      var pops = $('chatPops');
      if (pops) pops.addEventListener('click', function (e) {
        var em = e.target.closest ? e.target.closest('[data-emoji]') : null;
        if (em) { insertChatText(em.getAttribute('data-emoji')); closeChatPops(null); return; }
        var at = e.target.closest ? e.target.closest('[data-at-name]') : null;
        if (at) { insertChatText('@' + at.getAttribute('data-at-name') + ' '); closeChatPops(null); return; }
      });
      document.addEventListener('click', function (e) {
        var t = e.target;
        if (t && t.closest) {
          if (!t.closest('.chat-pops') && !t.closest('#chatEmojiBtn') && !t.closest('#chatAtBtn')) closeChatPops(null);
          if (t.closest('#chatAnnOpenBtn')) { setTimeout(function () { try { openAnnBox(); } catch (err) {} }, 0); }
          if (t.closest('#chatGroupRefresh')) { loadChat(true); refreshChatGroupOnline(); toast(T('正在刷新群信息与消息…', 'Refreshing group info & messages…')); }
        }
      });
      var signBtn = $('momSignEdit');
      if (signBtn) signBtn.addEventListener('click', function () {
        var cur = getMomSign();
        var nv = window.prompt(T('编辑个性签名（最多 40 字）', 'Edit your bio (max 40 chars)'), cur);
        if (nv === null) return;
        nv = String(nv).trim().slice(0, 40);
        try { localStorage.setItem('pz_mom_sign', nv); } catch (e) {}
        updateQqProfile();
        toast(T('个性签名已更新', 'Bio updated'));
      });
      var meOut = $('meLogout'); if (meOut) meOut.addEventListener('click', function () { terminalLogout(); });
      var meRef = $('meRefresh'); if (meRef) meRef.addEventListener('click', function () { loadChat(true); refreshChatGroupOnline(); updateQqProfile(); toast(T('已刷新我的资料', 'Profile refreshed')); });
      updateChatGroupUi(); updateUnreadUi(); updateQqProfile(); refreshChatGroupOnline();
      setInterval(function () { if (!document.hidden) refreshChatGroupOnline(); }, 60000);
    } catch (e) {}
  }


  /* ============================== 初始化 ============================== */
  function init() {
    buildAll();
    if (!state.built) return;
    var cur = window.PZ_AUTH && PZ_AUTH.current ? PZ_AUTH.current() : null;
    try { state.server = localStorage.getItem('pz_terminal_server') === 'ace' ? 'ace' : 'bao'; } catch (e) {}
    renderServersActive();
    if (cur && cur.gameName) {
      enterApp(cur, false);
    } else if (cur && !cur.gameName) {
      showGate(T('当前登录账号还没有绑定游戏角色。请先到官网「我的 → 游戏角色」绑定，或换用其他账号登录。', 'This account has no game character yet. Bind one on the main site (“My → Game character”), or sign in with another account.'));
    } else {
      showGate();
      try { var last = localStorage.getItem('pz_terminal_last_id'); var idEl = $('termLoginId'); if (idEl && last) idEl.value = last; } catch (e) {}
    }
  }
  // 立即构建静态 DOM（defer 脚本阶段）：随后 pz-main / pz-app / 服务器组件 / pz-delivery 依次加载；
  // 等 DOMContentLoaded（全部 defer 执行完）再初始化，避免在 PZ_AUTH / PZTerminalServers / PZShop 未就绪时读取。
  buildAll();
  try { initTermXmas(); } catch (e) {}
  try { initQqExtras(); } catch (e) {}
  if (document.readyState === 'complete') init();
  else document.addEventListener('DOMContentLoaded', init);
})();
