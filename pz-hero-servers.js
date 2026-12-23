/* pz-hero-servers.js — 服务器区真实数据（功能融合版）
 * 数据源：同源 server-status.json（A2S：updated / servers[].online|max|host|port|players）。
 * 不再展示「地图」字段；不虚构数字。
 * 渲染：hero 的极简摘要 #heroSrvMini + 「服务器」区两张服务器卡内的实时数据块（IP/复制按钮/公告/无服密由静态卡片保留）。
 * 开服日期：window.PZ_OPENED 可配置（默认 ace = 2026-09-14 23:50:26 UTC+8；bao 留空 → 开服日期待补）。
 */
(function(){
  'use strict';
  var mini = document.getElementById('heroSrvMini');
  var cardOne = document.querySelector('.server-card--one');
  var cardTwo = document.querySelector('.server-card--two');
  if(!mini && !cardOne && !cardTwo) return;
  function isEN(){ try{ return localStorage.getItem('pz_lang') === 'en' || document.documentElement.lang === 'en'; }catch(e){ return false; } }
  function T(zh, en){ return isEN() ? en : zh; }
  var STATUS_URL = 'server-status.json';
  var REFRESH_MS = 30000;
  var KNOWN = [
    {id:'bao', fallbackName:'宝贝一服', card:cardOne},
    {id:'ace', fallbackName:'血十字二服', card:cardTwo}
  ];
  var OPENED = Object.assign({ ace: '2026-09-14T23:50:26+08:00', bao: '' }, window.PZ_OPENED || {});
  var lastData = null, lastFail = 0, loading = false;

  function pad(n){ return n < 10 ? '0' + n : '' + n; }
  function parseDate(v){ if(!v) return null; var d = new Date(v); return isNaN(d.getTime()) ? null : d; }
  function fmtDT(v, short){
    var d = parseDate(v); if(!d) return '—';
    var date = short ? (pad(d.getMonth()+1) + '-' + pad(d.getDate())) : (d.getFullYear() + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate()));
    return date + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function clock(v){ var d = parseDate(v) || new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
  function dayInfo(srv){
    var raw = (srv && (OPENED[srv.id] || OPENED[srv.host])) || '';
    if(!raw) return {known:false, value:'—', sub:T('开服日期待补', 'Launch date TBD'), opened:''};
    var t = parseDate(raw);
    if(!t) return {known:false, value:'—', sub:T('开服日期待补', 'Launch date TBD'), opened:''};
    var days = Math.max(0, Math.floor((Date.now() - t.getTime()) / 86400000));
    return {known:true, days:days, value:T('第 ' + days + ' 天', 'Day ' + days), sub:T('已开服 ' + days + ' 天 · 按开服日估算', 'Opened ' + days + ' days ago · estimated'), opened:fmtDT(raw, false)};
  }
  function el(tag, cls, text){ var n = document.createElement(tag); if(cls) n.className = cls; if(text !== undefined) n.textContent = text; return n; }
  function clear(n){ while(n.firstChild) n.removeChild(n.firstChild); }
  function byKey(data){
    var list = (data && Array.isArray(data.servers)) ? data.servers : [];
    var map = {};
    list.forEach(function(s){ if(!s) return; if(s.id) map[s.id] = s; if(s.host) map[s.host] = s; });
    return map;
  }
  function miniSummary(data){
    if(!mini) return;
    clear(mini);
    if(!data){
      mini.appendChild(el('span', 'hero-mini-loading', T('实时数据暂不可用 · 稍后自动重试', 'Live data unavailable · retrying automatically')));
      var a0 = el('a', 'hero-mini-link', T('查看服务器 ↓', 'View servers ↓')); a0.href = '#servers'; mini.appendChild(a0);
      return;
    }
    var map = byKey(data);
    var frag = document.createDocumentFragment();
    KNOWN.forEach(function(c, i){
      var s = map[c.id];
      if(i) frag.appendChild(el('span', 'hero-mini-sep', '·'));
      var chip = el('span', 'hero-mini-srv hero-mini-srv--' + c.id + (s ? ' is-online' : ' is-offline'));
      chip.appendChild(el('i', 'hero-mini-dot'));
      chip.appendChild(el('b', '', s ? (s.name || c.fallbackName) : c.fallbackName));
      chip.appendChild(el('span', 'hero-mini-count', s ? (String(s.online == null ? '—' : s.online) + ' / ' + String(s.max == null ? '—' : s.max)) : '—'));
      frag.appendChild(chip);
    });
    frag.appendChild(el('span', 'hero-mini-sep', '·'));
    frag.appendChild(el('span', 'hero-mini-updated', T('数据更新 ', 'Updated ') + fmtDT(data.updated, true) + ' ' + clock(data.updated)));
    mini.appendChild(frag);
    var a = el('a', 'hero-mini-link', T('查看服务器 ↓', 'View servers ↓')); a.href = '#servers'; mini.appendChild(a);
  }
  function statusBadge(card, offline){
    var b = card.querySelector('.server-live');
    if(!b) return;
    clear(b);
    b.appendChild(el('i', '', ''));
    b.appendChild(document.createTextNode(offline ? T('离线', 'Offline') : T('在线', 'Online')));
    b.classList.remove('is-online', 'is-offline');
    b.classList.add(offline ? 'is-offline' : 'is-online');
  }
  function realBlock(card, srv, data, offline, errorMsg){
    if(!card) return;
    var box = card.querySelector('.server-real');
    if(!box){
      box = el('div', 'server-real');
      var addr = card.querySelector('.server-address');
      if(addr && addr.parentNode) addr.parentNode.insertBefore(box, addr.nextSibling); else card.appendChild(box);
    }
    clear(box);
    statusBadge(card, offline);
    if(errorMsg && !data){
      box.appendChild(el('p', 'server-real-error', T('实时数据暂时不可用；稍后自动重试。', 'Live data is temporarily unavailable; retrying automatically.')));
      return;
    }
    var head = el('div', 'server-real-head');
    head.appendChild(el('span', 'server-real-kicker', T('实时数据', 'LIVE DATA · REAL TIME')));
    head.appendChild(el('span', 'server-real-updated', T('数据更新 ', 'Updated ') + fmtDT(data.updated, false)));
    box.appendChild(head);
    var stats = el('div', 'server-real-stats');
    function cell(label, value, sub, cls){
      var c = el('div', 'server-real-stat' + (cls ? ' ' + cls : ''));
      c.appendChild(el('span', 'server-real-label', label));
      var b = el('b', 'server-real-value', value);
      c.appendChild(b);
      if(sub) c.appendChild(el('small', 'server-real-sub', sub));
      return c;
    }
    var online = (!offline && srv && srv.online != null) ? String(srv.online) : '—';
    var max = (!offline && srv && srv.max != null) ? String(srv.max) : '—';
    stats.appendChild(cell(T('在线人数', 'Players online'), online + ' / ' + max, T('A2S 当前在线 / 上限', 'A2S online / max'), 'server-real-stat--online'));
    var di = dayInfo(srv || {});
    stats.appendChild(cell(T('开服 / 游戏内天数', 'Launch / in-game days'), di.value, di.known ? (di.sub + T(' · 开服 ', ' · opened ') + di.opened) : di.sub, 'server-real-stat--days' + (di.known ? '' : ' is-pending')));
    stats.appendChild(cell(T('存档时间', 'Save time'), offline ? '—' : fmtDT(data.updated, false), T('数据更新（最后数据时间）', 'Data update (last data time)'), 'server-real-stat--saved'));
    box.appendChild(stats);
    var foot = el('div', 'server-real-foot');
    foot.appendChild(el('span', '', T('数据来自 server-status.json · 约每分钟 A2S 更新 · 页面每 30 秒同步', 'Source: server-status.json · A2S about once a minute · page syncs every 30s')));
    var a = el('a', 'server-real-link', T('查看实时在线与玩家地图 ↗', 'Live status & player map ↗'));
    a.href = 'live.html#server-map'; // v16：站内链接同一窗口（不再新标签）
    foot.appendChild(a);
    box.appendChild(foot);
  }
  function render(data, errorMsg){
    if (window.__PZLivePushLast && Date.now() - window.__PZLivePushLast < 15000 && data && data.source !== 'live-push') return;
    lastData = data || lastData;
    miniSummary(lastData);
    var map = byKey(lastData);
    KNOWN.forEach(function(c){
      if(!c.card) return;
      var s = map[c.id] || null;
      realBlock(c.card, s || {id:c.id, name:c.fallbackName}, lastData, !s, errorMsg);
    });
  }
  function renderError(msg){
    if(lastData){ render(lastData, msg); return; }
    if(mini){ clear(mini); mini.appendChild(el('span', 'hero-mini-loading', T('实时数据暂时不可用 · 将自动重试', 'Live data unavailable · will retry automatically'))); var a = el('a', 'hero-mini-link', T('查看服务器 ↓', 'View servers ↓')); a.href = '#servers'; mini.appendChild(a); }
    KNOWN.forEach(function(c){ if(c.card) realBlock(c.card, {id:c.id, name:c.fallbackName}, null, true, msg || 'error'); });
  }
  function load(){
    if(loading) return;
    loading = true;
    fetch(STATUS_URL + '?t=' + Date.now(), {cache:'no-store'}).then(function(r){
      if(!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function(data){
      if(!data || !Array.isArray(data.servers)) throw new Error(T('数据格式不正确', 'bad data format'));
      lastFail = 0;
      render(data, '');
    }).catch(function(err){
      lastFail = Date.now();
      renderError((err && err.message) ? err.message : 'network error');
    }).then(function(){ loading = false; });
  }
  document.addEventListener('visibilitychange', function(){ if(!document.hidden && Date.now() - lastFail > 15000) load(); });
  window.addEventListener('storage', function(e){
    if(e && (e.key === 'pz_lang')) load();
  });
  load();
  setInterval(function(){ if(!document.hidden) load(); }, REFRESH_MS);
  document.addEventListener('pz:live', function(e){
    try {
      var p = e && e.detail; if(!p || !Array.isArray(p.servers)) return;
      var ss = p.servers.map(function(s){ var id = s.id === 'ace' ? 'ace' : 'bao'; return { id: id, name: s.n || s.name || (id === 'ace' ? '血十字二服' : '宝贝一服'), online: s.online, max: s.max, players: (p.players||[]).filter(function(x){return (x.s||'bao')===id;}).map(function(x){return {name:x.n, x:x.x, y:x.y, hp:x.hp, loc:'—'};}) }; });
      var data = { updated: new Date((p.ts ? p.ts * 1000 : Date.now())).toISOString(), source: 'live-push', servers: ss, total: p.total };
      render(data);
    } catch (err) {}
  });
  window.PZHeroServers = {refresh: load, applyLive: function(p){ try{ document.dispatchEvent(new CustomEvent('pz:live', {detail:p})); }catch(e){} }, getLast: function(){ return lastData; }, opened: OPENED, refreshMs: REFRESH_MS};
})();
