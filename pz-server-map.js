/* pz-server-map.js — 实时在线 · 诺克斯县在线玩家活点地图（v18 重做）
 * 真实底图：assets/map/knox-base.png（由公开 PZ 活点地图矢量数据 layers/streets/labels 本地重绘为暗色战术风）；
 * 城镇/地标：assets/map/knox-labels.json；玩家：server-status.json（servers[].players[]，x/y 0–1 相对坐标，
 * 世界 23400×18900，映射到真实位置）。只读展示，不提供任何移动/传送/操作。
 */
(function () {
  'use strict';
  var section = document.getElementById('server-map');
  if (!section) return;
  if (window.PZMapV2Loaded) return;
  window.PZMapV2Loaded = true;

  var STATUS_URL = 'server-status.json';
  var BASE_URL = 'assets/map/knox-base.webp';
  var LABELS_URL = 'assets/map/knox-labels.json';
  var REFRESH_MS = 30000;
  var WORLD_W = 23400, WORLD_H = 18900;     // 原始世界坐标（玩家 x/y*世界尺寸）
  var VIEW_W = 20000, VIEW_H = 16500;       // 本地底图覆盖的视野（裁掉东侧空白）
  var SEEN_KEY = 'pz_map_seen_v1';
  var TOWNS_EN = { '西点镇': 'West Point', '河畔镇': 'Riverside', '马尔德劳': 'Muldraugh', '勃兰登堡': 'Brandenburg', '埃克伦': 'Ekron', '欧文顿': 'Irvington', '回音河': 'Echo Creek', '路易斯维尔': 'Louisville', '三月岭': 'March Ridge', '法拉达湖镇': 'Fallas Lake', '罗斯伍德': 'Rosewood', '山谷站': 'Valley Station' };

  function isEN() { try { return localStorage.getItem('pz_lang') === 'en' || document.documentElement.lang === 'en'; } catch (e) { return false; } }
  function T(zh, en) { return isEN() ? en : zh; }
  var ADMIN_NAMES = window.PZ_ADMIN_NAMES || (window.PZ_ADMIN_NAMES = [{ name: '魔丸腐竹少年游', role: '服主' }, { name: '服主', role: '管理员' }]);
  function adminRole(name) { for (var ai = 0; ai < ADMIN_NAMES.length; ai++) { if (ADMIN_NAMES[ai].name === name) return ADMIN_NAMES[ai].role || '管理员'; } return ''; }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(ts) { var d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function hhmmss(ts) { var d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
  function srvName(id) { return id === 'ace' ? T('血十字二服', 'Blood Cross 2') : T('宝贝一服', 'Bao 1'); }
  function srvZone(id) { return id === 'ace' ? T('二区', 'Zone 2') : T('一区', 'Zone 1'); }
  function srvColor(id) { return id === 'ace' ? '#ff8372' : '#7ee0a3'; }
  function srvColorDim(id) { return id === 'ace' ? '#b84b40' : '#3f8c65'; }

  /* ============================== DOM ============================== */
  var headHtml = [
    '<div class="wrap srvmap-head">',
    '  <header class="section-head">',
    '    <p class="eyebrow">' + T('实时在线 · 活点地图', 'LIVE MAP · KNOX COUNTY') + '</p>',
    '    <h2 id="server-map-title">' + T('诺克斯县 · <span class="grad-text">在线玩家地图。</span>', 'Knox County · <span class="grad-text">online player map.</span>') + '</h2>',
    '    <p class="srvmap-lead">' + T('真实诺克斯县地图底图 + 真实活点坐标：读取 server-status.json 的在线玩家，按 x / y（0–1 相对坐标，世界 23400×18900）落在真实位置。一区 宝贝一服 / 二区 血十字二服 分色显示，可筛选、缩放、拖动与点击查看详情；只读展示，不会移动或传送玩家。在线状态 / 位置 / 生命 / 体力为实时数据；生存天数与在线时长暂无服务器真实来源，不在此展示。', 'Real Knox County base map + real live coordinates: online players from server-status.json are placed by x / y (0–1, world 23400×18900). Zone 1 Bao and Zone 2 Blood Cross are colour-coded — filter, zoom, drag and click for details. Read-only: players are never moved or teleported. Online status / position / HP / stamina are live; survival days and online duration have no server-side source and are not shown here.') + '</p>',
    '  </header>',
    '</div>'
  ].join('');
  var bodyHtml = [
    '<div class="srvmap-band">',
    '  <div class="srvmap-inner">',
    '    <div class="srvmap-toolbar">',
    '      <div class="srvmap-toolbar-left">',
    '        <span class="srvmap-live"><i aria-hidden="true"></i>' + T('LIVE · 活点地图', 'LIVE · LIVEMAP') + '</span>',
    '        <span class="srvmap-stats" id="srvmapStats">' + T('正在读取在线玩家…', 'Loading players…') + '</span>',
    '        <span class="srvmap-updated" id="srvmapUpdated"></span>',
    '      </div>',
    '      <div class="srvmap-toolbar-right">',
    '        <div class="srvmap-filters" role="group" aria-label="' + T('按区服筛选', 'Filter by server') + '">',
    '          <button type="button" class="srvmap-filter is-active" data-srvmap-filter="all" aria-pressed="true">' + T('全部', 'All') + ' <b data-count="all">–</b></button>',
    '          <button type="button" class="srvmap-filter srvmap-filter--bao" data-srvmap-filter="bao" aria-pressed="false"><span class="srvmap-dot srvmap-dot--bao" aria-hidden="true"></span>' + T('一区 · 宝贝一服', 'Zone 1 · Bao') + ' <b data-count="bao">–</b></button>',
    '          <button type="button" class="srvmap-filter srvmap-filter--ace" data-srvmap-filter="ace" aria-pressed="false"><span class="srvmap-dot srvmap-dot--ace" aria-hidden="true"></span>' + T('二区 · 血十字二服', 'Zone 2 · Blood Cross') + ' <b data-count="ace">–</b></button>',
    '        </div>',
    '        <button type="button" class="srvmap-toolbtn" id="srvmapRefresh" title="' + T('立即刷新玩家位置', 'Refresh player positions') + '">' + T('↻ 刷新', '↻ Refresh') + '</button>',
    '      </div>',
    '    </div>',
    '    <div class="srvmap-stage" id="srvmapStage">',
    '      <canvas id="srvmapCanvas" tabindex="0" role="img" aria-label="' + T('诺克斯县在线玩家活点地图（可缩放拖动）', 'Knox County live player map (zoom & drag)') + '"></canvas>',
    '      <div class="srvmap-loading" id="srvmapLoading"><span class="srvmap-spinner" aria-hidden="true"></span><span>' + T('正在载入诺克斯县地图与玩家位置…', 'Loading Knox County map & player positions…') + '</span></div>',
    '      <div class="srvmap-tip" id="srvmapTip" role="status" hidden></div>',
    '      <div class="srvmap-empty" id="srvmapEmpty" hidden></div>',
    '      <div class="srvmap-zoombtns" role="group" aria-label="' + T('地图缩放', 'Map zoom') + '">',
    '        <button type="button" class="srvmap-zbtn" id="srvmapZoomIn" aria-label="' + T('放大', 'Zoom in') + '" title="' + T('放大', 'Zoom in') + '">＋</button>',
    '        <button type="button" class="srvmap-zbtn" id="srvmapZoomOut" aria-label="' + T('缩小', 'Zoom out') + '" title="' + T('缩小', 'Zoom out') + '">－</button>',
    '        <button type="button" class="srvmap-zbtn srvmap-zbtn--wide" id="srvmapReset" aria-label="' + T('重置视图', 'Reset view') + '" title="' + T('重置视图', 'Reset view') + '">' + T('复位', 'Reset') + '</button>',
    '      </div>',
    '      <div class="srvmap-brand" aria-hidden="true">KNOX COUNTY <span>·</span> 1993</div>',
    '      <div class="srvmap-hint">' + T('滚轮 / ＋－ 缩放 · 拖动平移 · 点击或悬停玩家查看信息 · 键盘方向键可平移', 'Scroll / +− to zoom · drag to pan · click or hover a player · arrow keys pan') + '</div>',
    '    </div>',
    '    <div class="srvmap-under">',
    '      <div class="srvmap-legend" aria-label="' + T('图例', 'Legend') + '">',
    '        <span class="srvmap-legend-title">' + T('图例', 'LEGEND') + '</span>',
    '        <span class="srvmap-legend-item"><i class="srvmap-marker srvmap-marker--bao" aria-hidden="true"></i>' + T('一区 · 宝贝一服', 'Zone 1 · Bao') + ' <b id="srvmapLegendBao">0</b></span>',
    '        <span class="srvmap-legend-item"><i class="srvmap-marker srvmap-marker--ace" aria-hidden="true"></i>' + T('二区 · 血十字二服', 'Zone 2 · Blood Cross') + ' <b id="srvmapLegendAce">0</b></span>',
    '        <span class="srvmap-legend-note">' + T('底图：公开 PZ 活点地图矢量数据本地重绘 · 坐标 / 生命 / 体力：server-status（A2S + livemap，只读）· 生存天数、在线时长暂无服务器真实来源，不展示 · 每 30 秒刷新', 'Base: public PZ livemap vector data re-rendered locally · Coords / HP / stamina: server-status (A2S + livemap, read-only) · Survival days and online duration have no server-side source and are not shown · refreshes every 30s') + '</span>',
    '      </div>',
    '      <div class="srvmap-players" id="srvmapPlayers" aria-label="' + T('在线玩家列表', 'Online players') + '"></div>',
    '      <div class="srvmap-pending" id="srvmapPending"></div>',
    '    </div>',
    '  </div>',
    '</div>'
  ].join('');
  section.innerHTML = '<style id="srvmap-v2-css">' + [
    '#server-map.server-map-section{padding:0!important;margin:0!important;background:transparent!important;overflow:visible!important}',
    '#server-map .srvmap-head{padding-top:54px;padding-bottom:8px}',
    '#server-map .srvmap-head .section-head{margin-bottom:6px}',
    '#server-map .srvmap-lead{max-width:980px;color:#5d655a;font-size:13.5px;line-height:1.75}',
    '.srvmap-band{position:relative;margin-top:26px;padding:22px 0 30px;background:radial-gradient(90% 90% at 50% 0%,#182822 0%,#0d1613 52%,#0a100e 100%);border-top:1px solid #1e3229;border-bottom:1px solid #16241e;box-shadow:inset 0 1px 0 rgba(255,255,255,.04)}',
    '.srvmap-band::before{content:"";position:absolute;inset:0;pointer-events:none;background:radial-gradient(50% 60% at 12% 0%,rgba(212,165,55,.07),transparent 70%),radial-gradient(46% 60% at 90% 100%,rgba(179,38,30,.07),transparent 70%)}',
    '.srvmap-inner{position:relative;max-width:1560px;margin:0 auto;padding:0 20px}',
    '.srvmap-toolbar{display:flex;align-items:center;justify-content:space-between;gap:10px 16px;flex-wrap:wrap;margin-bottom:12px;color:#dbe8de}',
    '.srvmap-toolbar-left{display:flex;align-items:center;gap:8px 14px;flex-wrap:wrap;min-width:0}',
    '.srvmap-live{display:inline-flex;align-items:center;gap:7px;font-family:ui-monospace,Consolas,monospace;font-size:10.5px;font-weight:800;letter-spacing:.14em;color:#8ef0b4;text-transform:uppercase}',
    '.srvmap-live i{width:7px;height:7px;border-radius:50%;background:#6fe39c;box-shadow:0 0 0 3px rgba(111,227,156,.16);animation:srvmapPulse 2.4s ease-in-out infinite}',
    '@keyframes srvmapPulse{0%,100%{opacity:1;box-shadow:0 0 0 3px rgba(111,227,156,.16)}50%{opacity:.55;box-shadow:0 0 0 6px rgba(111,227,156,.04)}}',
    '.srvmap-stats{font-size:12.5px;font-weight:700;color:#eef5ee;letter-spacing:.01em}',
    '.srvmap-stats b{color:#f2d98f;font-weight:800}',
    '.srvmap-updated{font-size:11px;color:#93a79a;font-family:ui-monospace,Consolas,monospace}',
    '.srvmap-toolbar-right{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
    '.srvmap-filters{display:flex;gap:5px;flex-wrap:wrap}',
    '.srvmap-filter{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:6px 11px;border-radius:9px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.045);color:#c9d8cd;font-family:inherit;font-size:11.5px;font-weight:700;line-height:1.2;cursor:pointer;white-space:nowrap;-webkit-tap-highlight-color:transparent;transition:background .16s,border-color .16s,color .16s}',
    '.srvmap-filter b{font-weight:800;color:#f2d98f;font-variant-numeric:tabular-nums}',
    '.srvmap-filter:hover{border-color:rgba(126,224,163,.55);color:#fff}',
    '.srvmap-filter.is-active{background:rgba(126,224,163,.13);border-color:#6fcf95;color:#f2fbf5;box-shadow:inset 0 0 0 1px rgba(126,224,163,.2)}',
    '.srvmap-filter--bao.is-active{background:rgba(126,224,163,.16);border-color:#7ee0a3}',
    '.srvmap-filter--ace.is-active{background:rgba(255,131,114,.15);border-color:#ff8372}',
    '.srvmap-filter:focus-visible,.srvmap-toolbtn:focus-visible,.srvmap-zbtn:focus-visible,.srvmap-chip:focus-visible,#srvmapCanvas:focus-visible{outline:2px solid #8ef0b4;outline-offset:2px}',
    '.srvmap-dot{display:inline-block;width:8px;height:8px;border-radius:50%;flex:none}',
    '.srvmap-dot--bao{background:#7ee0a3;box-shadow:0 0 6px rgba(126,224,163,.65)}',
    '.srvmap-dot--ace{background:#ff8372;box-shadow:0 0 6px rgba(255,131,114,.65)}',
    '.srvmap-toolbtn{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:40px;padding:6px 12px;border-radius:9px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.05);color:#dbe8de;font-family:inherit;font-size:11.5px;font-weight:700;cursor:pointer;white-space:nowrap;transition:background .16s,border-color .16s}',
    '.srvmap-toolbtn:hover{background:rgba(126,224,163,.12);border-color:rgba(126,224,163,.55);color:#fff}',
    '.srvmap-toolbtn.is-spinning{opacity:.65;pointer-events:none}',
    '.srvmap-stage{position:relative;height:clamp(380px,58vw,880px);border-radius:16px;overflow:hidden;border:1px solid #283d33;background:#0a1110;box-shadow:0 22px 60px rgba(0,0,0,.42),inset 0 0 0 1px rgba(255,255,255,.035);isolation:isolate}',
    '#srvmapCanvas{display:block;width:100%;height:100%;cursor:grab;touch-action:none;outline:none}',
    '#srvmapCanvas.is-dragging{cursor:grabbing}',
    '.srvmap-stage::after{content:"";position:absolute;inset:0;pointer-events:none;z-index:2;background:radial-gradient(120% 100% at 50% 45%,transparent 55%,rgba(3,7,6,.5) 100%);box-shadow:inset 0 0 70px rgba(0,0,0,.35);border-radius:16px}',
    '.srvmap-loading{position:absolute;inset:0;z-index:8;display:flex;align-items:center;justify-content:center;gap:10px;background:rgba(8,14,12,.82);color:#dbe8de;font-size:12px;letter-spacing:.02em;backdrop-filter:blur(2px)}',
    '.srvmap-loading[hidden]{display:none!important}',
    '.srvmap-spinner{width:16px;height:16px;border-radius:50%;border:2px solid rgba(126,224,163,.25);border-top-color:#7ee0a3;animation:srvmapSpin .8s linear infinite}',
    '@keyframes srvmapSpin{to{transform:rotate(360deg)}}',
    '.srvmap-tip{position:absolute;z-index:12;min-width:196px;max-width:min(290px,calc(100% - 20px));padding:10px 12px;border-radius:11px;background:rgba(12,21,18,.96);border:1px solid #355146;box-shadow:0 16px 40px rgba(0,0,0,.55);color:#e8f1ea;font-size:12px;line-height:1.55;backdrop-filter:blur(8px);pointer-events:none}',
    '.srvmap-tip[hidden]{display:none!important}',
    '.srvmap-tip .tip-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:5px}',
    '.srvmap-tip .tip-name{font-size:13.5px;font-weight:800;color:#fff;overflow-wrap:anywhere}',
    '.srvmap-tip .tip-zone{display:inline-flex;align-items:center;gap:4px;font-size:9.5px;font-weight:800;padding:2px 6px;border-radius:5px;letter-spacing:.02em;white-space:nowrap}',
    '.srvmap-tip .tip-zone--bao{background:rgba(126,224,163,.16);color:#9bf0ba;border:1px solid rgba(126,224,163,.4)}',
    '.srvmap-tip .tip-zone--ace{background:rgba(255,131,114,.15);color:#ffab9f;border:1px solid rgba(255,131,114,.42)}',
    '.srvmap-tip .tip-sub{font-size:10px;color:#93a79a;margin-bottom:6px}',
    '.srvmap-tip .tip-grid{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;font-size:11.5px}',
    '.srvmap-tip .tip-grid dt{color:#93a79a}',
    '.srvmap-tip .tip-grid dd{margin:0;color:#f0f6f1;font-weight:600;overflow-wrap:anywhere}',
    '.srvmap-tip .tip-note{margin-top:6px;padding-top:5px;border-top:1px dashed rgba(255,255,255,.12);font-size:9.5px;color:#879b8e;line-height:1.45}',
    '.srvmap-empty{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9;padding:14px 20px;border-radius:12px;border:1px solid #355146;background:rgba(12,21,18,.92);color:#e6f0e9;font-size:12.5px;text-align:center;line-height:1.6;backdrop-filter:blur(6px)}',
    '.srvmap-empty[hidden]{display:none!important}',
    '.srvmap-zoombtns{position:absolute;right:12px;top:12px;z-index:10;display:flex;flex-direction:column;gap:6px}',
    '.srvmap-zbtn{display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:9px;border:1px solid rgba(255,255,255,.16);background:rgba(10,18,15,.86);color:#e8f1ea;font-family:inherit;font-size:17px;font-weight:700;line-height:1;cursor:pointer;backdrop-filter:blur(6px);box-shadow:0 4px 12px rgba(0,0,0,.3);transition:background .16s,border-color .16s}',
    '.srvmap-zbtn:hover{background:rgba(30,52,43,.95);border-color:rgba(126,224,163,.55);color:#fff}',
    '.srvmap-zbtn--wide{font-size:10px;font-weight:800;letter-spacing:.02em}',
    '.srvmap-brand{position:absolute;left:14px;bottom:12px;z-index:9;font-family:ui-monospace,Consolas,monospace;font-size:10px;font-weight:800;letter-spacing:.2em;color:rgba(232,241,234,.62);pointer-events:none;text-shadow:0 1px 4px rgba(0,0,0,.8)}',
    '.srvmap-brand span{color:#d4a537;margin:0 3px}',
    '.srvmap-hint{position:absolute;right:12px;bottom:11px;z-index:9;max-width:min(70%,520px);font-size:9.5px;line-height:1.4;color:rgba(214,228,219,.62);text-align:right;pointer-events:none;text-shadow:0 1px 4px rgba(0,0,0,.8)}',
    '.srvmap-under{padding-top:14px;color:#c9d8cd}',
    '.srvmap-legend{display:flex;align-items:center;gap:7px 14px;flex-wrap:wrap;font-size:11px;margin-bottom:9px}',
    '.srvmap-legend-title{font-family:ui-monospace,Consolas,monospace;font-size:9.5px;font-weight:800;letter-spacing:.16em;color:#d4a537}',
    '.srvmap-legend-item{display:inline-flex;align-items:center;gap:6px;color:#dbe8de;font-weight:600;white-space:nowrap}',
    '.srvmap-legend-item b{color:#fff;font-weight:800}',
    '.srvmap-legend-note{color:#809488;font-size:10px;line-height:1.5}',
    '.srvmap-marker{display:inline-block;width:9px;height:9px;border-radius:50%;flex:none;position:relative}',
    '.srvmap-marker--bao{background:#7ee0a3;box-shadow:0 0 0 2px rgba(126,224,163,.18),0 0 8px rgba(126,224,163,.6)}',
    '.srvmap-marker--ace{background:#ff8372;box-shadow:0 0 0 2px rgba(255,131,114,.18),0 0 8px rgba(255,131,114,.6);border-radius:2px;transform:rotate(45deg)}',
    '.srvmap-players{display:flex;gap:5px;flex-wrap:wrap;align-items:center;margin-bottom:8px}',
    '.srvmap-players-label{font-size:10px;font-weight:800;letter-spacing:.06em;color:#93a79a;margin-right:2px}',
    '.srvmap-chip{display:inline-flex;align-items:center;gap:5px;min-height:32px;padding:3px 8px 3px 7px;border-radius:7px;border:1px solid rgba(255,255,255,.11);background:rgba(255,255,255,.04);color:#dbe8de;font-family:inherit;font-size:10.5px;font-weight:600;line-height:1.2;cursor:pointer;white-space:nowrap;-webkit-tap-highlight-color:transparent}',
    '.srvmap-chip:hover,.srvmap-chip.is-active{background:rgba(126,224,163,.13);border-color:rgba(126,224,163,.5);color:#fff}',
    '.srvmap-chip--ace:hover,.srvmap-chip--ace.is-active{background:rgba(255,131,114,.13);border-color:rgba(255,131,114,.55)}',
    '.srvmap-chip .srvmap-dot{width:6px;height:6px;box-shadow:none}',
    '.srvmap-pending{font-size:10.5px;color:#8ca092;line-height:1.65;display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
    '.srvmap-pending[hidden]{display:none!important}',
    '.srvmap-pending b{color:#e3b96a;font-weight:700}',
    '.srvmap-pending .srvmap-pname{display:inline-flex;align-items:center;gap:4px;padding:2px 6px;border-radius:5px;border:1px dashed rgba(255,255,255,.14);color:#c1d0c4;font-size:10px}',
    '.srvmap-emptyinline{color:#809488}',
    '@media (max-width:760px){',
    '  #server-map .srvmap-head{padding-top:38px}',
    '  .srvmap-band{padding:14px 0 22px;margin-top:18px}',
    '  .srvmap-inner{padding:0 12px}',
    '  .srvmap-stage{height:clamp(380px,96vw,520px);border-radius:12px}',
    '  .srvmap-toolbar{gap:8px;margin-bottom:9px}',
    '  .srvmap-toolbar-right{width:100%;justify-content:space-between}',
    '  .srvmap-filter{font-size:10.5px;padding:5px 8px;min-height:40px}',
    '  .srvmap-stats{font-size:11.5px}',
    '  .srvmap-updated{font-size:10px}',
    '  .srvmap-zoombtns{right:8px;top:8px;gap:5px}',
    '  .srvmap-zbtn{width:40px;height:40px}',
    '  .srvmap-brand{left:10px;bottom:9px;font-size:8.5px;letter-spacing:.13em}',
    '  .srvmap-hint{display:none}',
    '  .srvmap-legend{gap:5px 10px;font-size:10px}',
    '  .srvmap-legend-note{flex:0 0 100%;font-size:9.5px}',
    '  .srvmap-chip{min-height:34px}',
    '  .srvmap-tip{max-width:calc(100% - 16px);font-size:11.5px}',
    '}',
    '@media (prefers-reduced-motion:reduce){.srvmap-live i,.srvmap-spinner{animation:none!important}}'
  ].join('') + '</style>' + headHtml + bodyHtml;

  var $ = function (id) { return document.getElementById(id); };
  var stage = $('srvmapStage'), canvas = $('srvmapCanvas'), tip = $('srvmapTip'), loading = $('srvmapLoading'), empty = $('srvmapEmpty');
  if (!stage || !canvas) return;
  var ctx = canvas.getContext('2d');
  var dpr = 1, CW = 0, CH = 0;
  var baseImg = null, baseOK = false, baseErr = false;
  var labels = [], labelsReady = false;
  var data = null, players = [], pending = [], servers = [];
  var lastFetch = 0, lastOK = 0, fetchErr = '';
  var filter = 'all';
  var selected = null;   // `${server}|${name}`
  var hovered = null;
  var view = { cx: VIEW_W / 2, cy: VIEW_H / 2, scale: 0.05 };
  var fitScale = 0.05;
  var dragging = false, dragMoved = 0, dragLast = null;
  var seenMap = {};

  function readSeen() { try { var o = JSON.parse(localStorage.getItem(SEEN_KEY) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; } }
  function writeSeen() { try { localStorage.setItem(SEEN_KEY, JSON.stringify(seenMap)); } catch (e) {} }
  function loadGameStatsDays(name) {
    try {
      var users = JSON.parse(localStorage.getItem('pz_users') || '{}') || {};
      var names = JSON.parse(localStorage.getItem('pz_game_names') || '{}') || {};
      var stats = JSON.parse(localStorage.getItem('pz_game_stats') || '{}') || {};
      var email = '';
      for (var e in users) { if (users[e] && (users[e].gameName || names[e]) === name) { email = e; break; } }
      if (!email) { for (var k in names) { if (names[k] === name) { email = k; break; } } }
      var st = email && stats[email];
      if (st && isFinite(st.days) && st.days > 0) return st.days;
    } catch (e) {}
    return null;
  }
  function formatDuration(ms) {
    if (!isFinite(ms) || ms < 45000) return T('刚刚上线', 'just now');
    var m = Math.floor(ms / 60000);
    if (m < 60) return T(m + ' 分钟', m + ' min');
    var h = Math.floor(m / 60), r = m % 60;
    return T(h + ' 小时 ' + r + ' 分', h + ' h ' + r + ' min');
  }
  function playerKey(p) { return (p.server || 'bao') + '|' + p.name; }

  /* ============================== 数据 ============================== */
  function collect(raw) {
    var out = [], pend = [], svs = [];
    if (raw && Array.isArray(raw.servers)) {
      raw.servers.forEach(function (s) {
        var id = (s.id === 'ace' || s.key === 'ace') ? 'ace' : 'bao';
        var list = Array.isArray(s.players) ? s.players : [];
        var sv = { id: id, name: s.name || srvName(id), online: (typeof s.online === 'number' ? s.online : list.length), max: s.max || 0, total: list.length };
        svs.push(sv);
        list.forEach(function (pl) {
          if (!pl || !pl.name) return;
          var p = { server: id, name: String(pl.name), x: pl.x, y: pl.y, z: (typeof pl.z === 'number' ? pl.z : null), hp: (typeof pl.hp === 'number' ? pl.hp : null), end: (typeof pl.end === 'number' ? pl.end : null) };
          p.located = p.x !== null && p.x !== undefined && p.y !== null && p.y !== undefined && isFinite(Number(p.x)) && isFinite(Number(p.y));
          if (p.located) { p.wx = Number(p.x) * WORLD_W; p.wy = Number(p.y) * WORLD_H; out.push(p); } else pend.push(p);
        });
      });
    }
    return { located: out, pending: pend, servers: svs };
  }
  function updateSeen(located) {
    var now = Date.now(), next = {}, prev = readSeen();
    located.forEach(function (p) { var k = playerKey(p); next[k] = prev[k] || now; });
    seenMap = next; writeSeen();
  }
  function applyData(raw) {
    if (window.__PZLivePushLast && Date.now() - window.__PZLivePushLast < 8000 && raw && raw.source !== 'live-push') { lastFetch = Date.now(); return; }
    data = raw; lastFetch = Date.now(); lastOK = Date.now(); fetchErr = '';
    var c = collect(raw);
    players = c.located; pending = c.pending; servers = c.servers;
    renderChrome();
    draw();
    loading.hidden = true;
  }
  function load(retry) {
    var rb = $('srvmapRefresh'); if (rb) rb.classList.add('is-spinning');
    fetch(STATUS_URL + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      if (rb) rb.classList.remove('is-spinning');
      applyData(j);
    }).catch(function (e) {
      if (rb) rb.classList.remove('is-spinning');
      fetchErr = String(e && e.message || e || 'error');
      lastFetch = Date.now();
      if (data) { renderChrome(); draw(); if (!loading.hidden) loading.hidden = true; }
      else if (!retry) setTimeout(function () { load(true); }, 3000);
    });
  }

  /* ============================== 视图 ============================== */
  function resize() {
    var r = stage.getBoundingClientRect();
    CW = Math.max(1, Math.round(r.width)); CH = Math.max(1, Math.round(r.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(CW * dpr); canvas.height = Math.round(CH * dpr);
    canvas.style.width = CW + 'px'; canvas.style.height = CH + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fitView(true);
  }
  function fitView(keepIfSet) {
    if (!CW || !CH) return;
    if (CW < 760) {
      fitScale = Math.min(CW / VIEW_W, CH / VIEW_H);
      var fy = fitScale;
      if (keepIfSet && view.loaded) { view.scale = Math.max(fitScale, Math.min(0.34, view.scale)); }
      else { view.scale = fitScale; view.cx = VIEW_W / 2; view.cy = VIEW_H / 2; }
    } else {
      fitScale = CW / VIEW_W;
      if (keepIfSet && view.loaded) { view.scale = Math.max(fitScale, Math.min(0.34, view.scale)); }
      else { view.scale = fitScale; view.cx = VIEW_W / 2; view.cy = 7800; }
    }
    view.loaded = true;
    view.home = { cx: view.cx, cy: view.cy, scale: view.scale };
    clampView();
    draw();
  }
  function clampView() {
    view.scale = Math.max(fitScale * 0.94, Math.min(0.36, view.scale));
    view.cx = Math.max(0, Math.min(VIEW_W, view.cx));
    view.cy = Math.max(0, Math.min(VIEW_H, view.cy));
  }
  function sx(wx) { return (wx - view.cx) * view.scale + CW / 2; }
  function sy(wy) { return (wy - view.cy) * view.scale + CH / 2; }
  function wxAt(px) { return (px - CW / 2) / view.scale + view.cx; }
  function wyAt(py) { return (py - CH / 2) / view.scale + view.cy; }
  function resetView() { if (view.home) { view.cx = view.home.cx; view.cy = view.home.cy; view.scale = view.home.scale; } clampView(); draw(); }
  function zoomAt(px, py, factor) {
    var ns = Math.max(fitScale * 0.94, Math.min(0.36, view.scale * factor));
    if (ns === view.scale) return;
    var wx = wxAt(px), wy = wyAt(py);
    view.scale = ns;
    view.cx = wx - (px - CW / 2) / ns;
    view.cy = wy - (py - CH / 2) / ns;
    clampView(); draw();
  }

  /* ============================== 绘制 ============================== */
  function visiblePlayers() {
    return players.filter(function (p) { return filter === 'all' || p.server === filter; });
  }
  function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function draw() {
    if (!ctx || !CW || !CH) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, CW, CH);
    // dark paper fallback
    var bg = ctx.createLinearGradient(0, 0, 0, CH); bg.addColorStop(0, '#0c1613'); bg.addColorStop(1, '#0a1110');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, CW, CH);
    if (baseOK && baseImg) {
      var x0 = sx(0), y0 = sy(0), w = VIEW_W * view.scale, h = VIEW_H * view.scale;
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(baseImg, x0, y0, w, h);
    } else {
      // grid fallback
      ctx.strokeStyle = 'rgba(190,220,200,.06)'; ctx.lineWidth = 1;
      var step = 2000 * view.scale;
      if (step > 16) { for (var gx = 0; gx <= VIEW_W; gx += 2000) { var gsx = sx(gx); if (gsx >= 0 && gsx <= CW) { ctx.beginPath(); ctx.moveTo(gsx, 0); ctx.lineTo(gsx, CH); ctx.stroke(); } } for (var gy = 0; gy <= VIEW_H; gy += 2000) { var gsy = sy(gy); if (gsy >= 0 && gsy <= CH) { ctx.beginPath(); ctx.moveTo(0, gsy); ctx.lineTo(CW, gsy); ctx.stroke(); } } }
      ctx.fillStyle = 'rgba(232,241,234,.55)'; ctx.font = '700 13px ui-monospace,Consolas,monospace'; ctx.textAlign = 'center';
      ctx.fillText(T('底图加载中 / 不可用 — 玩家坐标仍按真实世界位置绘制', 'Base map loading / unavailable — players still plotted at true world positions'), CW / 2, CH / 2);
      ctx.textAlign = 'left';
    }

    // labels: towns + POIs
    if (labelsReady && labels.length) {
      var fsT = Math.max(11, Math.min(15, 11 + view.scale * 18));
      for (var ti = 0; ti < labels.length; ti++) {
        var lb = labels[ti]; if (!lb || !lb.n) continue;
        var isTown = lb.k === 'town';
        if (!isTown && view.scale < 0.085) continue;
        if (!isTown && filter !== 'all' && view.scale < 0.11) continue;
        var lx = sx(lb.x), ly = sy(lb.y);
        if (lx < -100 || lx > CW + 100 || ly < -30 || ly > CH + 30) continue;
        var nm = lb.n; if (isEN() && TOWNS_EN[nm]) nm = TOWNS_EN[nm];
        ctx.save();
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        if (isTown) {
          ctx.font = '800 ' + fsT.toFixed(1) + 'px "Noto Sans SC","Microsoft YaHei",system-ui,sans-serif';
          ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(5,10,8,.92)'; ctx.lineWidth = 4;
          ctx.strokeText(nm, lx, ly); ctx.fillStyle = '#f4e8c8'; ctx.fillText(nm, lx, ly);
          var tw = ctx.measureText(nm).width;
          ctx.fillStyle = 'rgba(212,165,55,.85)'; ctx.beginPath(); ctx.arc(lx - tw / 2 - 8, ly, 2.4, 0, 6.2832); ctx.fill();
        } else {
          ctx.font = '600 10px ui-monospace,Consolas,"Microsoft YaHei",monospace';
          ctx.strokeStyle = 'rgba(5,10,8,.9)'; ctx.lineWidth = 3; ctx.strokeText(nm, lx, ly);
          ctx.fillStyle = 'rgba(198,216,203,.82)'; ctx.fillText(nm, lx, ly);
        }
        ctx.restore();
      }
    }

    // players (filtered)
    var list = visiblePlayers(), placed = [];
    var now = Date.now();
    for (var i = 0; i < list.length; i++) {
      var p = list[i], px = sx(p.wx), py = sy(p.wy);
      p._sx = px; p._sy = py;
      if (px < -30 || px > CW + 30 || py < -30 || py > CH + 30) continue;
      var col = srvColor(p.server), dim = srvColorDim(p.server);
      var key = playerKey(p), isSel = selected === key, isHov = hovered === key;
      var isAce = p.server === 'ace';
      var rr = isSel || isHov ? 7.5 : 5.6;
      // halo / glow
      var gr = ctx.createRadialGradient(px, py, 0, px, py, rr * 4.2);
      gr.addColorStop(0, isAce ? 'rgba(255,131,114,.42)' : 'rgba(126,224,163,.42)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(px, py, rr * 4.2, 0, 6.2832); ctx.fill();
      // pulse ring for selected
      if (isSel) { ctx.beginPath(); ctx.arc(px, py, rr + 8, 0, 6.2832); ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.globalAlpha = .65; ctx.stroke(); ctx.globalAlpha = 1; }
      // marker shape: bao circle, ace diamond
      ctx.beginPath();
      if (isAce) { ctx.moveTo(px, py - rr - 1); ctx.lineTo(px + rr + 1, py); ctx.lineTo(px, py + rr + 1); ctx.lineTo(px - rr - 1, py); ctx.closePath(); }
      else ctx.arc(px, py, rr, 0, 6.2832);
      ctx.fillStyle = col; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = '#08110e'; ctx.stroke();
      ctx.beginPath(); ctx.arc(px - rr * .28, py - rr * .3, rr * .3, 0, 6.2832); ctx.fillStyle = 'rgba(255,255,255,.72)'; ctx.fill();
      if (isSel || isHov) {
        // outer white ring
        ctx.beginPath(); ctx.arc(px, py, rr + 4, 0, 6.2832); ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.4; ctx.stroke();
      }
      placed.push({ p: p, x: px, y: py, rr: rr, key: key, col: col });
    }

    // name labels with simple collision avoidance
    var fs = view.scale >= 0.085 ? 12 : 11;
    ctx.font = '700 ' + fs + 'px "Noto Sans SC","Microsoft YaHei",system-ui,sans-serif';
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    var boxes = [];
    for (var j = 0; j < placed.length; j++) {
      var it = placed[j]; if (it.p._labelDone) continue;
      var arole = adminRole(it.p.name);
      var txt = (arole ? '★ ' : '') + String(it.p.name).slice(0, 18);
      var tw = ctx.measureText(txt).width + 12, th = fs + 8;
      var cands = [[it.x + it.rr + 7, it.y - th / 2], [it.x - it.rr - 7 - tw, it.y - th / 2], [it.x - tw / 2, it.y - it.rr - th - 4], [it.x - tw / 2, it.y + it.rr + 5], [it.x + it.rr + 7, it.y - th - 6], [it.x - it.rr - 7 - tw, it.y + 5]];
      var done = false;
      for (var ci = 0; ci < cands.length && !done; ci++) {
        var cx0 = cands[ci][0], cy0 = cands[ci][1];
        if (cx0 < 2 || cy0 < 2 || cx0 + tw > CW - 2 || cy0 + th > CH - 2) continue;
        var hit = false;
        for (var bi = 0; bi < boxes.length; bi++) { var b = boxes[bi]; if (!(cx0 + tw < b.x || cx0 > b.x + b.w || cy0 + th < b.y || cy0 > b.y + b.h)) { hit = true; break; } }
        if (hit) continue;
        // avoid covering other markers
        for (var bi2 = 0; bi2 < placed.length; bi2++) { var q = placed[bi2]; if (q === it) continue; if (q.x > cx0 - 6 && q.x < cx0 + tw + 6 && q.y > cy0 - 6 && q.y < cy0 + th + 6) { hit = true; break; } }
        if (hit) continue;
        boxes.push({ x: cx0, y: cy0, w: tw, h: th });
        roundRect(ctx, cx0, cy0, tw, th, 5); ctx.fillStyle = 'rgba(7,14,11,.78)'; ctx.fill();
        ctx.strokeStyle = arole ? 'rgba(245,196,81,.95)' : (it.p.server === 'ace' ? 'rgba(255,131,114,.6)' : 'rgba(126,224,163,.6)'); ctx.lineWidth = arole ? 1.4 : 1; ctx.stroke();
        ctx.fillStyle = arole ? '#f5c451' : srvColor(it.p.server); ctx.beginPath(); ctx.arc(cx0 + 6, cy0 + th / 2, 2, 0, 6.2832); ctx.fill();
        ctx.fillStyle = arole ? '#ffe08a' : '#eef5ef'; ctx.fillText(txt, cx0 + 11, cy0 + th / 2 + .5);
        done = true;
      }
      it.p._labelDone = true;
    }
    for (var k = 0; k < list.length; k++) delete list[k]._labelDone;

    // scale bar (world coordinate units)
    var targetW = 96, raw = targetW / view.scale, pow = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), nice = [1, 2, 5, 10];
    var val = pow; for (var nIdx = 0; nIdx < nice.length; nIdx++) { if (pow * nice[nIdx] <= raw) val = pow * nice[nIdx]; }
    var barW = val * view.scale, bx = 16, by = CH - 28;
    ctx.strokeStyle = 'rgba(232,241,234,.7)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + barW, by); ctx.moveTo(bx, by - 4); ctx.lineTo(bx, by + 4); ctx.moveTo(bx + barW, by - 4); ctx.lineTo(bx + barW, by + 4); ctx.stroke();
    ctx.font = '600 9.5px ui-monospace,Consolas,monospace'; ctx.fillStyle = 'rgba(232,241,234,.72)'; ctx.textAlign = 'left'; ctx.fillText((val >= 1000 ? (val / 1000) + 'k' : val) + T(' 坐标单位', ' world units'), bx, by - 9);
    // compass
    var nx = CW - 26, ny = CH - 48;
    ctx.save(); ctx.translate(nx, ny); ctx.strokeStyle = 'rgba(232,241,234,.38)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(0, 0, 13, 0, 6.2832); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(0, -10); ctx.lineTo(-3.5, -4); ctx.moveTo(0, -10); ctx.lineTo(3.5, -4); ctx.strokeStyle = '#e9c35a'; ctx.lineWidth = 1.6; ctx.stroke(); ctx.restore();
    ctx.font = '800 8px ui-monospace,Consolas,monospace'; ctx.fillStyle = 'rgba(232,241,234,.7)'; ctx.textAlign = 'center'; ctx.fillText('N', nx, ny - 17); ctx.textAlign = 'left';

    // empty state
    if (!data) empty.hidden = true;
    else if (!list.length) {
      empty.hidden = false;
      empty.textContent = players.length === 0
        ? T('当前没有在线玩家（或暂未获取到活点坐标）。稍后会自动刷新。', 'No online players right now (or live coordinates are not available yet). Auto-refresh continues.')
        : T('当前筛选的区服没有在线玩家。切换「全部」或另一区服查看。', 'No online players in this server filter. Switch to All or the other server.');
    } else empty.hidden = true;
  }

  /* ============================== 信息卡 / 列表 ============================== */
  function playerInfo(p) {
    var hpTxt = p.hp !== null ? Math.round(Math.max(0, Math.min(1, p.hp)) * 100) + '%' : T('未提供', 'n/a');
    var endTxt = p.end !== null ? Math.round(Math.max(0, Math.min(1, p.end)) * 100) + '%' : T('未提供', 'n/a');
    return { hp: hpTxt, end: endTxt };
  }
  function showTip(p, clientX, clientY, pinned) {
    if (!tip || !p) return;
    var info = playerInfo(p);
    var z = p.z !== null ? ('Z ' + p.z) : '—';
    var role = adminRole(p.name);
    var upd = (data && data.updated) ? hhmmss(Date.parse(data.updated) || lastOK) : hhmmss(lastOK);
    tip.innerHTML = '<div class="tip-head"><span class="tip-name' + (role ? ' pz-admin-name' : '') + '">' + esc(p.name) + '</span>' + (role ? '<span class="pz-admin-badge">' + esc(role) + '</span>' : '') + '<span class="tip-zone tip-zone--' + p.server + '">' + esc(srvZone(p.server)) + ' · ' + esc(srvName(p.server)) + '</span></div>' +
      '<div class="tip-sub">' + T('在线 · 实时活点（A2S + livemap）', 'Online · live (A2S + livemap)') + '</div>' +
      '<dl class="tip-grid">' +
      '<dt>' + T('角色名', 'Character') + '</dt><dd>' + esc(p.name) + '</dd>' +
      '<dt>' + T('区服', 'Server') + '</dt><dd>' + esc(srvZone(p.server) + ' · ' + srvName(p.server)) + '</dd>' +
      '<dt>' + T('坐标', 'Coordinates') + '</dt><dd>(' + Math.round(p.wx) + ', ' + Math.round(p.wy) + ')' + (p.z !== null ? ' · Z ' + p.z : '') + '</dd>' +
      '<dt>' + T('生命', 'HP') + '</dt><dd>' + info.hp + '</dd>' +
      '<dt>' + T('体力', 'Stamina') + '</dt><dd>' + info.end + '</dd>' +
      '<dt>' + T('数据更新', 'Updated') + '</dt><dd>' + upd + '</dd>' +
      '</dl><div class="tip-note">' + T('只读展示，不会移动或传送玩家。数据来源：server-status.json（A2S 在线人数 + livemap 位置 / HP）。生存天数与在线时长暂无服务器真实来源，不显示。', 'Read-only — players are never moved or teleported. Source: server-status.json (A2S online count + livemap position / HP). Survival days and online duration have no server-side source and are omitted.') + '</div>';
    tip.hidden = false;
    var sr = stage.getBoundingClientRect();
    var x = (clientX || 0) - sr.left + 14, y = (clientY || 0) - sr.top + 14;
    if (x + 300 > sr.width) x = Math.max(8, x - 320);
    if (y + 190 > sr.height) y = Math.max(8, y - 200);
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
    tip.setAttribute('data-pinned', pinned ? '1' : '0');
  }
  function hideTip() { if (tip) tip.hidden = true; }
  function hitTest(mx, my) {
    var list = visiblePlayers(), best = null, bd = 1e9;
    for (var i = 0; i < list.length; i++) {
      var p = list[i]; if (p._sx === undefined) { p._sx = sx(p.wx); p._sy = sy(p.wy); }
      var d = Math.hypot(mx - p._sx, my - p._sy);
      var lim = (filter === 'all' ? 14 : 14);
      if (d < lim && d < bd) { bd = d; best = p; }
    }
    return best;
  }
  function selectPlayer(p, center, openTip) {
    selected = p ? playerKey(p) : null;
    if (p && center) {
      view.cx = Math.max(0, Math.min(VIEW_W, p.wx)); view.cy = Math.max(0, Math.min(VIEW_H, p.wy));
      view.scale = Math.max(view.scale, Math.min(0.16, fitScale * 2.4));
      clampView();
    }
    draw(); renderRosterActive();
    if (p && openTip) {
      var sr = stage.getBoundingClientRect();
      var px = p._sx !== undefined ? p._sx : sx(p.wx), py = p._sy !== undefined ? p._sy : sy(p.wy);
      showTip(p, sr.left + Math.max(20, Math.min(sr.width - 30, sr.width / 2 + (px - sx(view.cx)))), sr.top + Math.max(20, Math.min(sr.height - 200, sr.height / 2 + (py - sy(view.cy)))), true);
    } else if (!p) hideTip();
  }
  function renderRosterActive() {
    var chips = section.querySelectorAll('.srvmap-chip');
    for (var i = 0; i < chips.length; i++) chips[i].classList.toggle('is-active', chips[i].getAttribute('data-key') === selected);
  }
  function renderChrome() {
    // counts
    var total = players.length, bao = 0, ace = 0;
    players.forEach(function (p) { if (p.server === 'ace') ace++; else bao++; });
    var stats = $('srvmapStats');
    var onlineSum = 0, maxSum = 0; servers.forEach(function (s) { onlineSum += s.online || 0; maxSum += s.max || 0; });
    if (stats) stats.innerHTML = T('在线', 'Online') + ' <b>' + (onlineSum || total) + '</b>' + (maxSum ? ' / ' + maxSum : '') + ' · ' + T('已定位', 'Located') + ' <b>' + total + '</b> · ' + T('一区', 'Zone 1') + ' <b>' + bao + '</b> · ' + T('二区', 'Zone 2') + ' <b>' + ace + '</b>';
    var up = $('srvmapUpdated');
    var updTs = data && data.updated ? Date.parse(data.updated) : lastOK;
    if (up) up.textContent = (data && data.source === 'live-push') ? (T('LIVE 实时推送 · 更新于 ', 'LIVE push · updated ') + hhmmss(isFinite(updTs) ? updTs : lastOK) + T(' · 约 2 秒', ' · ~2s')) : ((fetchErr && data ? T('连接中断 · 显示上次数据 · ', 'Offline · showing last data · ') : '') + T('更新于 ', 'Updated ') + hhmmss(isFinite(updTs) ? updTs : lastOK) + T(' · 每 30 秒自动刷新', ' · auto refresh 30s'));
    var map = { all: total, bao: bao, ace: ace };
    section.querySelectorAll('[data-count]').forEach(function (b) { b.textContent = map[b.getAttribute('data-count')] || 0; });
    var lb = $('srvmapLegendBao'), la = $('srvmapLegendAce'); if (lb) lb.textContent = bao; if (la) la.textContent = ace;
    section.querySelectorAll('[data-srvmap-filter]').forEach(function (b) {
      var on = b.getAttribute('data-srvmap-filter') === filter;
      b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    // player chips
    var box = $('srvmapPlayers'); if (box) {
      var visible = players.filter(function (p) { return filter === 'all' || p.server === filter; });
      var html = '<span class="srvmap-players-label">' + T('已定位玩家', 'LOCATED') + ' · ' + visible.length + '</span>';
      html += visible.map(function (p) {
        var role = adminRole(p.name);
        return '<button type="button" class="srvmap-chip srvmap-chip--' + p.server + '" data-key="' + esc(playerKey(p)) + '" data-srvmap-chip="1" title="' + esc(srvZone(p.server) + ' · ' + p.name + (role ? ' · ' + role : '')) + '"><span class="srvmap-dot srvmap-dot--' + p.server + '" aria-hidden="true"></span>' + (role ? '<span class="pz-admin-name">' + esc(p.name) + '</span><span class="pz-admin-badge">' + esc(role) + '</span>' : esc(p.name)) + '</button>';
      }).join('');
      if (!visible.length) html += '<span class="srvmap-emptyinline">' + T('当前筛选下暂无已定位玩家', 'No located players in this filter') + '</span>';
      box.innerHTML = html;
    }
    // pending
    var pend = $('srvmapPending');
    if (pend) {
      var pendingShown = pending.filter(function (p) { return filter === 'all' || p.server === filter; });
      if (pendingShown.length) {
        pend.hidden = false;
        pend.innerHTML = '<b>' + T('位置待接入（无坐标）', 'Position pending (no coords)') + ' · ' + pendingShown.length + '</b>' + pendingShown.map(function (p) { return '<span class="srvmap-pname"><span class="srvmap-dot srvmap-dot--' + p.server + '" aria-hidden="true"></span>' + esc(p.name) + ' <small>' + esc(srvZone(p.server)) + '</small></span>'; }).join('');
      } else if (players.length) {
        pend.hidden = false; pend.innerHTML = '<span class="srvmap-emptyinline">' + T('✓ 所有在线玩家均已定位（含 x / y 活点坐标），无「待接入」占位。', '✓ All online players are located (live x / y available) — no pending placeholders.') + '</span>';
      } else { pend.hidden = true; }
    }
  }

  /* ============================== 事件 ============================== */
  function bind() {
    section.querySelectorAll('[data-srvmap-filter]').forEach(function (b) {
      b.addEventListener('click', function () {
        filter = b.getAttribute('data-srvmap-filter') || 'all';
        if (selected) { var sp = players.find(function (p) { return playerKey(p) === selected; }); if (sp && filter !== 'all' && sp.server !== filter) { selected = null; hideTip(); } }
        renderChrome(); draw(); renderRosterActive();
      });
    });
    var rb = $('srvmapRefresh'); if (rb) rb.addEventListener('click', function () { load(true); });
    var zi = $('srvmapZoomIn'); if (zi) zi.addEventListener('click', function () { zoomAt(CW / 2, CH / 2, 1.36); });
    var zo = $('srvmapZoomOut'); if (zo) zo.addEventListener('click', function () { zoomAt(CW / 2, CH / 2, 1 / 1.36); });
    var rz = $('srvmapReset'); if (rz) rz.addEventListener('click', function () { selected = null; hovered = null; hideTip(); resetView(); renderRosterActive(); });
    var playersBox = $('srvmapPlayers');
    if (playersBox) playersBox.addEventListener('click', function (e) {
      var chip = e.target.closest ? e.target.closest('[data-srvmap-chip]') : null; if (!chip) return;
      var key = chip.getAttribute('data-key'); var p = players.find(function (x) { return playerKey(x) === key; });
      if (p) { selectPlayer(p, true, true); }
    });
    // pointer pan / hover / click
    var pid = null, lastX = 0, lastY = 0;
    stage.addEventListener('pointerdown', function (e) {
      if (e.target.closest && e.target.closest('.srvmap-zoombtns')) return;
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      pid = e.pointerId; lastX = e.clientX; lastY = e.clientY; dragging = true; dragMoved = 0;
      try { stage.setPointerCapture(pid); } catch (err) {}
      canvas.classList.add('is-dragging');
    });
    stage.addEventListener('pointermove', function (e) {
      var r = stage.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      if (dragging && pid === e.pointerId) {
        var dx = e.clientX - lastX, dy = e.clientY - lastY; lastX = e.clientX; lastY = e.clientY;
        dragMoved += Math.abs(dx) + Math.abs(dy);
        if (dragMoved > 3) { view.cx -= dx / view.scale; view.cy -= dy / view.scale; clampView(); hideTip(); draw(); }
        return;
      }
      if (e.pointerType === 'mouse' && !dragging) {
        var p = hitTest(mx, my);
        var key = p ? playerKey(p) : null;
        if (key !== hovered) { hovered = key; draw(); }
        if (p) { showTip(p, e.clientX, e.clientY, false); } else if (!selected) hideTip();
      }
    });
    function up(e) {
      if (pid !== e.pointerId) return;
      var wasDrag = dragMoved > 5;
      pid = null; dragging = false; dragMoved = 0; canvas.classList.remove('is-dragging');
      if (wasDrag) return;
      var r = stage.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      if (e.target.closest && e.target.closest('.srvmap-zoombtns')) return;
      var p = hitTest(mx, my);
      if (p) selectPlayer(p, false, true); else { selected = null; hideTip(); draw(); renderRosterActive(); }
    }
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', function (e) { if (pid === e.pointerId) { pid = null; dragging = false; canvas.classList.remove('is-dragging'); } });
    stage.addEventListener('pointerleave', function () { if (!dragging && !selected) { hovered = null; hideTip(); draw(); } });
    stage.addEventListener('wheel', function (e) {
      e.preventDefault();
      var r = stage.getBoundingClientRect();
      zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.16 : 1 / 1.16);
    }, { passive: false });
    stage.addEventListener('dblclick', function (e) {
      var r = stage.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, 1.5);
    });
    canvas.addEventListener('keydown', function (e) {
      var step = 70;
      if (e.key === 'ArrowLeft') { view.cx -= step / view.scale; }
      else if (e.key === 'ArrowRight') { view.cx += step / view.scale; }
      else if (e.key === 'ArrowUp') { view.cy -= step / view.scale; }
      else if (e.key === 'ArrowDown') { view.cy += step / view.scale; }
      else if (e.key === '+' || e.key === '=') { zoomAt(CW / 2, CH / 2, 1.3); e.preventDefault(); return; }
      else if (e.key === '-' || e.key === '_') { zoomAt(CW / 2, CH / 2, 1 / 1.3); e.preventDefault(); return; }
      else if (e.key === '0') { resetView(); e.preventDefault(); return; }
      else if (e.key === 'Escape') { selected = null; hideTip(); draw(); renderRosterActive(); return; }
      else return;
      e.preventDefault(); clampView(); draw();
    });
    // resize (debounced)
    var rt = 0;
    window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { resize(); }, 120); });
    // refresh when tab becomes visible again & data older than 30s
    document.addEventListener('visibilitychange', function () { if (!document.hidden && Date.now() - lastOK > REFRESH_MS) load(true); });
    if (window.ResizeObserver) { try { new ResizeObserver(function () { var r = stage.getBoundingClientRect(); if (Math.abs(r.width - CW) > 2 || Math.abs(r.height - CH) > 2) resize(); }).observe(stage); } catch (e) {} }
  }

  /* ============================== 启动 ============================== */
  resize();
  bind();
  renderChrome();
  var mapStarted = false, timer = null;
  function startMap() {
    if (mapStarted) return;
    mapStarted = true;
    var bimg = new Image();
    bimg.onload = function () { baseImg = bimg; baseOK = true; baseErr = false; draw(); if (loading && data) loading.hidden = true; };
    bimg.onerror = function () { baseErr = true; baseOK = false; draw(); if (loading && data) loading.hidden = true; };
    bimg.src = BASE_URL;
    fetch(LABELS_URL, { cache: 'force-cache' }).then(function (r) { return r.ok ? r.json() : []; }).then(function (l) { labels = Array.isArray(l) ? l : []; labelsReady = true; draw(); }).catch(function () { labelsReady = true; });
    load(false);
    timer = setInterval(function () { if (!document.hidden) load(false); }, REFRESH_MS);
    setTimeout(function () { if (loading && (data || lastOK)) loading.hidden = true; }, 8000);
  }
  // 首屏懒加载：滚动到地图附近才开始载入底图 / 标签 / 玩家数据（首页地图在下方，不占用首屏带宽）
  if ('IntersectionObserver' in window) {
    try {
      var io = new IntersectionObserver(function (ents) {
        for (var i = 0; i < ents.length; i++) { if (ents[i].isIntersecting) { io.disconnect(); startMap(); break; } }
      }, { rootMargin: '480px 0px' });
      io.observe(section);
    } catch (e) { startMap(); }
  } else startMap();

  function applyLive(payload) {
    if (!payload || !Array.isArray(payload.servers)) return;
    var now = Date.now(), loc = [], pend = [], svs = [];
    (payload.players || []).forEach(function (pl) {
      if (!pl || !pl.n) return;
      var id = pl.s === 'ace' ? 'ace' : 'bao';
      var x = Number(pl.x), y = Number(pl.y);
      if (isFinite(x) && isFinite(y)) {
        loc.push({ server: id, name: String(pl.n), x: x, y: y, z: null, hp: (typeof pl.hp === 'number' ? (pl.hp > 1 ? pl.hp / 100 : pl.hp) : null), end: null, located: true, wx: x * WORLD_W, wy: y * WORLD_H });
      } else pend.push({ server: id, name: String(pl.n), located: false });
    });
    (payload.servers || []).forEach(function (s) {
      if (!s) return;
      var id = s.id === 'ace' ? 'ace' : 'bao';
      svs.push({ id: id, name: s.n || s.name || srvName(id), online: (typeof s.online === 'number' ? s.online : 0), max: s.max || 0 });
    });
    players = loc; pending = pend; servers = svs;
    data = { updated: new Date(payload.ts ? payload.ts * 1000 : now).toISOString(), source: 'live-push', servers: svs, total: payload.total };
    lastFetch = now; lastOK = now; fetchErr = '';
    renderChrome(); draw();
    if (loading) loading.hidden = true;
  }

  window.PZServerMap = {
    applyLive: applyLive,
    start: startMap,
    isStarted: function () { return mapStarted; },
    refresh: function () { startMap(); load(true); },
    getData: function () { return data; },
    getLastFetch: function () { return lastFetch; },
    getPlayers: function () { return players.slice(); },
    getPending: function () { return pending.slice(); },
    getFilter: function () { return filter; },
    setFilter: function (f) { filter = (f === 'bao' || f === 'ace') ? f : 'all'; renderChrome(); draw(); },
    resetView: resetView,
    selectPlayer: function (name, server) { startMap(); var p = players.find(function (x) { return x.name === name && (!server || x.server === server); }); if (p) selectPlayer(p, true, true); },
    version: '18'
  };
})();
