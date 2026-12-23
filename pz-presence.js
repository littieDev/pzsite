/* pz-presence.js — 轻量实时使用人数（官网 + App 在线；不是游戏在线人数）
 * 心跳：每 25s 向 ntfy 专用 topic pzsite_presence_v1 静默 POST {id,page,t}；页面隐藏/离开 sendBeacon leave。
 * 读取：最近 90s 内 unique id（排除已 leave / 过期）；无数据时显示「当前 -- 人在使用」，绝不冒充游戏在线数。
 * 纯前端、无账号信息、无持久追踪（client id 存 sessionStorage，每个标签页一个）。
 */
(function () {
  'use strict';
  if (window.PZPresenceLoaded) return;
  window.PZPresenceLoaded = true;
  var TOPIC = 'pzsite_presence_v1';
  var PUB = 'https://push.tchncs.de/' + TOPIC;
  var POLL = 'https://push.tchncs.de/' + TOPIC + '/json?poll=1&since=90s';
  var HEARTBEAT_MS = 25000;
  var WINDOW_MS = 90000;
  var ID_KEY = 'pz_presence_id';
  function isEN() { try { return localStorage.getItem('pz_lang') === 'en' || document.documentElement.lang === 'en'; } catch (e) { return false; } }
  function T(zh, en) { return isEN() ? en : zh; }
  function getPage() {
    var p = (location.pathname.split('/').pop() || 'index.html').replace(/\.html?$/i, '');
    if (!p) p = 'index';
    return p;
  }
  function getId() {
    var id = '';
    try { id = sessionStorage.getItem(ID_KEY) || ''; } catch (e) {}
    if (!id) {
      id = 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      try { sessionStorage.setItem(ID_KEY, id); } catch (e) {}
    }
    return id;
  }
  var ID = getId(), PAGE = getPage();
  var state = { count: null, updated: 0, lastOK: 0, visible: true, hovering: false };

  /* ---------- UI ---------- */
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function labelHtml() {
    var n = state.count == null ? '--' : String(state.count);
    var pre = isEN() ? '' : '当前 ';
    return '<span class="pz-presence-dot" aria-hidden="true"></span><span class="pz-presence-pre">' + pre + '</span><b class="pz-presence-n">' + n + '</b><span class="pz-presence-txt">' + T(' 人在使用', ' people using now') + '</span><small class="pz-presence-sub">' + T('官网+App 实时使用 · 非游戏在线', 'site + app · not in-game') + '</small>';
  }
  function ariaText() {
    var n = state.count == null ? T('暂无数据', 'no data yet') : (state.count + T(' 人', ' people'));
    return T('实时使用人数（官网 + App 在线，不是游戏在线人数）：', 'Live site + app usage (not in-game players): ') + n;
  }
  function mountUI() {
    var t = document.getElementById('termApp');
    if (t && location.pathname.indexOf('terminal') >= 0) {
      // 终端：聊天群头副标题 + 桌面顶栏
      var sub = document.querySelector('.chat-group-sub');
      if (sub && !document.getElementById('termPresence')) {
        var sp = document.createElement('span'); sp.id = 'termPresence'; sp.className = 'pz-presence pz-presence--term';
        sub.appendChild(document.createTextNode(' · ')); sub.appendChild(sp);
      }
      var meta = document.querySelector('.term-top-meta');
      if (meta && !document.getElementById('termPresenceTop')) {
        var st = document.createElement('span'); st.id = 'termPresenceTop'; st.className = 'pz-presence pz-presence--top';
        meta.insertBefore(st, meta.firstChild);
      }
      injectStyle();
      updateUI();
      return true;
    }
    if (document.getElementById('pzPresenceBadge')) return true;
    var badge = el('div', 'pz-presence pz-presence--float');
    badge.id = 'pzPresenceBadge';
    badge.setAttribute('role', 'status');
    badge.setAttribute('aria-live', 'polite');
    badge.title = T('实时使用人数（官网+App 在线），不是游戏在线人数。每 25 秒自动更新。', 'Live site + app usage — not in-game players. Refreshes every 25s.');
    document.body.appendChild(badge);
    injectStyle();
    updateUI();
    return true;
  }
  function injectStyle() {
    if (document.getElementById('pz-presence-css')) return;
    var s = document.createElement('style'); s.id = 'pz-presence-css';
    s.textContent = [
      '.pz-presence{display:inline-flex;align-items:center;gap:5px;line-height:1.25;font-family:inherit}',
      '.pz-presence--float{position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:85;max-width:calc(100vw - 24px);padding:6px 11px 6px 9px;border-radius:999px;background:rgba(16,27,22,.93);color:#eaf2e9;border:1px solid rgba(126,224,163,.45);box-shadow:0 8px 22px rgba(8,18,14,.28);font-size:10.5px;font-weight:700;white-space:nowrap;pointer-events:none;backdrop-filter:blur(8px)}',
      '.pz-presence-dot{width:6px;height:6px;border-radius:50%;background:#6fe39c;box-shadow:0 0 0 3px rgba(111,227,156,.16);flex:none}',
      '.pz-presence-n{font-size:12.5px;font-weight:900;color:#f6dc94;font-variant-numeric:tabular-nums}',
      '.pz-presence-txt{font-weight:800;color:#f4faf3}',
      '.pz-presence-sub{font-size:8.5px;font-weight:600;color:#a7b8aa;letter-spacing:.01em;margin-left:3px;padding-left:6px;border-left:1px solid rgba(255,255,255,.16);overflow:hidden;text-overflow:ellipsis}',
      '.pz-presence--term{font-size:9.5px;color:#7a7668;gap:4px;white-space:nowrap}',
      '.pz-presence--term .pz-presence-n{font-size:10px;color:#1f5a3a;font-weight:900}',
      '.pz-presence--term .pz-presence-sub{display:none}',
      '.pz-presence--top{font-size:9px;color:#6f6d60;gap:3px;padding:2px 6px;border-radius:999px;background:#f5f1e7;border:1px solid #e4dac4;white-space:nowrap}',
      '.pz-presence--top .pz-presence-n{font-size:10px;color:#1f5a3a}',
      '.pz-presence--top .pz-presence-sub{display:none}',
      '@media (max-width:600px){.pz-presence--float{font-size:9.5px;padding:5px 9px 5px 8px;bottom:9px}.pz-presence--float .pz-presence-sub{display:none}.pz-presence--top{display:none}}',
      '@media (prefers-reduced-motion:reduce){.pz-presence-dot{box-shadow:none}}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(s);
  }
  function updateUI() {
    var targets = [document.getElementById('pzPresenceBadge'), document.getElementById('termPresence'), document.getElementById('termPresenceTop')];
    for (var i = 0; i < targets.length; i++) {
      var e = targets[i]; if (!e) continue;
      var sub = e.classList.contains('pz-presence--float') ? '<small class="pz-presence-sub">' + T('官网+App 实时使用 · 非游戏在线', 'site + app · not in-game') + '</small>' : '';
      e.innerHTML = labelHtml().replace(/<small class="pz-presence-sub">[^<]*<\/small>/, i === 0 ? sub : '');
      e.setAttribute('aria-label', ariaText());
    }
  }

  /* ---------- presence 心跳 / 读取 ---------- */
  var hbTimer = null, pollTimer = null;
  function sendHeartbeat() {
    if (document.hidden) return;
    var body = JSON.stringify({ id: ID, page: PAGE, t: Date.now(), v: 1 });
    try {
      fetch(PUB, { method: 'POST', body: body, headers: { 'Content-Type': 'application/json' }, cache: 'no-store', keepalive: true }).catch(function () {});
    } catch (e) {}
  }
  function sendLeave() {
    try {
      var body = JSON.stringify({ id: ID, page: PAGE, t: Date.now(), leave: true, v: 1 });
      if (navigator.sendBeacon) {
        try { if (navigator.sendBeacon(PUB, new Blob([body], { type: 'application/json' }))) return; } catch (e) {}
      }
      fetch(PUB, { method: 'POST', body: body, headers: { 'Content-Type': 'application/json' }, keepalive: true, cache: 'no-store' }).catch(function () {});
    } catch (e) {}
  }
  function fetchCount() {
    fetch(POLL, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('http'); return r.text(); }).then(function (txt) {
      var lines = String(txt || '').trim().split('\n').filter(Boolean), now = Date.now(), seen = {}, leavers = {}, count = 0;
      for (var i = 0; i < lines.length; i++) {
        try {
          var row = JSON.parse(lines[i]); var m = row.message || row; if (typeof m === 'string') m = JSON.parse(m);
          if (!m || !m.id) continue;
          var ts = typeof row.time === 'number' ? row.time * 1000 : (m.t || 0);
          if (now - ts > WINDOW_MS || ts - now > 60000) continue;
          if (m.leave) { leavers[m.id] = Math.max(leavers[m.id] || 0, ts); continue; }
          if (!seen[m.id] || ts > seen[m.id]) seen[m.id] = ts;
        } catch (e) {}
      }
      for (var id in seen) { if (!leavers[id] || leavers[id] < seen[id]) count++; }
      state.count = count; state.updated = now; state.lastOK = now; updateUI();
      try { document.dispatchEvent(new CustomEvent('pz:presence', { detail: { count: count, updated: now, page: PAGE } })); } catch (e) {}
    }).catch(function () { state.count = null; updateUI(); });
  }

  /* 确保官网顶栏 & 移动菜单存在「音乐」入口（兼容新旧导航变体；音乐页自身跳过） */
  function ensureMusicLink(){
    try{
      if(/music\.html/i.test(location.pathname)) return true;
      var nav=document.querySelector('.nav-links');
      var mobile=document.querySelector('.mobile-nav-links') || document.querySelector('.mobile-nav');
      var hdr=document.querySelector('.nav-links a[href="music.html"], header a[href="music.html"], .mnav a[href="music.html"]');
      var mob=document.querySelector('.mobile-nav a[href="music.html"]');
      if(nav && !hdr){
        var a=document.createElement('a'); a.href='music.html'; a.textContent=T('音乐','Music'); a.setAttribute('data-pz-music-entry','1'); a.setAttribute('rel','noopener');
        if(nav.querySelector('.steam-nav-item')){
          var ref=nav.querySelector('.steam-top-link'); if(ref) a.className=ref.className;
          a.style.minWidth='40px'; a.style.textAlign='center';
          var wrap=document.createElement('div'); wrap.className='steam-nav-item'; wrap.setAttribute('data-pz-music-entry','1'); wrap.appendChild(a); nav.appendChild(wrap);
        } else {
          var ref2=nav.querySelector('a'); if(ref2 && ref2.className) a.className=ref2.className;
          a.style.minWidth='40px'; a.style.display='inline-flex'; a.style.alignItems='center'; a.style.justifyContent='center'; nav.appendChild(a);
        }
        hdr=a;
      }
      if(mobile && !mob){
        var ma=document.createElement('a'); ma.href='music.html'; ma.textContent=T('音乐','Music'); ma.setAttribute('data-pz-music-entry','1'); ma.setAttribute('rel','noopener'); mobile.appendChild(ma); mob=ma;
      }
      return !!(hdr && mob) || !!(hdr && !mobile) || !!(mob && !nav);
    }catch(e){ return false; }
  }
  function start() {
    injectStyle();
    if(!ensureMusicLink()){ var mt=0; var mtimer=setInterval(function(){ if(ensureMusicLink() || ++mt>8) clearInterval(mtimer); }, 300); }
    // terminal may not have rendered app yet; retry mounting briefly
    var tries = 0;
    (function tryMount() {
      if (mountUI()) return;
      if (tries++ < 20) setTimeout(tryMount, 350);
    })();
    sendHeartbeat();
    fetchCount();
    hbTimer = setInterval(function () { if (!document.hidden) sendHeartbeat(); }, HEARTBEAT_MS);
    pollTimer = setInterval(function () { if (!document.hidden) fetchCount(); }, HEARTBEAT_MS);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) { sendHeartbeat(); fetchCount(); }
    });
    window.addEventListener('pagehide', sendLeave);
    window.addEventListener('beforeunload', sendLeave);
    window.PZPresence = {
      getCount: function () { return state.count; },
      getState: function () { return { count: state.count, updated: state.updated, page: PAGE, id: ID, topic: TOPIC, interval: HEARTBEAT_MS, windowMs: WINDOW_MS }; },
      refresh: fetchCount, heartbeat: sendHeartbeat, id: ID, page: PAGE, topic: TOPIC, interval: HEARTBEAT_MS, windowMs: WINDOW_MS
    };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
