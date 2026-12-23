/* pz-admin-zones.js — 后台管理中心 · 两大区（官网管理区 / 服务器管理区）+ 留言建议 + 服务器状态/在线玩家
 * 独立于 pz-main.js 的 admin 逻辑：以捕获阶段接管分区切换、留言建议 tab 与服务器区数据；
 * 原有商品管理（pz-shop 注入）、订单、用户、名册、朋友圈、兑换码、站点开关、服务器一键开关保持不变。
 */
(function(){
  'use strict';
  var modal = document.getElementById('adminModal');
  if(!modal) return;
  var dialog = modal.querySelector('.admin-dialog');
  if(!dialog) return;
  var zone = 'site';
  var serverData = null, serverLoadedAt = 0, serverError = '', serverLoading = false, serverTimer = 0;
  var feedbackItems = [], feedbackLoadedAt = 0, feedbackError = '', feedbackLoading = false;
  var openedAt = 0;

  function isEN(){ try{ return localStorage.getItem('pz_lang') === 'en' || document.documentElement.lang === 'en'; }catch(e){ return false; } }
  function T(zh, en){ return isEN() ? en : zh; }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function $(id){ return document.getElementById(id); }
  function pad(n){ return n < 10 ? '0' + n : '' + n; }
  function fmtDT(v, short){
    if(!v) return '—';
    var d = new Date(v); if(isNaN(d.getTime())) return '—';
    var date = (short ? (pad(d.getMonth()+1) + '-' + pad(d.getDate())) : (d.getFullYear() + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate())));
    return date + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function fmtClock(ts){ var d = new Date(ts || Date.now()); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
  function ageMin(v){ if(!v) return 9999; var t = new Date(v).getTime(); return isNaN(t) ? 9999 : (Date.now() - t) / 60000; }
  function bannerText(t){ try{ modal.setAttribute('data-zone', zone); }catch(e){} }
  function setZoneDesc(){
    var d = $('adminZoneDesc');
    if(d) d.textContent = zone === 'server'
      ? T('服务器管理区：查看两服真实状态、发送服务器一键开 / 关占位指令、查看在线地图与在线玩家、管理玩家权限与在线名单，并检查 A2S 数据源与待接入通道。', 'Server management: live status for both servers, one-click start / stop placeholder commands, the online map & players, player permissions and roster, A2S data source and pending integrations.')
      : T('官网管理区：管理网站内容、商品、订单、用户、名册、朋友圈、留言建议与站点开关。服务器管理在右侧分区。', 'Site management: content, products, orders, users, roster, Moments, feedback and site switches. Server management is in the other zone.');
  }
  function sitePanels(){
    return modal.querySelectorAll('[data-admin-panel]');
  }
  function activeSiteTab(){
    var t = modal.querySelector('[data-admin-tab].is-active');
    return t ? t.getAttribute('data-admin-tab') : 'overview';
  }
  function showSiteTab(tab){
    var tabs = modal.querySelectorAll('[data-admin-tab]');
    for(var i = 0; i < tabs.length; i++){
      var on = tabs[i].getAttribute('data-admin-tab') === tab;
      tabs[i].classList.toggle('is-active', on);
      tabs[i].setAttribute('aria-selected', String(on));
      tabs[i].setAttribute('tabindex', on ? '0' : '-1');
    }
    var ps = sitePanels();
    for(var j = 0; j < ps.length; j++){
      ps[j].hidden = ps[j].getAttribute('data-admin-panel') !== tab;
    }
    var ex = $('adminTabExplain');
    if(ex){
      var map = {
        overview: T('总览：注册用户、订单、朋友圈与兑换码的关键数字；下方可直达商品管理与站点开关。', 'Overview: key numbers for users, orders, Moments and codes; shortcuts below open product management and site switches.'),
        users: T('用户：查看全部注册账号、游戏角色、等级 / 击杀 / 感染状态；可在这里解绑角色（只解绑，不删账号）。', 'Users: every registered account, game character, level / kills / infection; unbind a character here without deleting the account.'),
        roster: T('角色候选名单（原玩家名册）：仅作候选提示，任意角色名均可注册 / 绑定（名册校验已关闭）；支持添加 / 移除候选，移除候选不会锁定已绑定账号。', 'Character suggestions (formerly player roster): hints only — any character name can register or bind (roster checks are off). Add / remove suggestions; removing one does not lock a bound account.'),
        orders: T('订单：读取本机 pz_orders 全量（含游戏商店与玩家交易），可查看邮箱、角色、金额、交付码与留言。', 'Orders: all local pz_orders (game store and player trades) with email, character, amount, delivery code and message.'),
        posts: T('朋友圈：审阅并删除本机朋友圈动态；删除会同步清理评论、点赞与 IndexedDB 中的图片 / 视频。', 'Moments: review and delete local posts; comments, likes and IndexedDB photos / videos are removed too.'),
        codes: T('兑换码：生成、复制或移除 PZ-XXXX-XXXX 格式的站内兑换码（保存在本机 pz_admin_codes）。', 'Codes: generate, copy or remove PZ-XXXX-XXXX codes stored locally in pz_admin_codes.'),
        feedback: T('留言建议：只读查看公共留言板 ntfy · pzsite_feedback 与本机缓存 pz_feedback_local_v1；玩家通过官网左下角「留言建议」提交。', 'Feedback: read-only view of the public ntfy channel pzsite_feedback and local cache pz_feedback_local_v1; players submit via the “Feedback” button at the bottom-left.'),
        switches: T('站点开关：用大号开关调整游戏商店 / 股市的维护模式，并显示当前状态；仅对当前浏览器生效。', 'Site switches: large toggles for game store / stock exchange maintenance with live state; applies to this browser only.')
      };
      ex.textContent = map[tab] || '';
    }
  }
  function setZone(next){
    zone = next === 'server' ? 'server' : 'site';
    bannerText(zone);
    var bSite = $('adminZoneSite'), bSrv = $('adminZoneServer');
    if(bSite){ bSite.classList.toggle('is-active', zone === 'site'); bSite.setAttribute('aria-selected', String(zone === 'site')); }
    if(bSrv){ bSrv.classList.toggle('is-active', zone === 'server'); bSrv.setAttribute('aria-selected', String(zone === 'server')); }
    var tabs = modal.querySelector('.admin-tabs');
    var ex = $('adminTabExplain');
    var srvZone = $('adminServerZone');
    setZoneDesc();
    if(zone === 'server'){
      if(tabs) tabs.hidden = true;
      if(ex) ex.hidden = true;
      var ps = sitePanels(); for(var i = 0; i < ps.length; i++) ps[i].hidden = true;
      if(srvZone) srvZone.hidden = false;
      loadAdminServer();
      startServerTimer();
    }else{
      stopServerTimer();
      if(tabs) tabs.hidden = false;
      if(ex) ex.hidden = false;
      if(srvZone) srvZone.hidden = true;
      showSiteTab(activeSiteTab());
      if(activeSiteTab() === 'feedback') loadFeedback(false);
    }
  }
  function startServerTimer(){ stopServerTimer(); serverTimer = setInterval(function(){ if(zone === 'server' && !modal.hidden && !document.hidden) loadAdminServer(); }, 30000); }
  function stopServerTimer(){ if(serverTimer){ clearInterval(serverTimer); serverTimer = 0; } }

  // ---------- server zone ----------
  function openedInfo(s){
    var cfg = window.PZ_OPENED || {};
    var raw = (s && cfg[s.id]) || (window.PZ_OPENED ? '' : ((s && (s.id === 'ace' || s.host === 'ace.mc6.cn')) ? '2026-09-14T23:50:26+08:00' : ''));
    if(!raw) return {value:'—', sub:T('开服日期待补', 'Launch date TBD')};
    var t = new Date(raw);
    if(isNaN(t.getTime())) return {value:'—', sub:T('开服日期待补', 'Launch date TBD')};
    var days = Math.max(0, Math.floor((Date.now() - t.getTime()) / 86400000));
    return {value:T('第 ' + days + ' 天', 'Day ' + days), sub:T('已开服 ' + days + ' 天 · 按开服日估算', 'Opened ' + days + ' days ago · estimated'), opened: fmtDT(raw, false)};
  }
  function srvCard(s, d, offline){
    var name = s && (s.name || (s.id === 'bao' ? '宝贝一服' : s.id === 'ace' ? '血十字二服' : s.id)) || T('未知服务器', 'Unknown server');
    var online = offline || !s || s.online == null ? '—' : String(s.online);
    var max = offline || !s || s.max == null ? '—' : String(s.max);
    var oi = openedInfo(s);
    var players = (!offline && s && Array.isArray(s.players)) ? s.players : [];
    var zPref = s && s.id === 'bao' ? '一区' : (s && s.id === 'ace' ? '二区' : '');
    var chips = players.length ? players.map(function(p){ var n = typeof p === 'string' ? p : (p && (p.name || p.n)) || ''; return n ? '<span class="adm-srv-chip">' + esc((zPref ? zPref + ' · ' : '') + n) + '</span>' : ''; }).join('') : '<span class="adm-srv-no-players">' + T('暂无在线玩家', 'No players online') + '</span>';
    return '<article class="adm-srv-card adm-srv-card--' + (s && s.id === 'ace' ? 'ace' : 'bao') + (offline ? ' is-offline' : '') + '">' +
      '<div class="adm-srv-card-head"><div class="adm-srv-card-name"><span class="adm-srv-card-kicker">KNOX COUNTY · ' + esc(String((s && s.id) || 'srv').toUpperCase()) + '</span><h4>' + esc(name) + '</h4><code>' + esc(offline ? '—' : ((s.host || '—') + ':' + (s.port != null ? s.port : '—'))) + '</code></div><span class="adm-srv-badge ' + (offline ? 'is-offline' : 'is-online') + '">' + (offline ? T('离线', 'Offline') : T('在线', 'Online')) + '</span></div>' +
      '<div class="adm-srv-stats"><div><span>' + T('在线人数', 'Players') + '</span><b>' + esc(online + ' / ' + max) + '</b><small>' + T('A2S 当前在线 / 上限', 'A2S online / max') + '</small></div><div' + (oi.opened ? '' : ' class="is-pending"') + '><span>' + T('游戏内天数', 'In-game days') + '</span><b>' + esc(oi.value) + '</b><small>' + esc(oi.sub) + '</small></div><div><span>' + T('存档时间', 'Save time') + '</span><b>' + esc(offline ? '—' : fmtDT(d && d.updated, false)) + '</b><small>' + T('数据更新（最后数据时间）', 'Data update (last data time)') + '</small></div></div>' +
      '<div class="adm-srv-players"><span class="adm-srv-players-label">' + T('在线名单 · ', 'Players · ') + players.length + '</span><div class="adm-srv-chips">' + chips + '</div></div>' +
      (oi.opened ? '<div class="adm-srv-open">' + T('开服时间：', 'Launched: ') + esc(oi.opened) + '</div>' : '') +
      '</article>';
  }
  function loadAdminServer(){
    if(serverLoading) return;
    serverLoading = true;
    var btn = $('adminServerRefreshBtn'); if(btn){ btn.disabled = true; btn.classList.add('is-loading'); }
    fetch('server-status.json?t=' + Date.now(), {cache:'no-store'}).then(function(r){
      if(!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function(d){
      if(!d || !Array.isArray(d.servers)) throw new Error(T('数据格式不正确', 'Bad data format'));
      serverData = d; serverLoadedAt = Date.now(); serverError = ''; serverLoading = false;
      renderServerZone();
    }).catch(function(err){
      serverError = (err && err.message) ? err.message : T('网络错误', 'network error'); serverLoading = false;
      renderServerZone();
    }).then(function(){
      var btn2 = $('adminServerRefreshBtn'); if(btn2){ btn2.disabled = false; btn2.classList.remove('is-loading'); }
    });
  }
  function renderServerZone(){
    var grid = $('adminSrvGrid');
    if(grid){
      if(!serverData && serverError){
        grid.innerHTML = '<div class="admin-srv-error"><span aria-hidden="true">⚠</span><div><b>' + T('暂时读不到服务器状态', 'Server status unavailable') + '</b><p>' + esc(serverError) + T('；将自动重试，也可以点击「刷新服务器数据」。', '; will retry automatically, or press “Refresh server data”.') + '</p></div></div>';
      }else if(!serverData){
        grid.innerHTML = '<div class="admin-srv-loading">' + T('正在读取 server-status.json…', 'Loading server-status.json…') + '</div>';
      }else{
        var list = Array.isArray(serverData.servers) ? serverData.servers : [];
        var by = {}; list.forEach(function(s){ if(!s) return; if(s.id) by[s.id] = s; if(s.host) by[s.host] = s; });
        var html = '';
        var known = [{id:'bao', name:'宝贝一服'}, {id:'ace', name:'血十字二服'}];
        var seen = {};
        known.forEach(function(c){ var s = by[c.id] || null; seen[c.id] = true; html += srvCard(s || {id:c.id, name:c.name}, serverData, !s); });
        list.forEach(function(s){ if(s && s.id && !seen[s.id]) html += srvCard(s, serverData, false); });
        grid.innerHTML = html;
      }
    }
    // A2S data source status
    var badge = $('adminA2sStatus'), dl = $('adminA2sList'), note = $('adminA2sNote');
    if(dl){
      var age = serverData ? ageMin(serverData.updated) : 9999;
      var label, cls;
      if(serverError && !serverData){ label = T('读取失败 · 稍后重试', 'Read failed · retrying'); cls = 'is-error'; }
      else if(serverError){ label = T('同步失败 · 显示上次数据', 'Sync failed · showing last data'); cls = 'is-warn'; }
      else if(age > 30){ label = T('数据过旧 · 可能 A2S 延迟', 'Stale · A2S may be delayed'); cls = 'is-warn'; }
      else if(age > 10){ label = T('数据延迟', 'Delayed'); cls = 'is-warn'; }
      else { label = T('A2S 实时同步正常', 'A2S live sync OK'); cls = 'is-ok'; }
      if(badge) badge.innerHTML = '<span class="admin-a2s-badge ' + cls + '">' + esc(label) + '</span>';
      var rows = '<dt>' + T('数据源', 'Source') + '</dt><dd>server-status.json</dd>' +
        '<dt>' + T('更新时间', 'Updated') + '</dt><dd>' + esc(serverData ? fmtDT(serverData.updated, false) : '—') + '</dd>' +
        '<dt>' + T('来源', 'Origin') + '</dt><dd>' + esc((serverData && serverData.source) || 'steam-a2s') + '</dd>' +
        '<dt>' + T('本页拉取', 'Fetched here') + '</dt><dd>' + esc(serverLoadedAt ? fmtClock(serverLoadedAt) : '—') + (serverError ? ' · ' + esc(serverError) : '') + '</dd>' +
        '<dt>' + T('刷新方式', 'Refresh') + '</dt><dd>' + T('进入服务器区时读取 · 每 30 秒自动 · 可手动刷新', 'On entering the zone · every 30s · manual refresh') + '</dd>';
      dl.innerHTML = rows;
      if(note) note.textContent = serverError && !serverData
        ? T('A2S 数据源暂时不可用；页面会每 30 秒重试。最近一次成功的服务器状态如仍保留将显示上次结果。', 'A2S source is temporarily unavailable; the page retries every 30s. If a previous result exists it is shown.')
        : T('A2S 当前只提供昵称 / 分数 / 时长；在线人数、名单与更新时间来自 server-status.json。玩家坐标需上报模组（players[].x / y，0–1），当前无坐标者列在「位置待接入」，不虚构位置。', 'A2S currently returns only nickname / score / playtime; counts, roster and updated come from server-status.json. Player coordinates need the reporting Mod (players[].x / y, 0–1); players without coordinates are listed as “position pending” and never plotted.');
    }
    renderPlayerAdmin();
  }

  // ---- 玩家管理 / 权限（站长 + 魔丸邮箱 + 魔丸角色同权；占位请求走 PZServerControl） ----
  var pmPending = null, pmPlayers = [];
  var PM_ACTIONS = {
    clear_inventory: {zh:'清空背包', en:'Clear inventory'},
    kick: {zh:'踢出', en:'Kick'},
    ban: {zh:'封禁', en:'Ban'},
    unban: {zh:'解除封禁', en:'Unban'},
    grant: {zh:'给管理员权限', en:'Grant admin'},
    revoke: {zh:'解除管理员', en:'Revoke admin'}
  };
  var PM_API = {clear_inventory:'requestClearInventory', kick:'requestKick', ban:'requestBan', unban:'requestUnban', grant:'requestGrantAdmin', revoke:'requestRevokeAdmin'};
  function pmActionLabel(a){ var d = PM_ACTIONS[a]; return d ? T(d.zh, d.en) : a; }
  function pmPlayersFromStatus(){
    var out = [];
    if(!serverData || !Array.isArray(serverData.servers)) return out;
    serverData.servers.forEach(function(s){
      if(!s) return;
      var pref = zoneTag(s.id, s.name);
      var arr = Array.isArray(s.players) ? s.players : [];
      arr.forEach(function(p){
        var n = String(typeof p === 'string' ? p : (p && (p.name || p.n)) || '').trim();
        if(!n) return;
        out.push({name:n, serverId:s.id || '', serverName:s.name || '', zone:pref});
      });
    });
    return out;
  }
  function ensurePmPanel(){
    var panel = $('adminPlayerPanel'); if(panel) return panel;
    var modal = $('adminModal'); if(!modal) return null;
    var pendingEl = modal.querySelector('.admin-srv-pending'); if(!pendingEl) return null;
    panel = document.createElement('section'); panel.className = 'admin-srv-panel adm-pm'; panel.id = 'adminPlayerPanel';
    panel.innerHTML =
      '<div class="admin-srv-panel-head"><span class="admin-srv-panel-ico" aria-hidden="true">🛡️</span><div><h3>' + T('玩家管理 / 权限', 'Player management / permissions') + '</h3><p>' + T('在线玩家 → 清空背包 / 踢出 / 封禁 / 解除封禁 / 给管理员权限 / 解除管理员。仅管理员可用；走占位请求通道。', 'Online players → clear inventory / kick / ban / unban / grant admin / revoke admin. Admins only; uses the placeholder request channel.') + '</p></div></div>' +
      '<div class="adm-pm-note"><b>' + T('清空背包说明：', 'Clear inventory: ') + '</b>' + T('PZ B42 控制台没有「清空他人背包」命令（removeitem 只能清自己）；真正执行需游戏内 Admin 面板手动清、停服修改 players.db，或 Lua 管理模组。此处只记录请求（pz_admin_requests · pending），不会立刻清空。', 'PZ Build 42 has no console command to clear another player’s inventory (removeitem only affects yourself). Real execution needs the in-game Admin panel, editing players.db while stopped, or a Lua admin mod. This only records a pending request in pz_admin_requests — nothing is cleared immediately.') + '</div>' +
      '<div class="adm-pm-note"><b>' + T('占位说明：', 'Placeholder: ') + '</b>' + T('真正执行需 RCON / 控制台桥接（待接入）——现为占位请求，只写入本机 pz_server_player_requests，等待服务器同步，不会立刻踢人 / 封禁 / 改权限。', 'real execution needs an RCON / console bridge (not connected yet). These are placeholder requests stored locally in pz_server_player_requests and wait for server sync — nobody is kicked, banned or changed immediately.') + '</div>' +
      '<div class="adm-pm-list" id="adminPmPlayers"></div>' +
      '<div class="adm-pm-confirm" id="adminPmConfirm" hidden>' +
        '<div class="adm-pm-confirm-text" id="adminPmConfirmText"></div>' +
        '<label class="adm-pm-reason-label" for="adminPmReason">' + T('原因（可选，最多 80 字）', 'Reason (optional, max 80 chars)') + '</label>' +
        '<input type="text" id="adminPmReason" class="adm-pm-reason" maxlength="80" autocomplete="off" placeholder="' + esc(T('例如：恶意破坏安全屋 / 违规昵称…', 'e.g. griefing a safehouse / rule-breaking name…')) + '">' +
        '<div class="adm-pm-confirm-actions"><button type="button" class="adm-pm-btn adm-pm-btn--go" id="adminPmConfirmYes" data-pm-confirm="1">' + T('确认发送指令', 'Send command') + '</button><button type="button" class="adm-pm-btn" id="adminPmConfirmNo" data-pm-cancel="1">' + T('取消', 'Cancel') + '</button></div>' +
        '<p class="adm-pm-confirm-note">' + T('二次确认后只记录占位指令，不会立刻真实执行。', 'After confirmation only a placeholder request is recorded — nothing happens immediately.') + '</p>' +
      '</div>' +
      '<div class="adm-pm-msg" id="adminPmMsg" role="status" aria-live="polite"></div>' +
      '<div class="adm-pm-recent-head"><b>' + T('最近指令记录', 'Recent command requests') + '</b><span class="adm-pm-count" id="adminPmCount"></span></div>' +
      '<div class="adm-pm-recent" id="adminPmRecent"></div>';
    pendingEl.parentNode.insertBefore(panel, pendingEl);
    panel.addEventListener('click', function(ev){
      var btn = ev.target && ev.target.closest ? ev.target.closest('[data-pm-action],[data-pm-confirm],[data-pm-cancel]') : null;
      if(!btn || !panel.contains(btn)) return;
      if(btn.hasAttribute('data-pm-action')){
        var idx = parseInt(btn.getAttribute('data-pm-index'), 10);
        var p = pmPlayers[idx]; if(!p) return;
        openPmConfirm(p, btn.getAttribute('data-pm-action'));
      }else if(btn.hasAttribute('data-pm-cancel')){
        closePmConfirm();
      }else if(btn.hasAttribute('data-pm-confirm')){
        submitPmConfirm();
      }
    });
    return panel;
  }
  function openPmConfirm(p, action){
    pmPending = {player:p, action:action};
    var box = $('adminPmConfirm'), txt = $('adminPmConfirmText'), msg = $('adminPmMsg');
    if(!box) return;
    if(txt) txt.innerHTML = T('确认对 ', 'Confirm ') + '<b>' + esc((p.zone ? p.zone + ' · ' : '') + p.name) + '</b>' + (p.serverName ? '（' + esc(p.serverName) + '）' : '') + T(' 执行「', ' — ') + '<b>' + esc(pmActionLabel(action)) + '</b>' + T('」？', '?');
    var reason = $('adminPmReason'); if(reason) reason.value = '';
    if(msg){ msg.textContent = ''; msg.className = 'adm-pm-msg'; }
    box.hidden = false;
    try{ if(reason) reason.focus(); }catch(e){}
  }
  function closePmConfirm(){
    pmPending = null;
    var box = $('adminPmConfirm'); if(box) box.hidden = true;
    var reason = $('adminPmReason'); if(reason) reason.value = '';
  }
  function submitPmConfirm(){
    if(!pmPending) return;
    var p = pmPending.player, action = pmPending.action;
    var reason = $('adminPmReason'); var rsn = reason ? String(reason.value || '').trim().slice(0, 80) : '';
    var api = window.PZServerControl, fn = PM_API[action];
    var res = api && typeof api[fn] === 'function' ? api[fn](p.name, rsn, {serverId:p.serverId, serverName:p.serverName}) : {ok:false, reason:'api'};
    var msg = $('adminPmMsg');
    if(res && res.ok){
      if(msg){ msg.textContent = action === 'clear_inventory' ? T('请求已记录 · 待服务器执行（占位；不会立即清空）', 'Request recorded · pending server execution (placeholder; nothing cleared immediately)') : (T('已发送「', 'Sent “') + pmActionLabel(action) + T('」指令 · 等待服务器同步（占位接口）', '” command · waiting for server sync (placeholder)')); msg.className = 'adm-pm-msg is-ok'; }
      closePmConfirm();
      renderPlayerRequestList();
    }else{
      if(msg){ msg.textContent = T('发送失败，请检查管理员权限或本机存储后重试。', 'Could not send — check admin permission or local storage and try again.'); msg.className = 'adm-pm-msg is-error'; }
    }
  }
  function renderPlayerRequestList(){
    var box = $('adminPmRecent'); if(!box) return;
    var list = window.PZServerControl && typeof window.PZServerControl.getPlayerRequests === 'function' ? window.PZServerControl.getPlayerRequests() : [];
    var count = $('adminPmCount'); if(count) count.textContent = list.length ? T('共 ' + list.length + ' 条 · 显示最近 10 条', list.length + ' total · latest 10') : '';
    if(!list.length){ box.innerHTML = '<div class="adm-pm-empty">' + T('还没有玩家管理指令。点击上方任一玩家的操作按钮，二次确认后会出现在这里。', 'No player-management requests yet. Pick an action above and confirm — it will appear here.') + '</div>'; return; }
    box.innerHTML = list.slice(0, 10).map(function(r){
      var p = r.player || {};
      var z = p.zone || zoneTag(p.serverId, p.serverName);
      var target = (z ? z + ' · ' : '') + (p.name || '—');
      var status = r.action === 'clear_inventory' ? T('请求已记录 · 待服务器执行', 'Request recorded · pending server execution') : T('已发送 · 等待服务器同步', 'Sent · waiting for server sync');
      var who = r.by && r.by !== 'local' ? r.by : T('本机管理员', 'local admin');
      try{ if(r.by && r.by !== 'local' && window.PZAdminTeam){ var rc=window.PZAdminTeam.roleOf(r.by); if(rc) who += ' · ' + admRoleLabel(rc, r.by); } }catch(e){}
      return '<div class="adm-pm-recent-item"><span class="adm-pm-recent-id">' + esc(r.id || '—') + '</span><span class="adm-pm-recent-main"><b>' + esc(pmActionLabel(r.action)) + '</b> · ' + esc(target) + (r.reason ? ' · ' + esc(T('原因：', 'Reason: ') + r.reason) : '') + '<small>' + esc(T('操作人：', 'By: ') + who + ' · ' + fmtDT(r.at, true)) + '</small></span><span class="adm-pm-recent-status">' + esc(status) + '</span></div>';
    }).join('');
  }
  function renderPlayerAdmin(){
    var panel = ensurePmPanel(); if(!panel) return;
    var box = $('adminPmPlayers'); if(!box) return;
    pmPlayers = pmPlayersFromStatus();
    if(!pmPlayers.length){
      box.innerHTML = '<div class="adm-pm-empty">' + T('暂无在线玩家可操作（需 server-status.json 返回在线名单）；请稍候刷新服务器数据。', 'No online players available (server-status.json must return a roster) — refresh server data in a moment.') + '</div>';
    }else{
      box.innerHTML = pmPlayers.map(function(p, i){
        var z = zoneTag(p.serverId, p.serverName);
        return '<div class="adm-pm-player"><div class="adm-pm-who"><b>' + esc((z ? z + ' · ' : '') + p.name) + '</b><small>' + esc(p.serverName || '—') + '</small></div><div class="adm-pm-actions">' +
          ['clear_inventory','kick','ban','unban','grant','revoke'].map(function(a){ return '<button type="button" class="adm-pm-btn adm-pm-btn--' + a + '" data-pm-action="' + a + '" data-pm-index="' + i + '">' + esc(pmActionLabel(a)) + '</button>'; }).join('') +
          '</div></div>';
      }).join('');
    }
    renderPlayerRequestList();
  }

  function zoneTag(serverId, serverName){
    var a = String(serverId || ''), b = String(serverName || '');
    if(a === 'bao' || /宝贝/.test(b)) return isEN() ? 'Zone 1' : '一区';
    if(a === 'ace' || /血十字/.test(b)) return isEN() ? 'Zone 2' : '二区';
    return '';
  }
  // ---------- feedback tab ----------
  function localFeedback(){
    try{ var a = JSON.parse(localStorage.getItem('pz_feedback_local_v1') || '[]'); return Array.isArray(a) ? a : []; }catch(e){ return []; }
  }
  function normFeedback(m, source){
    if(!m || !m.t) return null;
    return {id:m.id || ('fb-' + (m.ts || '') + '-' + String(m.t).slice(0, 12)), ts:m.ts || Date.now(), n:String(m.n || T('匿名幸存者', 'Anonymous')), t:String(m.t), source:source || 'cache'};
  }
  function renderFeedback(){
    var box = $('adminFeedbackList'); if(!box) return;
    var count = $('adminFeedbackCount'); if(count) count.textContent = String(feedbackItems.length);
    var meta = $('adminFeedbackMeta');
    if(meta){
      var parts = [];
      if(feedbackLoading) parts.push(T('正在读取留言…', 'Loading feedback…'));
      else parts.push(feedbackError ? T('公共频道读取失败，显示本机缓存', 'Channel fetch failed — showing local cache') : T('已读取公共频道与本机缓存', 'Loaded from public channel + local cache'));
      if(feedbackLoadedAt) parts.push(T('更新于 ', 'updated ') + fmtClock(feedbackLoadedAt));
      parts.push(feedbackItems.length + T(' 条', ' items'));
      meta.textContent = parts.join(' · ');
    }
    if(!feedbackItems.length){
      box.innerHTML = '<div class="admin-fb-empty"><b>' + T('还没有留言建议', 'No feedback yet') + '</b><p>' + (feedbackError ? T('ntfy 公共频道暂时不可用，本机缓存也为空。稍后点「刷新留言」重试。', 'The ntfy channel is unavailable and local cache is empty. Press “Refresh feedback” to retry.') : T('玩家通过官网左下角「留言建议」提交后会出现在这里（ntfy 公共频道 pzsite_feedback / 本机缓存）。', 'Suggestions submitted via the “Feedback” button at the bottom-left appear here (ntfy pzsite_feedback / local cache).')) + '</p></div>';
      return;
    }
    box.innerHTML = feedbackItems.map(function(m){
      return '<article class="admin-fb-item"><div class="admin-fb-head"><span class="admin-fb-name">✎ ' + esc(m.n) + '</span><span class="admin-fb-meta"><span class="admin-fb-src">' + (m.source === 'ntfy' ? 'ntfy' : T('本机', 'local')) + '</span>' + esc(fmtDT(m.ts, false)) + '</span></div><p class="admin-fb-text">' + esc(m.t) + '</p></article>';
    }).join('');
  }
  function loadFeedback(force){
    if(feedbackLoading) return;
    feedbackLoading = true;
    // local first so the list is instant even if ntfy is slow/unreachable
    var map = {};
    localFeedback().forEach(function(x){ var n = normFeedback(x, 'cache'); if(n && !map[n.id]) map[n.id] = n; });
    if(force){ feedbackLoadedAt = 0; feedbackError = ''; }
    feedbackItems = Object.keys(map).map(function(k){ return map[k]; }).sort(function(a,b){ return b.ts - a.ts; });
    renderFeedback();
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timerId = setTimeout(function(){ try{ if(ctrl) ctrl.abort(); }catch(e){} }, 8000);
    fetch('https://push.tchncs.de/pzsite_feedback/json?poll=1&since=72h', {cache:'no-store', signal: ctrl ? ctrl.signal : undefined}).then(function(r){
      if(!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    }).then(function(txt){
      clearTimeout(timerId);
      var lines = String(txt || '').split(/\n+/);
      var seen = {};
      lines.forEach(function(line){
        if(!line.trim()) return;
        try{
          var j = JSON.parse(line);
          if(!j || j.event !== 'message' || !j.message) return;
          var m = JSON.parse(j.message);
          var n = normFeedback({id:j.id, ts:j.time ? j.time * 1000 : m.ts, n:m.n, t:m.t}, 'ntfy');
          if(n && !map[n.id] && !seen[n.id]){ seen[n.id] = 1; map[n.id] = n; }
        }catch(e){}
      });
      feedbackItems = Object.keys(map).map(function(k){ return map[k]; }).sort(function(a,b){ return b.ts - a.ts; }).slice(0, 80);
      feedbackLoadedAt = Date.now(); feedbackError = ''; feedbackLoading = false;
      renderFeedback();
    }).catch(function(err){
      clearTimeout(timerId);
      feedbackError = (err && err.name === 'AbortError') ? T('超时', 'timeout') : T('网络不可用', 'network error');
      feedbackLoading = false;
      feedbackItems = Object.keys(map).map(function(k){ return map[k]; }).sort(function(a,b){ return b.ts - a.ts; });
      renderFeedback();
    });
  }

  // ---------- events (capture: take over new controls before pz-main's admin handler) ----------
  modal.addEventListener('click', function(e){
    var t = e.target;
    if(t.closest('#adminZoneSite')){ e.preventDefault(); e.stopPropagation(); setZone('site'); return; }
    if(t.closest('#adminZoneServer')){ e.preventDefault(); e.stopPropagation(); setZone('server'); return; }
    if(t.closest('#adminTabFeedback')){
      e.preventDefault(); e.stopPropagation();
      if(zone !== 'site'){ setZone('site'); }
      showSiteTab('feedback');
      loadFeedback(false);
      return;
    }
    if(t.closest('#adminFeedbackRefreshBtn')){ e.preventDefault(); e.stopPropagation(); loadFeedback(true); return; }
    if(t.closest('#adminServerRefreshBtn')){ e.preventDefault(); e.stopPropagation(); loadAdminServer(); return; }
    if(t.closest('#adminRefreshBtn') && zone === 'server'){ e.preventDefault(); e.stopPropagation(); loadAdminServer(); return; }
  }, true);

  // observe admin open/close to reset to website zone and refresh tab counts
  if(typeof MutationObserver !== 'undefined'){
    var mo = new MutationObserver(function(){
      if(!modal.hidden){
        if(Date.now() - openedAt > 250){ openedAt = Date.now(); setZone('site'); }
        loadFeedback(false);
      }else{
        stopServerTimer();
      }
    });
    mo.observe(modal, {attributes:true, attributeFilter:['hidden']});
  }
  window.addEventListener('storage', function(e){
    if(!e || !e.key) return;
    if(e.key === 'pz_feedback_local_v1' && !modal.hidden) loadFeedback(false);
  });
  // prominent feedback entries (nav / mobile / footer / FAQ CTA)
  document.addEventListener('click', function(e){
    var fb = e.target && e.target.closest ? e.target.closest('[data-open-feedback]') : null;
    if(!fb) return;
    e.preventDefault();
    try{
      if(window.PZFeedback && typeof window.PZFeedback.open === 'function'){ window.PZFeedback.open(); return; }
      var b = document.getElementById('pzf-btn'); if(b) b.click();
    }catch(err){}
  }, true);
  // Mobile: keep the floating feedback button out of the hero's first screen (labels/pills/actions),
  // it fades in after scrolling past the hero. Other fixed install controls are owned by pz-app.
  function syncFeedbackFabHero(){
    try{
      var hero = document.querySelector('.hero');
      var near = false;
      if(hero){ var r = hero.getBoundingClientRect(); near = r.bottom > Math.min(160, window.innerHeight * 0.25); }
      document.body.classList.toggle('pzf-near-hero', near);
    }catch(e){}
  }
  window.addEventListener('scroll', syncFeedbackFabHero, {passive:true});
  window.addEventListener('resize', syncFeedbackFabHero);
  document.addEventListener('DOMContentLoaded', syncFeedbackFabHero);
  syncFeedbackFabHero();

  // ---- 管理员设备绑定（pz_admin_devices；站长/魔丸各自列表；首次登录自动绑定；isAdmin 仅绑定设备生效） ----
  var DEVICE_OWNER_MAIL = '3876358890@qq.com', DEVICE_PATRON_MAIL = '863377349@qq.com';
  function deviceLabel(email){ try{ if(window.PZAdminTeam){ var c=window.PZAdminTeam.roleOf(email); if(c) return T(c==='owner'?'站长':(c==='patron'?'魔丸 / 腐竹':'管理员'), c==='owner'?'Owner':(c==='patron'?'Patron':'Admin')); } }catch(e){} return email === DEVICE_OWNER_MAIL ? T('站长', 'Owner') : (email === DEVICE_PATRON_MAIL ? T('魔丸 / 腐竹', 'Patron') : T('管理员', 'Admin')); }
  function ensureDevicePanel(){
    var panel = $('adminDevicePanel'); if(panel) return panel;
    var host = $('adminPanelOverview'); if(!host) return null;
    panel = document.createElement('section'); panel.className = 'admin-device-panel adm-pm'; panel.id = 'adminDevicePanel';
    panel.innerHTML =
      '<div class="admin-srv-panel-head"><span class="admin-srv-panel-ico" aria-hidden="true">🔐</span><div><h3>' + T('设备管理 / 管理员设备绑定', 'Devices / admin device binding') + '</h3><p>' + T('管理员账号只能在已绑定的设备上登录；管理员设备列表各自独立维护（站长 / 魔丸互不影响）；普通用户不受影响。', 'Admin accounts can sign in only on their bound devices. Each admin keeps an independent device list (Owner / Patron do not affect each other); normal users are unaffected.') + '</p></div></div>' +
      '<div class="admin-device-note">' + T('自动绑定：管理员首次在某设备登录（QQ / 魔丸免密或密码登录）时，会自动把该设备登记进该管理员的设备列表，无需操作；之后该邮箱从别的未登记设备登录会被拒绝（提示「该管理员账号已绑定其他设备，无法在本设备登录」）。当前设备所有者与登录账号仅作显示；后台「设备」区可授权本设备 / 输入设备号授权 / 解绑其他设备。', 'Auto-binding: the first time an admin signs in on a device (QQ / patron passwordless or password login), that device is silently added to that admin\'s device list. Later sign-ins for the same email from any other unregistered device are rejected (“This admin account is bound to another device…”). Use this panel to authorize this device, authorize another device ID, or unbind other devices.') + '</div>' +
      '<div class="admin-device-info" id="adminDeviceInfo"></div>' +
      '<div class="admin-device-rows" id="adminDeviceRows"></div>' +
      '<div class="admin-device-add"><label for="adminDeviceEmail">' + T('授权其他设备号', 'Authorize another device ID') + '</label><select id="adminDeviceEmail" class="admin-device-select"></select><input type="text" id="adminDeviceInput" class="admin-device-input" maxlength="48" placeholder="PZDEV-XXXXXX" autocomplete="off" spellcheck="false"><button type="button" class="admin-device-btn admin-device-btn--primary" id="adminDeviceAddBtn" data-dev-add="1">' + T('授权设备', 'Authorize device') + '</button></div>' +
      '<p class="admin-device-msg" id="adminDeviceMsg" role="status" aria-live="polite"></p>';
    var extra = $('adminOverviewExtra'); if(extra && extra.parentNode === host) host.insertBefore(panel, extra.nextSibling); else host.appendChild(panel);
    panel.addEventListener('click', function(ev){
      var btn = ev.target && ev.target.closest ? ev.target.closest('[data-dev-auth-current],[data-dev-unbind],[data-dev-add]') : null;
      if(!btn) return;
      var api = window.PZDeviceAdmin; if(!api) return;
      var res, msg = '';
      if(btn.hasAttribute('data-dev-auth-current')){
        var em = btn.getAttribute('data-dev-auth-current');
        res = api.authorizeCurrent(em);
        msg = res && res.ok ? T('已授权本设备（', 'Authorized this device for ') + deviceLabel(em) + T('）', ')') : T('授权失败，请稍后重试。', 'Could not authorize — try again.');
      }else if(btn.hasAttribute('data-dev-unbind')){
        var e2 = btn.getAttribute('data-dev-unbind'), d2 = btn.getAttribute('data-device');
        res = api.unbindDevice(e2, d2);
        msg = res && res.ok ? T('已解绑设备 ', 'Unbound device ') + d2 + T('（不影响本设备）', ' (this device is unaffected)') : T('解绑失败，请稍后重试（本设备不可解绑）。', 'Could not unbind — try again (the current device cannot be unbound).');
      }else if(btn.hasAttribute('data-dev-add')){
        var sel = $('adminDeviceEmail'), inp = $('adminDeviceInput');
        var e3 = sel ? sel.value : '', d3 = inp ? String(inp.value || '').trim() : '';
        res = api.authorizeDevice(e3, d3);
        if(res && res.ok){ msg = T('已授权设备号 ', 'Authorized device ID ') + d3 + T(' 给 ', ' for ') + deviceLabel(e3); if(inp) inp.value = ''; }
        else msg = T('设备号格式不正确（4–48 位字母/数字/-/_/:/.），请检查后重试。', 'Invalid device ID (4–48 letters/digits/-/_/:/. ) — check and try again.');
      }
      renderDevicePanel();
      setDeviceMsg(msg, !!(res && res.ok));
    });
    return panel;
  }
  function setDeviceMsg(text, ok){
    var m = $('adminDeviceMsg'); if(!m) return;
    m.textContent = text || ''; m.className = 'admin-device-msg' + (text ? (ok ? ' is-ok' : ' is-error') : '');
  }
  function renderDevicePanel(){
    if(!$('adminDevicePanel')){ if(!ensureDevicePanel()) return; }
    var api = window.PZDeviceAdmin; if(!api) return;
    var st = null; try{ st = api.getState(); }catch(e){}
    if(!st) return;
    var info = $('adminDeviceInfo');
    if(info){
      info.innerHTML = '<span class="admin-device-kv"><small>' + T('当前设备号', 'Current device ID') + '</small><code id="adminDeviceId">' + esc(st.deviceId || '—') + '</code></span>' +
        '<span class="admin-device-kv"><small>' + T('设备所有者', 'Device owner') + '</small><b>' + esc(st.owner || T('未绑定', 'Unbound')) + '</b></span>' +
        '<span class="admin-device-kv"><small>' + T('当前登录', 'Signed in as') + '</small><b>' + esc(st.currentEmail || T('未登录', 'Not signed in')) + '</b></span>' +
        '<span class="admin-device-kv"><small>' + T('管理员权限', 'Admin access') + '</small><b class="' + (st.isAdmin ? 'is-ok' : 'is-no') + '">' + (st.isAdmin ? T('已启用（本设备已绑定）', 'Enabled (device bound)') : T('未启用', 'Disabled')) + '</b></span>';
    }
    var rows = $('adminDeviceRows');
    if(rows){
      rows.innerHTML = (st.admins || []).map(function(row){
        var hasCurrent = (row.devices || []).some(function(d){ return d.current; });
        var chips = (row.devices || []).length ? row.devices.map(function(d){
          return '<span class="admin-device-chip' + (d.current ? ' is-current' : '') + '">' + (d.current ? '<span class="admin-device-self">' + T('本设备', 'This device') + '</span>' : '') + '<code>' + esc(d.id) + '</code>' + (!d.current ? '<button type="button" class="admin-device-unbind" data-dev-unbind="' + esc(row.email) + '" data-device="' + esc(d.id) + '" title="' + esc(T('解绑其他设备', 'Unbind another device')) + '">' + T('解绑', 'Unbind') + '</button>' : '') + '</span>';
        }).join('') : '<span class="admin-device-empty">' + T('尚未绑定设备（该管理员首次登录时自动绑定）', 'No device bound yet (auto-binds on this admin\'s first sign-in)') + '</span>';
        return '<div class="admin-device-row"><div class="admin-device-head"><span class="admin-device-label">' + esc(deviceLabel(row.email)) + '</span><code>' + esc(row.email) + '</code><span class="admin-device-state' + (hasCurrent ? ' is-on' : '') + '">' + (hasCurrent ? T('本机已授权', 'This device authorized') : T('本机未登记', 'This device not listed')) + '</span></div><div class="admin-device-chips">' + chips + '</div><div class="admin-device-row-actions"><button type="button" class="admin-device-btn admin-device-btn--primary" data-dev-auth-current="' + esc(row.email) + '"' + (hasCurrent ? ' disabled' : '') + '>' + (hasCurrent ? T('本设备已授权', 'This device authorized') : T('授权本设备', 'Authorize this device')) + '</button></div></div>';
      }).join('');
    }
    var sel = $('adminDeviceEmail');
    if(sel){
      var prev = sel.value;
      sel.innerHTML = (st.admins || []).map(function(row){ return '<option value="' + esc(row.email) + '">' + esc(deviceLabel(row.email) + ' · ' + row.email) + '</option>'; }).join('');
      if(prev) sel.value = prev;
    }
    try{ renderTeamPanel(); }catch(e){}
  }
  /* ===== v22 管理员团队（多管理员）：名单 / 添加 / 移除 / 操作记录 ===== */
  function admRoleLabel(code, email){
    if(!code && window.PZAdminTeam){ try{ code = window.PZAdminTeam.roleOf(email); }catch(e){} }
    return code === 'owner' ? T('站长', 'Owner') : (code === 'patron' ? T('魔丸 / 腐竹', 'Patron') : T('管理员', 'Admin'));
  }
  function admTeamMsg(text, ok){ var m=$('admTeamMsg'); if(!m) return; m.textContent=text||''; m.className='admin-device-msg adm-team-msg'+(text?(ok?' is-ok':' is-error'):''); }
  function ensureTeamPanel(){
    var panel=$('adminTeamPanel'); if(panel) return panel;
    var host=$('adminPanelOverview'); if(!host) return null;
    panel=document.createElement('section'); panel.className='admin-device-panel adm-pm adm-team-panel'; panel.id='adminTeamPanel';
    panel.innerHTML=
      '<div class="admin-srv-panel-head"><span class="admin-srv-panel-ico" aria-hidden="true">👥</span><div><h3 id="admTeamTitle">' + T('管理员团队 / 多管理员', 'Admin team / multiple admins') + '</h3><p>' + T('可添加 / 移除本机管理员，所有管理员同权：玩家管理（清空背包 / 踢人 / 封禁 / 给物品等占位请求）、公告、内容、商店 / 股市 / 站点开关、设备授权与管理员名单。', 'Add or remove local admins — all admins share the same powers: player management (clear inventory / kick / ban / give items placeholder requests), notices, content, shop / stocks / site switches, device authorization and the admin roster.') + '</p></div></div>' +
      '<div class="admin-device-note">' + T('说明：名单与操作记录保存在本机 localStorage（pz_admin_emails / pz_admin_requests / pz_server_player_requests）；同一浏览器切换账号即可验证。跨设备共享管理员名单 / 共享操作记录需要云同步，属后续能力。核心两位（站长 / 魔丸）不可移除；新增管理员首次在设备登录时自动绑定该设备，之后按设备绑定；移除即时生效（并从管理员设备表清理）。', 'Note: roster & operation records live in this browser (localStorage: pz_admin_emails / pz_admin_requests / pz_server_player_requests); switch accounts in the same browser to test. Cross-device roster / record sharing requires cloud sync (future). The two core admins (Owner / Patron) cannot be removed. A new admin is auto-bound to the first device they sign in on, then device-bound; removal takes effect immediately (and clears their device entry).') + '</div>' +
      '<div class="adm-team-list" id="admTeamList" role="list"></div>' +
      '<form class="adm-team-add" id="admTeamAddForm" novalidate><label for="admTeamEmail">' + T('添加管理员（QQ 邮箱，5–11 位数字@qq.com）', 'Add admin (QQ email, 5–11 digits@qq.com)') + '</label><input id="admTeamEmail" class="admin-device-input adm-team-input" type="email" inputmode="email" maxlength="60" placeholder="123456789@qq.com" autocomplete="off" spellcheck="false"><button type="submit" class="admin-device-btn admin-device-btn--primary adm-team-addbtn" id="admTeamAddBtn">' + T('添加管理员', 'Add admin') + '</button></form>' +
      '<p class="admin-device-msg adm-team-msg" id="admTeamMsg" role="status" aria-live="polite"></p>' +
      '<div class="adm-team-log"><h4>' + T('最近管理操作', 'Recent admin operations') + ' <small>' + T('含管理员身份 / 角色 · 占位请求不表示已执行', 'shows admin identity / role · placeholder requests are not executed') + '</small></h4><div id="admTeamLog" class="adm-team-loglist"></div></div>';
    var dev=$('adminDevicePanel'); if(dev && dev.parentNode===host) host.insertBefore(panel, dev.nextSibling); else { var extra=$('adminOverviewExtra'); if(extra && extra.parentNode===host) host.insertBefore(panel, extra.nextSibling); else host.appendChild(panel); }
    panel.addEventListener('submit', function(ev){
      if(!ev.target || ev.target.id!=='admTeamAddForm') return;
      ev.preventDefault();
      var inp=$('admTeamEmail'); var val=inp?inp.value:''; var api=window.PZAdminTeam;
      if(!api){ admTeamMsg(T('多管理员模块未加载，请刷新重试。','Admin team module unavailable — reload and retry.'), false); return; }
      var res=api.add(val);
      if(res && res.ok){ if(inp) inp.value=''; admTeamMsg(T('已添加管理员：','Admin added: ')+res.email+T('。该邮箱首次登录会自动绑定本设备；同权进入后台。',' — their first sign-in binds this device; full admin access.'), true); renderTeamPanel(); renderDevicePanel(); try{ document.dispatchEvent(new CustomEvent('pz-admin-team:change',{detail:{action:'add',email:res.email}})); }catch(e){} }
      else { var reason=res&&res.reason; admTeamMsg(reason==='format'?T('QQ 邮箱格式不正确（需 5–11 位数字@qq.com，例如 123456789@qq.com）。','Invalid QQ email (5–11 digits@qq.com, e.g. 123456789@qq.com).'):(reason==='exists'?T('该邮箱已在管理员名单中。','This email is already an admin.'):(reason==='forbidden'?T('无权限：仅管理员可添加。','Forbidden — admins only.'):T('添加失败，请检查本机存储后重试。','Could not add — check local storage and retry.'))), false); }
    });
    panel.addEventListener('click', function(ev){
      var btn=ev.target && ev.target.closest ? ev.target.closest('[data-team-remove]') : null; if(!btn) return;
      var e=btn.getAttribute('data-team-remove'); var api=window.PZAdminTeam; if(!api) return;
      if(!window.confirm(T('确认移除管理员 ','Remove admin ')+e+T(' ？移除后该邮箱立即失去后台权限（核心两位不可移除）。',' ? They will immediately lose admin access (core admins cannot be removed).'))) return;
      var res=api.remove(e);
      if(res && res.ok){ admTeamMsg(T('已移除管理员：','Admin removed: ')+e, true); renderTeamPanel(); renderDevicePanel(); try{ document.dispatchEvent(new CustomEvent('pz-admin-team:change',{detail:{action:'remove',email:e}})); }catch(e2){} }
      else { var reason=res&&res.reason; admTeamMsg(reason==='core'?T('核心管理员（站长 / 魔丸）不可移除。','Core admins (Owner / Patron) cannot be removed.'):(reason==='self'?T('不能移除当前登录的管理员账号。','You cannot remove the currently signed-in admin.'):(reason==='forbidden'?T('无权限：仅管理员可移除。','Forbidden — admins only.'):T('移除失败，请稍后重试。','Could not remove — try again.'))), false); }
    });
    return panel;
  }
  function renderTeamPanel(){
    var api=window.PZAdminTeam; if(!api) return;
    if(!$('adminTeamPanel')){ if(!ensureTeamPanel()) return; }
    var list=[]; try{ list=api.list(); }catch(e){}
    var box=$('admTeamList');
    if(box){ box.innerHTML=list.map(function(r){
      var role=admRoleLabel(r.role,r.email);
      var rm='';
      if(r.core){ rm='<span class="adm-team-lock">'+T('核心 · 不可移除','Core · locked')+'</span>'; }
      else if(r.isSelf){ rm='<button type="button" class="admin-device-btn adm-team-remove" disabled title="'+esc(T('不能移除当前登录账号','Cannot remove the signed-in account'))+'">'+T('当前账号','Current')+'</button>'; }
      else { rm='<button type="button" class="admin-device-btn adm-team-remove" data-team-remove="'+esc(r.email)+'" aria-label="'+esc(T('移除管理员 ','Remove admin ')+r.email)+'">'+T('移除','Remove')+'</button>'; }
      return '<div class="adm-team-row" role="listitem" data-team-email="'+esc(r.email)+'"><span class="adm-team-av" aria-hidden="true">'+(r.role==='owner'?'👑':(r.role==='patron'?'🎖️':'🛡️'))+'</span><div class="adm-team-main"><div class="adm-team-top"><span class="adm-team-role adm-team-role--'+(r.role||'admin')+'">'+esc(role)+'</span><b class="adm-team-email">'+esc(r.email)+'</b>'+(r.current?'<span class="adm-team-self">'+T('当前登录','signed in')+'</span>':'')+'</div><div class="adm-team-sub"><span>'+T('绑定设备','Devices')+'：<b>'+r.deviceCount+'</b></span>'+(r.currentDevice?'<span class="adm-team-curdev">'+T('本设备已绑定','this device bound')+'</span>':(r.deviceCount? '' : '<span class="adm-team-nodev">'+T('尚未绑定（首次登录自动绑定）','not bound yet (auto-binds on first sign-in)')+'</span>'))+(r.dynamic?'<span class="adm-team-dyn">'+T('本机新增','local')+'</span>':'')+'</div></div>'+rm+'</div>';
    }).join(''); }
    // operation log
    var logBox=$('admTeamLog');
    if(logBox){
      var rows=[]; var seen={};
      function pushRow(r, src){ if(!r || typeof r!=='object') return; var at=r.at||r.ts||r.time||''; var actor=r.admin||r.by||r.actor||r.email||''; var target=r.target||((r.player&&r.player.name)||r.name||r.playerName||''); var act=r.type||r.action||r.kind||''; var st=r.status||''; if(!actor && !act) return; var k=[at,actor,act,target].join('|'); if(seen[k]) return; seen[k]=1; rows.push({at:at,actor:actor,role:r.adminRole||(window.PZAdminTeam?PZAdminTeam.roleOf(actor):''),target:target,act:act,status:st,placeholder:r.placeholder!==false,src:src}); }
      try{ var ar=JSON.parse(localStorage.getItem('pz_admin_requests')||'[]'); if(Array.isArray(ar)) ar.forEach(function(r){ pushRow(r,'admin'); }); }catch(e){}
      try{ var pr=JSON.parse(localStorage.getItem('pz_server_player_requests')||'[]'); if(Array.isArray(pr)) pr.forEach(function(r){ pushRow(r,'player'); }); }catch(e){}
      try{ var cr=JSON.parse(localStorage.getItem('pz_server_control_requests')||'[]'); if(Array.isArray(cr)) cr.forEach(function(r){ if(!r.by && !r.admin) return; pushRow(r,'control'); }); }catch(e){}
      rows.sort(function(a,b){ var ta=a.at?new Date(a.at).getTime():0, tb=b.at?new Date(b.at).getTime():0; return tb-ta; });
      var actZh={clear_inventory:'清空背包',kick:'踢出',ban:'封禁',unban:'解除封禁',grant:'给管理员权限',revoke:'解除管理员',start:'启动服务器',stop:'关闭服务器'};
      var actEn={clear_inventory:'Clear inventory',kick:'Kick',ban:'Ban',unban:'Unban',grant:'Grant admin',revoke:'Revoke admin',start:'Start server',stop:'Stop server'};
      function actLabel(x){ return IS_EN_FN() ? (actEn[x]||x||'操作') : (actZh[x]||x||'操作'); }
      function stLabel(s){ if(s==='pending') return T('请求已记录 · 待服务器执行','Recorded · pending server execution'); if(s==='sent') return T('已发送 · 等待服务器同步','Sent · waiting for server sync'); return s||T('占位记录','placeholder'); }
      logBox.innerHTML = rows.length ? rows.slice(0,12).map(function(r){
        var who=r.actor; var rl=r.role; var role=rl?admRoleLabel(rl,who):(who?T('管理员（名单外/已移除）','Admin (not listed / removed)'):T('未知','Unknown'));
        var t=fmtDateTime(r.at);
        return '<div class="adm-team-logrow"><div class="adm-team-logmain"><b>'+esc(actLabel(r.act))+'</b>'+(r.target?' · '+esc(r.target):'')+'<small><span class="adm-team-logwho">'+esc(who||'—')+'</span><span class="adm-team-role adm-team-role--'+(rl||'admin')+'">'+esc(role)+'</span> · '+esc(t)+'</small></div><span class="adm-team-logstatus">'+esc(stLabel(r.status))+'</span></div>';
      }).join('') : '<div class="admin-device-empty adm-team-logempty">'+T('还没有管理操作记录。添加 / 移除管理员、清空背包、踢人、封禁等动作会记录在这里，并显示操作管理员。','No admin operations yet. Adding/removing admins, clearing inventory, kick/ban etc. are recorded here with the acting admin.')+'</div>';
    }
  }
  function IS_EN_FN(){ try{ return localStorage.getItem('pz_lang')==='en' || document.documentElement.lang==='en'; }catch(e){ return false; } }
  function fmtDateTime(iso){ try{ var d=new Date(iso); if(isNaN(d.getTime())) return iso||'—'; return (d.getMonth()+1)+'-'+String(d.getDate()).padStart(2,'0')+' '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); }catch(e){ return iso||'—'; } }
  function initAdminTeamPanel(){
    try{ ensureTeamPanel(); renderTeamPanel(); }catch(e){}
    document.addEventListener('pz-admin-team:change', function(){ setTimeout(renderTeamPanel, 60); });
    document.addEventListener('pz-server-player:change', function(){ setTimeout(renderTeamPanel, 80); });
    document.addEventListener('pz-auth-change', function(){ setTimeout(renderTeamPanel, 100); });
  }
  initAdminTeamPanel();
  function initAdminDevicePanel(){
    try{ ensureDevicePanel(); renderDevicePanel(); }catch(e){}
    var ae = $('adminNavBtn'); if(ae){ ae.addEventListener('click', function(){ setTimeout(renderDevicePanel, 350); setTimeout(renderDevicePanel, 1200); }); }
    document.addEventListener('click', function(ev){ if(ev.target && ev.target.closest && ev.target.closest('#adminTabOverview,#adminZoneSite,#adminRefreshBtn')){ setTimeout(renderDevicePanel, 220); } }, true);
    document.addEventListener('pz-auth-change', function(){ setTimeout(renderDevicePanel, 80); });
    var modalEl = $('adminModal');
    if(modalEl && window.MutationObserver){ try{ new MutationObserver(function(){ if(!modalEl.hidden) setTimeout(renderDevicePanel, 150); }).observe(modalEl, {attributes:true, attributeFilter:['hidden']}); }catch(e){} }
  }
  initAdminDevicePanel();

  // ---- 全站刷新按钮：桌面顶栏 + 手机菜单 + hero/实时在线小按钮（地图卡已有 srvmapRefresh） ----
  var refreshBusy = false, refreshToastTimer = 0;
  function showRefreshToast(text){
    var el = $('pzRefreshToast');
    if(!el){ el = document.createElement('div'); el.id = 'pzRefreshToast'; el.className = 'pz-refresh-toast'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); document.body.appendChild(el); }
    el.textContent = text || T('已刷新', 'Refreshed');
    el.classList.add('is-on');
    clearTimeout(refreshToastTimer);
    refreshToastTimer = setTimeout(function(){ el.classList.remove('is-on'); }, 1700);
  }
  function triggerPageRefresh(ev){
    if(ev && ev.preventDefault) ev.preventDefault();
    if(refreshBusy) return;
    refreshBusy = true;
    var btns = document.querySelectorAll('[data-page-refresh]');
    for(var i = 0; i < btns.length; i++){ btns[i].classList.add('is-spinning'); btns[i].setAttribute('aria-busy', 'true'); }
    try{ sessionStorage.setItem('pz_refresh_flash', String(Date.now())); }catch(e){}
    setTimeout(function(){
      showRefreshToast(T('已刷新', 'Refreshed'));
      setTimeout(function(){ try{ location.reload(); }catch(e){} }, 420);
    }, 600);
  }
  function buildRefreshButton(kind){
    var b = document.createElement('button');
    b.type = 'button';
    b.className = kind === 'nav' ? 'nav-refresh' : (kind === 'mini' ? 'refresh-mini refresh-inline' : 'mobile-refresh-btn');
    b.setAttribute('data-page-refresh', '');
    b.setAttribute('aria-label', T('刷新页面数据', 'Refresh page data'));
    b.setAttribute('title', T('刷新页面数据', 'Refresh page data'));
    b.innerHTML = '<span class="refresh-ico" aria-hidden="true">↻</span><span class="refresh-label">' + (kind === 'mobile' ? T('刷新页面数据', 'Refresh page data') : T('刷新', 'Refresh')) + '</span>';
    return b;
  }
  function injectRefreshControls(){
    try{
      if(!document.querySelector('[data-page-refresh]')){
        var nav = $('navAccount');
        if(nav){ var nb = buildRefreshButton('nav'); var lt = $('langToggle'); if(lt && lt.parentNode === nav) nav.insertBefore(nb, lt); else nav.insertBefore(nb, nav.firstChild); }
        var mn = $('mobileNav');
        if(mn) mn.appendChild(buildRefreshButton('mobile'));
        var mini = document.querySelector('.hero-srv-mini');
        if(mini && mini.parentNode){ var hb = buildRefreshButton('mini'); hb.classList.add('refresh-inline--hero'); mini.parentNode.insertBefore(hb, mini.nextSibling); }
        if(document.getElementById('server-live')){ var sub = document.querySelector('.submast-in'); if(sub && !sub.querySelector('[data-page-refresh]')){ var lb = buildRefreshButton('mini'); lb.classList.add('refresh-inline--mast'); sub.insertBefore(lb, sub.lastElementChild || null); } }
      }
      try{
        var f = sessionStorage.getItem('pz_refresh_flash');
        if(f){ sessionStorage.removeItem('pz_refresh_flash'); if(Date.now() - parseInt(f, 10) < 8000) setTimeout(function(){ showRefreshToast(T('已刷新', 'Refreshed')); }, 180); }
      }catch(e){}
    }catch(e){}
  }
  document.addEventListener('click', function(ev){ var b = ev.target && ev.target.closest ? ev.target.closest('[data-page-refresh]') : null; if(!b) return; triggerPageRefresh(ev); }, true);
  injectRefreshControls();

  // ---- 简化导航：桌面顶栏 6 项 / 手机菜单 6 项 + 可折叠「更多」 / 页脚精简 ----
  var SIMPLE_NAV = [
    {t:'首页', h:'index.html', ext:false},
    {t:'服务器', h:'live.html', ext:true},
    {t:'攻略', h:'guides.html', ext:true},
    {t:'终端', h:'terminal.html', ext:true},
    {t:'商店', h:'shop.html', ext:true},
    {t:'股市', h:'stocks.html', ext:true}
  ];
  var SIMPLE_MORE = [
    {t:'鼠服终端', h:'terminal.html'}, {t:'服务器地址 / 规则', h:'index.html#servers'}, {t:'实时在线', h:'live.html'}, {t:'在线地图', h:'live.html#server-map'},
    {t:'玩家查询', h:'live.html#lookup'}, {t:'世界聊天', h:'index.html#worldchat'}, {t:'玩家朋友圈', h:'feed.html'},
    {t:'常见问题', h:'index.html#faq'}, {t:'模组清单', h:'index.html#mods'}, {t:'生存指南', h:'index.html#guide'},
    {t:'手机官网 / 安装 App', h:'mobile-app.html'}, {t:'iOS App', h:'ios-app.html'}
  ];
  function navAnchor(item, cls){
    var a = document.createElement('a');
    a.href = item.h; a.textContent = item.t;
    // v16：全站内部链接（含手机菜单/更多）统一同一窗口打开；仅真正外部链接保留新窗口
    if(item.h.indexOf('http') === 0 && !/pzsite\.surge\.sh|localhost|127\.0\.0\.1/i.test(item.h)){ a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    if(cls) a.className = cls;
    return a;
  }
  function simplifyNavigation(){
    try{
      var navLinks = document.querySelector('.site-header .nav-links');
      if(navLinks && !navLinks.getAttribute('data-simple')){
        navLinks.innerHTML = ''; navLinks.setAttribute('data-simple','1');
        for(var i = 0; i < SIMPLE_NAV.length; i++) navLinks.appendChild(navAnchor(SIMPLE_NAV[i], i === 0 ? 'nav-home-link' : ''));
      }
      var mob = document.querySelector('#mobileNav .mobile-nav-links');
      if(mob && !mob.getAttribute('data-simple')){
        mob.innerHTML = ''; mob.setAttribute('data-simple','1');
        for(var j = 0; j < SIMPLE_NAV.length; j++) mob.appendChild(navAnchor(SIMPLE_NAV[j], j === 0 ? 'mobile-home-link' : ''));
        var det = document.createElement('details'); det.className = 'mobile-more';
        var sum = document.createElement('summary'); sum.innerHTML = '<span>' + T('更多入口', 'More') + '</span><small>' + T('服务器 · 地图 · 聊天 · 帮助', 'Servers · map · chat · help') + '</small>';
        det.appendChild(sum);
        var box = document.createElement('div'); box.className = 'mobile-more-links';
        for(var k = 0; k < SIMPLE_MORE.length; k++){ var it = SIMPLE_MORE[k]; box.appendChild(navAnchor(it, '')); }
        var fb = document.createElement('button'); fb.type = 'button'; fb.className = 'mobile-more-feedback'; fb.setAttribute('data-open-feedback',''); fb.textContent = T('留言建议', 'Feedback'); box.appendChild(fb);
        det.appendChild(box); mob.appendChild(det);
      }
      var cols = document.querySelector('.site-footer .footer-cols');
      if(cols && !cols.getAttribute('data-simple')){
        cols.setAttribute('data-simple','1');
        cols.innerHTML = '<div class="footer-col"><h4>' + T('服务器与玩法', 'Servers & play') + '</h4><a href="index.html#servers">' + T('服务器地址', 'Server addresses') + '</a><a href="live.html">' + T('实时在线', 'Live status') + '</a><a href="live.html#server-map">' + T('在线地图', 'Online map') + '</a><a href="live.html#lookup">' + T('玩家查询', 'Player lookup') + '</a><a href="guides.html">' + T('生存攻略', 'Guides') + '</a><a href="index.html#mods">' + T('模组清单', 'Mods') + '</a></div>' +
          '<div class="footer-col"><h4>' + T('社区与帮助', 'Community & help') + '</h4><a href="terminal.html">' + T('鼠服终端', 'Rat Server Terminal') + '</a><a href="feed.html">' + T('玩家朋友圈', 'Players’ Moments') + '</a><a href="index.html#worldchat">' + T('世界聊天', 'World chat') + '</a><a href="index.html#faq">' + T('常见问题', 'FAQ') + '</a><a href="mobile-app.html">' + T('手机官网 / 安装 App', 'Mobile site / install App') + '</a><button type="button" class="footer-col-link" data-open-feedback>' + T('留言建议', 'Feedback') + '</button></div>';
        if(!cols.parentNode.querySelector('.footer-official-mini')){
          var mini = document.createElement('div'); mini.className = 'footer-official-mini';
          mini.innerHTML = '<span>' + T('官方链接：', 'Official: ') + '</span><a href="https://projectzomboid.com/" target="_blank" rel="noopener noreferrer">Project Zomboid ' + T('官网', 'site') + ' ↗</a><span>·</span><a href="https://store.steampowered.com/app/108600/Project_Zomboid/" target="_blank" rel="noopener noreferrer">Steam ' + T('商店页', 'store page') + ' ↗</a><span>·</span><span>' + T('联系', 'Contact') + ' <a href="mailto:3876358890@qq.com">3876358890@qq.com</a></span>';
          cols.parentNode.insertBefore(mini, cols.nextSibling);
        }
      }
    }catch(e){}
  }
  // ---- Steam 风格深色顶栏（v13）：6 项主导航 + 悬停/点击二级下拉 + 全站搜索 + 移动端菜单搜索 ----
  var STEAM_KIND = { page: ['页面', 'Page'], section: ['板块', 'Section'], tool: ['工具', 'Tool'], external: ['外链', 'External'], post: ['动态', 'Post'] };
  var STEAM_NAV = [
    { zh: '商店', en: 'Store', href: 'shop.html', children: [
      { zh: '补给商店', en: 'Supply Store', subZh: '物品 · 装备 · 车辆 · 兑换码', subEn: 'Items · gear · vehicles · codes', href: 'shop.html' },
      { zh: '诺克斯股市', en: 'Knox Stocks', subZh: '股票行情 · 鼠币模拟交易', subEn: 'Quotes · simulated 鼠币 trading', href: 'stocks.html' },
      { zh: '玩家交易', en: 'Player Trading', subZh: '挂单买卖 · 鼠币结算', subEn: 'Listings & trades in 鼠币', href: 'shop.html' },
      { zh: '我的订单', en: 'My Orders', subZh: '购买 / 交易 / 发货记录', subEn: 'Orders, trades & deliveries', href: 'shop.html' }
    ]},
    { zh: '社区', en: 'Community', href: 'feed.html', children: [
      { zh: '玩家朋友圈', en: 'Players’ Moments', subZh: '动态 · 点赞 · 评论 · 收藏 · 打赏', subEn: 'Posts · likes · comments · tips', href: 'feed.html' },
      { zh: '鼠服终端', en: 'Rat Server Terminal', subZh: 'QQ 风格：聊天 · 朋友圈 · 服务器', subEn: 'QQ-style chat, moments & servers', href: 'terminal.html' },
      { zh: '世界聊天', en: 'World Chat', subZh: '全服公共频道 · ntfy 实时', subEn: 'Public channel on ntfy', href: 'index.html#worldchat', sameTab: true },
      { zh: '留言建议', en: 'Feedback', subZh: '站长和管理员都会看到', subEn: 'Seen by the owner & admins', fb: true }
    ]},
    { zh: '终端', en: 'Terminal', href: 'terminal.html', children: [
      { zh: '世界聊天', en: 'World Chat', subZh: '双服互通 · 语音转文字', subEn: 'Cross-server · voice-to-text', href: 'terminal.html' },
      { zh: '朋友圈', en: 'Moments', subZh: 'QQ 空间式玩家动态', subEn: 'QQ Zone-style posts', href: 'terminal.html' },
      { zh: '服务器', en: 'Servers', subZh: '实时在线 · 只读活点地图', subEn: 'Live status · read-only map', href: 'terminal.html' },
      { zh: '语音房间', en: 'Voice Rooms', subZh: 'KOOK 风格 · 接入中', subEn: 'KOOK-style · in progress', href: 'terminal.html' }
    ]},
    { zh: '攻略', en: 'Guides', href: 'guides.html', children: [
      { zh: '生存攻略', en: 'Survival Guides', subZh: '城镇开局 · 物资路线 · 安全屋', subEn: 'Towns · looting routes · safehouses', href: 'guides.html' },
      { zh: '玩法指南', en: 'How to Play', subZh: '新手上手 · 第一周', subEn: 'Getting started · first week', href: 'index.html#guide', sameTab: true },
      { zh: '模组清单', en: 'Mod List', subZh: '12 个模组 · 创意工坊名', subEn: '12 mods · workshop names', href: 'index.html#mods', sameTab: true },
      { zh: '常见问题', en: 'FAQ', subZh: '闪退 · 模组 · 联机 · 中文设置', subEn: 'Crashes · mods · multiplayer · language', href: 'index.html#faq', sameTab: true }
    ]},
    { zh: '服务器', en: 'Servers', href: 'live.html', children: [
      { zh: '实时在线', en: 'Live Status', subZh: '人数 · 名单 · 每 30 秒同步', subEn: 'Counts · roster · 30s sync', href: 'live.html' },
      { zh: '在线地图', en: 'Online Map', subZh: '诺克斯县 · 只读位置', subEn: 'Knox County · read-only locations', href: 'live.html#server-map' },
      { zh: '玩家查询', en: 'Player Lookup', subZh: '等级 · 击杀 · 感染 · 天数', subEn: 'Level · kills · health · days', href: 'live.html#lookup' },
      { zh: '服务器地址 / 规则', en: 'Addresses & Rules', subZh: '两服 IP · 12 条官方规则', subEn: 'Server IPs · 12 official rules', href: 'index.html#servers', sameTab: true }
    ]},
    { zh: '更多', en: 'More', more: true, children: [
      { zh: '首页', en: 'Home', subZh: '养老鼠服官网 · 诺克斯县', subEn: 'Rat Server homepage · Knox County', href: 'index.html', sameTab: true },
      { zh: '实时在线', en: 'Live Status', subZh: '在线人数与名单', subEn: 'Online counts & roster', href: 'live.html' },
      { zh: '在线地图', en: 'Online Map', subZh: '只读活点地图', subEn: 'Read-only live map', href: 'live.html#server-map' },
      { zh: '玩家查询', en: 'Player Lookup', subZh: '等级 · 击杀 · 天数', subEn: 'Level · kills · days', href: 'live.html#lookup' },
      { zh: '世界聊天', en: 'World Chat', subZh: '全服公共频道', subEn: 'Public channel', href: 'index.html#worldchat', sameTab: true },
      { zh: '玩家朋友圈', en: 'Players’ Moments', subZh: '动态 · 点赞 · 评论 · 打赏', subEn: 'Posts · likes · comments · tips', href: 'feed.html' },
      { zh: '常见问题', en: 'FAQ', subZh: '闪退 · 模组 · 联机', subEn: 'Crashes · mods · multiplayer', href: 'index.html#faq', sameTab: true },
      { zh: '模组清单', en: 'Mod List', subZh: '12 个模组与工坊名', subEn: '12 mods & workshop names', href: 'index.html#mods', sameTab: true },
      { zh: '手机官网', en: 'Mobile Site', subZh: '安装手机 App · PWA', subEn: 'Install mobile App · PWA', href: 'mobile-app.html' },
      { zh: 'iOS App', en: 'iOS App', subZh: 'iPhone / iPad 安装指引', subEn: 'iPhone / iPad install guide', href: 'ios-app.html' },
      { zh: '电脑 App · 安装指引', en: 'Desktop app · install guide', subZh: 'Edge / Chrome 安装应用 · 无需下载 exe', subEn: 'Install via Edge / Chrome — no exe download', href: 'mobile-app.html#desktop' },
      { zh: '留言建议', en: 'Feedback', subZh: '站长和管理员都会看到', subEn: 'Seen by the owner & admins', fb: true },
      { zh: '联系站长', en: 'Contact Owner', subZh: '3876358890@qq.com', subEn: '3876358890@qq.com', href: 'mailto:3876358890@qq.com' },
      { zh: 'Steam 官方页面', en: 'Steam Store Page', subZh: 'Project Zomboid · App ID 108600', subEn: 'Project Zomboid · App ID 108600', href: 'https://store.steampowered.com/app/108600/Project_Zomboid/', ext: true }
    ]}
  ];
  var STEAM_INDEX = [
    { zh: '首页', en: 'Home', subZh: '养老鼠服官网 · 诺克斯县', subEn: 'Rat Server homepage · Knox County', kind: 'page', href: 'index.html', kw: '首页 官网 home index 养老鼠服 诺克斯县 knox 生存 开始' },
    { zh: '补给商店', en: 'Supply Store', subZh: '物品 · 装备 · 车辆 · 兑换码 · 鼠币', subEn: 'Items, gear, vehicles, codes & 鼠币', kind: 'page', href: 'shop.html', kw: '商店 补给 物品 装备 车辆 兑换码 鼠币 食品 医疗 武器 弹药 工具 娱乐 成人 建材 种子 电池 抗生素 shop store items vehicle code coins' },
    { zh: '诺克斯股市', en: 'Knox Stocks', subZh: '股票行情 · 鼠币模拟交易', subEn: 'Quotes · simulated 鼠币 trading', kind: 'page', href: 'stocks.html', kw: '股市 股票 行情 k线 k线图 鼠币 指数 银行 罐头 绷带 子弹 surv survivornet pda stocks market knx cnd h2o bnd' },
    { zh: '玩家朋友圈', en: 'Players’ Moments', subZh: '动态 · 点赞 · 评论 · 收藏 · 打赏', subEn: 'Posts · likes · comments · saves · tips', kind: 'page', href: 'feed.html', kw: '朋友圈 社区 动态 论坛 点赞 评论 收藏 打赏 moments feed posts community' },
    { zh: '鼠服终端', en: 'Rat Server Terminal', subZh: 'QQ 风格：聊天 · 朋友圈 · 服务器 · 语音', subEn: 'QQ-style: chat, moments, servers, voice', kind: 'page', href: 'terminal.html', kw: '终端 鼠服终端 聊天 世界聊天 朋友圈 服务器 语音 语音转文字 公告 servermsg 语音房间 terminal chat voice' },
    { zh: '世界聊天（终端）', en: 'World Chat (Terminal)', subZh: '双服互通 · 语音转文字 · 频道公告', subEn: 'Cross-server · voice-to-text · announcements', kind: 'tool', href: 'terminal.html', kw: '聊天 世界聊天 世界频道 语音转文字 公告 servermsg 频道管理员 chat world announce' },
    { zh: '游戏聊天 / 语音房间（终端）', en: 'Game Chat / Voice Rooms (Terminal)', subZh: '游戏聊天接入中 · KOOK 风格语音房间占位', subEn: 'Game chat pending · KOOK-style voice rooms placeholder', kind: 'tool', href: 'terminal.html', kw: '游戏聊天 语音 语音室 语音房间 房间 kook game chat voice room' },
    { zh: '生存攻略', en: 'Survival Guides', subZh: '城镇开局 · 物资路线 · 安全屋', subEn: 'Towns, looting routes & safehouses', kind: 'page', href: 'guides.html', kw: '攻略 生存 指南 新手指南 河畔镇 riverside 玫瑰木 rosewood 西点 west point 穆德拉夫 muldraugh 路易斯维尔 louisville 安全屋 物资 刷新 模组冲突 guides survival' },
    { zh: '玩法指南', en: 'How to Play', subZh: '新手上手 · 第一周', subEn: 'Getting started · your first week', kind: 'section', href: 'index.html#guide', sameTab: true, kw: '玩法 指南 新手 上手 第一周 生存 guide how to play' },
    { zh: '模组清单', en: 'Mod List', subZh: '12 个模组 · 创意工坊名', subEn: '12 mods · workshop names', kind: 'section', href: 'index.html#mods', sameTab: true, kw: '模组 工坊 创意工坊 mod 模组清单 brita hydrocraft superb survivors raven creek dodge autotsar trailers filibuster helicopter traits walking dead zombies' },
    { zh: '常见问题', en: 'FAQ', subZh: '闪退 · 模组 · 联机 · 中文设置', subEn: 'Crashes, mods, multiplayer, language', kind: 'section', href: 'index.html#faq', sameTab: true, kw: '常见问题 faq 闪退 内存 模组 联机 中文 手柄 存档 questions' },
    { zh: '服务器地址 / 规则', en: 'Servers & Rules', subZh: '两服 IP · 端口 · 公告 · 12 条官方规则', subEn: 'IPs, ports, notices & official rules', kind: 'section', href: 'index.html#servers', sameTab: true, kw: '服务器 地址 规则 ip 端口 99x.mc6.cn ace.mc6.cn 服务器地址 pve pvp 安全屋 公告 server rules' },
    { zh: '世界聊天（官网）', en: 'World Chat (Main Site)', subZh: '全服公共频道 · ntfy', subEn: 'Public channel · ntfy', kind: 'section', href: 'index.html#worldchat', sameTab: true, kw: '世界聊天 聊天 公共频道 world chat channel' },
    { zh: '留言建议', en: 'Feedback', subZh: '官网 / App / 服务器建议', subEn: 'Site / app / server feedback', kind: 'section', href: 'index.html#feedback', sameTab: true, fb: true, kw: '留言 建议 反馈 联系 feedback contact' },
    { zh: '实时在线', en: 'Live Status', subZh: '在线人数 · 名单 · 每 30 秒同步', subEn: 'Online counts & roster', kind: 'page', href: 'live.html', kw: '实时在线 在线 人数 名单 玩家列表 服务器状态 live status online players' },
    { zh: '在线地图', en: 'Online Map', subZh: '诺克斯县 · 只读活点地图', subEn: 'Knox County · read-only live map', kind: 'tool', href: 'live.html#server-map', kw: '在线地图 地图 位置 活点地图 诺克斯 玩家位置 只读 map online location' },
    { zh: '玩家查询', en: 'Player Lookup', subZh: '等级 · 击杀 · 感染 · 天数', subEn: 'Level, kills, health, days', kind: 'tool', href: 'live.html#lookup', kw: '玩家查询 查询 查人 等级 击杀 生存天数 感染 lookup player' },
    { zh: '手机官网 / 安装 App', en: 'Mobile Site / Install App', subZh: 'Android / iOS · PWA 主屏幕', subEn: 'Android / iOS · PWA home screen', kind: 'page', href: 'mobile-app.html', kw: '手机 手机官网 app 安装 android ios pwa 主屏幕 添加到主屏幕 mobile install' },
    { zh: 'iOS App 安装指引', en: 'iOS App Guide', subZh: 'iPhone / iPad · Safari · 描述文件', subEn: 'iPhone / iPad · Safari · profile', kind: 'page', href: 'ios-app.html', kw: 'ios iphone ipad safari 描述文件 手机 app 安装 mobileconfig ios app' },
    { zh: '电脑 App · 安装指引', en: 'Desktop app · install guide', subZh: 'Edge / Chrome 安装应用 · 无需下载 exe', subEn: 'Install via Edge / Chrome — no exe download', kind: 'page', href: 'mobile-app.html#desktop', kw: '电脑 安装指引 桌面 app 免下载 exe edge chrome install desktop guide windows' },
    { zh: 'Steam 官方页面', en: 'Steam Store Page', subZh: 'Project Zomboid（App ID 108600）', subEn: 'Project Zomboid (App ID 108600)', kind: 'external', href: 'https://store.steampowered.com/app/108600/Project_Zomboid/', ext: true, kw: 'steam 官方 商店 购买 project zomboid 108600 store' },
    { zh: 'Project Zomboid 官网', en: 'Project Zomboid Official', subZh: '开发商 The Indie Stone', subEn: 'The Indie Stone', kind: 'external', href: 'https://projectzomboid.com/', ext: true, kw: 'project zomboid 官网 官方 the indie stone 开发商' }
  ];
  function steamEsc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function steamKindLabel(kind) { var k = STEAM_KIND[kind] || STEAM_KIND.page; return T(k[0], k[1]); }
  function steamSearch(query) {
    var q = String(query || '').trim().toLowerCase(); if (!q) return [];
    var tokens = q.split(/\s+/).filter(Boolean), out = [];
    function add(e, score) { out.push({ e: e, score: score }); }
    for (var i = 0; i < STEAM_INDEX.length; i++) {
      var e = STEAM_INDEX[i];
      var title = (e.zh + ' ' + e.en).toLowerCase(), sub = (e.subZh + ' ' + e.subEn).toLowerCase(), hay = title + ' ' + sub + ' ' + String(e.kw || '').toLowerCase();
      var ok = true; for (var t = 0; t < tokens.length; t++) { if (hay.indexOf(tokens[t]) < 0) { ok = false; break; } }
      if (!ok) continue;
      var score = 0; if (title.indexOf(q) === 0) score += 10; else if (title.indexOf(q) >= 0) score += 7; if (hay.indexOf(q) >= 0) score += 2; for (var t2 = 0; t2 < tokens.length; t2++) { if (title.indexOf(tokens[t2]) >= 0) score += 3; if (String(e.kw || '').toLowerCase().indexOf(tokens[t2]) >= 0) score += 1; }
      add(e, score);
    }
    // 本机朋友圈动态也可被搜到
    try {
      var posts = []; try { posts = JSON.parse(localStorage.getItem('pz_posts') || '[]'); } catch (e0) { posts = []; } if (Array.isArray(posts)) {
        for (var p = 0; p < posts.length && p < 60; p++) {
          var po = posts[p]; if (!po || !po.text) continue;
          var ph = (String(po.name || '') + ' ' + String(po.text || '')).toLowerCase();
          var all = true; for (var tt = 0; tt < tokens.length; tt++) { if (ph.indexOf(tokens[tt]) < 0) { all = false; break; } }
          if (all) add({ zh: (po.name || T('玩家', 'Player')) + ' · ' + String(po.text || '').replace(/\s+/g, ' ').slice(0, 26), en: (po.name || T('玩家', 'Player')) + ' · ' + String(po.text || '').replace(/\s+/g, ' ').slice(0, 26), subZh: String(po.text || '').replace(/\s+/g, ' ').slice(0, 64), subEn: String(po.text || '').replace(/\s+/g, ' ').slice(0, 64), kind: 'post', href: 'feed.html', kw: '' }, 5);
        }
      }
    } catch (e2) {}
    out.sort(function (a, b) { return b.score - a.score; });
    var seen = {}, res = [];
    for (var j = 0; j < out.length; j++) { var href = out[j].e.href, key = href + '|' + out[j].e.zh; if (seen[key]) continue; seen[key] = 1; res.push(out[j].e); if (res.length >= 9) break; }
    return res;
  }
  function steamResultHtml(kind, title, sub, href, opts) {
    opts = opts || {};
    if (opts.fb) return '<button type="button" class="steam-result" data-open-feedback data-steam-close="1" role="option"><span class="steam-result-kind">' + steamEsc(steamKindLabel(kind)) + '</span><span class="steam-result-txt"><b>' + steamEsc(title) + '</b><small>' + steamEsc(sub) + '</small></span><span class="steam-result-go" aria-hidden="true">→</span></button>';
    var target = opts.ext ? ' target="_blank" rel="noopener noreferrer"' : (opts.sameTab ? '' : '');
    return '<a class="steam-result" role="option" href="' + steamEsc(href) + '"' + target + ' data-steam-close="1"><span class="steam-result-kind">' + steamEsc(steamKindLabel(kind)) + '</span><span class="steam-result-txt"><b>' + steamEsc(title) + '</b><small>' + steamEsc(sub) + '</small></span><span class="steam-result-go" aria-hidden="true">→</span></a>';
  }
  function steamRenderResults(box, q) {
    if (!box) return;
    var query = String(q || '').trim();
    if (!query) { box.hidden = true; box.innerHTML = ''; return; }
    var list = steamSearch(query);
    var html = '<div class="steam-search-head"><span>' + T('搜索', 'Search') + ' “' + steamEsc(query) + '”</span><b>' + list.length + '</b></div>';
    if (!list.length) html += '<div class="steam-search-empty">' + T('没有找到相关内容。试试：服务器 / 模组 / 攻略 / 朋友圈 / 商店', 'No matches. Try: server / mods / guides / moments / store') + '</div>';
    else html += list.map(function (e) { return steamResultHtml(e.kind, T(e.zh, e.en), T(e.subZh, e.subEn), e.href, e); }).join('');
    box.innerHTML = html; box.hidden = false;
  }
  function steamUpdateSearch(q) {
    steamRenderResults($('steamSearchResults'), q);
    steamRenderResults($('steamMobileResults'), q);
    var si = $('siteSearchInput'); if (si && q && !isEN()) { /* keep */ }
    if ($('steamSearch')) { var inp = $('siteSearchInput'); if (inp) inp.setAttribute('aria-expanded', q ? 'true' : 'false'); }
    var mi = $('steamMobileInput'); if (mi) mi.setAttribute('aria-expanded', q ? 'true' : 'false');
  }
  function steamCloseSearch() {
    var a = $('steamSearchResults'), b = $('steamMobileResults');
    if (a) { a.hidden = true; } if (b) { b.hidden = true; }
    var si = $('siteSearchInput'), mi = $('steamMobileInput'); if (si) si.setAttribute('aria-expanded', 'false'); if (mi) mi.setAttribute('aria-expanded', 'false');
  }
  function steamCloseMenus(except) {
    var items = document.querySelectorAll('.steam-nav-item.is-open');
    for (var i = 0; i < items.length; i++) { if (items[i] === except) continue; items[i].classList.remove('is-open'); var c = items[i].querySelector('.steam-caret,.steam-top-more'); if (c) c.setAttribute('aria-expanded', 'false'); }
  }
  function steamGoFirstResult(q, isMobile) {
    var box = $(isMobile ? 'steamMobileResults' : 'steamSearchResults'); if (!box) return;
    var a = box.querySelector('a.steam-result'); if (a) { window.location.href = a.getAttribute('href'); return; }
    var b = box.querySelector('button.steam-result'); if (b) { b.click(); }
  }
  function initSteamHeader() {
    try {
      var header = document.querySelector('.site-header'); if (!header) return;
      header.classList.add('steam-head');
      var navLinks = header.querySelector('.nav-links');
      var brand = header.querySelector('.brand'); if (brand) brand.setAttribute('href', 'index.html');
      if (navLinks && !navLinks.getAttribute('data-steam')) {
        navLinks.setAttribute('data-steam', '1');
        navLinks.innerHTML = STEAM_NAV.map(function (item, idx) {
          var more = !!item.more;
          var dropId = 'steamDrop' + idx;
          var top = more
            ? '<button type="button" class="steam-top-link steam-top-more" aria-haspopup="true" aria-expanded="false" aria-controls="' + dropId + '">' + T(item.zh, item.en) + '<span class="steam-chev" aria-hidden="true">▾</span></button>'
            : '<a class="steam-top-link" href="' + item.href + '">' + T(item.zh, item.en) + '</a>' + '<button type="button" class="steam-caret" aria-label="' + T('展开', 'Open') + ' ' + T(item.zh, item.en) + ' ' + T('菜单', 'menu') + '" aria-haspopup="true" aria-expanded="false" aria-controls="' + dropId + '"><span aria-hidden="true">▾</span></button>';
          var links = item.children.map(function (c) { return steamResultHtml('page', T(c.zh, c.en), T(c.subZh, c.subEn), c.href, c).replace('steam-result', 'steam-drop-link').replace(' class="steam-result-kind"', ' class="steam-drop-kind"').replace('steam-result-txt', 'steam-drop-txt').replace('steam-result-go', 'steam-drop-go').replace(/ role="option"/g, ' role="menuitem"'); }).join('');
          return '<div class="steam-nav-item' + (more ? ' steam-nav-item--more' : '') + '" data-steam-nav="' + idx + '">' + top + '<div class="steam-drop' + (more ? ' steam-drop--more' : '') + '" id="' + dropId + '" role="menu" aria-label="' + T(item.zh, item.en) + '">' + links + '</div></div>';
        }).join('');
      }
      var acct = document.getElementById('navAccount');
      if (acct && !document.getElementById('steamSearch')) {
        var sw = document.createElement('div'); sw.className = 'steam-search'; sw.id = 'steamSearch';
        sw.innerHTML = '<span class="steam-search-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg></span><input id="siteSearchInput" type="search" autocomplete="off" spellcheck="false" placeholder="' + T('搜索全站…', 'Search the site…') + '" aria-label="' + T('搜索全站', 'Search the site') + '" aria-controls="steamSearchResults" aria-expanded="false"><div class="steam-search-results" id="steamSearchResults" role="listbox" hidden></div>';
        acct.insertBefore(sw, acct.firstChild);
      }
      var mob = document.getElementById('mobileNav');
      if (mob && !document.getElementById('steamMobileSearch')) {
        var ms = document.createElement('div'); ms.className = 'steam-mobile-search'; ms.id = 'steamMobileSearch';
        ms.innerHTML = '<span class="steam-search-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg></span><input id="steamMobileInput" type="search" autocomplete="off" spellcheck="false" placeholder="' + T('搜索全站…（页面 / 模组 / 攻略 / 动态）', 'Search the site… (pages / mods / guides / posts)') + '" aria-label="' + T('搜索全站', 'Search the site') + '" aria-controls="steamMobileResults" aria-expanded="false"><div class="steam-mobile-results" id="steamMobileResults" hidden></div>';
        var mlinks = mob.querySelector('.mobile-nav-links'); if (mlinks) mob.insertBefore(ms, mlinks); else mob.insertBefore(ms, mob.firstChild);
      }
      // events (bound once)
      if (!window.__steamHeaderBound) {
        window.__steamHeaderBound = true;
        document.addEventListener('input', function (ev) {
          var t = ev.target;
          if (!t) return;
          if (t.id === 'siteSearchInput' || t.id === 'steamMobileInput') steamUpdateSearch(t.value);
        });
        document.addEventListener('focusin', function (ev) {
          var t = ev.target;
          if (t && (t.id === 'siteSearchInput' || t.id === 'steamMobileInput')) { steamCloseMenus(); if (t.value.trim()) steamUpdateSearch(t.value); }
        });
        document.addEventListener('keydown', function (ev) {
          var t = ev.target || {};
          if (ev.key === 'Escape') { steamCloseMenus(); steamCloseSearch(); var ae = document.activeElement; if (ae && ae.closest && ae.closest('.steam-nav-item')) { try { ae.blur(); } catch (e) {} } return; }
          if (ev.key === 'Enter' && (t.id === 'siteSearchInput' || t.id === 'steamMobileInput')) { ev.preventDefault(); steamGoFirstResult(t.value, t.id === 'steamMobileInput'); return; }
          if (ev.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || '') && !t.isContentEditable) {
            var si = $('siteSearchInput');
            if (si && si.getClientRects().length) { ev.preventDefault(); si.focus(); si.select(); }
          }
        });
        document.addEventListener('click', function (ev) {
          var t = ev.target; if (!t || !t.closest) return;
          var caret = t.closest('.steam-caret'); var more = t.closest('.steam-top-more');
          if (caret || more) {
            var item = (caret || more).closest('.steam-nav-item'); if (!item) return;
            var willOpen = !item.classList.contains('is-open');
            steamCloseMenus(item);
            item.classList.toggle('is-open', willOpen);
            (caret || more).setAttribute('aria-expanded', willOpen ? 'true' : 'false');
            if (caret) ev.preventDefault();
            return;
          }
          if (!t.closest('.steam-nav-item')) steamCloseMenus();
          if (!t.closest('.steam-search') && !t.closest('.steam-mobile-search')) steamCloseSearch();
          var link = t.closest('.steam-drop-link'); if (link) { steamCloseMenus(); steamCloseSearch(); }
        });
      }
    } catch (e) {}
  }

  simplifyNavigation();
  initSteamHeader();
  // ---- 商店分类 chips 折叠（保留全部功能；默认显示前 6 个，可展开更多） ----
  function ensureShopCategories(){
    try{
      var shop = document.getElementById('shop'); if(!shop) return;
      var chips = shop.querySelector('.pzdl-gs-chips'); if(!chips) return;
      if(!shop.getAttribute('data-cats-init')){ shop.setAttribute('data-cats-init','1'); shop.classList.add('pz-cats-collapsed'); }
      var btn = document.getElementById('pzCatsToggle');
      if(!btn){ btn = document.createElement('button'); btn.type = 'button'; btn.id = 'pzCatsToggle'; btn.className = 'pz-cats-toggle'; btn.setAttribute('aria-controls','pz-shop-cats'); btn.setAttribute('aria-expanded', shop.classList.contains('pz-cats-expanded') ? 'true' : 'false'); chips.parentNode.insertBefore(btn, chips.nextSibling); }
      btn.textContent = shop.classList.contains('pz-cats-expanded') ? T('收起分类', 'Collapse categories') : T('展开更多分类', 'Show more categories');
      if(!btn.isConnected || btn.previousElementSibling !== chips) chips.parentNode.insertBefore(btn, chips.nextSibling);
      if(!btn.getAttribute('data-bound')){ btn.setAttribute('data-bound','1'); btn.addEventListener('click', function(){ var open = !shop.classList.contains('pz-cats-expanded'); shop.classList.toggle('pz-cats-expanded', open); shop.classList.toggle('pz-cats-collapsed', !open); btn.textContent = open ? T('收起分类', 'Collapse categories') : T('展开更多分类', 'Show more categories'); btn.setAttribute('aria-expanded', open ? 'true' : 'false'); }); }
      chips.id = 'pz-shop-cats';
    }catch(e){}
  }
  ensureShopCategories();
  setInterval(ensureShopCategories, 800);

  // ---- 圣诞节限定装饰（圣诞树/雪人/礼物/铃铛/圣诞帽/冬青 + 飘落雪花；localStorage pz_christmas 默认开；页脚开关） ----
  function hwOn(){
    try{ var v = localStorage.getItem('pz_christmas'); return !(v === '0' || v === 'false' || v === 'off'); }catch(e){ return true; }
  }
  var XMAS_TREE = '<svg viewBox="0 0 120 154" aria-hidden="true" focusable="false"><ellipse cx="60" cy="147" rx="44" ry="6" fill="#e3e9ee"/><rect x="54" y="121" width="12" height="23" rx="3" fill="#7b4b2b"/><path d="M60 24l35 44H25z" fill="#1f5a3a"/><path d="M60 48l41 50H19z" fill="#174a30"/><path d="M60 74l47 55H13z" fill="#1f5a3a"/><path d="M60 24l15 19c-5 4-25 4-30 0z" fill="#f7fbff" opacity=".92"/><path d="M60 48l17 21c-6 4-28 4-34 0z" fill="#f7fbff" opacity=".9"/><path d="M60 74l19 22c-7 4-31 4-38 0z" fill="#f7fbff" opacity=".88"/><path d="M60 3l4.8 9.8 10.8 1.6-7.8 7.6 1.8 10.7L60 27.8l-9.6 4.9 1.8-10.7L44.4 14.4l10.8-1.6z" fill="#d4a537" stroke="#b8862a" stroke-width="1"/><g fill="#b3261e"><circle cx="43" cy="55" r="4.2"/><circle cx="75" cy="65" r="4"/><circle cx="36" cy="85" r="4.4"/><circle cx="80" cy="95" r="4.2"/><circle cx="55" cy="101" r="4.4"/></g><g fill="#d4a537"><circle cx="63" cy="58" r="3.4"/><circle cx="47" cy="78" r="3.6"/><circle cx="72" cy="84" r="3.4"/><circle cx="58" cy="116" r="3.6"/><circle cx="38" cy="110" r="3.3"/></g><g fill="#fbfdff"><circle cx="70" cy="46" r="3"/><circle cx="33" cy="101" r="3"/><circle cx="88" cy="106" r="2.8"/><circle cx="45" cy="120" r="2.7"/></g><path d="M29 104c8 7 16 3 22-3 5 6 13 10 22 3 7 7 16 5 22-2" fill="none" stroke="#d4a537" stroke-width="1.3" stroke-dasharray="2 5" stroke-linecap="round" opacity=".9"/></svg>';
  var XMAS_SNOWMAN = '<svg viewBox="0 0 110 124" aria-hidden="true" focusable="false"><ellipse cx="55" cy="116" rx="38" ry="6" fill="#e3e9ee"/><g stroke="#b6c9d6" stroke-width="1.5" fill="#fbfdff"><circle cx="55" cy="86" r="26"/><circle cx="55" cy="52" r="19"/></g><path d="M38 37h34v13H38z" fill="#233b2f"/><path d="M32 49h46v7H32z" fill="#233b2f" rx="3"/><path d="M38 45h34v5H38z" fill="#b3261e"/><path d="M55 36c-7-9-16-8-19 1 5-2 11-1 15 3z" fill="#1f5a3a"/><circle cx="48" cy="49" r="2.2" fill="#233b2f"/><circle cx="62" cy="49" r="2.2" fill="#233b2f"/><path d="M55 53l13 4-13 4z" fill="#e07a1f"/><g fill="#233b2f"><circle cx="42" cy="60" r="1.6"/><circle cx="47" cy="63" r="1.6"/><circle cx="52" cy="65" r="1.6"/><circle cx="58" cy="65" r="1.6"/><circle cx="63" cy="63" r="1.6"/><circle cx="68" cy="60" r="1.6"/></g><path d="M31 67c9-4 18-2 24 1 6-3 15-5 24-1" fill="none" stroke="#b3261e" stroke-width="9" stroke-linecap="round"/><path d="M59 70l9 14-7 2" fill="none" stroke="#b3261e" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><g fill="#b3261e"><circle cx="55" cy="79" r="3"/><circle cx="55" cy="91" r="3.2"/></g><path d="M29 76L15 63M15 63l-6 1M15 63l1-7M81 76l14-13M95 63l6 1M95 63l-1-7" fill="none" stroke="#7b4b2b" stroke-width="2.2" stroke-linecap="round"/><g fill="#fbfdff"><circle cx="25" cy="39" r="2.2"/><circle cx="89" cy="84" r="2.4"/><circle cx="91" cy="31" r="2"/><circle cx="19" cy="95" r="2"/><circle cx="88" cy="101" r="2.6"/></g></svg>';
  var XMAS_GIFT = '<svg viewBox="0 0 140 104" aria-hidden="true" focusable="false"><ellipse cx="70" cy="98" rx="62" ry="5" fill="#e3e9ee"/><rect x="8" y="52" width="56" height="44" rx="4" fill="#b3261e"/><rect x="8" y="52" width="56" height="12" rx="4" fill="#c8372c"/><rect x="32" y="52" width="9" height="44" fill="#e9c35a"/><path d="M36 52c-12-14-27-13-28-3 0 6 10 7 28 6M37 52c11-14 25-13 26-3 0 6-9 7-26 6" fill="none" stroke="#d4a537" stroke-width="4" stroke-linecap="round"/><circle cx="36" cy="52" r="5" fill="#d4a537"/><rect x="66" y="40" width="60" height="56" rx="4" fill="#1f5a3a"/><rect x="66" y="40" width="60" height="13" rx="4" fill="#276b47"/><rect x="90" y="40" width="11" height="56" fill="#f7fbff"/><rect x="66" y="62" width="60" height="9" fill="#f7fbff"/><path d="M95 40c-13-16-29-15-31-4 0 7 12 8 32 6M96 40c12-16 27-15 29-4 0 7-11 8-30 6" fill="none" stroke="#f7fbff" stroke-width="4" stroke-linecap="round"/><circle cx="95" cy="40" r="5" fill="#d4a537"/><rect x="47" y="74" width="32" height="22" rx="3" fill="#d4a537"/><rect x="47" y="74" width="32" height="6" rx="3" fill="#e9c35a"/><rect x="60" y="74" width="6" height="22" fill="#b3261e"/><circle cx="63" cy="74" r="4" fill="#b3261e"/><g fill="#b3261e"><circle cx="17" cy="69" r="2.2"/><circle cx="41" cy="88" r="2"/><circle cx="110" cy="84" r="2.2"/></g><g fill="#fbfdff"><circle cx="17" cy="88" r="2.6"/><circle cx="110" cy="52" r="2.4"/><circle cx="82" cy="48" r="2"/></g></svg>';
  var XMAS_BELL = '<svg viewBox="0 0 140 124" aria-hidden="true" focusable="false"><g fill="none" stroke="#8a611b" stroke-width="2" stroke-linecap="round"><path d="M44 12C40 22 40 28 44 38M96 12C100 22 100 28 96 38M70 14v8"/></g><g fill="#b3261e" stroke="#85150f" stroke-width="1.3"><path d="M70 20C57 7 38 8 38 20c0 10 16 12 32 5z"/><path d="M70 20C83 7 102 8 102 20c0 10-16 12-32 5z"/><path d="M74 21c7 1 12 6 15 13-7-2-13-1-18 3z"/><path d="M66 21c-7 1-12 6-15 13 7-2 13-1 18 3z"/></g><path d="M64 17c-9-10-22-10-27-2 8 1 14 5 18 11zM76 17c9-10 22-10 27-2-8 1-14 5-18 11z" fill="#1f5a3a" stroke="#123a26" stroke-width="1.1"/><circle cx="70" cy="21" r="6.4" fill="#d4a537" stroke="#8a611b" stroke-width="1.2"/><circle cx="68" cy="19" r="1.7" fill="#fff3c4"/><g transform="translate(43 58) rotate(-9)"><circle cx="0" cy="-10" r="5.4" fill="none" stroke="#b8862a" stroke-width="2.6"/><path d="M0 -6C-15 -6-24 7-24 23C-24 38-30 47-38 56C-41 60-38 65-33 65H33C38 65 41 60 38 56C30 47 24 38 24 23C24 7 15 -6 0 -6Z" fill="#e2b953" stroke="#8a611b" stroke-width="1.8" stroke-linejoin="round"/><path d="M0 -2C-10 -2-17 6-19 18" stroke="#f8e6ad" stroke-width="2.3" fill="none" opacity=".85" stroke-linecap="round"/><path d="M-24 46c-2 5-5 9-9 13M24 46c2 5 5 9 9 13" stroke="#b8862a" stroke-width="1.4" fill="none" opacity=".8"/><path d="M-34 59H34" stroke="#b8862a" stroke-width="2.2" opacity=".8"/><ellipse cx="0" cy="69" rx="7.4" ry="5.8" fill="#b8862a"/><circle cx="-2" cy="67.4" r="1.8" fill="#f8e6ad"/><path d="M-14 31c4-4 10-4 14 0" stroke="#d4a537" stroke-width="1.6" fill="none" opacity=".8"/></g><g transform="translate(98 56) rotate(10) scale(.88)"><circle cx="0" cy="-10" r="5.4" fill="none" stroke="#b8862a" stroke-width="2.6"/><path d="M0 -6C-15 -6-24 7-24 23C-24 38-30 47-38 56C-41 60-38 65-33 65H33C38 65 41 60 38 56C30 47 24 38 24 23C24 7 15 -6 0 -6Z" fill="#e2b953" stroke="#8a611b" stroke-width="1.8" stroke-linejoin="round"/><path d="M0 -2C-10 -2-17 6-19 18" stroke="#f8e6ad" stroke-width="2.3" fill="none" opacity=".85" stroke-linecap="round"/><path d="M-24 46c-2 5-5 9-9 13M24 46c2 5 5 9 9 13" stroke="#b8862a" stroke-width="1.4" fill="none" opacity=".8"/><ellipse cx="0" cy="69" rx="7.4" ry="5.8" fill="#b8862a"/><circle cx="-2" cy="67.4" r="1.8" fill="#f8e6ad"/></g><g fill="#fbfdff"><circle cx="22" cy="74" r="2.4"/><circle cx="121" cy="86" r="2"/><circle cx="116" cy="28" r="1.8"/><circle cx="18" cy="36" r="2"/></g></svg>';
  var XMAS_HAT = '<svg viewBox="0 0 104 80" aria-hidden="true" focusable="false"><path d="M19 58C22 39 35 22 60 10c10-5 24-6 33 1 6 6 5 14-2 21-12 12-15 23-17 38z" fill="#b3261e"/><path d="M57 22c11-12 26-16 37-11 3 1 3 4 1 7-11-2-24 0-39 5z" fill="#d74336" opacity=".85"/><path d="M60 11c9-6 19-8 27-4" fill="none" stroke="#8f1b15" stroke-width="2" stroke-linecap="round" opacity=".6"/><path d="M12 56c8-9 22-12 36-8 20 5 40 6 56 0 4-1 7 2 7 6 0 9-11 16-28 16H29c-13 0-22-6-17-14z" fill="#fbfdff" stroke="#d7e2ea" stroke-width="1.4"/><g fill="#e7eef3"><circle cx="33" cy="61" r="3"/><circle cx="48" cy="65" r="2.6"/><circle cx="67" cy="65" r="2.6"/><circle cx="83" cy="61" r="3"/></g><circle cx="96" cy="47" r="10" fill="#fbfdff" stroke="#d7e2ea" stroke-width="1.4"/><path d="M24 50c10-10 24-12 37-8" fill="none" stroke="#d4a537" stroke-width="2" stroke-dasharray="1 4" stroke-linecap="round" opacity=".7"/></svg>';
  var XMAS_HOLLY = '<svg viewBox="0 0 168 112" aria-hidden="true" focusable="false"><g stroke="#123a26" stroke-width="1.3" stroke-linejoin="round"><path d="M12 66C22 40 48 28 74 34c-3 25-25 46-55 47-8 0-12-8-7-15z" fill="#1f5a3a"/><path d="M80 30c24-16 54-12 72 8-10 20-34 28-56 21-12-4-21-17-16-29z" fill="#276b47"/><path d="M62 82c8-19 28-28 49-22-1 18-14 33-35 37-9 2-17-5-14-15z" fill="#174a30"/><path d="M44 38c4-8 12-14 23-17" fill="none" stroke="#d4a537" stroke-width="2" stroke-linecap="round" opacity=".55"/></g><g fill="#b3261e"><circle cx="66" cy="60" r="8"/><circle cx="84" cy="66" r="7.4"/><circle cx="76" cy="48" r="6.4"/></g><g fill="#d74336" opacity=".8"><circle cx="63" cy="57" r="2"/><circle cx="81" cy="63" r="1.8"/></g><g fill="#fbfdff"><circle cx="22" cy="27" r="3.2"/><circle cx="96" cy="12" r="3"/><circle cx="145" cy="32" r="2.8"/><circle cx="132" cy="82" r="2.4"/><circle cx="45" cy="93" r="2.4"/><circle cx="154" cy="12" r="2"/></g></svg>';
  var XMAS_FLAKE = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 2v20M3.3 7l17.4 10M20.7 7L3.3 17"/><path d="M9 4l3 2 3-2M9 20l3-2 3 2M4.3 10l.4 3.2 2.8 1.4M19.7 10l-.4 3.2-2.8 1.4M4.3 14l2.8-1.4M19.7 14l-2.8-1.4"/></svg>';
  var XMAS_MINI = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2l6 8h-3l4 6h-4l3 5H6l3-5H5l4-6H6z" fill="#1f5a3a"/><path d="M12 2l2.7 3.6H9.3z" fill="#f7fbff"/><rect x="10.6" y="21" width="2.8" height="2" rx=".6" fill="#7b4b2b"/><circle cx="12" cy="12" r="1.3" fill="#d4a537"/><circle cx="10.5" cy="15" r="1.1" fill="#b3261e"/></svg>';
  var XMAS_SNOW_STATE = { raf: 0, canvas: null, flakes: [], w: 0, h: 0, last: 0, onResize: null };
  function xmasPrefersReduced(){ try{ return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }catch(e){ return false; } }
  function xmasSnowStop(){
    var st = XMAS_SNOW_STATE;
    if(st.raf){ try{ cancelAnimationFrame(st.raf); }catch(e){} st.raf = 0; }
    if(st.canvas && st.canvas.parentNode){ try{ st.canvas.parentNode.removeChild(st.canvas); }catch(e){} }
    st.canvas = null; st.flakes = [];
  }
  function xmasSnowStart(){
    if(!hwOn() || xmasPrefersReduced()){ xmasSnowStop(); return; }
    var st = XMAS_SNOW_STATE; if(st.raf || st.canvas) return;
    var c = document.createElement('canvas'); c.id = 'xmasSnow'; c.className = 'xmas-snow'; c.setAttribute('aria-hidden', 'true');
    document.body.appendChild(c); st.canvas = c;
    var ctx = c.getContext('2d'); if(!ctx){ xmasSnowStop(); return; }
    function size(){
      var w = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 320);
      var h = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 480);
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      st.w = w; st.h = h; c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      c.style.width = w + 'px'; c.style.height = h + 'px'; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var count = w <= 480 ? 22 : (w <= 760 ? 32 : 48);
      st.flakes = []; for(var i = 0; i < count; i++) { var layer = i % 4, conf = [{ r0: .8, r1: 1.5, s0: .14, s1: .28, o0: .34, o1: .52, star: false }, { r0: 1.25, r1: 2.1, s0: .22, s1: .4, o0: .46, o1: .68, star: true }, { r0: 1.8, r1: 2.9, s0: .3, s1: .54, o0: .55, o1: .8, star: false }, { r0: 2.5, r1: 3.9, s0: .42, s1: .72, o0: .66, o1: .92, star: true }][layer], rr = Math.random(); st.flakes.push({ x: Math.random() * w, y: Math.random() * h, r: conf.r0 + Math.random() * (conf.r1 - conf.r0), s: conf.s0 + Math.random() * (conf.s1 - conf.s0), drift: 0.3 + Math.random() * 0.85, ph: Math.random() * 6.28, o: conf.o0 + Math.random() * (conf.o1 - conf.o0), star: conf.star, rot: Math.random() * 6.28, vr: (Math.random() - .5) * 0.035 }); }
    }
    size();
    if(st.onResize){ window.removeEventListener('resize', st.onResize); }
    st.onResize = function(){ if(st.canvas){ size(); } };
    window.addEventListener('resize', st.onResize, { passive: true });
    function draw(ts){
      st.raf = 0; if(!hwOn() || !st.canvas) return;
      st.raf = requestAnimationFrame(draw);
      if(document.hidden) return;
      if(ts - st.last < 33) return; st.last = ts;
      ctx.clearRect(0, 0, st.w, st.h);
      for(var i = 0; i < st.flakes.length; i++){
        var f = st.flakes[i]; f.y += f.s * 1.25; f.x += Math.sin(f.ph + f.y * 0.011) * f.drift * 0.9; f.ph += 0.01;
        if(f.y > st.h + 8){ f.y = -8; f.x = Math.random() * st.w; }
        if(f.x < -8) f.x = st.w + 8; else if(f.x > st.w + 8) f.x = -8;
        ctx.fillStyle = 'rgba(255,255,255,' + f.o.toFixed(2) + ')';
        ctx.strokeStyle = 'rgba(255,255,255,' + Math.min(1, f.o + .08).toFixed(2) + ')';
        ctx.shadowColor = 'rgba(60,96,124,.55)'; ctx.shadowBlur = 3;
        if(f.star){ f.rot += f.vr; var rr = f.r * 1.85; ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.lineWidth = Math.max(.65, f.r * .5); ctx.lineCap = 'round'; ctx.beginPath(); for(var k = 0; k < 3; k++){ var an = k * Math.PI / 3; ctx.moveTo(-Math.cos(an) * rr, -Math.sin(an) * rr); ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); } ctx.stroke(); for(var k2 = 0; k2 < 6; k2++){ var an2 = k2 * Math.PI / 3, bx = Math.cos(an2) * rr * .58, by = Math.sin(an2) * rr * .58; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(an2 + .9) * rr * .28, by + Math.sin(an2 + .9) * rr * .28); ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(an2 - .9) * rr * .28, by + Math.sin(an2 - .9) * rr * .28); ctx.stroke(); } ctx.restore(); } else { ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.2832); ctx.fill(); }
        f.rot += f.vr * 0.35;
      }
      ctx.shadowBlur = 0;
    }
    st.raf = requestAnimationFrame(draw);
  }
  function xmasApply(){
    try{ document.documentElement.classList.toggle('xmas-on', hwOn()); }catch(e){}
    if(hwOn()) xmasSnowStart(); else xmasSnowStop();
    hwUpdateToggle();
  }
  function hwUpdateToggle(){
    var b = document.getElementById('hwToggle'); if(!b) return;
    var on = hwOn();
    var label = b.querySelector('.hw-toggle-label');
    if(label) label.textContent = on ? T('圣诞装饰：开', 'Christmas decor: On') : T('圣诞装饰：关', 'Christmas decor: Off');
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.setAttribute('title', on ? T('点击关闭圣诞装饰与雪花', 'Click to turn Christmas decor & snow off') : T('点击开启圣诞装饰与雪花', 'Click to turn Christmas decor & snow on'));
  }
  /* ---------- 圣诞插画（手绘细线 + 层次阴影；左右主视觉 scene + 顶部彩灯串） ---------- */
  function xaStar(cx, cy, r){
    var pts = [];
    for(var i = 0; i < 10; i++){ var a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.44 : r; pts.push((cx + Math.cos(a) * rr).toFixed(1) + ',' + (cy + Math.sin(a) * rr).toFixed(1)); }
    return pts.join(' ');
  }
  function xaTier(cx, y, yb, w){
    var h = yb - y;
    return 'M' + cx + ' ' + y + ' C' + (cx - w * .28).toFixed(1) + ' ' + (y + h * .32).toFixed(1) + ' ' + (cx - w * .8).toFixed(1) + ' ' + (y + h * .62).toFixed(1) + ' ' + (cx - w).toFixed(1) + ' ' + (yb - 18).toFixed(1) +
      ' C' + (cx - w * .82).toFixed(1) + ' ' + (yb - 23).toFixed(1) + ' ' + (cx - w * .66).toFixed(1) + ' ' + (yb - 22).toFixed(1) + ' ' + (cx - w * .52).toFixed(1) + ' ' + (yb - 14).toFixed(1) +
      ' C' + (cx - w * .4).toFixed(1) + ' ' + (yb - 8).toFixed(1) + ' ' + (cx - w * .28).toFixed(1) + ' ' + (yb - 2).toFixed(1) + ' ' + (cx - w * .18).toFixed(1) + ' ' + (yb + 5).toFixed(1) +
      ' C' + (cx - w * .1).toFixed(1) + ' ' + (yb + 11).toFixed(1) + ' ' + (cx - w * .04).toFixed(1) + ' ' + (yb + 14).toFixed(1) + ' ' + cx + ' ' + (yb + 20).toFixed(1) +
      ' C' + (cx + w * .04).toFixed(1) + ' ' + (yb + 14).toFixed(1) + ' ' + (cx + w * .1).toFixed(1) + ' ' + (yb + 11).toFixed(1) + ' ' + (cx + w * .18).toFixed(1) + ' ' + (yb + 5).toFixed(1) +
      ' C' + (cx + w * .28).toFixed(1) + ' ' + (yb - 2).toFixed(1) + ' ' + (cx + w * .4).toFixed(1) + ' ' + (yb - 8).toFixed(1) + ' ' + (cx + w * .52).toFixed(1) + ' ' + (yb - 14).toFixed(1) +
      ' C' + (cx + w * .66).toFixed(1) + ' ' + (yb - 22).toFixed(1) + ' ' + (cx + w * .82).toFixed(1) + ' ' + (yb - 23).toFixed(1) + ' ' + (cx + w).toFixed(1) + ' ' + (yb - 18).toFixed(1) +
      ' C' + (cx + w * .8).toFixed(1) + ' ' + (y + h * .62).toFixed(1) + ' ' + (cx + w * .28).toFixed(1) + ' ' + (y + h * .32).toFixed(1) + ' ' + cx + ' ' + y + ' Z';
  }
  function xaDefs(p){
    return '<defs>' +
      '<linearGradient id="' + p + 'Pine" x1="0" y1="0" x2=".8" y2="1"><stop offset="0" stop-color="#3b8a60"/><stop offset=".42" stop-color="#1f5a3a"/><stop offset=".82" stop-color="#164830"/><stop offset="1" stop-color="#123a26"/></linearGradient>' +
      '<linearGradient id="' + p + 'Pine2" x1="0" y1="0" x2=".7" y2="1"><stop offset="0" stop-color="#30805a"/><stop offset=".55" stop-color="#1f5a3a"/><stop offset="1" stop-color="#143f2b"/></linearGradient>' +
      '<linearGradient id="' + p + 'Gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbeab5"/><stop offset=".45" stop-color="#e2b953"/><stop offset=".8" stop-color="#d4a537"/><stop offset="1" stop-color="#a87a22"/></linearGradient>' +
      '<linearGradient id="' + p + 'Red" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e05a48"/><stop offset=".45" stop-color="#b3261e"/><stop offset="1" stop-color="#85150f"/></linearGradient>' +
      '<linearGradient id="' + p + 'Ivory" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fffdf7"/><stop offset=".6" stop-color="#f3ead8"/><stop offset="1" stop-color="#d9c9ab"/></linearGradient>' +
      '<linearGradient id="' + p + 'Snow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".65" stop-color="#f2f7fb"/><stop offset="1" stop-color="#dfe9f1"/></linearGradient>' +
      '<radialGradient id="' + p + 'Snowman" cx=".36" cy=".28" r=".82"><stop offset="0" stop-color="#ffffff"/><stop offset=".62" stop-color="#f7fafd"/><stop offset="1" stop-color="#dce7f0"/></radialGradient>' +
      '<linearGradient id="' + p + 'Ginger" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e8b47a"/><stop offset=".55" stop-color="#cf9157"/><stop offset="1" stop-color="#9f6a39"/></linearGradient>' +
      '</defs>';
  }
  function xaOrnament(x, y, r, kind, p){
    var fill = kind === 'red' ? 'url(#' + p + 'Red)' : (kind === 'gold' ? 'url(#' + p + 'Gold)' : 'url(#' + p + 'Ivory)');
    var stroke = kind === 'red' ? '#85150f' : (kind === 'gold' ? '#a87a22' : '#c8b594');
    var s = '<g><line x1="' + x.toFixed(1) + '" y1="' + (y - r - 3).toFixed(1) + '" x2="' + x.toFixed(1) + '" y2="' + (y - r).toFixed(1) + '" stroke="#e2b953" stroke-width="1.1"/><circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r.toFixed(1) + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width=".9"/><ellipse cx="' + (x - r * .3).toFixed(1) + '" cy="' + (y - r * .35).toFixed(1) + '" rx="' + (r * .32).toFixed(1) + '" ry="' + (r * .2).toFixed(1) + '" fill="#fff" opacity=".58" transform="rotate(-28 ' + x.toFixed(1) + ' ' + y.toFixed(1) + ')"/>';
    if(kind === 'red') s += '<path d="M' + (x - r * .38).toFixed(1) + ' ' + (y + r * .28).toFixed(1) + ' q' + (r * .38).toFixed(1) + ' ' + (r * .34).toFixed(1) + ' ' + (r * .76).toFixed(1) + ' 0" fill="none" stroke="#f6c9a2" stroke-width=".9" opacity=".55"/>';
    if(kind === 'gold') s += '<circle cx="' + (x + r * .2).toFixed(1) + '" cy="' + (y + r * .18).toFixed(1) + '" r="' + (r * .15).toFixed(1) + '" fill="#fff7d6" opacity=".8"/>';
    if(kind === 'ivory') s += '<path d="M' + (x - r * .36).toFixed(1) + ' ' + (y + r * .1).toFixed(1) + ' l' + (r * .3).toFixed(1) + ' ' + (r * .3).toFixed(1) + ' l' + (r * .3).toFixed(1) + ' -' + (r * .3).toFixed(1) + '" fill="none" stroke="#b3261e" stroke-width="1" opacity=".7"/>';
    return s + '</g>';
  }
  function xaBulb(x, y, c){
    return '<g><circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="5" fill="' + c + '" opacity=".2"/><circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="2.1" fill="' + c + '"/><circle cx="' + (x - .6).toFixed(1) + '" cy="' + (y - .7).toFixed(1) + '" r=".7" fill="#fff" opacity=".9"/></g>';
  }
  function xaTree(p, cx, topY, baseY, W, sc, variant){
    var H = baseY - topY, out = '';
    out += '<ellipse cx="' + cx + '" cy="' + (baseY + 2) + '" rx="' + (W * 1.36).toFixed(1) + '" ry="' + (11 * sc).toFixed(1) + '" fill="#5c4a32" opacity=".16"/>';
    out += '<g><rect x="' + (cx - 9 * sc).toFixed(1) + '" y="' + (baseY - 30 * sc).toFixed(1) + '" width="' + (18 * sc).toFixed(1) + '" height="' + (40 * sc).toFixed(1) + '" rx="' + (4 * sc).toFixed(1) + '" fill="#7b4b2b"/><rect x="' + (cx + 1 * sc).toFixed(1) + '" y="' + (baseY - 30 * sc).toFixed(1) + '" width="' + (8 * sc).toFixed(1) + '" height="' + (40 * sc).toFixed(1) + '" rx="' + (3 * sc).toFixed(1) + '" fill="#5c361d" opacity=".65"/></g>';
    var tiers = [
      { y: topY + H * .47, yb: baseY - 4, w: W * .98, fill: p + 'Pine', lights: [-.68, -.43, -.17, .1, .36, .62], ors: [{ x: -.57, y: .6, c: 'red', r: 5.4 }, { x: -.25, y: .73, c: 'gold', r: 4.8 }, { x: .06, y: .58, c: 'ivory', r: 5.8 }, { x: .36, y: .72, c: 'red', r: 4.8 }, { x: .65, y: .59, c: 'gold', r: 4.5 }] },
      { y: topY + H * .31, yb: topY + H * .76, w: W * .77, fill: p + 'Pine2', lights: [-.58, -.32, -.06, .2, .46, .66], ors: [{ x: -.48, y: .63, c: 'gold', r: 4.8 }, { x: -.14, y: .54, c: 'red', r: 5.6 }, { x: .2, y: .72, c: 'ivory', r: 5 }, { x: .52, y: .58, c: 'gold', r: 4.6 }] },
      { y: topY + H * .16, yb: topY + H * .57, w: W * .56, fill: p + 'Pine', lights: [-.46, -.2, .06, .32, .56], ors: [{ x: -.38, y: .58, c: 'red', r: 5.2 }, { x: .02, y: .71, c: 'gold', r: 4.8 }, { x: .4, y: .56, c: 'ivory', r: 5.1 }] },
      { y: topY + H * .02, yb: topY + H * .37, w: W * .35, fill: p + 'Pine2', lights: [-.34, -.1, .14, .38], ors: [{ x: -.2, y: .62, c: 'gold', r: 4.6 }, { x: .18, y: .6, c: 'red', r: 5 }, { x: 0, y: .38, c: 'ivory', r: 3.2 }] }
    ];
    for(var ti = 0; ti < tiers.length; ti++){
      var t = tiers[ti], d = xaTier(cx, t.y, t.yb, t.w);
      out += '<path d="' + d + '" fill="url(#' + t.fill + ')" stroke="#123a26" stroke-width="1.35" stroke-linejoin="round"/>';
      out += '<path d="' + d + '" fill="none" stroke="#57a47b" stroke-width="1.15" stroke-linejoin="round" opacity=".3" transform="translate(-1.4 -1.6)"/>';
      // garland wire + bulbs across this tier
      var pts = [];
      for(var li = 0; li < t.lights.length; li++){
        var lx = cx + t.lights[li] * t.w, ly = t.y + (t.yb - t.y) * (0.54 + 0.09 * (1 - Math.abs(t.lights[li]))), cols = ['#ffe7a0', '#ffd27a', '#f7a48f', '#b7e3c0', '#fff3c9'];
        pts.push([lx, ly]);
      }
      var gd = 'M' + pts[0][0].toFixed(1) + ' ' + pts[0][1].toFixed(1);
      for(var pi = 1; pi < pts.length; pi++){ var mx = (pts[pi - 1][0] + pts[pi][0]) / 2, my = Math.min(pts[pi - 1][1], pts[pi][1]) - 7; gd += ' Q' + mx.toFixed(1) + ' ' + my.toFixed(1) + ' ' + pts[pi][0].toFixed(1) + ' ' + pts[pi][1].toFixed(1); }
      out += '<path d="' + gd + '" fill="none" stroke="#b88a36" stroke-width="1.1" opacity=".6"/><path d="' + gd + '" fill="none" stroke="#f3d88d" stroke-width="1.9" stroke-dasharray="1 5.5" stroke-linecap="round" opacity=".9"/>';
      for(var bi = 0; bi < pts.length; bi++) out += xaBulb(pts[bi][0], pts[bi][1] + 1, ['#ffe7a0', '#ffd27a', '#f7a48f', '#b7e3c0', '#fff3c9'][(bi + ti) % 5]);
      // snow caps / drifts
      out += '<ellipse cx="' + (cx - t.w * .46).toFixed(1) + '" cy="' + (t.y + (t.yb - t.y) * .4).toFixed(1) + '" rx="' + (12 * sc).toFixed(1) + '" ry="' + (5.2 * sc).toFixed(1) + '" fill="#fbfdff" opacity=".92" transform="rotate(-20 ' + (cx - t.w * .46).toFixed(1) + ' ' + (t.y + (t.yb - t.y) * .4).toFixed(1) + ')"/>';
      out += '<ellipse cx="' + (cx + t.w * .33).toFixed(1) + '" cy="' + (t.y + (t.yb - t.y) * .36).toFixed(1) + '" rx="' + (10 * sc).toFixed(1) + '" ry="' + (4.6 * sc).toFixed(1) + '" fill="#fbfdff" opacity=".9" transform="rotate(18 ' + (cx + t.w * .33).toFixed(1) + ' ' + (t.y + (t.yb - t.y) * .36).toFixed(1) + ')"/>';
      out += '<ellipse cx="' + cx.toFixed(1) + '" cy="' + (t.y + 6 * sc).toFixed(1) + '" rx="' + (7 * sc).toFixed(1) + '" ry="' + (4 * sc).toFixed(1) + '" fill="#fbfdff" opacity=".94"/>';
      // ornaments
      for(var oi = 0; oi < t.ors.length; oi++){ var o = t.ors[oi]; out += xaOrnament(cx + o.x * t.w, t.y + (t.yb - t.y) * o.y, o.r * sc, o.c, p); }
      if(variant === 'left' && ti === 2){ // tiny stocking on a left bough
        var sx = cx - t.w * .68, sy = t.y + (t.yb - t.y) * .62;
        out += '<g transform="translate(' + sx.toFixed(1) + ' ' + sy.toFixed(1) + ') rotate(-8)"><path d="M0 0h15v20c0 8 9 13 17 15 7 2 8 12-2 13H8C3 47 0 43 0 37z" fill="#b3261e" stroke="#85150f" stroke-width="1.2"/><rect x="-2" y="-5" width="20" height="10" rx="4" fill="#fbfdff" stroke="#d7e2ea" stroke-width="1"/><path d="M10 17c3 3 3 8 0 11" fill="none" stroke="#f7c9a0" stroke-width="1" opacity=".6"/><circle cx="24" cy="41" r="3" fill="#fbfdff"/></g>';
      }
    }
    // star topper + glow & sparkles
    var stY = topY - 6 * sc;
    out += '<circle cx="' + cx + '" cy="' + stY + '" r="' + (27 * sc).toFixed(1) + '" fill="#ffe9a8" opacity=".24"/><circle cx="' + cx + '" cy="' + stY + '" r="' + (17 * sc).toFixed(1) + '" fill="#ffe9a8" opacity=".22"/>';
    out += '<polygon points="' + xaStar(cx, stY, 18 * sc) + '" fill="url(#' + p + 'Gold)" stroke="#a87a22" stroke-width="1.3" stroke-linejoin="round"/><polygon points="' + xaStar(cx, stY, 9 * sc) + '" fill="#fff3c4" opacity=".72"/>';
    out += '<g stroke="#e9c35a" stroke-width="1.3" stroke-linecap="round" opacity=".85"><path d="M' + (cx - 33 * sc) + ' ' + (stY - 8 * sc) + 'l-6 -4M' + (cx - 33 * sc) + ' ' + (stY - 8 * sc) + 'l-1 -7M' + (cx + 33 * sc) + ' ' + (stY - 8 * sc) + 'l6 -4M' + (cx + 33 * sc) + ' ' + (stY - 8 * sc) + 'l1 -7M' + cx + ' ' + (stY - 25 * sc) + 'v-7"/></g>';
    return out;
  }
  function xaGift(x, y, w, h, col, rib, pattern, rot){
    var c = col === 'red' ? ['#b3261e', '#8f1b15', '#d74336'] : (col === 'green' ? ['#1f5a3a', '#14452c', '#2d7650'] : ['#d4a537', '#a67a22', '#f1d480']);
    var rb = rib === 'gold' ? ['#e9c35a', '#a67a22', '#f8e6ad'] : (rib === 'red' ? ['#b3261e', '#85150f', '#d74336'] : ['#fbfdff', '#d7e2ea', '#ffffff']);
    var ww = w, hh = h, out = '<g transform="translate(' + x + ' ' + (y - h) + ') rotate(' + rot + ' ' + (w / 2) + ' ' + (h / 2) + ')">';
    out += '<ellipse cx="' + (w * .5) + '" cy="' + (h + 3) + '" rx="' + (w * .56) + '" ry="5" fill="#4b3a26" opacity=".18"/>';
    out += '<rect x="0" y="0" width="' + w + '" height="' + h + '" rx="4.5" fill="' + c[0] + '" stroke="' + c[1] + '" stroke-width="1.2"/>';
    out += '<rect x="0" y="0" width="' + w + '" height="' + (h * .17) + '" rx="4.5" fill="' + c[2] + '" opacity=".72"/><rect x="0" y="' + (h * .84) + '" width="' + w + '" height="' + (h * .16) + '" rx="4.5" fill="' + c[1] + '" opacity=".55"/>';
    // pattern
    if(pattern === 'snow'){ for(var i = 0; i < 6; i++){ var px = w * (0.16 + (i % 3) * 0.33), py = h * (0.32 + Math.floor(i / 3) * 0.42); out += '<g stroke="#fbfdff" stroke-width="1" opacity=".7" transform="translate(' + px + ' ' + py + ')"><path d="M-4 0h8M0 -4v8M-3 -3l6 6M3 -3l-6 6"/></g>'; } }
    if(pattern === 'dots'){ for(var j = 0; j < 5; j++){ out += '<circle cx="' + (w * (.18 + (j % 2) * .64)) + '" cy="' + (h * (.3 + Math.floor(j / 2) * .22)) + '" r="1.6" fill="#fbfdff" opacity=".72"/>'; } }
    if(pattern === 'stripes'){ for(var k = 0; k < 4; k++){ out += '<path d="M' + (w * (0.1 + k * .22)) + ' ' + (h * .2) + 'l' + (h * .35) + ' ' + (h * .64) + '" stroke="#e9c35a" stroke-width="2" opacity=".55"/>'; } }
    // ribbons
    out += '<rect x="' + (w * .5 - Math.max(3, w * .055)) + '" y="0" width="' + Math.max(6, w * .11) + '" height="' + h + '" fill="' + rb[0] + '"/><rect x="0" y="' + (h * .48 - Math.max(3, h * .055)) + '" width="' + w + '" height="' + Math.max(6, h * .11) + '" fill="' + rb[0] + '"/>';
    out += '<rect x="' + (w * .5 - Math.max(3, w * .055)) + '" y="0" width="' + Math.max(2, w * .035) + '" height="' + h + '" fill="' + rb[2] + '" opacity=".6"/>';
    // bow
    var bx = w * .5, by = Math.max(2, -h * .02);
    out += '<g transform="translate(' + bx + ' ' + by + ')"><path d="M0 4C-9 -7 -21 -8 -23 0c-1 8 11 12 23 6z" fill="' + rb[0] + '" stroke="' + rb[1] + '" stroke-width=".9"/><path d="M0 4C9 -7 21 -8 23 0c1 8-11 12-23 6z" fill="' + rb[0] + '" stroke="' + rb[1] + '" stroke-width=".9"/><ellipse cx="-13" cy="-1" rx="4" ry="2.2" fill="#fff" opacity=".28" transform="rotate(-20 -13 -1)"/><rect x="-4" y="0" width="8" height="9" rx="3" fill="' + rb[2] + '" stroke="' + rb[1] + '" stroke-width=".8"/></g>';
    // highlights
    out += '<path d="M4 ' + (h * .22) + 'v' + (h * .5) + '" stroke="#fff" stroke-width="1.4" stroke-linecap="round" opacity=".22"/>';
    return out + '</g>';
  }
  function xaSnowman(p, cx, baseY, sc){
    var out = '<g>';
    out += '<ellipse cx="' + cx + '" cy="' + (baseY + 1) + '" rx="' + (50 * sc) + '" ry="' + (8 * sc) + '" fill="#5c4a32" opacity=".17"/>';
    // twig arms behind body
    out += '<g fill="none" stroke="#7b4b2b" stroke-width="' + (3 * sc) + '" stroke-linecap="round"><path d="M' + (cx - 37 * sc) + ' ' + (baseY - 104 * sc) + 'L' + (cx - 74 * sc) + ' ' + (baseY - 124 * sc) + 'M' + (cx - 74 * sc) + ' ' + (baseY - 124 * sc) + 'l-11 3M' + (cx - 74 * sc) + ' ' + (baseY - 124 * sc) + 'l-2 -10"/><path d="M' + (cx + 37 * sc) + ' ' + (baseY - 104 * sc) + 'L' + (cx + 74 * sc) + ' ' + (baseY - 128 * sc) + 'M' + (cx + 74 * sc) + ' ' + (baseY - 128 * sc) + 'l11 3M' + (cx + 74 * sc) + ' ' + (baseY - 128 * sc) + 'l3 -10"/></g>';
    out += '<g stroke="#b9cad7" stroke-width="1.3"><circle cx="' + cx + '" cy="' + (baseY - 62 * sc) + '" r="' + (42 * sc) + '" fill="url(#' + p + 'Snowman)"/><circle cx="' + cx + '" cy="' + (baseY - 126 * sc) + '" r="' + (31 * sc) + '" fill="url(#' + p + 'Snowman)"/><circle cx="' + cx + '" cy="' + (baseY - 170 * sc) + '" r="' + (24 * sc) + '" fill="url(#' + p + 'Snowman)"/></g>';
    // snow shading arcs
    out += '<path d="M' + (cx + 18 * sc) + ' ' + (baseY - 92 * sc) + 'c' + (14 * sc) + ' ' + (7 * sc) + ' ' + (15 * sc) + ' ' + (19 * sc) + ' ' + (7 * sc) + ' ' + (32 * sc) + '" fill="none" stroke="#c6d7e3" stroke-width="2" opacity=".6"/>';
    // scarf
    out += '<path d="M' + (cx - 32 * sc) + ' ' + (baseY - 154 * sc) + 'c' + (20 * sc) + ' ' + (11 * sc) + ' ' + (44 * sc) + ' ' + (11 * sc) + ' ' + (64 * sc) + ' 0" fill="none" stroke="#b3261e" stroke-width="' + (12 * sc) + '" stroke-linecap="round"/><path d="M' + (cx - 32 * sc) + ' ' + (baseY - 154 * sc) + 'c' + (20 * sc) + ' ' + (11 * sc) + ' ' + (44 * sc) + ' ' + (11 * sc) + ' ' + (64 * sc) + ' 0" fill="none" stroke="#d74336" stroke-width="' + (3 * sc) + '" stroke-linecap="round" opacity=".7" transform="translate(0 -2)"/>';
    out += '<path d="M' + (cx + 23 * sc) + ' ' + (baseY - 150 * sc) + 'c' + (8 * sc) + ' ' + (9 * sc) + ' ' + (7 * sc) + ' ' + (24 * sc) + ' ' + (10 * sc) + ' ' + (36 * sc) + 'l' + (15 * sc) + ' -3c' + (-4 * sc) + ' -' + (10 * sc) + ' -' + (2 * sc) + ' -' + (24 * sc) + ' -' + (8 * sc) + ' -' + (34 * sc) + 'z" fill="#b3261e" stroke="#85150f" stroke-width="1"/><path d="M' + (cx + 34 * sc) + ' ' + (baseY - 118 * sc) + 'l' + (5 * sc) + ' ' + (13 * sc) + 'M' + (cx + 39 * sc) + ' ' + (baseY - 120 * sc) + 'l' + (4 * sc) + ' ' + (12 * sc) + 'M' + (cx + 44 * sc) + ' ' + (baseY - 121 * sc) + 'l' + (4 * sc) + ' ' + (11 * sc) + '" stroke="#e9c35a" stroke-width="1.4" stroke-linecap="round"/>';
    // head details: hat, eyes, nose, smile, cheeks
    out += '<g><path d="M' + (cx - 31 * sc) + ' ' + (baseY - 188 * sc) + 'h' + (62 * sc) + 'v' + (12 * sc) + 'h-' + (62 * sc) + 'z" fill="#233b2f"/><rect x="' + (cx - 25 * sc) + '" y="' + (baseY - 216 * sc) + '" width="' + (50 * sc) + '" height="' + (32 * sc) + '" rx="' + (4 * sc) + '" fill="#233b2f"/><rect x="' + (cx - 25 * sc) + '" y="' + (baseY - 197 * sc) + '" width="' + (50 * sc) + '" height="' + (10 * sc) + '" fill="#b3261e"/><path d="M' + (cx + 6 * sc) + ' ' + (baseY - 216 * sc) + 'l' + (3 * sc) + ' 0" stroke="#fff" opacity=".2" stroke-width="2"/></g>';
    out += '<g fill="#1f2b26"><circle cx="' + (cx - 8 * sc) + '" cy="' + (baseY - 177 * sc) + '" r="' + (3 * sc) + '"/><circle cx="' + (cx + 8 * sc) + '" cy="' + (baseY - 177 * sc) + '" r="' + (3 * sc) + '"/>' + '<circle cx="' + (cx - 9 * sc) + '" cy="' + (baseY - 178 * sc) + '" r="' + (.9 * sc) + '" fill="#fff" opacity=".8"/><circle cx="' + (cx + 7 * sc) + '" cy="' + (baseY - 178 * sc) + '" r="' + (.9 * sc) + '" fill="#fff" opacity=".8"/></g>';
    out += '<path d="M' + (cx - 2 * sc) + ' ' + (baseY - 172 * sc) + 'l' + (23 * sc) + ' ' + (5 * sc) + 'l' + (-22 * sc) + ' ' + (7 * sc) + 'z" fill="#e07a1f" stroke="#b65e12" stroke-width=".9"/><path d="M' + (cx - 8 * sc) + ' ' + (baseY - 159 * sc) + 'c' + (4 * sc) + ' ' + (5 * sc) + ' ' + (8 * sc) + ' ' + (5 * sc) + ' ' + (12 * sc) + ' 0c' + (4 * sc) + ' ' + (5 * sc) + ' ' + (8 * sc) + ' ' + (5 * sc) + ' ' + (12 * sc) + ' 0" fill="none" stroke="#1f2b26" stroke-width="1.5" stroke-linecap="round"/>';
    out += '<ellipse cx="' + (cx - 17 * sc) + '" cy="' + (baseY - 165 * sc) + '" rx="' + (5.5 * sc) + '" ry="' + (3.2 * sc) + '" fill="#e88b7e" opacity=".5"/><ellipse cx="' + (cx + 17 * sc) + '" cy="' + (baseY - 165 * sc) + '" rx="' + (5.5 * sc) + '" ry="' + (3.2 * sc) + '" fill="#e88b7e" opacity=".5"/>';
    // buttons
    out += '<g><circle cx="' + cx + '" cy="' + (baseY - 130 * sc) + '" r="' + (4.2 * sc) + '" fill="#b3261e" stroke="#85150f"/><circle cx="' + (cx - 1.3 * sc) + '" cy="' + (baseY - 131.4 * sc) + '" r="' + (1.1 * sc) + '" fill="#fff" opacity=".55"/><circle cx="' + cx + '" cy="' + (baseY - 104 * sc) + '" r="' + (4.6 * sc) + '" fill="#d4a537" stroke="#a67a22"/><circle cx="' + (cx - 1.4 * sc) + '" cy="' + (baseY - 105.5 * sc) + '" r="' + (1.2 * sc) + '" fill="#fff" opacity=".6"/><circle cx="' + cx + '" cy="' + (baseY - 76 * sc) + '" r="' + (5 * sc) + '" fill="#b3261e" stroke="#85150f"/><circle cx="' + (cx - 1.5 * sc) + '" cy="' + (baseY - 77.5 * sc) + '" r="' + (1.3 * sc) + '" fill="#fff" opacity=".55"/></g>';
    // snow on hat brim + shoulders
    out += '<path d="M' + (cx - 32 * sc) + ' ' + (baseY - 188 * sc) + 'c8 -4 18 -5 30 -5c12 0 23 1 33 5" fill="none" stroke="#fbfdff" stroke-width="' + (4 * sc) + '" stroke-linecap="round" opacity=".92"/>';
    return out + '</g>';
  }
  function xaCandy(x, y, sc, rot){
    return '<g transform="translate(' + x + ' ' + y + ') rotate(' + rot + ') scale(' + sc + ')"><ellipse cx="6" cy="3" rx="13" ry="4" fill="#4b3a26" opacity=".18"/><path d="M0 0V-76C0-108 38-108 38-78" fill="none" stroke="#85150f" stroke-width="15" stroke-linecap="round"/><path d="M0 0V-76C0-108 38-108 38-78" fill="none" stroke="#fbfdff" stroke-width="12" stroke-linecap="round"/><path d="M0 0V-76C0-108 38-108 38-78" fill="none" stroke="#b3261e" stroke-width="12" stroke-linecap="round" stroke-dasharray="9 11"/><path d="M-2 -16V-74" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".55"/></g>';
  }
  function xaGinger(x, y, sc, rot){
    return '<g transform="translate(' + x + ' ' + y + ') rotate(' + rot + ') scale(' + sc + ')"><ellipse cx="30" cy="2" rx="31" ry="5" fill="#4b3a26" opacity=".17"/>' +
      '<g fill="url(#xrGinger)" stroke="#8a5a2e" stroke-width="1.6" stroke-linejoin="round"><circle cx="30" cy="22" r="16"/><path d="M23 35h14l4 26-6 26c-1 4-8 4-9 0l-2-20-2 20c-1 4-8 4-9 0l-6-26z"/><path d="M18 43L3 55c-3 3-1 8 3 8l17-8zM42 43l15 12c3 3 1 8-3 8l-17-8z"/></g>' +
      '<g fill="none" stroke="#fbfdff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 15c3-5 8-7 11-7s8 2 11 7"/><path d="M20 31c2 3 5 4 10 4s8-1 10-4"/><path d="M25 37l5 5 5-5 5 5 5-5"/><path d="M25 59h10M27 66h6"/><path d="M8 58c4 0 8 1 12 3M52 58c-4 0-8 1-12 3"/><path d="M22 64l-2 14M38 64l2 14"/></g>' +
      '<g><circle cx="24" cy="19" r="2.2" fill="#3b2a1e"/><circle cx="36" cy="19" r="2.2" fill="#3b2a1e"/><path d="M25 27c3 3 7 3 10 0" fill="none" stroke="#3b2a1e" stroke-width="1.8" stroke-linecap="round"/></g>' +
      '<g><circle cx="30" cy="44" r="3" fill="#b3261e"/><circle cx="30" cy="53" r="3" fill="#1f5a3a"/><circle cx="30" cy="62" r="3" fill="#b3261e"/><circle cx="18" cy="43" r="2.4" fill="#1f5a3a"/><circle cx="42" cy="43" r="2.4" fill="#1f5a3a"/></g>' +
      '<path d="M16 9c-4-5-10-4-11 1 3 0 7 1 9 4zM22 8c3-5 9-6 12-2-4 0-7 2-9 5z" fill="#1f5a3a" stroke="#123a26" stroke-width=".8"/><circle cx="19" cy="11" r="2.2" fill="#b3261e"/></g>';
  }
  function xaHollySmall(x, y, sc, rot){
    return '<g transform="translate(' + x + ' ' + y + ') rotate(' + rot + ') scale(' + sc + ')"><g stroke="#123a26" stroke-width="1.2"><path d="M0 20C8 0 28 -6 46 2 40 22 22 32 4 30 0 29-2 25 0 20z" fill="#1f5a3a"/><path d="M46 0C64-8 82-2 90 12 78 24 60 24 46 16 42 12 42 5 46 0z" fill="#276b47"/><path d="M32 20c5-10 16-14 26-10 0 12-9 20-22 22-5 0-7-6-4-12z" fill="#174a30"/></g><g fill="#b3261e"><circle cx="30" cy="20" r="5.2"/><circle cx="42" cy="23" r="4.6"/><circle cx="36" cy="11" r="4"/></g><g fill="#fbfdff"><circle cx="9" cy="7" r="2.4"/><circle cx="78" cy="4" r="2"/><circle cx="66" cy="30" r="2.2"/></g></g>';
  }
  function xaSparkle(x, y, r, col){
    return '<g transform="translate(' + x + ' ' + y + ')" fill="' + (col || '#f1d480') + '" opacity=".85"><path d="M0 -' + r + 'L' + (r * .24) + ' -' + (r * .24) + 'L' + r + ' 0L' + (r * .24) + ' ' + (r * .24) + 'L0 ' + r + 'L-' + (r * .24) + ' ' + (r * .24) + 'L-' + r + ' 0L-' + (r * .24) + ' -' + (r * .24) + 'z"/><circle r="1.2"/></g>';
  }
  function xaGround(p, cx){
    return '<ellipse cx="' + cx + '" cy="365" rx="158" ry="15" fill="#5c4a32" opacity=".14"/>' +
      '<path d="M8 353C40 334 85 337 118 343 154 328 208 329 244 342 280 332 322 340 352 356 318 373 254 380 180 380 106 380 44 373 8 353Z" fill="url(#' + p + 'Snow)" stroke="#d7e3eb" stroke-width="1.3"/>' +
      '<path d="M36 353c38-9 66-7 96-2M206 346c28-6 58-4 86 5M144 360c24-4 50-4 74 0" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" opacity=".9"/>' +
      '<path d="M60 360c28-5 48-4 68-1M238 360c22-4 40-3 58 2" fill="none" stroke="#cddde8" stroke-width="1.4" stroke-linecap="round" opacity=".75"/>';
  }
  function xaSceneLeft(){
    var p = 'xl', out = '<svg viewBox="0 0 360 390" aria-hidden="true" focusable="false">' + xaDefs(p) + xaGround(p, 180);
    out += xaTree(p, 180, 44, 348, 104, 1, 'left');
    // gift pile in front of the trunk
    out += xaGift(86, 362, 70, 50, 'red', 'gold', 'snow', -5);
    out += xaGift(250, 361, 68, 48, 'green', 'ivory', 'dots', 5);
    out += xaGift(164, 367, 54, 38, 'gold', 'red', 'stripes', -2);
    out += '<path d="M218 360c8-15 22-16 30-2 7 12-5 20-19 16" fill="none" stroke="#fbfdff" stroke-width="5" stroke-linecap="round" opacity=".95"/>';
    out += xaHollySmall(46, 332, .72, -8);
    out += xaSparkle(70, 50, 6) + xaSparkle(300, 92, 5) + xaSparkle(304, 240, 4.4, '#fff') + xaSparkle(42, 190, 4.6, '#fff') + xaSparkle(326, 170, 3.4);
    return out + '</svg>';
  }
  function xaSceneRight(){
    var p = 'xr', out = '<svg viewBox="0 0 360 390" aria-hidden="true" focusable="false">' + xaDefs(p) + xaGround(p, 184);
    out += xaTree(p, 282, 96, 346, 70, .82, 'right');
    out += xaSnowman(p, 120, 354, .94);
    out += xaGift(206, 362, 64, 47, 'green', 'gold', 'snow', 4);
    out += xaGift(264, 362, 54, 40, 'red', 'ivory', 'dots', -4);
    out += xaGift(232, 371, 42, 30, 'gold', 'red', 'stripes', -1);
    out += xaCandy(56, 354, .84, 8);
    out += xaGinger(72, 360, .78, -7);
    out += xaHollySmall(10, 342, .66, -6);
    out += xaSparkle(326, 100, 5.4) + xaSparkle(196, 58, 4.2, '#fff') + xaSparkle(44, 190, 5, '#fff') + xaSparkle(334, 250, 4, '#fff') + xaSparkle(178, 168, 3.4);
    return out + '</svg>';
  }
  function xaSceneFooter(){
    var p = 'xf', out = '<svg viewBox="0 0 360 390" aria-hidden="true" focusable="false">' + xaDefs(p) + xaGround(p, 180);
    out += xaTree(p, 264, 120, 344, 64, .74, 'right');
    out += xaSnowman(p, 122, 350, .82);
    out += xaGift(194, 360, 56, 42, 'red', 'gold', 'snow', 4);
    out += xaGift(248, 362, 50, 38, 'green', 'ivory', 'dots', -4);
    out += xaCandy(60, 350, .72, 7);
    out += xaGinger(80, 358, .64, -7);
    out += xaHollySmall(8, 340, .6, -6);
    out += xaSparkle(326, 120, 5) + xaSparkle(44, 190, 4.4, '#fff') + xaSparkle(322, 260, 4, '#fff');
    return out + '</svg>';
  }
  function xaSceneSub(){
    var p = 'xs', out = '<svg viewBox="0 0 360 390" aria-hidden="true" focusable="false">' + xaDefs(p) + xaGround(p, 184);
    out += xaTree(p, 276, 110, 344, 62, .72, 'right');
    out += xaSnowman(p, 132, 350, .8);
    out += xaGift(196, 360, 58, 44, 'red', 'gold', 'snow', 4);
    out += xaGift(252, 362, 48, 36, 'green', 'ivory', 'dots', -4);
    out += xaCandy(64, 350, .68, 7);
    out += xaGinger(84, 358, .6, -7);
    out += xaHollySmall(10, 340, .58, -6);
    out += xaSparkle(326, 120, 5) + xaSparkle(44, 190, 4.4, '#fff');
    return out + '</svg>';
  }
  function xaLights(){
    var out = '<svg viewBox="0 0 1200 46" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d="M0 6C120 38 220 38 300 22S450 34 600 22 760 36 900 22 1080 36 1200 6" fill="none" stroke="#2f5f46" stroke-width="1.6" opacity=".7"/>';
    var cols = ['#ffe7a0', '#f7a48f', '#b7e3c0', '#ffd27a', '#fbfdff'];
    for(var i = 0; i < 15; i++){
      var x = 36 + i * 80.5, y = 12 + Math.sin((i + .4) * .62) * 8 + (i % 3 === 0 ? 3 : 0);
      out += '<g><circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="8.4" fill="' + cols[i % cols.length] + '" opacity=".18"/><rect x="' + (x - 2.6) + '" y="' + (y - 8.5) + '" width="5.2" height="4" rx="1.2" fill="#3d4b3b"/><ellipse cx="' + x.toFixed(1) + '" cy="' + (y - 1).toFixed(1) + '" rx="4.2" ry="5.6" fill="' + cols[i % cols.length] + '"/><ellipse cx="' + (x - 1.3).toFixed(1) + '" cy="' + (y - 2.6).toFixed(1) + '" rx="1.2" ry="1.8" fill="#fff" opacity=".8"/></g>';
    }
    return out + '</svg>';
  }
  var XMAS_SCENE_L = xaSceneLeft(), XMAS_SCENE_R = xaSceneRight(), XMAS_SCENE_FOOT = xaSceneFooter(), XMAS_SCENE_SUB = xaSceneSub(), XMAS_LIGHTS = xaLights();

  function initChristmas(){
    try{
      document.documentElement.classList.toggle('xmas-on', hwOn());
      var header = document.querySelector('.site-header');
      if(header && !header.querySelector('.xmas-header-decor')){
        var hd = document.createElement('span'); hd.className = 'xmas-header-decor'; hd.setAttribute('aria-hidden', 'true');
        hd.innerHTML = '<span class="xmas-head-holly">' + XMAS_HOLLY + '</span><span class="xmas-head-bell">' + XMAS_BELL + '</span>';
        header.appendChild(hd);
        var brand = header.querySelector('.brand');
        if(brand && !brand.querySelector('.xmas-santa--brand')){ var bh = document.createElement('span'); bh.className = 'xmas-santa xmas-santa--brand'; bh.setAttribute('aria-hidden', 'true'); bh.innerHTML = XMAS_HAT; brand.appendChild(bh); }
      }
      var hero = document.querySelector('.hero');
      if(hero && !hero.querySelector('.xmas-hero-decor')){
        var dec = document.createElement('div'); dec.className = 'xmas-hero-decor'; dec.setAttribute('aria-hidden', 'true');
        dec.innerHTML = '<span class="xmas-lights">' + XMAS_LIGHTS + '</span><span class="xmas-corner xmas-corner--l">' + XMAS_HOLLY + '</span><span class="xmas-corner xmas-corner--r">' + XMAS_HOLLY + '</span><span class="xmas-bells">' + XMAS_BELL + '</span><span class="xmas-scene xmas-scene--l">' + XMAS_SCENE_L + '</span><span class="xmas-scene xmas-scene--r">' + XMAS_SCENE_R + '</span><span class="xmas-floor-snow"></span>';
        var anchor = hero.querySelector('.hero-bg') || hero.firstChild;
        if(anchor && anchor.parentNode === hero) hero.insertBefore(dec, anchor.nextSibling); else hero.appendChild(dec);
        var inner = hero.querySelector('.hero-inner');
        if(inner && !hero.querySelector('.xmas-santa--hero')){ var hh = document.createElement('span'); hh.className = 'xmas-santa xmas-santa--hero'; hh.setAttribute('aria-hidden', 'true'); hh.innerHTML = XMAS_HAT; inner.insertBefore(hh, inner.firstChild); }
        var eyebrow = hero.querySelector('.hero-eyebrow');
        if(eyebrow && !hero.querySelector('.xmas-pill')){
          var pill = document.createElement('span'); pill.className = 'xmas-pill'; pill.innerHTML = XMAS_MINI + '<span>' + T('圣诞快乐 · 2026', 'Merry Christmas · 2026') + '</span>';
          eyebrow.parentNode.insertBefore(pill, eyebrow.nextSibling);
        }
      }
      if(!hero){
        var sub = document.querySelector('.submast');
        if(sub && !sub.querySelector('.xmas-sub-decor')){
          var sd = document.createElement('div'); sd.className = 'xmas-sub-decor'; sd.setAttribute('aria-hidden', 'true');
          sd.innerHTML = '<span class="xmas-sub-scene">' + XMAS_SCENE_SUB + '</span>';
          sub.appendChild(sd);
          var kicker = sub.querySelector('.submast-kicker');
          if(kicker && !sub.querySelector('.xmas-pill')){
            var sp = document.createElement('span'); sp.className = 'xmas-pill xmas-pill--sub'; sp.innerHTML = XMAS_MINI + '<span>' + T('圣诞快乐 · 2026', 'Merry Christmas · 2026') + '</span>';
            kicker.parentNode.insertBefore(sp, kicker.nextSibling);
          }
        }
      }
      var kicks = document.querySelectorAll('.server-card .server-kicker');
      for(var i = 0; i < kicks.length; i++){ if(!kicks[i].querySelector('.xmas-mini')){ var mf = document.createElement('span'); mf.className = 'xmas-mini'; mf.setAttribute('aria-hidden', 'true'); mf.innerHTML = XMAS_FLAKE; kicks[i].appendChild(mf); } }
      var foot = document.querySelector('.site-footer');
      if(foot && !foot.querySelector('.xmas-footer-decor')){
        var fd = document.createElement('div'); fd.className = 'xmas-footer-decor'; fd.setAttribute('aria-hidden', 'true');
        fd.innerHTML = '<span class="xmas-foot-garland"></span><span class="xmas-foot-string">' + XMAS_LIGHTS + '</span><span class="xmas-foot-holly">' + XMAS_HOLLY + '</span><span class="xmas-foot-scene">' + XMAS_SCENE_FOOT + '</span><span class="xmas-foot-flake">' + XMAS_FLAKE + '</span>';
        foot.appendChild(fd);
        var fbrand = foot.querySelector('.brand');
        if(fbrand && !fbrand.querySelector('.xmas-santa--foot')){ var fh = document.createElement('span'); fh.className = 'xmas-santa xmas-santa--foot'; fh.setAttribute('aria-hidden', 'true'); fh.innerHTML = XMAS_HAT; fbrand.appendChild(fh); }
      }
      var mini = document.querySelector('.site-footer .footer-official-mini');
      if(mini && !document.getElementById('hwToggle')){
        var tb = document.createElement('button'); tb.type = 'button'; tb.id = 'hwToggle'; tb.className = 'hw-toggle xmas-toggle';
        tb.innerHTML = XMAS_MINI + '<span class="hw-toggle-label"></span>';
        mini.appendChild(tb);
        tb.addEventListener('click', function(){
          var next = !hwOn();
          try{ localStorage.setItem('pz_christmas', next ? '1' : '0'); }catch(e){}
          xmasApply();
        });
      }
      hwUpdateToggle();
      xmasSnowStart();
      try{
        window.removeEventListener('storage', window.__pzXmasStorage);
        window.__pzXmasStorage = function(ev){ if(ev && ev.key === 'pz_christmas'){ xmasApply(); } };
        window.addEventListener('storage', window.__pzXmasStorage);
      }catch(e){}
    }catch(e){}
  }
  window.PZXmas = { on: hwOn, apply: xmasApply, snowCount: function(){ return XMAS_SNOW_STATE.flakes.length; }, snowActive: function(){ return !!XMAS_SNOW_STATE.raf; }, reduced: xmasPrefersReduced };
  initChristmas();


  // expose for QA / future channel integration
  window.PZAdminZones = {setZone:setZone, refreshServer:loadAdminServer, refreshFeedback:function(){ return loadFeedback(true); }, getZone:function(){ return zone; }, getServerData:function(){ return serverData; }};
  setZone('site');
})();
