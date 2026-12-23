/* pz-live-push.js — 近实时（约 1.8s）游戏在线/位置推送（.20）
 * 数据：lead bridge 每 ~1.8s POST 到 ntfy `pzsite_live_status`（message 为 JSON）：
 *   {t:"14:30:01", ts:unixSec, total:25, servers:[{id:"bao",n:"宝贝一服",online:14,max:52,livemapOk:true},...],
 *    players:[{n:"05JZS",s:"bao",x:0.52,y:0.41,hp:100}]}  （x/y 0–1 归一化；s=bao/ace；hp 可缺省）
 * 通道：EventSource('https://push.tchncs.de/pzsite_live_status/sse')。断线/无消息：不显示错数字，保留 server-status.json 现有兜底（地图 30s 拉取、hero 30s/60s、终端 60s）；EventSource 自动重连 + CLOSED 后 8s 重建；全程无 console.error、不弹窗。
 * 更新：地图 PZServerMap.applyLive(payload)（在线数/一区二区/玩家坐标/更新时间）、首页 hero 在线统计（PZHeroServers）、终端群头在线数（#chatGroupOnline）。
 */
(function () {
  'use strict';
  if (window.PZLivePushLoaded) return;
  window.PZLivePushLoaded = true;
  var TOPIC = 'pzsite_live_status';
  var SSE_URL = 'https://push.tchncs.de/' + TOPIC + '/sse';
  var STALE_MS = 18000; // 超过 18s 无有效消息视为过期，不再覆盖/显示为实时
  var state = { connected: false, last: 0, data: null, es: null, errors: 0 };
  if (typeof EventSource === 'undefined') { window.PZLivePush = { state: function () { return state; }, available: false }; return; }

  function parsePayload(raw) {
    try {
      var row = JSON.parse(raw);
      if (row && row.event && row.event !== 'message') return null;
      var m = (row && row.message != null) ? row.message : row;
      if (typeof m === 'string') m = JSON.parse(m);
      if (!m || !Array.isArray(m.servers) || !Array.isArray(m.players)) return null;
      return m;
    } catch (e) { return null; }
  }
  function updateTerminal(p) {
    try {
      var el = document.getElementById('chatGroupOnline'); if (!el) return;
      var cur = 'bao';
      try { cur = localStorage.getItem('pz_terminal_server') || localStorage.getItem('pz_chat_server') || 'bao'; } catch (e) {}
      if (cur !== 'bao' && cur !== 'ace') cur = 'bao';
      var s = null; for (var i = 0; i < p.servers.length; i++) { if (p.servers[i] && p.servers[i].id === cur) s = p.servers[i]; }
      if (!s || typeof s.online !== 'number') return;
      var en = false; try { en = localStorage.getItem('pz_lang') === 'en' || document.documentElement.lang === 'en'; } catch (e) {}
      el.textContent = (en ? 'Online ' : '在线 ') + s.online + (s.max ? ' / ' + s.max : '');
    } catch (e) {}
  }
  function handle(p, rawTime) {
    var now = Date.now();
    var ts = p.ts ? (Number(p.ts) * 1000) : (rawTime || now);
    if (!isFinite(ts) || ts > now + 120000) ts = now;
    // 丢弃明显过期消息（例如 ntfy 缓存回放）
    if (now - ts > 25000) return;
    state.connected = true; state.last = now; state.data = p; state.errors = 0;
    window.__PZLivePushLast = now;
    try { document.dispatchEvent(new CustomEvent('pz:live', { detail: p })); } catch (e) {}
    try { if (window.PZServerMap && typeof window.PZServerMap.applyLive === 'function') window.PZServerMap.applyLive(p); } catch (e) {}
    updateTerminal(p);
  }
  function connect() {
    try {
      var es = new EventSource(SSE_URL);
      state.es = es;
      es.onopen = function () { state.connected = true; };
      es.onmessage = function (ev) {
        try {
          var row = JSON.parse(ev.data || '{}');
          if (row && row.event && row.event !== 'message') return;
          var m = (row && row.message != null) ? row.message : row;
          if (typeof m === 'string') m = JSON.parse(m);
          if (m && Array.isArray(m.servers) && Array.isArray(m.players)) handle(m, row && row.time ? row.time * 1000 : 0);
        } catch (e) {}
      };
      es.onerror = function () {
        state.connected = false; state.errors++;
        // EventSource 会自动重连（CONNECTING）；只有彻底 CLOSED 才手动重建
        try { if (es.readyState === 2) { state.es = null; setTimeout(connect, 8000); } } catch (e2) {}
      };
    } catch (e) { state.connected = false; }
  }
  // 启动：如果页面是 terminal 但应用尚未渲染，稍后仍由 handle 按需更新 #chatGroupOnline；监听自定义事件无需额外初始化。
  connect();
  // 心跳检查：仅用于内部状态（不写 DOM、不显示假数字）；过期后由现有 server-status 兜底接管
  setInterval(function () {
    if (state.connected && Date.now() - state.last > STALE_MS) state.connected = false;
  }, 5000);
  window.PZLivePush = {
    available: true,
    topic: TOPIC,
    sseUrl: SSE_URL,
    getState: function () { return { connected: state.connected, last: state.last, age: state.last ? Date.now() - state.last : null, errors: state.errors, data: state.data }; },
    reconnect: function () { try { if (state.es) state.es.close(); } catch (e) {} state.es = null; state.errors = 0; connect(); }
  };
})();
