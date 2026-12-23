/* pz-feedback.js — 养老鼠服官网 · 留言 / 修改建议
 * 右下/左下悬浮按钮 → 弹层：写留言（昵称可选）→ 提交到公共频道（ntfy pzsite_feedback）→ 所有人可见。
 * 自包含，自动挂载；不依赖其他脚本。
 */
(function () {
  if (window.PZFeedbackLoaded) return;
  window.PZFeedbackLoaded = true;

  var TOPIC = 'pzsite_feedback';
  var API = 'https://push.tchncs.de/' + TOPIC;
  var LIST_KEY = 'pz_feedback_local_v1';
  var items = [];
  var seen = {};
  var open = false;
  var sending = false;
  /* pz-check 2026-12-23：push.tchncs.de 不可达时 TCP 连接会挂起（本机实测 >32s 无失败提示，curl connect 20s 仍未连上）。
   * 给公共频道 fetch 加超时：到点 abort → 走原有 catch → 显示「发送失败…」并保留文字。正常网络下无感。 */
  var PZ_FETCH_TIMEOUT_MS = 8000;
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
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fmt(ts) { var d = new Date(ts); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function who() {
    try {
      if (window.PZ_AUTH && PZ_AUTH.current) { var c = PZ_AUTH.current(); if (c) return c.gameName || (c.email ? String(c.email).split('@')[0] : ''); }
      return localStorage.getItem('pz_chat_nick') || '';
    } catch (e) { return ''; }
  }

  function css() {
    if (document.getElementById('pzf-css')) return;
    var st = document.createElement('style'); st.id = 'pzf-css';
    st.textContent = [
      '.pzf-btn{position:fixed;left:18px;bottom:18px;z-index:990;display:flex;align-items:center;gap:8px;border:0;border-radius:999px;padding:11px 16px;font-size:13px;font-weight:700;color:#fff;background:linear-gradient(95deg,#8a3b2d,#b45309);box-shadow:0 10px 26px rgba(0,0,0,.28);cursor:pointer;font-family:inherit}',
      '.pzf-btn:active{transform:scale(.96)}',
      '.pzf-btn svg{width:16px;height:16px}',
      '.pzf-back{position:fixed;inset:0;z-index:1500;background:rgba(15,18,16,.62);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);display:none;align-items:center;justify-content:center;padding:18px}',
      '.pzf-back.on{display:flex}',
      '.pzf-modal{width:min(540px,100%);max-height:min(82vh,760px);display:flex;flex-direction:column;background:#141816;color:#e8efe9;border:1px solid rgba(255,255,255,.12);border-radius:24px;box-shadow:0 30px 80px rgba(0,0,0,.55);overflow:hidden}',
      '.pzf-head{padding:20px 22px 12px;background:linear-gradient(160deg,#1d2621,#171b18);border-bottom:1px solid rgba(255,255,255,.08)}',
      '.pzf-eyebrow{font-size:10.5px;letter-spacing:.22em;font-weight:800;color:#e2b25a;margin-bottom:6px}',
      '.pzf-title{font-size:24px;font-weight:900;margin:0;letter-spacing:-.4px}',
      '.pzf-sub{font-size:12.5px;color:#9aa79f;line-height:1.6;margin:6px 0 0}',
      '.pzf-x{position:absolute;right:14px;top:12px;width:36px;height:36px;border-radius:50%;border:0;background:rgba(255,255,255,.08);color:#fff;font-size:18px;cursor:pointer}',
      '.pzf-body{padding:14px 20px;overflow-y:auto;flex:1}',
      '.pzf-item{border:1px solid rgba(255,255,255,.09);background:rgba(255,255,255,.035);border-radius:14px;padding:10px 12px;margin-bottom:8px}',
      '.pzf-meta{display:flex;justify-content:space-between;gap:8px;font-size:11.5px;color:#9aa79f;margin-bottom:4px}',
      '.pzf-meta b{color:#dfe8e2}',
      '.pzf-txt{font-size:13.5px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere}',
      '.pzf-empty{color:#8b978f;font-size:13px;text-align:center;padding:18px 0}',
      '.pzf-form{border-top:1px solid rgba(255,255,255,.09);padding:12px 18px 16px;background:#111512}',
      '.pzf-row{display:flex;gap:8px;margin-bottom:8px}',
      '.pzf-nick{width:110px;flex:0 0 110px;border:1px solid rgba(255,255,255,.18);background:#1c221e;color:#e8efe9;border-radius:10px;padding:9px 10px;font-size:12.5px;font-family:inherit}',
      '.pzf-ta{flex:1;min-width:0;height:64px;resize:vertical;border:1px solid rgba(255,255,255,.18);background:#1c221e;color:#e8efe9;border-radius:10px;padding:9px 10px;font-size:13.5px;font-family:inherit;line-height:1.5}',
      '.pzf-send{border:0;border-radius:11px;padding:10px 20px;font-weight:800;font-size:13.5px;color:#1b1308;background:linear-gradient(95deg,#f0c15c,#e2a43c);cursor:pointer;font-family:inherit;width:100%}',
      '.pzf-send:disabled{opacity:.55;cursor:default}',
      '.pzf-tip{font-size:11px;color:#8b978f;margin-top:6px;line-height:1.5}',
      '.pzf-ok{color:#7fe0a5;font-size:12.5px;margin-top:6px;display:none}',
      '@media(max-width:640px){.pzf-btn{left:10px;bottom:10px;padding:9px 10px;font-size:12px;width:42px;height:42px;justify-content:center;border-radius:50%}.pzf-btn>span:last-child{display:none}.pzf-back{padding:10px}.pzf-modal{max-height:86vh}.pzf-row{flex-wrap:wrap}.pzf-nick{flex:1 1 100%;width:100%}}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function addItem(m) {
    if (!m || !m.t) return;
    var key = m.id || (m.ts + '|' + m.n + '|' + m.t);
    if (seen[key]) return;
    seen[key] = 1;
    items.push({ id: key, ts: m.ts || Date.now(), n: String(m.n || T('匿名幸存者', 'Anonymous')), t: String(m.t) });
    items.sort(function (a, b) { return b.ts - a.ts; });
    if (items.length > 100) items = items.slice(0, 100);
  }
  function render() {
    var box = document.getElementById('pzf-list');
    if (!box) return;
    box.textContent = '';
    if (!items.length) {
      var em = document.createElement('div'); em.className = 'pzf-empty';
      em.textContent = T('还没有留言，来提第一条建议吧。', 'No suggestions yet — be the first.');
      box.appendChild(em); return;
    }
    for (var i = 0; i < items.length; i++) {
      var m = items[i];
      var it = document.createElement('div'); it.className = 'pzf-item';
      var meta = document.createElement('div'); meta.className = 'pzf-meta';
      var nm = document.createElement('b'); nm.textContent = m.n;
      var tm = document.createElement('span'); tm.textContent = fmt(m.ts);
      meta.appendChild(nm); meta.appendChild(tm);
      var tx = document.createElement('div'); tx.className = 'pzf-txt'; tx.textContent = m.t;
      it.appendChild(meta); it.appendChild(tx); box.appendChild(it);
    }
  }
  function pull() {
    fetchWithTimeout(API + '/json?poll=1&since=24h', { cache: 'no-store' }, 6000).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status); return r.text();
    }).then(function (txt) {
      var ls = String(txt || '').trim().split('\n').filter(Boolean);
      for (var i = 0; i < ls.length; i++) {
        try {
          var j = JSON.parse(ls[i]);
          if (!j || j.event !== 'message' || !j.message) continue;
          var m = JSON.parse(j.message);
          if (!m || !m.t) continue;
          addItem({ id: j.id, ts: j.time ? j.time * 1000 : m.ts, n: m.n, t: m.t });
        } catch (e) {}
      }
      render();
    }).catch(function () { render(); });
  }
  function loadLocal() {
    try { var a = JSON.parse(localStorage.getItem(LIST_KEY) || '[]'); if (Array.isArray(a)) for (var i = 0; i < a.length; i++) addItem(a[i]); } catch (e) {}
  }
  function saveLocal() { try { localStorage.setItem(LIST_KEY, JSON.stringify(items.slice(0, 50))); } catch (e) {} }

  function submit() {
    var ta = document.getElementById('pzf-text');
    var nk = document.getElementById('pzf-nick');
    if (!ta || sending) return;
    var t = ta.value.trim();
    if (!t) { ta.focus(); return; }
    if (t.length > 500) t = t.slice(0, 500);
    var n = (nk && nk.value.trim()) || who() || T('匿名幸存者', 'Anonymous');
    sending = true;
    var btn = document.getElementById('pzf-send');
    if (btn) { btn.disabled = true; btn.textContent = T('发送中…', 'Sending…'); }
    var local = { id: 'local-' + Date.now(), ts: Date.now(), n: n, t: t };
    var okEl = document.getElementById('pzf-ok');
    if (okEl) okEl.style.display = 'none';
    fetchWithTimeout(API, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ n: n, t: t, ts: local.ts }) }, 8000)
      .then(function (r) {
        if (!r.ok) throw new Error('http ' + r.status);
        ta.value = '';
        sending = false;
        if (btn) { btn.disabled = false; btn.textContent = T('提交留言', 'Send suggestion'); }
        addItem(local); saveLocal(); render();
        if (okEl) { okEl.textContent = T('✓ 已提交，感谢你的建议！', '✓ Sent. Thanks for your feedback!'); okEl.style.color = '#7fe0a5'; okEl.style.display = 'block'; setTimeout(function () { okEl.style.display = 'none'; }, 2500); }
        setTimeout(pull, 500);
      }).catch(function () {
        sending = false;
        if (btn) { btn.disabled = false; btn.textContent = T('提交留言', 'Send suggestion'); }
        if (okEl) { okEl.textContent = T('✗ 发送失败：公共留言板暂时连不上，请稍后重试（文字还在，可再点一次）。', '✗ Send failed: the feedback board is unreachable. Please retry (your text is kept).'); okEl.style.color = '#ff9a8a'; okEl.style.display = 'block'; }
      });
  }

  function toggle(force) {
    var b = document.getElementById('pzf-back');
    if (!b) return;
    open = (typeof force === 'boolean') ? force : !open;
    b.classList.toggle('on', open);
    document.documentElement.style.overflow = open ? 'hidden' : '';
    if (open) { pull(); setTimeout(function () { var ta = document.getElementById('pzf-text'); if (ta && !scaled) ta.focus(); }, 60); }
  }
  var scaled = false;

  function mount() {
    if (document.getElementById('pzf-btn')) return;
    css();
    var btn = document.createElement('button');
    btn.id = 'pzf-btn'; btn.className = 'pzf-btn'; btn.type = 'button';
    btn.setAttribute('aria-label', T('留言建议', 'Leave a suggestion'));
    btn.innerHTML = '<span aria-hidden="true">✎</span><span>' + T('留言建议', 'Feedback') + '</span>';
    btn.addEventListener('click', function () { toggle(true); });
    document.body.appendChild(btn);
    // 手机端首屏先隐藏，滚动后再出现（避免遮挡首屏内容/系统标签）
    (function(){
      try {
        var isSmall = window.matchMedia && window.matchMedia('(max-width:640px)').matches;
        if (!isSmall) return;
        function syncFb(){ btn.style.visibility = (window.scrollY < 180) ? 'hidden' : ''; btn.style.pointerEvents = (window.scrollY < 180) ? 'none' : ''; }
        syncFb();
        window.addEventListener('scroll', syncFb, { passive: true });
      } catch (e) {}
    })();

    var back = document.createElement('div'); back.id = 'pzf-back'; back.className = 'pzf-back'; back.setAttribute('role', 'dialog'); back.setAttribute('aria-modal', 'true'); back.setAttribute('aria-label', T('留言建议', 'Feedback'));
    back.innerHTML = '<div class="pzf-modal" style="position:relative">' +
      '<button class="pzf-x" id="pzf-x" type="button" aria-label="' + T('关闭', 'Close') + '">×</button>' +
      '<div class="pzf-head"><div class="pzf-eyebrow">FEEDBACK · 留言</div><h3 class="pzf-title">' + T('留言 · 修改建议', 'Feedback · Suggestions') + '</h3>' +
      '<p class="pzf-sub">' + T('对官网 / App / 服务器有什么修改建议？写在这里，站长和管理员都会看到。', 'Any suggestions for the site, app or server? Write here — admins will see it.') + '</p></div>' +
      '<div class="pzf-body"><div id="pzf-list"></div></div>' +
      '<div class="pzf-form"><div class="pzf-row">' +
      '<input class="pzf-nick" id="pzf-nick" maxlength="16" placeholder="' + T('昵称（可选）', 'Nickname (optional)') + '">' +
      '<textarea class="pzf-ta" id="pzf-text" maxlength="500" placeholder="' + T('写下你的修改建议…（最多 500 字）', 'Your suggestion… (max 500 chars)') + '"></textarea></div>' +
      '<button class="pzf-send" id="pzf-send" type="button">' + T('提交留言', 'Send suggestion') + '</button>' +
      '<div class="pzf-ok" id="pzf-ok">' + T('✓ 已提交，感谢你的建议！', '✓ Sent. Thanks for your feedback!') + '</div>' +
      '<div class="pzf-tip">' + T('公共留言板，请勿填写密码、证件等隐私信息。', 'Public board — never post passwords or private info.') + '</div></div></div>';
    document.body.appendChild(back);
    var nk = document.getElementById('pzf-nick'); if (nk) nk.value = who() || '';
    document.getElementById('pzf-x').addEventListener('click', function () { toggle(false); });
    back.addEventListener('click', function (e) { if (e.target === back) toggle(false); });
    document.getElementById('pzf-send').addEventListener('click', submit);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && open) toggle(false); });
    loadLocal(); render(); pull();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
  window.addEventListener('load', function () { if (!document.getElementById('pzf-btn')) mount(); });
  window.PZFeedback = { open: function () { toggle(true); }, close: function () { toggle(false); }, pull: pull };
})();
