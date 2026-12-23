/* pz-status.js — 养老鼠服 · 实时在线玩家（官网 / App 共用）
 * 数据：优先 fetch('server-status.json')（可放真实数据）；否则用演示数据每 30 秒刷新。v18 热修：原 60ms 轮询降至 30s（与活点地图刷新对齐，避免高频请求）。
 * 用法：页面放 <section id="server-live"></section> 或自动插入到 #multi / #feed 附近。
 * 真实数据格式：
 * {"updated":"2026-12-22T22:50:00+08:00","servers":[
 *   {"id":"bao","name":"宝贝一服","host":"99x.mc6.cn","port":13026,"max":24,
 *    "players":[{"name":"玩家名","loc":"河畔镇"}]},
 *   {"id":"ace","name":"血十字二服","host":"ace.mc6.cn","port":24525,"max":24,"players":[...]}]}
 */
(function(){

  var ADMIN_NAMES = window.PZ_ADMIN_NAMES || (window.PZ_ADMIN_NAMES = [{ name: '魔丸腐竹少年游', role: '服主' }, { name: '服主', role: '管理员' }]);
  function adminRole(name) { for (var ai = 0; ai < ADMIN_NAMES.length; ai++) { if (ADMIN_NAMES[ai].name === name) return ADMIN_NAMES[ai].role || '管理员'; } return ''; }
  var SERVERS = [
    { id:'bao', name:'宝贝一服', host:'99x.mc6.cn', port:13026, max:24 },
    { id:'ace', name:'血十字二服', host:'ace.mc6.cn', port:24525, max:24 }
  ];
  var NAMES = ['养老鼠_阿强','河畔钓鱼佬','Knox老陈','西点亡命徒','模组收集癖','rosewood消防员','一个人的第七天','Muldraugh搬砖工','老李','小林','夜班工人','Alice','老张','橘子汽水','带带大师兄','超市理货员','开卡车的王师傅','二楼安全屋','退休老干部','摸鱼选手'];
  var LOCS = ['河畔镇','玫瑰木','穆德拉夫','西点','路易斯维尔','郊外安全屋','Muldraugh 仓库区','西点加油站','河畔小屋','玫瑰木消防局','西点超市','路易斯维尔医院'];
  var state = { servers: [], updated: 0, real: false, timer: null };
  function pzIsEN(){ try{ return localStorage.getItem('pz_lang') === 'en' || document.documentElement.lang === 'en'; }catch(e){ return false; } }
  function T(zh, en){ return pzIsEN() ? en : zh; }
  function enLoc(x){
    if(!pzIsEN()) return x;
    var m = {'河畔镇':'Riverside','玫瑰木':'Rosewood','穆德拉夫':'Muldraugh','西点':'West Point','路易斯维尔':'Louisville','其他':'Other','郊外安全屋':'Safehouse','河畔小屋':'Riverside cabin','玫瑰木消防局':'Rosewood FD','西点加油站':'West Point gas','西点超市':'West Point market','路易斯维尔医院':'Louisville hospital','Muldraugh 仓库区':'Muldraugh depot','Muldraugh 仓库区':'Muldraugh depot'};
    return m[x] || x;
  }
  function enSrv(name){ if(!pzIsEN()) return name; if(name.indexOf('宝贝')>=0) return 'Bao Server 1'; if(name.indexOf('血十字')>=0) return 'Ace Server 2'; return name; }

  function pick(a){ return a[Math.floor(Math.random()*a.length)]; }
  function seedServers(){
    var idx = 0;
    return SERVERS.map(function(s, si){
      var n = 4 + Math.floor(Math.random()*9);           // 4–12 人
      var players = [];
      for(var i=0;i<n;i++){ players.push({ name: NAMES[(si*7 + i*3 + 1) % NAMES.length], loc: LOCS[(si*5 + i*2) % LOCS.length] }); }
      return { id:s.id, name:s.name, host:s.host, port:s.port, max:s.max, players:players };
    });
  }
  function simulateStep(){
    state.servers.forEach(function(sv){
      // 偶发加入 / 离开
      if(Math.random() < 0.45 && sv.players.length < sv.max){
        var nm = pick(NAMES);
        if(!sv.players.some(function(p){return p.name===nm;})) sv.players.push({ name:nm, loc:pick(LOCS) });
      }
      if(Math.random() < 0.35 && sv.players.length > 2) sv.players.splice(Math.floor(Math.random()*sv.players.length),1);
      // 玩家换地点
      sv.players.forEach(function(p){ if(Math.random() < 0.25) p.loc = pick(LOCS); });
    });
    state.updated = Date.now();
    state.real = false;
    render();
  }

  function ensureBox(){
    var box = document.getElementById('server-live');
    if(box) return box;
    box = document.createElement('section');
    box.id = 'server-live';
    box.className = 'pz-live';
    var anchor = document.getElementById('multi') || document.getElementById('feed') || document.getElementById('shop');
    if(anchor && anchor.parentNode){
      anchor.parentNode.insertBefore(box, anchor.nextSibling);
    } else {
      document.body.insertBefore(box, document.body.firstChild);
    }
    return box;
  }

  function stamp(){
    var d = new Date(state.updated || Date.now());
    function p(n){ return (n<10?'0':'')+n; }
    return p(d.getHours())+':'+p(d.getMinutes())+':'+p(d.getSeconds());
  }

  function render(){
    var box = ensureBox();
    var total = 0;
    state.servers.forEach(function(s){ total += (typeof s.online === 'number' ? s.online : s.players.length); });
    var cards = state.servers.map(function(s){
      var cnt = (typeof s.online === 'number' ? s.online : s.players.length);
      var pct = Math.max(4, Math.round(cnt / s.max * 100));
      return '<div class="pzl-srv">'
        + '<div class="pzl-srv-top"><span class="pzl-dot"></span><b>' + s.name + '</b><span class="pzl-cap">' + cnt + ' / ' + s.max + ' 在线</span></div>'
        + '<div class="pzl-addr"><code>' + s.host + ':' + s.port + '</code></div>'
        + '<div class="pzl-bar"><i style="width:' + pct + '%"></i></div>'
        + '</div>';
    }).join('');
    var rows = [];
    state.servers.forEach(function(s){
      s.players.forEach(function(p){
        var _zone = s.id === 'bao' ? '一区' : (s.id === 'ace' ? '二区' : '');
        rows.push('<tr><td class="pzl-nm">' + (_zone ? '<span class="pzl-zone">' + _zone + ' · </span>' : '') + (adminRole(p.name) ? '<span class="pz-admin-name">' + escapeHtml(p.name) + '</span><span class="pz-admin-badge">' + escapeHtml(adminRole(p.name)) + '</span>' : escapeHtml(p.name)) + '</td><td><span class="pzl-tag">' + s.name + '</span></td><td class="pzl-loc">📍 ' + escapeHtml(enLoc(p.loc)) + '</td></tr>');
      });
    });
    /* 地区分布 */
    var ZONES = ['河畔镇','玫瑰木','穆德拉夫','西点','路易斯维尔','其他'];
    var zoneCount = {}; ZONES.forEach(function(z){ zoneCount[z] = 0; });
    state.servers.forEach(function(s){
      s.players.forEach(function(p){
        var l = p.loc || '';
        var z = '其他';
        if(l.indexOf('河畔') >= 0) z = '河畔镇';
        else if(l.indexOf('玫瑰木') >= 0) z = '玫瑰木';
        else if(l.indexOf('穆德拉夫') >= 0) z = '穆德拉夫';
        else if(l.indexOf('西点') >= 0) z = '西点';
        else if(l.indexOf('路易斯维尔') >= 0) z = '路易斯维尔';
        zoneCount[z] = (zoneCount[z] || 0) + 1;
      });
    });
    var zonesHtml = ZONES.map(function(z){
      return '<div class="pzl-zone' + (zoneCount[z] ? ' on' : '') + '"><b>' + zoneCount[z] + '</b><span>' + z + '</span></div>';
    }).join('');
    box.innerHTML =
      '<div class="pzl-wrap">'
      + '<div class="pzl-head">'
      +   '<div><div class="pzl-eyebrow">' + T('实时 · 服务器状态', 'LIVE · SERVER STATUS') + '</div><h2 class="pzl-title">' + T('服务器实时在线','Live Server Status') + '</h2></div>'
      +   '<div class="pzl-total"><b id="pzOnline">' + total + '</b><span>' + T('人在线','online') + '</span></div>'
      + '</div>'
      + (state.demo ? '<div class="pzl-banner">' + T('⚠ 当前为演示数据：未获取到服务器实时数据源（每 30 秒自动重试）。','⚠ Demo data: live server feed is unavailable (retrying every 30s).') + '</div>' : (state.stale ? '<div class="pzl-banner stale">' + T('使用上次成功获取的数据（可能稍有延迟，正在重试）。','Showing the last successful data (slightly delayed, retrying).') + '</div>' : ''))
      + '<div class="pzl-srvs">' + cards + '</div>'
      + (rows.length ? '<div class="pzl-zonewrap"><div class="pzl-zhead"><span>' + T('🗺️ 地区分布 · 实时','🗺️ Region distribution · live') + '</span><span>' + T('刷新时间','Updated') + ' <b id="pzlTime">' + stamp() + '</b></span></div><div class="pzl-zones">' + zonesHtml + '</div></div>' : '')
      + '<div class="pzl-players"><div class="pzl-ph"><span>' + T('玩家','Player') + '</span><span>' + T('服务器','Server') + '</span><span>' + T('所在地','Location') + '</span></div>'
      + '<div class="pzl-rows">'
      + (rows.length ? '<table class="pzl-table"><tbody>' + rows.join('') + '</tbody></table>' : '<p class="pzl-empty">' + (pzIsEN() ? ('<b>' + total + '</b> online · player names / locations require RCON (counts from public monitoring).') : ('在线 <b>' + total + '</b> 人 · 玩家名单 / 所在地需开启 RCON 后上报（当前在线人数来自公开监测数据）')) + '</p>')
      + '</div></div>'
      + '<div class="pzl-foot"><span>' + T('每 30 秒刷新 · 最近更新','Refresh every 30s · updated') + ' ' + stamp() + '</span><span>' + T(state.real ? (state.stale ? '数据：上次上报（缓存）' : '数据：养老鼠服实时上报') : '演示数据 · 未连上实时源', state.real ? (state.stale ? 'Data: last report (cached)' : 'Data: live report') : 'Demo data · not connected') + '</span></div>'
      + '</div>';
    injectCss();
  }
  function escapeHtml(s){ return String(s).replace(/[&<>"']/g,function(m){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m];}); }

  var cssDone = false;
  function injectCss(){
    if(cssDone || document.getElementById('pzl-css')) return;
    cssDone = true;
    var st = document.createElement('style');
    st.id = 'pzl-css';
    st.textContent = [
      '.pz-live{padding:86px 0;position:relative;z-index:2}',
      '.pzl-wrap{max-width:1120px;margin:0 auto;padding:0 24px}',
      '.pzl-head{display:flex;align-items:flex-end;justify-content:space-between;gap:18px;margin-bottom:22px}',
      '.pzl-eyebrow{font-size:11px;letter-spacing:.26em;color:#0071e3;font-weight:700;margin-bottom:8px}',
      '.pzl-title{font-size:clamp(28px,4.5vw,48px);font-weight:900;letter-spacing:-1.4px;color:#1d1d1f;line-height:1.05}',
      '.pzl-total{text-align:right}',
      '.pzl-total b{font-size:64px;font-weight:900;letter-spacing:-2px;background:linear-gradient(90deg,#0a8f3c,#0071e3);-webkit-background-clip:text;background-clip:text;color:transparent;line-height:1}',
      '.pzl-total span{display:block;font-size:12px;color:#6e6e73;letter-spacing:.12em}',
      '.pzl-banner{margin:-8px 0 14px;border:1px solid #ffd60a;background:#fffbe6;color:#7a5d00;border-radius:12px;padding:10px 14px;font-size:12.5px;line-height:1.6}',
      '.pzl-banner.stale{border-color:#cfe3ff;background:#f2f8ff;color:#24537d}',
      '.pzl-srvs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-bottom:14px}',
      '.pzl-srv{border:1px solid #e3e4e8;border-radius:20px;padding:18px 20px;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.03)}',
      '.pzl-srv-top{display:flex;align-items:center;gap:8px;font-size:15px}',
      '.pzl-srv-top b{font-weight:800;color:#1d1d1f}',
      '.pzl-dot{width:8px;height:8px;border-radius:50%;background:#30d158;box-shadow:0 0 0 4px rgba(48,209,88,.18)}',
      '.pzl-cap{margin-left:auto;font-size:12px;color:#6e6e73}',
      '.pzl-addr{margin:8px 0 10px;} .pzl-addr code{font-family:ui-monospace,Consolas,monospace;font-size:15px;color:#1d1d1f;background:#f5f5f7;border-radius:8px;padding:4px 9px}',
      '.pzl-bar{height:6px;border-radius:99px;background:#eef0f2;overflow:hidden} .pzl-bar i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#30d158,#0071e3)}',
      '.pzl-zonewrap{margin:0 0 14px;border:1px solid #e3e4e8;border-radius:20px;background:#fff;padding:14px 18px}',
      '.pzl-zhead{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;color:#86868b;margin-bottom:10px}',
      '.pzl-zhead b{font-family:ui-monospace,Consolas,monospace;color:#0071e3;font-size:13px}',
      '.pzl-zones{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}',
      '.pzl-zone{border:1px solid #eef0f2;border-radius:12px;padding:10px 6px;text-align:center;background:#fafafb}',
      '.pzl-zone.on{border-color:#cfe3ff;background:#f2f8ff}',
      '.pzl-zone b{display:block;font-size:22px;font-weight:800;color:#1d1d1f;line-height:1.15}',
      '.pzl-zone.on b{color:#0071e3}',
      '.pzl-zone span{font-size:11px;color:#6e6e73}',
      '.pzl-players{border:1px solid #e3e4e8;border-radius:20px;background:#fff;overflow:hidden}',
      '.pzl-ph{display:grid;grid-template-columns:1.2fr 1fr 1fr;gap:8px;padding:12px 18px;font-size:11px;letter-spacing:.14em;color:#86868b;background:#fafafb;border-bottom:1px solid #eef0f2}',
      '.pzl-rows{max-height:340px;overflow-y:auto;overflow-x:hidden}',
      '.pzl-table{width:100%;border-collapse:collapse}',
      '.pzl-table td{padding:10px 18px;font-size:13.5px;border-bottom:1px solid #f0f1f3;color:#1d1d1f;vertical-align:middle}',
      '.pzl-table tr:last-child td{border-bottom:0}',
      '.pzl-nm{font-weight:600;overflow-wrap:anywhere} .pzl-loc{color:#424245}',
      '.pzl-tag{font-size:11px;border-radius:999px;background:#f0f5ff;color:#0066cc;padding:3px 9px;white-space:nowrap}',
      '.pzl-foot{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:11.5px;color:#86868b;margin-top:12px}',
      '.pzl-empty{padding:20px 18px;color:#86868b;font-size:13px}',
      '@media (max-width:720px){',
      ' .pz-live{padding:56px 0} .pzl-wrap{padding:0 16px}',
      ' .pzl-head{flex-direction:column;align-items:flex-start;gap:6px}',
      ' .pzl-total{text-align:left} .pzl-total b{font-size:48px}',
      ' .pzl-srvs{grid-template-columns:1fr}',
      ' .pzl-zones{grid-template-columns:repeat(3,minmax(0,1fr))} .pzl-zone b{font-size:19px}',
      ' .pzl-ph,.pzl-table td{padding-left:12px;padding-right:12px}',
      ' .pzl-ph{grid-template-columns:1.3fr .8fr 1fr} .pzl-tag{font-size:10px;padding:2px 7px}',
      '}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function applyData(d){
    if(!d || !Array.isArray(d.servers)) return false;
    state.servers = d.servers.map(function(s){
      var pls = (Array.isArray(s.players)?s.players:[]).map(function(p){
        return typeof p==='string' ? {name:p, loc:'—'} : {name:p.name||'玩家', loc:p.loc||'—'};
      });
      var online = (typeof s.online === 'number') ? s.online : pls.length;
      return { id:s.id||'', name:s.name||'服务器', host:s.host||'', port:s.port||'', max:s.max||24,
               online: online, players: pls };
    });
    state.updated = Date.now();
    state.real = true;
    state.demo = false;
    if(d.updated){ var tt = Date.parse(d.updated); if(!isNaN(tt)) state.updated = tt; }
    render();
    return true;
  }

  var NTFY_JSON = 'https://push.tchncs.de/pzsite_laolaoshu_status/json?poll=1&since=10m';
  var CACHE_KEY = 'pz_status_cache_v1';
  var lastFailAt = 0;

  function readCache(){
    try{ var c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); if(c && c.d && Array.isArray(c.d.servers)) return c; }catch(e){}
    return null;
  }
  function writeCache(d){ try{ localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), d: d })); }catch(e){} }

  function fakeFallback(){
    state.stale = false;
    if(!state.servers.length){ state.servers = seedServers(); state.updated = Date.now(); }
    else simulateStep();
    state.real = false; state.demo = true;
    render();
  }

  // 共享轮询：同一时刻只发一个 server-status.json 请求（地图模块复用同一个 Promise）——短时间（55ms）内并发调用复用同一 Promise；轮询已降至 30s
  window.__pzStatusFetch = window.__pzStatusFetch || (function(){
    var last = { t: 0, p: null };
    return function(){
      var now = Date.now();
      if(last.p && now - last.t < 55) return last.p;
      last.t = now;
      last.p = fetch('server-status.json?t=' + now, {cache:'no-store'}).then(function(r){
        if(!r.ok) throw new Error('no json');
        return r.json();
      });
      return last.p;
    };
  })();

  function tick(){
    if(Date.now() - lastFailAt < 25000) return; // 失败后退避 25 秒，避免继续撞 429
    // 1) 同源 server-status.json（可选，手动放）
    (window.__pzStatusFetch ? window.__pzStatusFetch() : fetch('server-status.json?t=' + Date.now(), {cache:'no-store'}).then(function(r){
      if(!r.ok) throw new Error('no json');
      return r.json();
    })).then(function(d){
      if(!applyData(d)) throw new Error('bad');
      state.stale = false; writeCache(d); render();
    }).catch(function(){
      // 2) 游戏服务器实时上报（EasyMon/RCON 采集器 -> push.tchncs.de）
      fetch(NTFY_JSON, {cache:'no-store'}).then(function(r){
        if(!r.ok) throw new Error('ntfy http ' + r.status);
        return r.text();
      }).then(function(txt){
        var lines = String(txt || '').trim().split('\n').filter(Boolean);
        if(!lines.length) throw new Error('ntfy empty');
        var last = JSON.parse(lines[lines.length - 1]);
        var msg = last.message || last;
        var d = (typeof msg === 'string') ? JSON.parse(msg) : msg;
        if(!applyData(d)) throw new Error('bad ntfy data');
        state.stale = false; state.demo = false;
        writeCache(d);
        render();
      }).catch(function(){
        lastFailAt = Date.now();
        var c = readCache();
        if(c){
          // 用最后一份真实数据（可能稍旧）——不伪造玩家
          if(applyData(c.d)){ state.stale = true; render(); }
        } else {
          fakeFallback();
        }
      });
    });
  }

  function boot(){
    injectCss();
    if(!document.getElementById('server-live')) ensureBox();
    var c = readCache();
    if(c){ try{ applyData(c.d); state.stale = true; render(); }catch(e){} }
    tick();
    if(state.timer) clearInterval(state.timer);
    state.timer = setInterval(tick, 30000); // v18 热修：原 60ms → 30s
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
