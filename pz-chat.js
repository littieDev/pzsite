/* pz-chat.js — 养老鼠服官网 · 世界聊天频道（按区服分频道，可跨设备实时聊天）
 * 自包含：自动挂载 #worldchat 区块 + 注入样式。
 * v17：一区 宝贝一服 → ntfy pzsite_world_chat_bao ；二区 血十字二服 → ntfy pzsite_world_chat_ace
 *      两服消息不混：当前只拉取/只发送/只显示所选区服 topic；消息带 srv 字段与「一区/二区」徽标。
 *      默认显示当前选中服（pz_chat_server → pz_terminal_server → bao），切换时两处记忆同步。
 */
(function () {

  var ADMIN_NAMES = window.PZ_ADMIN_NAMES || (window.PZ_ADMIN_NAMES = [{ name: '魔丸腐竹少年游', role: '服主' }, { name: '服主', role: '管理员' }]);
  function adminRole(name) { for (var ai = 0; ai < ADMIN_NAMES.length; ai++) { if (ADMIN_NAMES[ai].name === name) return ADMIN_NAMES[ai].role || '管理员'; } return ''; }
  if (window.PZChatLoaded) return;
  window.PZChatLoaded = true;

  var TOPICS = { bao: 'pzsite_world_chat_bao', ace: 'pzsite_world_chat_ace' };
  var STORE_PREFIX = 'pz_chat_local_v2_';
  var PZ_FETCH_TIMEOUT_MS = 8000;

  function currentServer() {
    try {
      var s = localStorage.getItem('pz_chat_server') || localStorage.getItem('pz_terminal_server');
      return s === 'ace' ? 'ace' : 'bao';
    } catch (e) { return 'bao'; }
  }
  var server = currentServer();
  var msgs = [];
  var seen = {};
  var sending = false;
  var timer = null;

  function fetchWithTimeout(url, opts, ms) {
    opts = opts || {};
    ms = ms || PZ_FETCH_TIMEOUT_MS;
    if (typeof AbortController === 'undefined') return fetch(url, opts);
    var ctl = new AbortController();
    var tid = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, ms);
    opts.signal = ctl.signal;
    return fetch(url, opts).then(function (r) { clearTimeout(tid); return r; }, function (e) { clearTimeout(tid); throw e; });
  }

  function isEN() { try { return localStorage.getItem('pz_lang') === 'en' || document.documentElement.lang === 'en'; } catch (e) { return false; } }
  function T(zh, en) { return isEN() ? en : zh; }
  function esc(s) { return String(s == null ? '' : s); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(ts) { var d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function normServer(s) { return s === 'ace' ? 'ace' : 'bao'; }
  function topicFor(s) { return TOPICS[normServer(s)]; }
  function apiFor(s) { return 'https://push.tchncs.de/' + topicFor(s); }
  function storeFor(s) { return STORE_PREFIX + normServer(s); }
  function srvLabel(s, short) {
    var ace = normServer(s) === 'ace';
    if (short) return isEN() ? (ace ? 'Zone 2' : 'Zone 1') : (ace ? '二区' : '一区');
    return isEN() ? (ace ? 'Zone 2 · Blood Cross 2' : 'Zone 1 · Bao Server') : (ace ? '二区 · 血十字二服' : '一区 · 宝贝一服');
  }
  function whoami() {
    try {
      if (window.PZ_AUTH && typeof PZ_AUTH.current === 'function') {
        var c = PZ_AUTH.current();
        if (c) {
          if (c.gameName) return String(c.gameName);
          if (c.email) return String(c.email).split('@')[0];
        }
      }
    } catch (e) {}
    try { var n = localStorage.getItem('pz_chat_nick'); if (n) return n; } catch (e) {}
    return '';
  }
  function loadLocal(s) {
    try {
      var a = JSON.parse(localStorage.getItem(storeFor(s)) || '[]');
      if (Array.isArray(a)) return a.filter(function (m) { return m && m.t; });
    } catch (e) {}
    return [];
  }
  function saveLocal() {
    try { localStorage.setItem(storeFor(server), JSON.stringify(msgs.slice(-80))); } catch (e) {}
  }
  function addMsg(m, quiet) {
    if (!m || !m.t) return;
    var s = m.srv ? normServer(m.srv) : server;
    if (s !== server) return; // 两服绝不混：只收当前频道消息
    var key = m.id || (s + '|' + m.ts + '|' + m.n + '|' + m.t);
    if (seen[key]) return;
    seen[key] = 1;
    msgs.push({ id: key, ts: m.ts || Date.now(), n: String(m.n || T('匿名幸存者', 'Anonymous')), t: String(m.t), srv: s });
    msgs.sort(function (a, b) { return a.ts - b.ts; });
    if (msgs.length > 120) msgs = msgs.slice(-120);
    if (!quiet) renderList();
  }
  function parseNtfy(txt, s) {
    var lines = String(txt || '').trim().split('\n').filter(Boolean);
    var out = [];
    for (var i = 0; i < lines.length; i++) {
      try {
        var j = JSON.parse(lines[i]);
        if (!j || j.event !== 'message' || !j.message) continue;
        var m = JSON.parse(j.message);
        if (!m || !m.t) continue;
        out.push({ id: j.id || m.id, ts: (j.time ? j.time * 1000 : (m.ts || Date.now())), n: m.n, t: m.t, srv: normServer(s) });
      } catch (e) {}
    }
    return out;
  }
  function setStatus(html, err) {
    var st = document.getElementById('pzc-status');
    if (st) { st.textContent = html; st.style.color = err ? '#c0392b' : ''; }
  }
  function pull() {
    var myServer = server;
    var myApi = apiFor(myServer);
    var label = srvLabel(myServer);
    fetchWithTimeout(myApi + '/json?poll=1&since=2h', { cache: 'no-store' }, 6000).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.text();
    }).then(function (txt) {
      if (myServer !== server) return;
      var list = parseNtfy(txt, myServer);
      for (var i = 0; i < list.length; i++) addMsg(list[i], true);
      setStatus(T('● ' + label + ' 频道在线 · 每 6 秒刷新', '● ' + label + ' channel online · refresh 6s'), false);
      renderList();
    }).catch(function () {
      if (myServer !== server) return;
      setStatus(T('● 暂时连不上 ' + label + ' 频道（显示本机缓存）', '● Offline — ' + label + ' (showing local cache)'), true);
    });
  }
  function send() {
    var inp = document.getElementById('pzc-input');
    var nickEl = document.getElementById('pzc-nick');
    if (!inp || sending) return;
    var t = inp.value.trim();
    if (!t) return;
    if (t.length > 200) t = t.slice(0, 200);
    var n = (nickEl && nickEl.value.trim()) || whoami() || T('匿名幸存者', 'Anonymous');
    try { localStorage.setItem('pz_chat_nick', n); } catch (e) {}
    sending = true;
    var myServer = server;
    var myApi = apiFor(myServer);
    var btn = document.getElementById('pzc-send');
    if (btn) { btn.disabled = true; btn.textContent = T('发送中…', 'Sending…'); }
    var local = { id: 'local-' + Date.now(), ts: Date.now(), n: n, t: t, srv: myServer };
    fetchWithTimeout(myApi, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ n: n, t: t, ts: local.ts, srv: myServer }) }, 8000)
      .then(function (r) {
        if (!r.ok) throw new Error('http ' + r.status);
        if (inp && myServer === server) inp.value = '';
        sending = false;
        if (btn) { btn.disabled = false; btn.textContent = T('发送', 'Send'); }
        if (myServer === server) {
          addMsg(local, true); saveLocal(); renderList();
          setTimeout(pull, 400);
        } else {
          try {
            var arr = loadLocal(myServer); arr.push(local);
            localStorage.setItem(storeFor(myServer), JSON.stringify(arr.slice(-80)));
          } catch (e) {}
        }
      }).catch(function () {
        sending = false;
        if (btn) { btn.disabled = false; btn.textContent = T('发送', 'Send'); }
        setStatus(T('✗ 发送失败：' + srvLabel(myServer) + ' 频道暂时连不上，请稍后重试（文字还在）', '✗ Send failed: ' + srvLabel(myServer) + ' channel unreachable. Please retry (text kept).'), true);
        setTimeout(function () { if (server === myServer && document.getElementById('pzc-status')) { var st = document.getElementById('pzc-status'); if (st) st.style.color = ''; } }, 4000);
      });
  }
  function renderList() {
    var box = document.getElementById('pzc-list');
    if (!box) return;
    box.textContent = '';
    if (!msgs.length) {
      var em = document.createElement('div'); em.className = 'pzc-empty';
      em.textContent = isEN() ? ('No messages yet in ' + srvLabel(server) + '. Say hi to this server!') : ('「' + srvLabel(server) + '」还没有人说话，来喊一句。');
      box.appendChild(em);
      return;
    }
    var me = whoami();
    for (var i = msgs.length - 1; i >= 0; i--) {
      var m = msgs[i];
      var row = document.createElement('div'); row.className = 'pzc-row' + (m.n === me ? ' me' : '');
      row.setAttribute('data-srv', m.srv);
      var av = document.createElement('span'); av.className = 'pzc-av'; av.textContent = String(m.n).slice(0, 1).toUpperCase();
      var body = document.createElement('div'); body.className = 'pzc-body';
      var head = document.createElement('div'); head.className = 'pzc-head';
      var badge = document.createElement('span'); badge.className = 'pzc-srv pzc-srv--' + m.srv; badge.textContent = srvLabel(m.srv, true);
      var nm = document.createElement('b'); nm.className = 'pzc-nm'; nm.textContent = m.n;
      var arole = adminRole(m.n), abd = null; if (arole) { nm.classList.add('pz-admin-name'); abd = document.createElement('span'); abd.className = 'pz-admin-badge'; abd.textContent = arole; }
      var tm = document.createElement('span'); tm.className = 'pzc-tm'; tm.textContent = hhmm(m.ts);
      head.appendChild(badge); head.appendChild(nm); if (abd) head.appendChild(abd); head.appendChild(tm);
      var tx = document.createElement('div'); tx.className = 'pzc-tx'; tx.textContent = m.t;
      body.appendChild(head); body.appendChild(tx);
      row.appendChild(av); row.appendChild(body);
      box.appendChild(row);
    }
  }
  function renderChannels() {
    var btns = document.querySelectorAll('[data-pzc-srv]');
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute('data-pzc-srv') === server;
      btns[i].classList.toggle('is-active', on);
      btns[i].setAttribute('aria-selected', on ? 'true' : 'false');
      btns[i].setAttribute('tabindex', on ? '0' : '-1');
    }
    var now = document.getElementById('pzc-now');
    if (now) now.textContent = srvLabel(server);
    var inp = document.getElementById('pzc-input');
    if (inp) {
      inp.placeholder = isEN() ? ('Say something to ' + srvLabel(server) + '… (Enter to send)') : ('对「' + srvLabel(server) + '」说点什么…（按回车发送）');
      inp.setAttribute('aria-label', isEN() ? ('Message to ' + srvLabel(server)) : ('发给 ' + srvLabel(server) + ' 的消息'));
    }
    var box = document.getElementById('pzc-box');
    if (box) { box.setAttribute('data-srv', server); box.className = 'pzc-box pzc-box--' + server; }
    setStatus(T('● 正在连接 ' + srvLabel(server) + ' 频道…', '● Connecting to ' + srvLabel(server) + '…'), false);
  }
  function setServer(next, opts) {
    next = normServer(next);
    if (next === server && !(opts && opts.force)) { renderChannels(); return; }
    server = next;
    try { localStorage.setItem('pz_chat_server', server); localStorage.setItem('pz_terminal_server', server); } catch (e) {}
    var secEl = document.getElementById('worldchat'); if (secEl) secEl.setAttribute('data-srv', server);
    msgs = []; seen = {};
    renderChannels();
    var local = loadLocal(server);
    for (var i = 0; i < local.length; i++) addMsg(local[i], true);
    renderList();
    pull();
  }
  function mount() {
    if (document.getElementById('worldchat')) return;
    server = currentServer();
    msgs = []; seen = {};
    var sec = document.createElement('section');
    sec.id = 'worldchat';
    sec.className = 'pzc-sec';
    sec.setAttribute('data-srv', server);
    sec.innerHTML = [
      '<div class="pzc-wrap">',
      '  <div class="pzc-head">',
      '    <div><div class="pzc-eyebrow">' + T('世界聊天 · 分区服 · 实时', 'WORLD CHAT · BY SERVER · LIVE') + '</div><h2 class="pzc-title">' + T('世界聊天', 'World Chat') + ' <span class="pzc-now" id="pzc-now">' + srvLabel(server) + '</span></h2></div>',
      '    <div class="pzc-status" id="pzc-status">' + T('● 连接频道…', '● Connecting…') + '</div>',
      '  </div>',
      '  <div class="pzc-channels" role="tablist" aria-label="' + T('区服聊天频道', 'Server chat channels') + '">',
      '    <button type="button" class="pzc-chbtn" data-pzc-srv="bao" role="tab" aria-selected="false"><span class="pzc-sdot" aria-hidden="true"></span><span class="pzc-clabel">' + T('一区 · 宝贝一服', 'Zone 1 · Bao Server') + '</span><small>' + T('独立频道', 'separate channel') + '</small></button>',
      '    <button type="button" class="pzc-chbtn" data-pzc-srv="ace" role="tab" aria-selected="false"><span class="pzc-sdot" aria-hidden="true"></span><span class="pzc-clabel">' + T('二区 · 血十字二服', 'Zone 2 · Blood Cross 2') + '</span><small>' + T('独立频道', 'separate channel') + '</small></button>',
      '  </div>',
      '  <p class="pzc-sub">' + T('按区服分开的公共频道：一区（宝贝一服）与二区（血十字二服）各自独立，只显示并能发送到当前所选区服——两服消息不再混在一起。', 'Separate public channels per server: Zone 1 (Bao) and Zone 2 (Blood Cross) each have their own feed — you only see and post to the selected server. Messages from the two servers are never mixed.') + '</p>',
      '  <div class="pzc-box" id="pzc-box" data-srv="' + server + '">',
      '    <div class="pzc-list" id="pzc-list" aria-live="polite"></div>',
      '    <div class="pzc-form">',
      '      <span class="pzc-cur" aria-hidden="true">' + T('发送到', 'To') + ' <b id="pzc-cur">' + srvLabel(server) + '</b></span>',
      '      <input class="pzc-nick" id="pzc-nick" maxlength="16" placeholder="' + T('你的名字', 'Your name') + '" aria-label="' + T('你的名字', 'Your name') + '">',
      '      <input class="pzc-input" id="pzc-input" maxlength="200" placeholder="' + T('说点什么…（按回车发送）', 'Say something… (Enter to send)') + '" aria-label="' + T('聊天内容', 'Message') + '">',
      '      <button class="pzc-send" id="pzc-send" type="button">' + T('发送', 'Send') + '</button>',
      '    </div>',
      '  </div>',
      '</div>'
    ].join('');
    // insert after #lookup if exists, else after #server-live, else before #feed, else append
    var anchor = document.getElementById('lookup') || document.getElementById('server-live') || document.getElementById('feed');
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(sec, anchor.nextSibling);
    else document.body.appendChild(sec);

    var inp = document.getElementById('pzc-input');
    var btn = document.getElementById('pzc-send');
    if (btn) btn.addEventListener('click', send);
    if (inp) inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); send(); } });
    var nk = document.getElementById('pzc-nick');
    if (nk && !nk.value) { var w = whoami(); if (w) nk.value = w; }
    var chbtns = document.querySelectorAll('[data-pzc-srv]');
    for (var ci = 0; ci < chbtns.length; ci++) {
      (function (b) {
        b.addEventListener('click', function () { setServer(b.getAttribute('data-pzc-srv')); });
        b.addEventListener('keydown', function (e) {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            var next = server === 'bao' ? 'ace' : 'bao';
            setServer(next);
            var nb = document.querySelector('[data-pzc-srv="' + next + '"]'); if (nb) { try { nb.focus(); } catch (err) {} }
          }
        });
      })(chbtns[ci]);
    }

    var css = document.createElement('style');
    css.id = 'pzc-css';
    css.textContent = [
      '.pzc-sec{padding:72px 0;position:relative;z-index:2}',
      '.pzc-wrap{max-width:1000px;margin:0 auto;padding:0 22px}',
      '.pzc-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:8px}',
      '.pzc-eyebrow{font-size:11px;letter-spacing:.26em;font-weight:800;color:#c0392b;margin-bottom:8px}',
      '.pzc-title{font-size:clamp(28px,4.5vw,48px);font-weight:900;letter-spacing:-1.2px;margin:0;color:#1d1d1f;display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px}',
      '.pzc-now{display:inline-flex;align-items:center;min-height:30px;padding:3px 12px;border-radius:999px;border:1px solid #1f5a3a;background:#edf7ef;color:#184b2f;font-size:12px;font-weight:800;letter-spacing:.02em;white-space:nowrap}',
      '.pzc-box[data-srv="ace"] ~ .pzc-head .pzc-now,.pzc-sec[data-srv="ace"] .pzc-now{border-color:#b3261e;background:#fdf0ed;color:#8f1b15}',
      '.pzc-status{font-size:12px;color:#6e6e73}',
      '.pzc-sub{color:#6e6e73;font-size:14px;line-height:1.6;margin:0 0 12px}',
      '.pzc-channels{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 14px}',
      '.pzc-chbtn{display:inline-flex;align-items:center;gap:7px;min-height:40px;padding:7px 13px;border-radius:999px;border:1px solid #d7d2c4;background:#fffdf8;color:#3b3a32;font-family:inherit;font-size:12.5px;font-weight:800;cursor:pointer;transition:background .16s,border-color .16s,color .16s,box-shadow .16s;text-align:left}',
      '.pzc-chbtn small{font-size:9.5px;font-weight:600;color:#8a8678;letter-spacing:.02em}',
      '.pzc-chbtn:hover{border-color:#1f5a3a;background:#f6fbf6}',
      '.pzc-chbtn .pzc-sdot{width:8px;height:8px;border-radius:50%;background:#c9c3b3;flex:none}',
      '.pzc-chbtn[data-pzc-srv="bao"] .pzc-sdot{background:#1f5a3a}',
      '.pzc-chbtn[data-pzc-srv="ace"] .pzc-sdot{background:#b3261e}',
      '.pzc-chbtn.is-active[data-pzc-srv="bao"]{background:#eaf5ed;border-color:#1f5a3a;color:#15422b;box-shadow:0 3px 10px rgba(31,90,58,.14)}',
      '.pzc-chbtn.is-active[data-pzc-srv="ace"]{background:#fcefeb;border-color:#b3261e;color:#8f1b15;box-shadow:0 3px 10px rgba(179,38,30,.12)}',
      '.pzc-chbtn:focus-visible{outline:2px solid #1f5a3a;outline-offset:2px}',
      '.pzc-box{border:1px solid #e5e5ea;border-radius:22px;background:#fff;box-shadow:0 14px 40px rgba(20,20,30,.06);overflow:hidden;transition:border-color .2s}',
      '.pzc-box--bao{border-top:3px solid #1f5a3a}',
      '.pzc-box--ace{border-top:3px solid #b3261e}',
      '.pzc-list{max-height:420px;overflow-y:auto;padding:14px 16px;display:flex;flex-direction:column;gap:12px}',
      '.pzc-empty{color:#86868b;font-size:13.5px;text-align:center;padding:28px 0}',
      '.pzc-row{display:flex;gap:10px;align-items:flex-start}',
      '.pzc-av{flex:0 0 34px;width:34px;height:34px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:14px;color:#fff;background:linear-gradient(140deg,#3a5a40,#7f5539)}',
      '.pzc-row[data-srv="ace"] .pzc-av{background:linear-gradient(140deg,#7a2b24,#a8432b)}',
      '.pzc-row.me .pzc-av{background:linear-gradient(140deg,#0071e3,#5e5ce6)}',
      '.pzc-body{flex:1;min-width:0;background:#f5f5f7;border-radius:4px 14px 14px 14px;padding:8px 12px}',
      '.pzc-row.me .pzc-body{background:#eef4ff}',
      '.pzc-head{display:flex;gap:8px;align-items:baseline;margin-bottom:2px;flex-wrap:wrap}',
      '.pzc-nm{font-size:13px;color:#1d1d1f}',
      '.pzc-tm{font-size:11px;color:#86868b}',
      '.pzc-srv{display:inline-flex;align-items:center;min-height:18px;padding:1px 6px;border-radius:5px;font-size:10px;font-weight:800;letter-spacing:.02em;border:1px solid transparent;vertical-align:1px}',
      '.pzc-srv--bao{background:#eaf5ed;color:#1f5a3a;border-color:#b9d8c3}',
      '.pzc-srv--ace{background:#fcefeb;color:#a4231b;border-color:#e7bdb5}',
      '.pzc-tx{font-size:14px;line-height:1.55;color:#1d1d1f;white-space:pre-wrap;overflow-wrap:anywhere}',
      '.pzc-form{display:flex;gap:8px;padding:12px;border-top:1px solid #eef0f2;background:#fafafb;align-items:center;flex-wrap:wrap}',
      '.pzc-cur{flex:0 0 100%;font-size:11px;color:#6e6e73;display:flex;align-items:center;gap:5px}',
      '.pzc-cur b{color:#184b2f}',
      '.pzc-box--ace .pzc-cur b{color:#8f1b15}',
      '.pzc-nick{width:120px;flex:0 0 120px;border:1px solid #d2d2d7;border-radius:12px;padding:10px 12px;font-size:13px;background:#fff;min-height:40px}',
      '.pzc-input{flex:1;min-width:0;border:1px solid #d2d2d7;border-radius:12px;padding:10px 12px;font-size:14px;background:#fff;min-height:40px}',
      '.pzc-send{flex:0 0 auto;border:0;border-radius:12px;padding:10px 18px;font-weight:700;font-size:14px;color:#fff;background:linear-gradient(95deg,#0071e3,#5e5ce6);cursor:pointer;min-height:40px}',
      '.pzc-send:disabled{opacity:.55;cursor:default}',
      '@media(max-width:640px){.pzc-sec{padding:48px 0}.pzc-wrap{padding:0 16px}.pzc-form{flex-wrap:wrap}.pzc-nick{flex:1 1 100%;width:100%}.pzc-input{flex:1 1 auto}.pzc-list{padding:12px}.pzc-chbtn{padding:7px 11px;font-size:12px;min-height:40px}.pzc-chbtn small{display:none}.pzc-now{font-size:11px}}'
    ].join('\n');
    document.head.appendChild(css);

    // load local cache for the selected server + start polling
    renderChannels();
    var local = loadLocal(server);
    for (var i = 0; i < local.length; i++) addMsg(local[i], true);
    renderList();
    pull();
    if (timer) clearInterval(timer);
    timer = setInterval(pull, 6000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
  window.addEventListener('load', function () { if (!document.getElementById('worldchat')) mount(); });
  window.PZChat = { mount: mount, pull: pull, setServer: setServer, getServer: function () { return server; }, topicFor: topicFor };
})();
