/* pz-stocks.js — 诺克斯股市 / KNOX STOCK EXCHANGE v2 · 双服物品交易所（养老鼠服官网互动模块）
 * ==========================================================================
 * v2 改版：两个服务器各自独立的市场，股票 = 游戏物品。
 *   · 宝贝一服 BAOBEI 1  → localStorage['pz_stock_bao']，经典 A 股时段（本地时间 09:30–11:30 / 13:00–15:00，工作日）
 *   · 血十字二服 ACE 2   → localStorage['pz_stock_ace']，7×24 全天交易（默认显示）
 *   · 每服 13 只物品股：CND 罐头 / H2O 瓶装水 / BND 绷带 / PAI 止痛药 / AMM 子弹 / GUN 霰弹枪 /
 *     FUL 汽油 / GEN 发电机 / WOD 木板 / SD 种子 / BAT 电池 / ABX 抗生素 / SURV（SURVIVOR.NET · 幸存者网络，PDA 银行股）
 *   · 日 K（45 日，含今日实时；蜡烛 + MA5/10/20 + 量柱）/ 分时（价格 + 均价 VWAP + 昨收 + 量柱）
 *   · 五档盘口（买一~买五 / 卖一~卖五）、涨跌停 ±10%（封板方向不可成交并提示）、红涨绿跌、成交额/成交量、涨跌家数
 *   · 市价单 + 限价委托（挂单等待触价，可撤单）、持仓成本/现价/盈亏/盈亏%、可用资金/总资产/冻结资金
 *   · 财经快讯 4–5 条（随机新增；利好/利空对关联物品下一口报价的方向与幅度加权）
 *   · 纯前端 / 无外链库 / 自注入 CSS / 自渲染 section（已有 #stocks 占位优先；否则 #server-live 后 → #feed 前）
 *   · 中文为主；标题/常用按钮带英文小标（BUY / SELL / RESET…）。EN 模式下整段保持中文（data-i18n-skip）。
 * 免责声明：纯属娱乐，虚拟货币，不涉及真实交易；行情、涨跌、快讯均为本地随机虚构，不构成投资建议。
 * 维护模式（默认开启）：window.PZStocks.setMaintenance(true/false) 或 localStorage['pz_stock_maintenance']（'false' 关闭）。
 *   维护中：顶部警示条 + 买入/卖出/撤单/重置点击只弹提示；行情、K线、盘口、快讯继续；已有挂单暂停撮合，恢复后再检查。
 * 调试 API：window.PZ_STOCKS = { version, servers, storageKeys, getActiveServer(), switchServer(id),
 *   selectStock(code), getState(server), getAccount(server), isOpen(server), tick(), openTrade(code, side), resetAccount(),
 *   setMaintenance(bool), getMaintenance(), isMaintenance(), maintenanceKey }
 * 就绪事件：document.dispatchEvent(new CustomEvent('pz-stocks:ready'))
 * ==========================================================================
 */
(function () {
  'use strict';

  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__PZ_STOCKS_LOADED__) return;
  window.__PZ_STOCKS_LOADED__ = true;

  /* ======================================================================
   * 常量与虚构数据
   * ==================================================================== */

  var VERSION = 2;
  var ECON_VERSION = 2;          // 经济版本：2 = 初始资金 3,000 鼠币 + 「新老用户一律重置」一次性迁移标记
  var INITIAL_CASH = 3000;      // 每服/每账号初始鼠币（2026-12-23：由 10,000 调整为 3,000）
  var FEE_RATE = 0.001;        // 0.1%
  var MIN_FEE = 0.01;          // 最低 0.01 鼠币
  var LIMIT_PCT = 0.10;        // 涨跌停 ±10%（相对昨收）
  var TICK_MIN = 2000;
  var TICK_MAX = 4000;         // 每 2–4 秒一口
  var DAY_COUNT = 45;          // 日 K：44 个历史交易日 + 今日实时
  var INTRADAY_SEED = 32;      // 分时初始点数
  var MAX_INTRADAY = 120;
  var NEWS_MAX = 5;
  var NEWS_MIN = 4;
  var MAX_QTY = 99999999;

  var ITEMS = [
    { code: 'CND', name: '罐头',   en: 'Canned Food',   emoji: '🥫', cat: '食品' },
    { code: 'H2O', name: '瓶装水', en: 'Bottled Water', emoji: '💧', cat: '食品' },
    { code: 'BND', name: '绷带',   en: 'Bandage',       emoji: '🩹', cat: '医疗' },
    { code: 'PAI', name: '止痛药', en: 'Painkillers',   emoji: '💊', cat: '医疗' },
    { code: 'AMM', name: '子弹',   en: 'Ammo',          emoji: '🎯', cat: '军火' },
    { code: 'GUN', name: '霰弹枪', en: 'Shotgun',       emoji: '🔫', cat: '军火' },
    { code: 'FUL', name: '汽油',   en: 'Gasoline',      emoji: '⛽', cat: '能源' },
    { code: 'GEN', name: '发电机', en: 'Generator',     emoji: '⚡', cat: '能源' },
    { code: 'WOD', name: '木板',   en: 'Planks',        emoji: '🪵', cat: '建材' },
    { code: 'SD',  name: '种子',   en: 'Seeds',         emoji: '🌱', cat: '农业' },
    { code: 'BAT', name: '电池',   en: 'Battery',       emoji: '🔋', cat: '工具' },
    { code: 'ABX', name: '抗生素', en: 'Antibiotics',   emoji: '💉', cat: '医疗' },
    /* 第 13 只：向 Survivor PDA 模组致敬的「PDA 银行股」——SURVIVOR.NET Bank。 */
    { code: 'SURV', name: 'SURVIVOR.NET · 幸存者网络', en: 'Survivor PDA Bank', emoji: '🛰️', cat: '金融/科技', desc: 'Survivor PDA 模组的 SURVIVOR.NET 银行股，PDA 里也能炒股' }
  ];
  var ITEM_BY_CODE = {};
  var ITEM_INDEX = {};
  for (var ii = 0; ii < ITEMS.length; ii++) { ITEM_BY_CODE[ITEMS[ii].code] = ITEMS[ii]; ITEM_INDEX[ITEMS[ii].code] = ii; }

  var SERVER_LIST = [
    {
      id: 'bao', name: '宝贝一服', short: 'BAOBEI 1', en: 'BAOBEI SERVER 1', storageKey: 'pz_stock_bao',
      tag: '经典时段', sessionName: 'A 股时段', mode: 'hours', hoursText: '09:30–11:30 / 13:00–15:00'
    },
    {
      id: 'ace', name: '血十字二服', short: 'ACE 2', en: 'BLOOD CROSS SERVER 2', storageKey: 'pz_stock_ace',
      tag: '全天 24 小时', sessionName: '7×24 全天交易', mode: '24h', hoursText: '全天 24 小时'
    }
  ];
  var SERVER_BY_ID = {};
  for (var si = 0; si < SERVER_LIST.length; si++) SERVER_BY_ID[SERVER_LIST[si].id] = SERVER_LIST[si];
  var DEFAULT_SERVER = 'ace';

  /* 每服独立的基准价 / 指数权重 / 漂移 / 波动率（数组顺序 = ITEMS） */
  var SERVER_CFG = {
    bao: {
      bases:   [12.80, 6.40, 9.20, 18.60, 22.40, 138.00, 31.20, 88.50, 7.60, 14.80, 11.50, 46.80, 28.80],
      weights: [.12, .08, .07, .08, .08, .09, .08, .09, .07, .07, .07, .10, .10],
      drifts:  [.05, .03, .02, .04, .05, .03, .04, .06, .02, .03, .03, .08, .06],
      vols:    [.55, .45, .50, .60, .75, .70, .65, .80, .45, .55, .50, .85, .70]
    },
    ace: {
      bases:   [15.60, 7.20, 11.40, 21.30, 26.80, 156.00, 34.70, 96.20, 8.40, 17.90, 13.20, 52.40, 34.20],
      weights: [.11, .07, .06, .07, .10, .09, .08, .10, .06, .06, .06, .14, .12],
      drifts:  [.06, .04, .03, .05, .08, .05, .07, .09, .03, .05, .04, .11, .07],
      vols:    [.70, .55, .60, .70, .95, .85, .80, .95, .55, .65, .60, 1.00, .80]
    }
  };
  for (var sc in SERVER_CFG) {
    if (!SERVER_CFG.hasOwnProperty(sc)) continue;
    var cfg0 = SERVER_CFG[sc];
    cfg0.items = {};
    for (var ci = 0; ci < ITEMS.length; ci++) {
      cfg0.items[ITEMS[ci].code] = { base: cfg0.bases[ci], weight: cfg0.weights[ci], drift: cfg0.drifts[ci], vol: cfg0.vols[ci] };
    }
    // 加入第 13 只（SURV）后权重总和 > 1：归一化，保证指数基点仍为 1000
    var wsum0 = 0; for (var wk in cfg0.items) wsum0 += cfg0.items[wk].weight;
    if (wsum0 > 0) for (var wk2 in cfg0.items) cfg0.items[wk2].weight = cfg0.items[wk2].weight / wsum0;
  }

  /* 财经快讯池：纯虚构；每条的 code/dir 会影响关联物品的下一口报价 */
  var NEWS_POOL = [
    { code: 'CND', dir: 1,  text: '河畔镇超市货架被搬空，罐头遭整箱抢购，补货速度赶不上扫货速度。' },
    { code: 'CND', dir: -1, text: '一批罐头被曝保质期存疑，幸存者集体退货，收购商暂停收货。' },
    { code: 'H2O', dir: 1,  text: '自来水厂停摆，瓶装水成硬通货，有人拿两瓶水换了一盒子弹。' },
    { code: 'H2O', dir: -1, text: '上游水源检测达标，瓶装水抢购潮降温，价格回落。' },
    { code: 'BND', dir: 1,  text: '西点诊所绷带告急，轻伤都不舍得换药，绷带需求激增。' },
    { code: 'BND', dir: -1, text: '一批医用绷带到货，诊所门口排起长队，黑市报价松动。' },
    { code: 'PAI', dir: 1,  text: '夜间搜刮扭伤频发，止痛药销量走高，药房货架见底。' },
    { code: 'PAI', dir: -1, text: '阿司匹林库存被曝充足，止痛药炒作降温，价格回落。' },
    { code: 'AMM', dir: 1,  text: '军方征用弹药，子弹按发计价，枪店门口排起长队。' },
    { code: 'AMM', dir: -1, text: '靶场关闭、弹药入库，子弹成交骤降，黄牛降价出货。' },
    { code: 'GUN', dir: 1,  text: '西点枪店挂出「每人限购两支」，霰弹枪遭恐慌性抢购。' },
    { code: 'GUN', dir: -1, text: '治安巡逻加强，枪械需求回落，二手霰弹枪价格走低。' },
    { code: 'FUL', dir: 1,  text: '加油站见底，汽油改按「瓶」卖，发电机与汽车抢油。' },
    { code: 'FUL', dir: -1, text: '一辆油罐车安全抵达，汽油供应恢复，排队车辆散去。' },
    { code: 'GEN', dir: 1,  text: '昨夜大范围停电，发电机一夜之间被租空，订金翻倍。' },
    { code: 'GEN', dir: -1, text: '电网抢修进度超预期，发电机租赁价格回落。' },
    { code: 'WOD', dir: 1,  text: '避难所疯狂加固门窗，木板需求暴涨，建材店被搬空。' },
    { code: 'WOD', dir: -1, text: '林场恢复伐木，木板供应增加，封窗队开始压价。' },
    { code: 'SD',  dir: 1,  text: '春耕临近，种子遭哄抢，农资店老板连夜改手写价目表。' },
    { code: 'SD',  dir: -1, text: '种子仓库开仓放粮，供应宽松，囤种户开始出货。' },
    { code: 'BAT', dir: 1,  text: '手电和收音机电池双双断货，电池按节卖，比硬币还抢手。' },
    { code: 'BAT', dir: -1, text: '一批电池到货，便利店补货，电池价格回落。' },
    { code: 'ABX', dir: 1,  text: '抗生素被传可防感染，路易斯维尔黑市一颗难求，价格飙涨。' },
    { code: 'ABX', dir: -1, text: '一批抗生素顺利入库，紧缺局面缓解，囤货客开始抛售。' },
    /* PDA / SURVIVOR.NET Bank（第 13 只 · 金融科技） */
    { code: 'SURV', dir: 1,  text: 'SURVIVOR.NET 交易商季度分红到账，PDA 里排队加仓银行股，SURV 成交放量。' },
    { code: 'SURV', dir: 1,  text: 'Survivor PDA 任务系统爆单，交易商佣金创新高，SURVIVOR.NET 银行股受追捧。' },
    { code: 'SURV', dir: 1,  text: 'PDA 移动端开户数激增：玩家用鼠币开通 SURVIVOR.NET 账户，顺手买了两手 SURV。' },
    { code: 'SURV', dir: -1, text: 'PDA 银行系统例行维护，部分交易商暂停结算，SURVIVOR.NET 股价承压。' },
    { code: 'SURV', dir: -1, text: 'SURVIVOR.NET 坏账传闻发酵，交易商下调分红预期，银行股遭抛售。' },
    { code: 'SURV', dir: -1, text: '新技能树带火交易商商店，PDA 用户集中提现鼠币，SURV 短线走低。' }
  ];

  /* ======================================================================
   * 注入样式（全部 .pzs- 前缀，自包含；有页面 CSS 变量时跟随）
   * ==================================================================== */
  var CSS = `
.pzs-section{
  --pzs-ink:#1d1d1f; --pzs-ink-2:#424245; --pzs-muted:#6e6e73; --pzs-muted-2:#86868b;
  --pzs-line:rgba(0,0,0,.065); --pzs-line-soft:rgba(0,0,0,.055);
  --pzs-blue:#0071e3;
  /* A 股习惯：红涨绿跌（使用 Apple 系统红/绿） */
  --pzs-up:#ff3b30; --pzs-down:#34c759;
  --pzs-up-ink:#d70015; --pzs-down-ink:#1e8e3e;
  --pzs-mono:ui-monospace,SFMono-Regular,"SF Mono",Menlo,Consolas,"Liberation Mono",monospace;
  --pzs-ease:cubic-bezier(.22,.61,.36,1);
  position:relative; z-index:1; color:var(--pzs-ink);
  font-family:var(--font, -apple-system,BlinkMacSystemFont,"SF Pro Display","SF Pro Text","Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",sans-serif);
  font-size:16px; line-height:1.5;
  width:100%; min-width:0;
  padding:clamp(56px,6vw,96px) 0;
  overflow-x:hidden; overflow-x:clip;
  -webkit-font-smoothing:antialiased; -moz-osx-font-smoothing:grayscale;
}
.pzs-section *,.pzs-section *::before,.pzs-section *::after,
.pzs-modal *,.pzs-modal *::before,.pzs-modal *::after{box-sizing:border-box}
.pzs-section [hidden],.pzs-modal [hidden]{display:none !important}
.pzs-section :where(ul,ol,li){list-style:none;margin:0;padding:0}
.pzs-section :where(h2,h3,p,dl,dd,dt,figure),.pzs-modal :where(h3,p,dl,dd,dt){margin:0}
.pzs-section :where(button),.pzs-modal :where(button){font:inherit;color:inherit;background:none;border:0;padding:0;margin:0;cursor:pointer;text-align:inherit;-webkit-tap-highlight-color:transparent}
.pzs-section :where(svg),.pzs-modal :where(svg){display:block}
.pzs-section :focus-visible,.pzs-modal :focus-visible{outline:2px solid #0071e3;outline-offset:2px}
.pzs-account :focus-visible{outline-color:#64d2ff}
.pzs-up{color:var(--pzs-up-ink, #d70015)}
.pzs-down{color:var(--pzs-down-ink, #1e8e3e)}
.pzs-flat{color:#6e6e73}
.pzs-en{font-size:9px; font-weight:700; letter-spacing:.09em; color:#a1a1a6; text-transform:uppercase; margin-left:5px; white-space:nowrap}

.pzs-wrap{width:100%; max-width:1236px; margin:0 auto; padding:0 28px; min-width:0}
.pzs-head{max-width:920px; margin:0 auto clamp(24px,3.4vw,40px); text-align:center}
.pzs-eyebrow{
  display:inline-flex; align-items:center; justify-content:center; gap:9px; margin-bottom:18px;
  font-size:11.5px; font-weight:600; line-height:1.4; letter-spacing:.15em; text-transform:uppercase; color:#6e6e73;
}
.pzs-eyebrow::before{
  content:""; flex:none; width:6px; height:6px; border-radius:50%;
  background:linear-gradient(100deg,#0071e3 0%,#5e5ce6 34%,#af52de 64%,#ff375f 100%);
  box-shadow:0 0 0 3px rgba(94,92,230,.08);
}
.pzs-title{margin:0; font-size:clamp(42px,7.2vw,98px); line-height:1.02; font-weight:700; letter-spacing:-.045em; color:#1d1d1f; text-wrap:balance}
.pzs-grad{color:#5e5ce6; background-image:linear-gradient(100deg,#0071e3 0%,#5e5ce6 34%,#af52de 64%,#ff375f 100%); -webkit-background-clip:text; background-clip:text; -webkit-text-fill-color:transparent}
@supports not ((-webkit-background-clip:text) or (background-clip:text)){.pzs-grad{-webkit-text-fill-color:currentColor; background:none}}
.pzs-lead{margin:18px auto 0; max-width:680px; font-size:clamp(15px,1.4vw,18px); line-height:1.68; color:#6e6e73; letter-spacing:.002em; text-wrap:balance}

/* ---------- PDA BANK / SURVIVOR.NET 联动条 ---------- */
.pzs-pda{display:flex; align-items:center; gap:8px 12px; flex-wrap:wrap; margin:0 0 14px; padding:9px 13px; border-radius:16px; border:1px solid rgba(0,113,227,.16); background:linear-gradient(100deg,#f4f8ff 0%,#eef4ff 58%,#f3f0ff 100%); color:#1d1d1f}
.pzs-pda-ico{flex:none; display:grid; place-items:center; width:30px; height:30px; border-radius:10px; background:#fff; font-size:17px; line-height:1; box-shadow:inset 0 0 0 1px rgba(0,113,227,.12); font-family:"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif}
.pzs-pda-txt{min-width:0; flex:1 1 300px; display:flex; flex-direction:column; gap:1px}
.pzs-pda-title{display:block; font-size:11px; font-weight:700; line-height:1.45; letter-spacing:.03em; color:#004f9e; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.pzs-pda-desc{display:block; font-size:10px; line-height:1.55; color:#4a5568}
.pzs-pda-btn{flex:none; display:inline-flex; align-items:center; justify-content:center; height:28px; padding:0 11px; border-radius:999px; background:#0071e3; color:#fff; font-size:10.5px; font-weight:600; line-height:1.2; white-space:nowrap; cursor:pointer; transition:background .18s ease}
.pzs-pda-btn:hover{background:#0066cc}
.pzs-pda-btn:focus-visible{outline:2px solid #0071e3; outline-offset:2px}
.pzs-sel-desc{display:flex; align-items:flex-start; gap:5px; margin-top:7px; padding:7px 10px; border-radius:10px; background:#f3f7ff; border:1px solid rgba(0,113,227,.12); font-size:10px; line-height:1.6; color:#424245}
.pzs-sel-desc > span{flex:none; line-height:1.5}

/* ---------- maintenance banner & paused controls ---------- */
.pzs-maint{display:flex; align-items:center; gap:8px 14px; flex-wrap:wrap; margin:0 0 14px; padding:12px 16px; border-radius:18px; border:1px solid rgba(255,159,10,.42); background:linear-gradient(100deg,#fff6e6 0%,#fff0dc 58%,#ffe9e4 100%); box-shadow:0 8px 24px rgba(255,159,10,.12); color:#5a3300; position:relative; z-index:2}
.pzs-maint-txt{min-width:0; flex:1 1 320px; display:flex; flex-direction:column; gap:2px}
.pzs-maint-main{display:block; font-size:14.5px; font-weight:700; line-height:1.45; letter-spacing:-.01em; color:#5a3300; text-wrap:pretty}
.pzs-maint-sub{display:block; font-size:10.5px; line-height:1.55; color:#8a5a1e}
.pzs-maint-chip{flex:none; display:inline-flex; align-items:center; height:26px; padding:0 10px; border-radius:999px; background:#5a3300; color:#fff7e6; font-size:10px; font-weight:700; letter-spacing:.04em; white-space:nowrap}
.pzs-tradebtn.is-maint,.pzs-tradebtn.is-maint:hover{background:#b8b8bd; color:#fff; cursor:not-allowed}
.pzs-tradebtn.is-maint:active{transform:none}
.pzs-reset.is-maint{opacity:.5; cursor:not-allowed}
.pzs-reset.is-maint:hover{background:rgba(255,255,255,.07); border-color:rgba(255,255,255,.16)}
.pzs-sell-mini.is-maint{opacity:.5; cursor:not-allowed}
.pzs-sell-mini.is-maint:hover{background:#f5f5f7; border-color:rgba(0,0,0,.06); color:#1d1d1f}
.pzs-cancel.is-maint{opacity:.5; cursor:not-allowed}
.pzs-cancel.is-maint:hover{background:#f5f5f7; border-color:rgba(0,0,0,.08); color:#1d1d1f}

/* ---------- server tabs / session ---------- */
.pzs-srvbar{display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; margin-bottom:14px; min-width:0}
.pzs-srv-tabs{display:flex; gap:5px; padding:5px; border-radius:18px; background:#fff; border:1px solid rgba(0,0,0,.065); box-shadow:0 1px 2px rgba(0,0,0,.02), 0 10px 26px rgba(0,0,0,.035); min-width:0}
.pzs-srv-tab{display:flex; align-items:center; gap:9px; min-width:184px; padding:8px 13px; border-radius:13px; text-align:left; cursor:pointer; color:#424245; transition:background .2s ease, color .2s ease, box-shadow .2s ease}
.pzs-srv-tab:hover{background:#f5f5f7}
.pzs-srv-tab[aria-selected="true"]{background:#1d1d1f; color:#fff; box-shadow:0 3px 10px rgba(0,0,0,.16)}
.pzs-srv-tab[aria-selected="true"]:hover{background:#1d1d1f}
.pzs-srv-dot{width:7px; height:7px; border-radius:50%; flex:none; background:#0071e3; box-shadow:0 0 0 3px rgba(0,113,227,.14)}
.pzs-srv-tab[aria-selected="true"] .pzs-srv-dot{background:#4da3ff; box-shadow:0 0 0 3px rgba(77,163,255,.2)}
.pzs-srv-copy{min-width:0; display:flex; flex-direction:column; gap:1px}
.pzs-srv-copy b{font-size:13.5px; font-weight:600; line-height:1.3; letter-spacing:-.01em; white-space:nowrap}
.pzs-srv-copy small{font-size:8.5px; font-weight:600; letter-spacing:.08em; line-height:1.4; color:#86868b; text-transform:uppercase; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.pzs-srv-tab[aria-selected="true"] .pzs-srv-copy small{color:#a1a1a6}
.pzs-srv-tag{margin-left:auto; flex:none; font-size:9px; font-weight:600; line-height:1.2; padding:3px 6px; border-radius:999px; background:rgba(0,0,0,.05); color:#6e6e73; white-space:nowrap}
.pzs-srv-tab[aria-selected="true"] .pzs-srv-tag{background:rgba(255,255,255,.13); color:#f5f5f7}
.pzs-session{display:flex; align-items:center; gap:7px; flex-wrap:wrap; justify-content:flex-end; font-size:11.5px; line-height:1.5; color:#424245; min-width:0}
.pzs-session-dot{width:7px; height:7px; border-radius:50%; flex:none; background:#0071e3; box-shadow:0 0 0 3px rgba(0,113,227,.12)}
.pzs-session.is-closed .pzs-session-dot{background:#c7c7cc; box-shadow:0 0 0 3px rgba(0,0,0,.04)}
.pzs-session b{font-weight:600; font-size:11.5px}
.pzs-session small{font-size:10.5px; color:#86868b}
.pzs-session.is-closed b{color:#6e6e73}

/* ---------- layout ---------- */
.pzs-market{min-width:0}
.pzs-hero{display:grid; grid-template-columns:minmax(0,1.55fr) minmax(0,1fr); gap:18px; align-items:stretch; margin-bottom:18px; min-width:0}
.pzs-main{display:grid; grid-template-columns:minmax(0,1.55fr) minmax(0,1fr); gap:18px; align-items:start; min-width:0}
.pzs-col{display:flex; flex-direction:column; gap:18px; min-width:0}
.pzs-col > *{min-width:0}
.pzs-card{position:relative; min-width:0; background:#fff; border:1px solid var(--pzs-line, rgba(0,0,0,.065)); border-radius:26px; box-shadow:0 1px 2px rgba(0,0,0,.02), 0 12px 32px rgba(0,0,0,.038)}

/* ---------- index ---------- */
.pzs-index{padding:21px 24px 16px; overflow:hidden; background:radial-gradient(120% 140% at 100% 0%,rgba(0,113,227,.06),transparent 56%), #fff}
.pzs-index-head{display:flex; align-items:flex-start; justify-content:space-between; gap:12px}
.pzs-kicker{display:inline-flex; align-items:center; gap:7px; font-size:10px; font-weight:700; letter-spacing:.13em; line-height:1.5; color:#86868b; text-transform:uppercase}
.pzs-index-name{margin-top:5px; display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:15.5px; font-weight:600; line-height:1.4; letter-spacing:-.01em; color:#1d1d1f}
.pzs-index-ticker{font-family:var(--pzs-mono); font-size:9.5px; font-weight:700; letter-spacing:.08em; color:#6e6e73; background:#f5f5f7; border:1px solid rgba(0,0,0,.05); border-radius:6px; padding:2px 6px; line-height:1.2}
.pzs-chip{display:inline-flex; align-items:center; gap:6px; flex:none; white-space:nowrap; padding:5px 10px; border-radius:999px; border:1px solid rgba(0,0,0,.045); background:#f5f5f7; color:#6e6e73; font-size:10.5px; font-weight:600; line-height:1.2}
.pzs-live-dot{width:6px; height:6px; border-radius:50%; flex:none; background:#34c759; animation:pzsPulse 2.4s ease-in-out infinite}
.pzs-index-body{display:grid; grid-template-columns:minmax(0,auto) minmax(0,1fr); gap:22px; align-items:center; margin-top:12px; min-width:0}
.pzs-index-quote{min-width:0}
.pzs-index-points{font-size:clamp(42px,4.7vw,60px); font-weight:800; letter-spacing:-.045em; line-height:1; color:#1d1d1f; font-variant-numeric:tabular-nums; white-space:nowrap; display:inline-block; padding:2px 6px; margin:-2px -6px; border-radius:12px}
.pzs-index-delta{display:flex; align-items:center; gap:5px; flex-wrap:wrap; width:-webkit-fit-content; width:fit-content; margin-top:9px; font-size:14px; font-weight:700; line-height:1.3; font-variant-numeric:tabular-nums; white-space:nowrap; transition:color .2s ease; padding:2px 5px; margin-left:-5px; border-radius:8px}
.pzs-index-delta small{font-size:12px; font-weight:600; opacity:.92}
.pzs-index-delta .pzs-tri{font-size:9px}
.pzs-index-sub{margin-top:5px; font-size:10.5px; line-height:1.5; color:#86868b}
.pzs-quote-hl{display:grid; grid-template-columns:repeat(2,minmax(0,auto)); gap:1px 20px; width:-webkit-fit-content; width:fit-content; margin-top:9px; font-size:10.5px; line-height:1.55; color:#86868b}
.pzs-quote-hl b{font-weight:600; color:#424245; font-variant-numeric:tabular-nums; margin-left:3px}
.pzs-index-chart{min-width:0; min-height:96px}
.pzs-index-chart .pzs-spark{width:100%; height:clamp(94px,9.6vw,128px)}
.pzs-index-foot{display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:5px 16px; margin-top:12px; padding-top:10px; border-top:1px solid rgba(0,0,0,.055); font-size:10.5px; line-height:1.55; color:#86868b}
.pzs-breadth b{font-weight:700; margin:0 1px}
.pzs-turnover b{font-weight:600; color:#424245; font-variant-numeric:tabular-nums}
.pzs-turnover span + span{margin-left:10px}

/* ---------- sparkline ---------- */
.pzs-spark{display:block; overflow:visible}
.pzs-spark .pzs-spark-line{fill:none; stroke:currentColor; stroke-width:1.9; stroke-linecap:round; stroke-linejoin:round; vector-effect:non-scaling-stroke}
.pzs-spark .pzs-spark-area{stroke:none}
.pzs-spark--index .pzs-spark-line{stroke-width:2.2}
.pzs-spark.pzs-up{color:#ff3b30}
.pzs-spark.pzs-down{color:#34c759}
.pzs-spark.pzs-flat{color:#8e8e93}

/* ---------- account (dark) ---------- */
.pzs-account{
  position:relative; isolation:isolate; overflow:hidden; min-width:0; display:flex; flex-direction:column;
  padding:21px 24px 17px; border-radius:28px; color:#f5f5f7; border:1px solid rgba(255,255,255,.08);
  background:
    radial-gradient(110% 130% at 100% 0%,rgba(0,113,227,.42),transparent 58%),
    radial-gradient(90% 130% at 0% 100%,rgba(175,82,222,.32),transparent 62%),
    linear-gradient(150deg,#1a1b20,#0a0a0d);
  box-shadow:0 20px 46px rgba(20,24,50,.16);
}
.pzs-account::before{content:""; position:absolute; right:-74px; top:-86px; width:230px; height:230px; border-radius:50%; border:1px solid rgba(255,255,255,.08); box-shadow:0 0 0 30px rgba(255,255,255,.028); pointer-events:none; z-index:0}
.pzs-account > *{position:relative; z-index:1}
.pzs-account-head{display:flex; align-items:flex-start; justify-content:space-between; gap:10px}
.pzs-kicker--dark{color:#a1a1a6}
.pzs-account h3{margin-top:4px; font-size:16.5px; font-weight:600; line-height:1.4; letter-spacing:-.015em; color:#f5f5f7}
.pzs-reset{display:inline-flex; align-items:center; gap:5px; flex:none; min-height:32px; padding:6px 11px; border-radius:999px; border:1px solid rgba(255,255,255,.16); background:rgba(255,255,255,.07); color:#f5f5f7; font-size:11.5px; font-weight:600; line-height:1.2; white-space:nowrap; cursor:pointer; transition:background .2s ease, border-color .2s ease}
.pzs-reset:hover{background:rgba(255,255,255,.14); border-color:rgba(255,255,255,.26)}
.pzs-reset svg{width:12px; height:12px; flex:none}
.pzs-cash-label{margin-top:14px; font-size:10.5px; font-weight:500; letter-spacing:.08em; color:#a1a1a6; line-height:1.5}
.pzs-cash{display:flex; align-items:baseline; gap:3px; margin-top:1px; font-size:clamp(36px,3.6vw,50px); font-weight:700; letter-spacing:-.035em; line-height:1.06; color:#fff; font-variant-numeric:tabular-nums; white-space:nowrap}
.pzs-cash-unit{font-size:.3em; font-weight:600; color:rgba(255,255,255,.7); letter-spacing:.02em; margin-left:4px}
.pzs-account-owner{margin-top:3px; max-width:270px; font-size:10px; line-height:1.45; color:#a1a1a6; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.pzs-account-owner span[aria-hidden]{font-size:9px}
.pzs-total-line{display:flex; align-items:baseline; justify-content:space-between; gap:4px 10px; flex-wrap:wrap; margin-top:8px; font-size:11px; line-height:1.5; color:#a1a1a6}
.pzs-total-line b{font-weight:600; color:#f5f5f7; font-variant-numeric:tabular-nums; margin-left:4px; font-size:12.5px}
.pzs-ret{display:inline-flex; align-items:baseline; gap:2px; color:#a1a1a6}
.pzs-ret b{font-size:12.5px; margin-left:3px}
.pzs-account .pzs-up,.pzs-total-line .pzs-up{color:#ff453a}
.pzs-account .pzs-down,.pzs-total-line .pzs-down{color:#30d158}
.pzs-account .pzs-flat,.pzs-total-line .pzs-flat{color:#a1a1a6}
.pzs-acct-grid{display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:9px 14px; margin-top:12px; padding-top:11px; border-top:1px solid rgba(255,255,255,.1)}
.pzs-acct-grid > div{min-width:0}
.pzs-acct-grid dt{font-size:10px; line-height:1.45; letter-spacing:.02em; color:#a1a1a6}
.pzs-acct-grid dd{margin-top:1px; font-size:13.5px; font-weight:600; line-height:1.4; color:#f5f5f7; font-variant-numeric:tabular-nums; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.pzs-account-note{margin-top:auto; padding-top:11px; font-size:10px; line-height:1.6; color:#86868b}

/* ---------- chart card ---------- */
.pzs-chartcard{padding:18px 20px 14px; overflow:hidden}
.pzs-sel-head{display:flex; align-items:flex-start; justify-content:space-between; gap:10px 16px; flex-wrap:wrap; min-width:0}
.pzs-sel-id{display:flex; align-items:center; gap:10px; min-width:0}
.pzs-item-emoji{display:grid; place-items:center; flex:none; width:32px; height:32px; border-radius:10px; background:#f5f5f7; font-size:19px; line-height:1; font-family:"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif; box-shadow:inset 0 0 0 1px rgba(0,0,0,.035)}
.pzs-item-emoji--lg{width:44px; height:44px; border-radius:14px; font-size:26px; background:linear-gradient(140deg,#f4f6fb,#eef1f8)}
.pzs-sel-id h3{margin:0; display:flex; align-items:center; gap:7px; flex-wrap:wrap; font-size:18px; font-weight:700; line-height:1.3; letter-spacing:-.02em; color:#1d1d1f}
.pzs-code{display:inline-flex; align-items:center; justify-content:center; flex:none; min-width:44px; height:20px; padding:0 6px; border-radius:6px; background:#1d1d1f; color:#fff; font-family:var(--pzs-mono); font-size:9px; font-weight:700; letter-spacing:.045em; line-height:1}
.pzs-sel-meta{margin-top:2px; font-size:10px; line-height:1.5; color:#86868b; letter-spacing:.01em}
.pzs-sel-meta .pzs-srv-pill{display:inline-block; margin-left:5px; padding:1px 6px; border-radius:999px; background:#f0f2f6; color:#6e6e73; font-size:9px; font-weight:600}
.pzs-sel-quote{display:flex; align-items:center; justify-content:flex-end; gap:7px; flex-wrap:wrap; margin-left:auto}
.pzs-sel-price{font-size:clamp(26px,2.6vw,32px); font-weight:700; line-height:1.1; letter-spacing:-.03em; color:#1d1d1f; font-variant-numeric:tabular-nums; white-space:nowrap}
.pzs-sel-price.pzs-up{color:#d70015}
.pzs-sel-price.pzs-down{color:#1e8e3e}
.pzs-sel-price.pzs-flat{color:#1d1d1f}
.pzs-stock-chg{display:inline-flex; align-items:center; justify-content:center; gap:3px; min-width:70px; padding:4px 7px; border-radius:8px; font-size:12.5px; font-weight:700; line-height:1.2; white-space:nowrap; font-variant-numeric:tabular-nums; background:rgba(255,59,48,.09); color:#d70015}
.pzs-stock-chg.pzs-up{background:rgba(255,59,48,.09); color:#d70015}
.pzs-stock-chg.pzs-down{background:rgba(52,199,89,.11); color:#1e8e3e}
.pzs-stock-chg.pzs-flat{background:#f5f5f7; color:#6e6e73}
.pzs-tri{display:inline-block; font-size:8px; line-height:1; transform:translateY(-.5px)}
.pzs-limit-chip{display:inline-flex; align-items:center; height:20px; padding:0 7px; border-radius:6px; font-size:9.5px; font-weight:700; line-height:1; white-space:nowrap; letter-spacing:.03em}
.pzs-limit-chip--up{background:#fff0ef; color:#d70015; box-shadow:inset 0 0 0 1px rgba(255,59,48,.22)}
.pzs-limit-chip--down{background:#edfaf1; color:#1e8e3e; box-shadow:inset 0 0 0 1px rgba(52,199,89,.3)}
.pzs-chart-toolbar{display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; margin-top:11px}
.pzs-chart-tabs{display:inline-flex; gap:2px; padding:3px; border-radius:11px; background:#f0f0f3}
.pzs-ctab{display:inline-flex; align-items:baseline; gap:4px; height:30px; padding:0 11px; border-radius:8px; font-size:11.5px; font-weight:600; line-height:30px; color:#6e6e73; white-space:nowrap; cursor:pointer; transition:background .18s ease, color .18s ease, box-shadow .18s ease}
.pzs-ctab small{font-size:7.5px; font-weight:700; letter-spacing:.08em; color:#a1a1a6; line-height:1}
.pzs-ctab:hover{color:#1d1d1f}
.pzs-ctab[aria-pressed="true"]{background:#fff; color:#1d1d1f; box-shadow:0 1px 4px rgba(0,0,0,.12)}
.pzs-trade-actions{display:inline-flex; gap:6px; margin-left:auto}
.pzs-tradebtn{display:inline-flex; align-items:baseline; justify-content:center; gap:4px; height:34px; min-width:84px; padding:0 14px; border-radius:10px; font-size:12.5px; font-weight:600; line-height:34px; color:#fff; cursor:pointer; white-space:nowrap; transition:background .18s ease, transform .15s ease, opacity .18s ease}
.pzs-tradebtn small{font-size:7.5px; font-weight:700; letter-spacing:.08em; opacity:.82; line-height:1}
.pzs-tradebtn--buy{background:#ff3b30}
.pzs-tradebtn--buy:hover{background:#e5352b}
.pzs-tradebtn--sell{background:#1e8e3e}
.pzs-tradebtn--sell:hover{background:#17743a}
.pzs-tradebtn:active{transform:scale(.98)}
.pzs-tradebtn.is-off{opacity:.45}
.pzs-chart-legend{display:flex; flex-wrap:wrap; align-items:center; gap:3px 12px; min-height:15px; margin-top:9px; font-size:9.5px; line-height:1.45; color:#86868b; font-variant-numeric:tabular-nums}
.pzs-lg{display:inline-flex; align-items:center; gap:4px; white-space:nowrap}
.pzs-lg i{display:inline-block; width:10px; height:2px; border-radius:2px; flex:none}
.pzs-lg b{font-weight:600; color:#424245}
.pzs-chart-stage{margin-top:2px; min-width:0; min-height:220px}
.pzs-chart-stage svg{display:block; width:100%; height:auto; overflow:visible}
.pzs-chart-stage text{font-family:var(--font, -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif)}
.pzs-sel-stats{display:flex; flex-wrap:wrap; align-items:center; gap:3px 13px; margin-top:7px; font-size:10px; line-height:1.55; color:#86868b; font-variant-numeric:tabular-nums}
.pzs-sel-stats b{font-weight:600; color:#424245; margin-left:2px}
.pzs-sel-stats .pzs-up{color:#d70015}
.pzs-sel-stats .pzs-down{color:#1e8e3e}
.pzs-sel-news{flex-basis:100%; display:flex; align-items:flex-start; gap:5px; margin-top:4px; padding:7px 10px; border-radius:10px; font-size:10.5px; line-height:1.55; color:#424245; background:#f7f8fa; border-left:2px solid #d2d2d7}
.pzs-sel-news.pzs-news-up{background:#fff7f6; border-left-color:#ff3b30}
.pzs-sel-news.pzs-news-down{background:#f4fbf6; border-left-color:#34c759}
.pzs-sel-news b{color:#1d1d1f; font-weight:600}
.pzs-sel-news .pzs-news-flag{flex:none; font-size:8.5px; font-weight:700; letter-spacing:.04em; padding:2px 5px; border-radius:4px; background:#fff; color:#6e6e73; line-height:1.2}
.pzs-sel-news.pzs-news-up .pzs-news-flag{color:#d70015}
.pzs-sel-news.pzs-news-down .pzs-news-flag{color:#1e8e3e}
.pzs-sel-news.is-off{color:#86868b; background:#fafafb; border-left-color:#d2d2d7}

/* ---------- order book ---------- */
.pzs-obcard{padding:17px 18px 12px}
.pzs-obcard .pzs-card-head{margin-bottom:7px; align-items:center}
.pzs-card-head{display:flex; align-items:flex-start; justify-content:space-between; gap:10px; min-width:0}
.pzs-card-title{display:flex; align-items:center; gap:7px; flex-wrap:wrap; margin:0; font-size:15.5px; font-weight:600; line-height:1.4; letter-spacing:-.015em; color:#1d1d1f}
.pzs-card-title svg{width:16px; height:16px; flex:none; color:#0071e3}
.pzs-card-note{flex:none; padding-top:3px; font-size:10px; line-height:1.5; color:#86868b; white-space:nowrap}
.pzs-card-foot{margin-top:9px; font-size:9.5px; line-height:1.65; color:#86868b}
.pzs-ob-chip{flex:none; display:inline-flex; align-items:center; height:21px; padding:0 7px; border-radius:999px; font-size:9.5px; font-weight:700; line-height:1; letter-spacing:.02em; background:#f5f5f7; color:#6e6e73; white-space:nowrap}
.pzs-ob-chip.is-up{background:#fff0ef; color:#d70015}
.pzs-ob-chip.is-down{background:#edfaf1; color:#1e8e3e}
.pzs-ob-head,.pzs-ob-row{display:grid; grid-template-columns:42px minmax(0,1fr) minmax(0,1fr); align-items:center; column-gap:6px}
.pzs-ob-head{padding:2px 4px 5px; font-size:9px; font-weight:600; letter-spacing:.08em; color:#a1a1a6; line-height:1.4; text-transform:uppercase}
.pzs-ob-head span:nth-child(2),.pzs-ob-head span:nth-child(3){text-align:right}
.pzs-ob-row{position:relative; height:24px; padding:0 4px; border-radius:5px; overflow:hidden; font-size:11.5px; line-height:1; font-variant-numeric:tabular-nums}
.pzs-ob-row > span{position:relative; z-index:1}
.pzs-ob-lv{font-size:9.5px; color:#86868b; font-weight:500}
.pzs-ob-px{text-align:right; font-weight:600}
.pzs-ob-qty{text-align:right; color:#424245; font-weight:500}
.pzs-ob-bar{position:absolute; top:2px; bottom:2px; right:0; border-radius:4px; z-index:0; pointer-events:none}
.pzs-ob-row.is-ask .pzs-ob-bar{background:rgba(255,59,48,.075)}
.pzs-ob-row.is-bid .pzs-ob-bar{background:rgba(52,199,89,.1)}
.pzs-ob-mid{display:flex; align-items:center; gap:8px; padding:7px 4px; margin:3px 0; border-top:1px dashed rgba(0,0,0,.09); border-bottom:1px dashed rgba(0,0,0,.09)}
.pzs-ob-last{font-size:19px; font-weight:700; line-height:1.2; letter-spacing:-.025em; font-variant-numeric:tabular-nums; white-space:nowrap}
.pzs-ob-mid small{font-size:9px; color:#86868b; line-height:1.4}
.pzs-ob-mid .pzs-ob-midtag{margin-left:auto; font-size:9.5px; font-weight:600; color:#6e6e73; white-space:nowrap}
.pzs-ob-empty{display:flex; align-items:center; justify-content:center; height:24px; margin:1px 0; border-radius:5px; background:#fafafb; font-size:9.5px; color:#a1a1a6; line-height:1.2}
.pzs-ob-foot{display:flex; flex-wrap:wrap; justify-content:space-between; gap:2px 10px}

/* ---------- watchlist ---------- */
.pzs-watch{padding:16px 8px 7px; overflow:hidden}
.pzs-board .pzs-card-head{padding:0 14px; margin-bottom:5px}
.pzs-board .pzs-card-title{font-size:17px; font-weight:700; letter-spacing:-.02em}
.pzs-card-sub{margin-top:2px; font-size:10.5px; line-height:1.5; color:#86868b}
.pzs-cols{display:grid; grid-template-columns:minmax(0,1fr) 86px 80px 58px 58px 14px; column-gap:8px; align-items:center; padding:5px 22px 6px; font-size:8.5px; font-weight:700; letter-spacing:.07em; line-height:1.4; color:#a1a1a6; text-transform:uppercase}
.pzs-cols span:nth-child(2),.pzs-cols span:nth-child(3),.pzs-cols span:nth-child(4){text-align:right}
.pzs-cols span:nth-child(5){text-align:center}
.pzs-rows{margin:0; padding:0}
.pzs-rows li{padding:0 8px}
.pzs-rows li + li{border-top:1px solid rgba(0,0,0,.05)}
.pzs-wl{display:grid; grid-template-columns:minmax(0,1fr) 86px 80px 58px 58px 14px; column-gap:8px; align-items:center; width:100%; margin:0; padding:8px 14px; border-radius:12px; border:0; background:transparent; color:#1d1d1f; font:inherit; text-align:left; cursor:pointer; transition:background .16s ease; -webkit-tap-highlight-color:transparent}
.pzs-wl:hover{background:#f5f5f7}
.pzs-wl[aria-current="true"]{background:#f2f6ff; box-shadow:inset 0 0 0 1px rgba(0,113,227,.16)}
.pzs-wl:focus-visible{outline:2px solid #0071e3; outline-offset:-2px; border-radius:12px}
.pzs-wl-id{display:flex; align-items:center; gap:8px; min-width:0}
.pzs-wl-names{min-width:0; display:flex; flex-direction:column; gap:1px}
.pzs-wl-names b{display:flex; align-items:center; gap:5px; min-width:0; font-size:13px; font-weight:600; line-height:1.35; color:#1d1d1f; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.pzs-wl-code{flex:none; font-family:var(--pzs-mono); font-size:8.5px; font-weight:700; letter-spacing:.04em; line-height:1; color:#6e6e73; background:#f0f0f3; border-radius:4px; padding:2px 4px}
.pzs-wl[aria-current="true"] .pzs-wl-code{background:#e3edff; color:#0066cc}
.pzs-wl-names small{display:flex; align-items:center; gap:4px; min-width:0; font-size:8.5px; font-weight:600; line-height:1.45; letter-spacing:.035em; color:#86868b; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.pzs-wl-sub{overflow:hidden; text-overflow:ellipsis}
.pzs-wl-news{flex:none; display:inline-flex; align-items:center; height:15px; padding:0 4px; border-radius:4px; font-size:8px; font-weight:700; letter-spacing:.02em; line-height:1; white-space:nowrap}
.pzs-wl-news.is-up{background:#fff0ef; color:#d70015}
.pzs-wl-news.is-down{background:#edfaf1; color:#1e8e3e}
.pzs-wl-price{text-align:right; font-size:12.5px; font-weight:600; line-height:1.4; color:#1d1d1f; font-variant-numeric:tabular-nums; white-space:nowrap; padding:2px 4px; margin:-2px -4px; border-radius:6px}
.pzs-wl-chg{justify-self:end; display:inline-flex; align-items:center; justify-content:center; gap:2px; min-width:66px; padding:3px 6px; border-radius:7px; font-size:11px; font-weight:700; line-height:1.2; white-space:nowrap; font-variant-numeric:tabular-nums; background:rgba(255,59,48,.09); color:#d70015}
.pzs-wl-chg.pzs-up{background:rgba(255,59,48,.09); color:#d70015}
.pzs-wl-chg.pzs-down{background:rgba(52,199,89,.11); color:#1e8e3e}
.pzs-wl-chg.pzs-flat{background:#f5f5f7; color:#6e6e73}
.pzs-wl-vol{text-align:right; font-size:10px; line-height:1.4; color:#86868b; font-variant-numeric:tabular-nums; white-space:nowrap}
.pzs-wl-spark{display:flex; align-items:center; justify-content:center; min-width:0}
.pzs-wl-spark svg{width:56px; height:24px; max-width:100%; overflow:visible}
.pzs-wl-go{width:12px; height:12px; justify-self:end; color:#b4b4b9; transition:transform .18s ease, color .18s ease}
.pzs-wl:hover .pzs-wl-go{color:#1d1d1f; transform:translateX(2px)}
.pzs-board-foot{display:flex; flex-wrap:wrap; justify-content:space-between; gap:3px 14px; margin:2px 8px 0; padding:9px 14px 4px; border-top:1px solid rgba(0,0,0,.055); font-size:9.5px; line-height:1.5; color:#a1a1a6}

/* ---------- side cards ---------- */
.pzs-sidecard{padding:16px 19px 12px}
.pzs-sidecard .pzs-card-head{align-items:center; margin-bottom:8px}
.pzs-count{display:inline-flex; align-items:center; justify-content:center; min-width:19px; height:19px; padding:0 5px; border-radius:999px; background:#f0f0f3; color:#6e6e73; font-size:10px; font-weight:700; line-height:1; font-variant-numeric:tabular-nums}
.pzs-holdings{padding-bottom:13px}

/* holdings */
.pzs-empty{display:flex; flex-direction:column; align-items:center; text-align:center; padding:12px 8px 12px; gap:4px}
.pzs-empty-icon{display:grid; place-items:center; width:44px; height:44px; margin-bottom:5px; border-radius:14px; background:linear-gradient(140deg,#eef4ff,#f4eeff); color:#5e5ce6}
.pzs-empty-icon svg{width:23px; height:23px}
.pzs-empty b{font-size:13px; font-weight:600; color:#1d1d1f; line-height:1.5}
.pzs-empty p{max-width:250px; font-size:11px; line-height:1.65; color:#86868b}
.pzs-holds{display:flex; flex-direction:column}
.pzs-hold{padding:10px 0; min-width:0}
.pzs-hold:first-child{padding-top:1px}
.pzs-hold + .pzs-hold{border-top:1px solid rgba(0,0,0,.055)}
.pzs-hold-head{display:flex; align-items:center; gap:6px; min-width:0}
.pzs-hold-emoji{font-size:15px; line-height:1; flex:none; font-family:"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif}
.pzs-hold-name{min-width:0; font-size:12.5px; font-weight:600; line-height:1.4; color:#1d1d1f; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.pzs-hold-code{flex:none; font-family:var(--pzs-mono); font-size:8px; font-weight:700; letter-spacing:.04em; color:#86868b; line-height:1}
.pzs-hold-qty{margin-left:auto; flex:none; font-size:10.5px; font-weight:600; color:#6e6e73; line-height:1.4; white-space:nowrap; font-variant-numeric:tabular-nums}
.pzs-frozen-tag{flex:none; display:inline-flex; align-items:center; height:17px; padding:0 5px; border-radius:4px; background:#fff4e5; color:#b25000; font-size:8px; font-weight:700; line-height:1; white-space:nowrap}
.pzs-sell-mini{flex:none; display:inline-flex; align-items:center; justify-content:center; min-height:25px; padding:3px 9px; border-radius:999px; border:1px solid rgba(0,0,0,.06); background:#f5f5f7; color:#1d1d1f; font-size:10px; font-weight:600; line-height:1.2; cursor:pointer; transition:background .18s ease, border-color .18s ease, color .18s ease}
.pzs-sell-mini:hover{background:#fff; border-color:rgba(30,142,62,.4); color:#1e8e3e}
.pzs-hold-grid{display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:5px; margin-top:6px}
.pzs-hold-grid > div{min-width:0}
.pzs-hold-grid span{display:block; font-size:9px; line-height:1.4; letter-spacing:.02em; color:#86868b}
.pzs-hold-grid b{display:block; font-size:12px; font-weight:600; line-height:1.45; color:#1d1d1f; font-variant-numeric:tabular-nums; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.pzs-hold-grid i{display:block; font-style:normal; font-size:9.5px; font-weight:600; line-height:1.35; font-variant-numeric:tabular-nums}
.pzs-hold-grid b.pzs-up,.pzs-hold-grid i.pzs-up{color:#d70015}
.pzs-hold-grid b.pzs-down,.pzs-hold-grid i.pzs-down{color:#1e8e3e}
.pzs-hold-grid b.pzs-flat,.pzs-hold-grid i.pzs-flat{color:#6e6e73}

/* orders */
.pzs-orders{padding-bottom:11px}
.pzs-order{padding:9px 0; min-width:0}
.pzs-order:first-child{padding-top:1px}
.pzs-order + .pzs-order{border-top:1px solid rgba(0,0,0,.055)}
.pzs-order-head{display:flex; align-items:center; gap:6px; min-width:0}
.pzs-order-side{flex:none; display:inline-flex; align-items:center; height:19px; padding:0 6px; border-radius:5px; font-size:9px; font-weight:700; line-height:1; white-space:nowrap}
.pzs-order-side.is-buy{background:#fff0ef; color:#d70015}
.pzs-order-side.is-sell{background:#edfaf1; color:#1e8e3e}
.pzs-order-name{min-width:0; display:flex; align-items:center; gap:4px; font-size:11.5px; font-weight:600; color:#1d1d1f; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.pzs-order-name em{font-style:normal; font-family:var(--pzs-mono); font-size:8px; font-weight:700; color:#86868b; letter-spacing:.03em}
.pzs-order-qty{margin-left:auto; flex:none; font-size:10.5px; font-weight:600; color:#424245; font-variant-numeric:tabular-nums; white-space:nowrap}
.pzs-cancel{flex:none; display:inline-flex; align-items:center; justify-content:center; min-height:24px; padding:3px 9px; border-radius:999px; border:1px solid rgba(0,0,0,.08); background:#f5f5f7; color:#1d1d1f; font-size:9.5px; font-weight:600; line-height:1.2; cursor:pointer; transition:background .18s ease, border-color .18s ease, color .18s ease; white-space:nowrap}
.pzs-cancel:hover{background:#fff; border-color:rgba(0,113,227,.4); color:#0066cc}
.pzs-order-meta{display:flex; flex-wrap:wrap; gap:2px 10px; margin-top:4px; font-size:9.5px; line-height:1.55; color:#86868b; font-variant-numeric:tabular-nums}
.pzs-order-meta b{font-weight:600; color:#424245}

/* news */
.pzs-news-list{display:flex; flex-direction:column; min-width:0}
.pzs-news-item{padding:8px 0; min-width:0}
.pzs-news-item:first-child{padding-top:0}
.pzs-news-item + .pzs-news-item{border-top:1px solid rgba(0,0,0,.05)}
.pzs-news-top{display:flex; align-items:center; gap:5px; flex-wrap:wrap; margin-bottom:3px}
.pzs-news-tag{display:inline-flex; align-items:center; height:18px; padding:0 5px; border-radius:4px; font-size:8.5px; font-weight:700; letter-spacing:.02em; line-height:1; white-space:nowrap}
.pzs-news-tag--up{background:#fff0ef; color:#d70015}
.pzs-news-tag--down{background:#edfaf1; color:#1e8e3e}
.pzs-news-item-name{display:inline-flex; align-items:center; gap:3px; font-size:9.5px; font-weight:600; color:#424245; line-height:1.4; white-space:nowrap}
.pzs-news-item-name em{font-style:normal; font-family:var(--pzs-mono); font-size:8px; color:#86868b; font-weight:700; letter-spacing:.03em}
.pzs-news-state{margin-left:auto; flex:none; display:inline-flex; align-items:center; gap:3px; font-size:8px; font-weight:600; letter-spacing:.02em; white-space:nowrap; color:#a1a1a6}
.pzs-news-state::before{content:""; width:4px; height:4px; border-radius:50%; background:#d2d2d7}
.pzs-news-item.is-active .pzs-news-state{color:#0066cc}
.pzs-news-item.is-active .pzs-news-state::before{background:#0071e3}
.pzs-news-item.is-active.is-up .pzs-news-state{color:#d70015}
.pzs-news-item.is-active.is-up .pzs-news-state::before{background:#ff3b30}
.pzs-news-item.is-active.is-down .pzs-news-state{color:#1e8e3e}
.pzs-news-item.is-active.is-down .pzs-news-state::before{background:#34c759}
.pzs-news-text{font-size:11px; line-height:1.62; color:#1d1d1f; letter-spacing:.002em}
.pzs-news-item.is-done .pzs-news-text{color:#86868b}

/* rules */
.pzs-rulelist{display:flex; flex-direction:column; gap:5px}
.pzs-rulelist li{position:relative; padding-left:11px; font-size:10px; line-height:1.65; color:#6e6e73}
.pzs-rulelist li::before{content:""; position:absolute; left:1px; top:7px; width:4px; height:4px; border-radius:50%; background:#c7c7cc}
.pzs-rulelist b{font-weight:600; color:#424245}

/* ---------- misc ---------- */
.pzs-storage-warn{display:flex; align-items:flex-start; gap:8px; margin:0 0 14px; padding:10px 14px; border-radius:14px; background:#fff8e6; border:1px solid rgba(255,159,10,.28); color:#7a5200; font-size:11.5px; line-height:1.6}
.pzs-storage-warn svg{width:14px; height:14px; flex:none; margin-top:3px}
.pzs-foot{margin-top:22px; display:flex; flex-direction:column; align-items:center; gap:8px; text-align:center}
.pzs-disclaimer{display:flex; align-items:flex-start; justify-content:center; gap:7px; max-width:960px; font-size:11px; line-height:1.72; color:#86868b}
.pzs-disclaimer > svg{width:14px; height:14px; flex:none; margin-top:4px; color:#a1a1a6}
.pzs-disclaimer strong{color:#6e6e73; font-weight:600}
.pzs-meta{display:flex; flex-wrap:wrap; justify-content:center; gap:4px 14px; font-size:10px; line-height:1.5; color:#a1a1a6}

/* ---------- modal ---------- */
.pzs-modal{
  position:fixed; inset:0; z-index:2147483300; display:flex; align-items:center; justify-content:center; padding:24px; color:#1d1d1f;
  font-family:var(--font, -apple-system,BlinkMacSystemFont,"SF Pro Display","SF Pro Text","Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",sans-serif);
  font-size:16px; line-height:1.5; -webkit-font-smoothing:antialiased;
}
.pzs-modal[hidden]{display:none !important}
.pzs-modal-backdrop{position:absolute; inset:0; background:rgba(18,18,22,.42); -webkit-backdrop-filter:saturate(140%) blur(10px); backdrop-filter:saturate(140%) blur(10px); animation:pzsFade .22s ease both}
.pzs-sheet{position:relative; z-index:1; width:min(100%,470px); max-height:calc(100vh - 40px); max-height:calc(100dvh - 40px); overflow-y:auto; overscroll-behavior:contain; -webkit-overflow-scrolling:touch; background:#fff; border-radius:28px; padding:22px 22px 17px; outline:none; box-shadow:0 24px 80px rgba(0,0,0,.3), 0 2px 8px rgba(0,0,0,.12); animation:pzsPop .3s var(--pzs-ease) both}
.pzs-sheet:focus{outline:none}
.pzs-trade-head{display:flex; align-items:flex-start; justify-content:space-between; gap:12px; margin-bottom:11px}
.pzs-trade-id{display:flex; align-items:center; gap:10px; min-width:0}
.pzs-trade-id > div{min-width:0}
.pzs-trade-id h3{font-size:18.5px; font-weight:700; line-height:1.3; letter-spacing:-.02em; color:#1d1d1f; margin:0; display:flex; align-items:center; gap:6px; flex-wrap:wrap}
.pzs-trade-id h3 .pzs-code{min-width:42px; height:20px; font-size:9px; background:#f0f0f3; color:#424245}
.pzs-trade-id small{display:block; margin-top:2px; font-size:9px; font-weight:600; letter-spacing:.07em; text-transform:uppercase; color:#86868b; line-height:1.4}
.pzs-icon-btn{flex:none; display:grid; place-items:center; width:34px; height:34px; border-radius:50%; background:#f5f5f7; color:#424245; cursor:pointer; transition:background .18s ease, color .18s ease}
.pzs-icon-btn:hover{background:#e9e9ee; color:#1d1d1f}
.pzs-icon-btn svg{width:14px; height:14px}
.pzs-trade-quote{display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:11px; padding:9px 13px; border-radius:15px; background:#f7f7f9}
.pzs-trade-qlabel{display:block; margin-bottom:1px; font-size:9.5px; line-height:1.4; color:#86868b; letter-spacing:.04em}
.pzs-trade-price{display:block; font-size:22px; font-weight:700; line-height:1.2; letter-spacing:-.025em; color:#1d1d1f; font-variant-numeric:tabular-nums}
.pzs-trade-price.pzs-up{color:#d70015}
.pzs-trade-price.pzs-down{color:#1e8e3e}
.pzs-trade-sideq{display:flex; flex-direction:column; align-items:flex-end; gap:3px; min-width:0}
.pzs-trade-limits{font-size:9.5px; line-height:1.45; color:#86868b; white-space:nowrap; font-variant-numeric:tabular-nums}
.pzs-trade-chg{display:inline-flex; align-items:center; gap:3px; flex:none; padding:4px 8px; border-radius:8px; font-size:12px; font-weight:700; line-height:1.2; white-space:nowrap; font-variant-numeric:tabular-nums; background:rgba(255,59,48,.09); color:#d70015}
.pzs-trade-chg.pzs-up{background:rgba(255,59,48,.09); color:#d70015}
.pzs-trade-chg.pzs-down{background:rgba(52,199,89,.11); color:#1e8e3e}
.pzs-trade-chg.pzs-flat{background:#eeeef0; color:#6e6e73}
.pzs-seg{display:grid; grid-template-columns:1fr 1fr; gap:3px; padding:3px; margin-bottom:11px; border-radius:13px; background:#f0f0f3}
.pzs-seg-btn{display:flex; align-items:center; justify-content:center; height:35px; border-radius:10px; font-size:13px; font-weight:600; color:#6e6e73; cursor:pointer; transition:background .2s ease, color .2s ease, box-shadow .2s ease}
.pzs-seg-btn:hover{color:#1d1d1f}
.pzs-seg-btn[aria-pressed="true"]{background:#fff; color:#1d1d1f; box-shadow:0 1px 4px rgba(0,0,0,.12)}
.pzs-seg-btn[data-pzs-side="buy"][aria-pressed="true"]{color:#d70015}
.pzs-seg-btn[data-pzs-side="sell"][aria-pressed="true"]{color:#1e8e3e}
.pzs-seg--sm{display:inline-grid; width:154px; margin:0; padding:2px; border-radius:10px; flex:none}
.pzs-seg--sm .pzs-seg-btn{height:28px; border-radius:8px; font-size:11px}
.pzs-ordrow{display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:10px}
.pzs-ordrow-label{font-size:11.5px; font-weight:600; color:#1d1d1f; line-height:1.4; white-space:nowrap}
.pzs-ordrow-label small{font-size:8px; font-weight:700; letter-spacing:.08em; color:#a1a1a6; margin-left:3px}
.pzs-limit-row{display:flex; align-items:center; gap:8px; margin-bottom:9px; padding:8px 10px; border-radius:12px; background:#f7f7f9}
.pzs-limit-row label{flex:none; font-size:11px; font-weight:600; color:#424245; line-height:1.4}
.pzs-limit-input{flex:1; min-width:0; width:100%; height:34px; padding:0 9px; text-align:right; border:1px solid rgba(0,0,0,.09); border-radius:9px; background:#fff; color:#1d1d1f; font-family:inherit; font-size:15px; font-weight:700; line-height:1.2; font-variant-numeric:tabular-nums; outline:none; -moz-appearance:textfield}
.pzs-limit-input:focus{border-color:rgba(0,113,227,.6); box-shadow:0 0 0 3px rgba(0,113,227,.12)}
.pzs-limit-unit{flex:none; font-size:10px; color:#86868b; line-height:1.4}
.pzs-qty-row{display:flex; align-items:baseline; justify-content:space-between; gap:8px; margin-bottom:6px}
.pzs-qty-row label{font-size:11.5px; font-weight:600; color:#1d1d1f; line-height:1.4}
.pzs-qty-max{font-size:10px; color:#86868b; line-height:1.5; font-variant-numeric:tabular-nums; white-space:nowrap}
.pzs-qty-control{display:flex; align-items:center; gap:7px; margin-bottom:7px}
.pzs-step{flex:none; display:grid; place-items:center; width:42px; height:42px; border-radius:12px; background:#f5f5f7; color:#1d1d1f; font-size:18px; font-weight:500; line-height:1; cursor:pointer; transition:background .18s ease}
.pzs-step:hover{background:#e9e9ee}
.pzs-step:active{background:#dfdfe4}
.pzs-qty-input{flex:1; min-width:0; width:100%; height:42px; padding:0 10px; text-align:center; border:1px solid transparent; border-radius:12px; outline:none; background:#f5f5f7; color:#1d1d1f; font-family:inherit; font-size:19px; font-weight:700; line-height:1.2; font-variant-numeric:tabular-nums; letter-spacing:-.01em; transition:background .2s ease, border-color .2s ease, box-shadow .2s ease; -moz-appearance:textfield}
.pzs-qty-input:focus{background:#fff; border-color:rgba(0,113,227,.6); box-shadow:0 0 0 3px rgba(0,113,227,.12)}
.pzs-quick{display:flex; align-items:center; gap:5px; flex-wrap:wrap; margin-bottom:10px}
.pzs-quick-btn{display:inline-flex; align-items:center; justify-content:center; min-height:27px; padding:4px 10px; border-radius:999px; border:1px solid rgba(0,0,0,.055); background:#f5f5f7; color:#424245; font-size:11px; font-weight:600; line-height:1.2; cursor:pointer; transition:background .18s ease, border-color .18s ease}
.pzs-quick-btn:hover{background:#fff; border-color:rgba(0,0,0,.16)}
.pzs-qty-hint{margin-left:auto; font-size:10px; line-height:1.5; color:#86868b; font-variant-numeric:tabular-nums; white-space:nowrap}
.pzs-summary{border:1px solid rgba(0,0,0,.065); border-radius:15px; padding:9px 12px; margin-bottom:8px; background:#fff}
.pzs-sum-row{display:flex; align-items:baseline; justify-content:space-between; gap:12px; padding:2.5px 0; font-size:11.5px; line-height:1.55; color:#6e6e73}
.pzs-sum-row b{font-weight:600; color:#1d1d1f; font-variant-numeric:tabular-nums; white-space:nowrap}
.pzs-sum-row--pnl b.pzs-up{color:#d70015}
.pzs-sum-row--pnl b.pzs-down{color:#1e8e3e}
.pzs-sum-row--pnl b.pzs-flat{color:#6e6e73}
.pzs-sum-row--total{margin-top:5px; padding-top:8px; border-top:1px solid rgba(0,0,0,.065); font-size:12.5px; color:#1d1d1f; font-weight:600}
.pzs-sum-row--total b{font-size:13.5px; font-weight:700}
.pzs-order-note{margin:0 2px 6px; font-size:10px; line-height:1.55; color:#86868b}
.pzs-trade-msg{min-height:17px; margin:0 2px 5px; font-size:11px; font-weight:500; line-height:1.55; color:#d70015}
.pzs-submit{display:flex; align-items:center; justify-content:center; gap:6px; width:100%; min-height:46px; border-radius:13px; background:#0071e3; color:#fff; font-size:14px; font-weight:600; line-height:1.2; cursor:pointer; transition:background .2s ease, transform .15s ease, opacity .2s ease}
.pzs-submit[data-side="buy"]{background:#ff3b30}
.pzs-submit[data-side="buy"]:hover{background:#e5352b}
.pzs-submit[data-side="sell"]{background:#1e8e3e}
.pzs-submit[data-side="sell"]:hover{background:#17743a}
.pzs-submit:active{transform:scale(.99)}
.pzs-submit:disabled{background:#c7c7cc; color:#fff; cursor:not-allowed; transform:none}
.pzs-trade-note{margin-top:8px; text-align:center; font-size:9.5px; line-height:1.65; color:#86868b}
.pzs-reset-body{padding:4px 2px 0}
.pzs-reset-body p{font-size:12.5px; line-height:1.75; color:#424245; margin:0 0 7px}
.pzs-reset-body p b{color:#1d1d1f; font-weight:700; font-variant-numeric:tabular-nums}
.pzs-reset-body .pzs-reset-warn{font-size:11px; color:#86868b; line-height:1.65}
.pzs-reset-actions{display:flex; gap:8px; margin-top:14px}
.pzs-btn{flex:1; display:flex; align-items:center; justify-content:center; min-height:43px; border-radius:12px; font-size:13px; font-weight:600; line-height:1.2; cursor:pointer; transition:background .2s ease}
.pzs-btn--ghost{background:#f5f5f7; color:#1d1d1f}
.pzs-btn--ghost:hover{background:#e9e9ee}
.pzs-btn--danger{background:#ff3b30; color:#fff}
.pzs-btn--danger:hover{background:#e5352b}

/* ---------- toast ---------- */
.pzs-toast{
  position:fixed; left:50%; bottom:calc(26px + env(safe-area-inset-bottom,0px)); z-index:2147483400;
  max-width:calc(100vw - 32px); padding:11px 18px; border-radius:999px; background:rgba(29,29,31,.95); color:#fff;
  font-size:12.5px; font-weight:500; line-height:1.45; text-align:center; box-shadow:0 12px 34px rgba(0,0,0,.22);
  opacity:0; transform:translate(-50%,14px); pointer-events:none; transition:opacity .25s ease, transform .25s var(--pzs-ease);
  -webkit-backdrop-filter:blur(14px); backdrop-filter:blur(14px);
  font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
}
.pzs-toast.is-show{opacity:1; transform:translate(-50%,0)}

/* ---------- keyframes ---------- */
@keyframes pzsPulse{0%,100%{box-shadow:0 0 0 2px rgba(52,199,89,.18)} 50%{box-shadow:0 0 0 5px rgba(52,199,89,.03)}}
@keyframes pzsFade{from{opacity:0} to{opacity:1}}
@keyframes pzsPop{from{opacity:0; transform:translateY(14px) scale(.975)} to{opacity:1; transform:none}}
@keyframes pzsSheetUp{from{transform:translateY(100%)} to{transform:none}}

/* ---------- responsive ---------- */
@media (max-width:1020px){
  .pzs-main{grid-template-columns:minmax(0,1fr)}
}
@media (max-width:900px){
  .pzs-hero{grid-template-columns:minmax(0,1fr)}
  .pzs-acct-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
  .pzs-account-note{margin-top:12px}
  .pzs-cash{font-size:clamp(40px,5.4vw,50px)}
}
@media (max-width:640px){
  .pzs-wrap{padding:0 16px}
  .pzs-maint{padding:11px 12px; border-radius:16px; margin-bottom:11px; gap:6px 10px}
  .pzs-maint-main{font-size:13px}
  .pzs-maint-sub{font-size:9.5px}
  .pzs-maint-chip{height:22px; padding:0 8px; font-size:9px}
  .pzs-pda{padding:8px 10px; border-radius:14px; margin-bottom:11px; gap:6px 9px}
  .pzs-pda-ico{width:26px; height:26px; border-radius:9px; font-size:15px}
  .pzs-pda-txt{flex-basis:180px}
  .pzs-pda-title{font-size:10px}
  .pzs-pda-desc{font-size:9.5px; line-height:1.55}
  .pzs-pda-btn{height:26px; padding:0 9px; font-size:10px}
  .pzs-head{margin-bottom:24px}
  .pzs-eyebrow{font-size:10px; margin-bottom:13px}
  .pzs-lead{margin-top:13px; font-size:14px; line-height:1.65}
  .pzs-srvbar{gap:8px; margin-bottom:11px}
  .pzs-srv-tabs{width:100%; gap:4px; padding:4px; border-radius:16px}
  .pzs-srv-tab{flex:1; min-width:0; padding:8px 9px; gap:7px; border-radius:12px}
  .pzs-srv-copy b{font-size:12.5px}
  .pzs-srv-copy small{font-size:7.5px; letter-spacing:.05em}
  .pzs-srv-tag{display:none}
  .pzs-session{width:100%; justify-content:flex-start; font-size:10.5px}
  .pzs-session b{font-size:10.5px}
  .pzs-session small{font-size:9.5px}
  .pzs-hero{gap:12px; margin-bottom:12px}
  .pzs-main{gap:12px}
  .pzs-col{gap:12px}
  .pzs-index{padding:16px 16px 13px; border-radius:24px}
  .pzs-index-head{gap:8px}
  .pzs-index-name{font-size:14px; gap:6px}
  .pzs-index-body{grid-template-columns:minmax(0,1fr); gap:9px; margin-top:10px; align-items:stretch}
  .pzs-index-points{font-size:clamp(38px,11vw,48px)}
  .pzs-index-delta{margin-top:7px; font-size:13px}
  .pzs-index-delta small{font-size:11.5px}
  .pzs-quote-hl{gap:1px 16px; margin-top:8px}
  .pzs-index-chart{min-height:84px}
  .pzs-index-chart .pzs-spark{height:92px}
  .pzs-index-foot{margin-top:10px; padding-top:9px; font-size:10px}
  .pzs-account{padding:17px 16px 15px; border-radius:24px}
  .pzs-account h3{font-size:15.5px}
  .pzs-cash{font-size:clamp(36px,11.2vw,44px)}
  .pzs-cash-label{margin-top:12px}
  .pzs-acct-grid{grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px 12px; margin-top:10px; padding-top:9px}
  .pzs-acct-grid dd{font-size:13px}
  .pzs-account-note{padding-top:9px}
  .pzs-chartcard{padding:14px 13px 11px; border-radius:24px}
  .pzs-sel-head{gap:7px}
  .pzs-item-emoji--lg{width:38px; height:38px; font-size:22px; border-radius:12px}
  .pzs-sel-id h3{font-size:16.5px}
  .pzs-sel-price{font-size:25px}
  .pzs-sel-quote{gap:5px}
  .pzs-chart-toolbar{margin-top:9px}
  .pzs-chart-tabs{flex:none}
  .pzs-ctab{height:29px; padding:0 9px; font-size:11px; line-height:29px}
  .pzs-tradebtn{height:32px; min-width:70px; padding:0 11px; font-size:12px; line-height:32px}
  .pzs-chart-legend{margin-top:7px; gap:2px 10px; font-size:9px}
  .pzs-chart-stage{min-height:190px}
  .pzs-sel-stats{gap:2px 10px; font-size:9.5px}
  .pzs-watch{padding:13px 4px 5px; border-radius:24px}
  .pzs-board .pzs-card-head{padding:0 9px; margin-bottom:3px}
  .pzs-board .pzs-card-title{font-size:16px}
  .pzs-card-sub{font-size:10px}
  .pzs-cols{display:none}
  .pzs-rows li{padding:0 3px}
  .pzs-wl{grid-template-columns:minmax(0,1fr) auto; grid-template-areas:"id price" "id chg"; row-gap:2px; column-gap:8px; padding:8px 9px; border-radius:11px}
  .pzs-wl-id{grid-area:id; gap:7px}
  .pzs-wl-price{grid-area:price; align-self:end; justify-self:end; font-size:13px}
  .pzs-wl-chg{grid-area:chg; align-self:start; justify-self:end; min-width:0; padding:2px 6px; font-size:10.5px; border-radius:6px}
  .pzs-wl-vol,.pzs-wl-spark,.pzs-wl-go{display:none}
  .pzs-wl .pzs-item-emoji{width:29px; height:29px; font-size:17px; border-radius:9px}
  .pzs-wl-names b{font-size:12.5px}
  .pzs-board-foot{margin:1px 3px 0; padding:8px 9px 3px; font-size:9px}
  .pzs-sidecard{padding:14px 14px 11px; border-radius:24px}
  .pzs-obcard{padding:14px 13px 10px}
  .pzs-ob-row{height:25px; font-size:12px}
  .pzs-ob-last{font-size:18px}
  .pzs-news-text{font-size:11px}
  .pzs-foot{margin-top:17px}
  .pzs-disclaimer{justify-content:flex-start; text-align:left; font-size:10.5px; line-height:1.72}
  .pzs-meta{font-size:9.5px; gap:3px 10px}
  .pzs-modal{align-items:flex-end; padding:0}
  .pzs-sheet{width:100%; max-width:none; max-height:93vh; max-height:93dvh; border-radius:24px 24px 0 0; padding:18px 16px calc(14px + env(safe-area-inset-bottom,0px)); animation-name:pzsSheetUp; animation-duration:.32s}
  .pzs-trade-id h3{font-size:17.5px}
}
@media (max-width:380px){
  .pzs-wrap{padding:0 12px}
  .pzs-srv-copy small{display:none}
  .pzs-srv-tab{padding:8px 7px}
  .pzs-sel-id h3{font-size:15.5px}
  .pzs-sel-price{font-size:22px}
  .pzs-tradebtn{min-width:62px; padding:0 9px}
  .pzs-wl{padding:7px 8px}
  .pzs-index{padding:14px 13px 12px}
  .pzs-account{padding:15px 13px 13px}
  .pzs-sidecard{padding:13px 11px 10px}
  .pzs-obcard{padding:13px 11px 9px}
  .pzs-sheet{padding-left:13px; padding-right:13px}
  .pzs-ctab small,.pzs-tradebtn small{display:none}
  .pzs-cash{font-size:36px}
}
@media (prefers-reduced-motion:reduce){
  .pzs-section *,.pzs-modal *,.pzs-toast{animation:none !important; transition:none !important}
}
`;

  /* ======================================================================
   * 小工具 / 格式化
   * ==================================================================== */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toNum(v, fallback) { var n = typeof v === 'number' ? v : parseFloat(v); return isFinite(n) ? n : fallback; }
  function r2(n) { n = toNum(n, 0); return Math.round((n + (n >= 0 ? 1e-9 : -1e-9)) * 100) / 100; }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function rint(a, b) { return Math.floor(rnd(a, b + 1)); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function fmtNum(n, dp) {
    n = toNum(n, 0); dp = dp == null ? 2 : dp;
    var neg = n < 0; var s = Math.abs(n).toFixed(dp); var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + parts.join('.');
  }
  function fmtNum2(n) { return fmtNum(n, 2); }
  /* 货币单位：鼠币（Rat Coins）；全模块不再使用 ¥ / 元 */
  function fmtMoney(n) { return fmtNum(r2(n), 2) + (IS_EN ? ' Rat Coins' : ' 鼠币'); }
  function fmtSignedNum(n) { var v = r2(n); return (v > 0 ? '+' : v < 0 ? '-' : '') + fmtNum(Math.abs(v), 2); }
  function fmtSignedMoney(n) { var v = r2(n); return (v > 0 ? '+' : v < 0 ? '-' : '') + fmtNum(Math.abs(v), 2) + (IS_EN ? ' Rat Coins' : ' 鼠币'); }
  function fmtSignedPct(n) { var v = r2(n); return (v > 0 ? '+' : v < 0 ? '-' : '') + fmtNum(Math.abs(v), 2) + '%'; }
  /* 成交量（份）：>=1万 显示「x.xx万」；成交额：>=1亿「x.xx亿」、>=1万「x.xx万」 */
  function fmtVol(n) {
    n = toNum(n, 0);
    if (IS_EN) { if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B'; if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M'; if (n >= 1e3) return (n / 1e3).toFixed(2) + 'K'; return fmtNum(Math.round(n), 0); }
    if (n >= 100000000) return (n / 100000000).toFixed(2) + '亿'; if (n >= 10000) return (n / 10000).toFixed(2) + '万'; return fmtNum(Math.round(n), 0);
  }
  function fmtAmount(n) {
    n = toNum(n, 0);
    if (IS_EN) { var u = IS_EN ? ' Rat Coins' : ' 鼠币'; if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B' + u; if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M' + u; if (n >= 1e3) return (n / 1e3).toFixed(2) + 'K' + u; return fmtNum(r2(n), 2) + u; }
    if (n >= 100000000) return (n / 100000000).toFixed(2) + '亿 鼠币'; if (n >= 10000) return (n / 10000).toFixed(2) + '万 鼠币'; return fmtNum(r2(n), 2) + ' 鼠币';
  }
  function dirOf(n) { var v = r2(n); return v > 0 ? 1 : v < 0 ? -1 : 0; }
  function dirClass(d) { return d > 0 ? 'pzs-up' : d < 0 ? 'pzs-down' : 'pzs-flat'; }
  function toneClass(n) { return dirClass(dirOf(n)); }
  function tri(d) { return d > 0 ? '▲' : d < 0 ? '▼' : '–'; }
  function fmtTime(ts) { var d = new Date(ts || Date.now()); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()); }
  function fmtDate(d) { return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function closestEl(el, sel) { while (el && el.nodeType === 1) { if (el.matches ? el.matches(sel) : (el.msMatchesSelector && el.msMatchesSelector(sel))) return el; el = el.parentNode; } return null; }
  function parseQty(v) { var n = parseInt(String(v == null ? '' : v).replace(/[^\d]/g, ''), 10); if (!isFinite(n) || n < 0) n = 0; return Math.min(MAX_QTY, n); }
  function fmtSignedVol(n) { var v = r2(n); return (v > 0 ? '+' : v < 0 ? '-' : '') + fmtVol(Math.abs(v)); }

  var REDUCED = false;
  try { REDUCED = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { /* ignore */ }
  var raf = window.requestAnimationFrame ? function (cb) { return window.requestAnimationFrame(cb); } : function (cb) { return setTimeout(function () { cb(Date.now()); }, 16); };

  /* ======================================================================
   * 英文模式（site i18n 切换后 <html lang="en">）：本模块所有文案切换为英文。
   * 说明：模块仍带 data-i18n-skip，避免站点的中文→英文逐词翻译器破坏动态内容；
   *       模块自己在渲染后做整树本地化（静态词典 + 动态句式规则 + 名称替换）。
   * ==================================================================== */
  var IS_EN = false;
  function isEnglishDoc() {
    try {
      if (document.documentElement && (document.documentElement.lang || '').toLowerCase().indexOf('en') === 0) return true;
      if (document.documentElement && document.documentElement.classList && document.documentElement.classList.contains('lang-en')) return true;
      if (window.localStorage && window.localStorage.getItem('pz_lang') === 'en') return true;
    } catch (e) { /* ignore */ }
    return false;
  }
  var EN_NAME = {
    '罐头': 'Canned Food', '瓶装水': 'Bottled Water', '绷带': 'Bandage', '止痛药': 'Painkillers', '子弹': 'Ammo', '霰弹枪': 'Shotgun',
    '汽油': 'Gasoline', '发电机': 'Generator', '木板': 'Planks', '种子': 'Seeds', '电池': 'Battery', '抗生素': 'Antibiotics',
    '幸存者网络': 'Survivor Network',
    '宝贝一服': 'Baobei Server 1', '血十字二服': 'Blood Cross Server 2',
    '食品': 'Food', '医疗': 'Medical', '军火': 'Arms', '能源': 'Energy', '建材': 'Building', '农业': 'Agriculture', '工具': 'Tools', '金融/科技': 'Fintech',
    '鼠币': 'Rat Coins'
  };
  var EN_TEXT = {
    '诺克斯': 'Knox ', '股市。': 'Exchange.',
    'KNOX STOCK EXCHANGE · 双服联市': 'KNOX STOCK EXCHANGE · DUAL-SERVER MARKET',
    '两座服务器，两场独立行情。把罐头、绷带和子弹当成股票，体验一场真正的末日 K 线。': 'Two servers, two independent markets. Trade canned food, bandages and ammo like stocks — play a real doomsday K-line.',
    '诺克斯综合指数': 'Knox Composite Index', 'KNOX COMPOSITE': 'KNOX COMPOSITE',
    '· 实时模拟': '· LIVE SIM', '2–4 秒行情': '2–4s ticks',
    '宝贝一服': 'Baobei Server 1', '血十字二服': 'Blood Cross Server 2',
    'BAOBEI 1 · 经典时段': 'BAOBEI 1 · Classic hours', 'ACE 2 · 全天 24 小时': 'ACE 2 · 24H',
    '经典时段': 'Classic', '全天 24 小时': '24H', 'A 股时段': 'A-share hours',
    '交易中 · 全天 24 小时': 'Open · 24H', '交易中 · 09:30–11:30': 'Open · 09:30–11:30', '交易中 · 13:00–15:00': 'Open · 13:00–15:00',
    '休市 · 周末休市': 'Closed · Weekend', '休市 · 09:30 开市': 'Closed · Opens 09:30', '已收盘 · 明日 09:30 开市': 'Closed · Opens 09:30 tomorrow',
    '午间休市 · 13:00 开市': 'Midday break · Opens 13:00', '休市': 'Closed', '交易中': 'Open',
    '血十字二服 · 7×24 全天可交易': 'Blood Cross Server 2 · 24/7 trading', '宝贝一服 · 09:30–11:30 / 13:00–15:00（工作日）': 'Baobei Server 1 · 09:30–11:30 / 13:00–15:00 (weekdays)',
    '宝贝一服 · 上午盘 · 13:00–15:00 继续': 'Baobei Server 1 · Morning session · resumes 13:00', '宝贝一服 · 下午盘 · 15:00 收盘': 'Baobei Server 1 · Afternoon session · closes 15:00',
    '7×24 全天交易': '24/7 trading', '周末休市，周一 09:30 开市': 'Weekend — opens Monday 09:30', '上午盘 09:30–11:30': 'Morning session 09:30–11:30',
    '下午盘 13:00–15:00': 'Afternoon session 13:00–15:00', '午间休市，13:00 开市': 'Midday break — opens 13:00', '09:30 开市': 'Opens 09:30',
    '已收盘，明日 09:30 开市': 'Closed — opens tomorrow 09:30',
    '我的资金': 'My Funds', '匿名玩家（登录后按邮箱分账）': 'Guest player (sign in to split funds by email)', '玩家：': 'Player: ',
    '重置': 'Reset', '重置账户': 'Reset', '可用资金': 'Available funds', '总资产': 'Total assets', '累计': 'Total return',
    '持仓市值': 'Holdings value', '持仓盈亏': 'Unrealized P&L', '已实现盈亏': 'Realized P&L', '冻结资金': 'Frozen funds', '累计手续费': 'Fees paid', '成交笔数': 'Fills',
    '初始资金 3,000.00 鼠币 · 手续费 0.1%（最低 0.01 鼠币）· 限价单可撤单 · 登录后按邮箱分账': 'Starting funds 3,000.00 Rat Coins · Fee 0.1% (min 0.01) · limit orders cancellable · per-email funds when signed in',
    '较昨收 ·': 'vs prev close ·',
    '今开': 'Open', '最高': 'High', '最低': 'Low', '昨收': 'Prev close', '涨停': 'Limit up', '跌停': 'Limit down', '振幅': 'Range', '成交量': 'Volume', '成交额': 'Turnover',
    '份': 'units', '五档盘口': '5-level book', '涨停封板': 'Limit up locked', '跌停封板': 'Limit down locked', '最新价': 'Last',
    '休市 · 最新价': 'Closed · Last', '档位': 'Level', '价格(鼠币)': 'Price (Rat Coins)', '数量(份)': 'Qty (units)',
    '档位价差': 'Tick size', '· 模拟盘口': '· Simulated book', '涨停价': 'Limit up', '· 跌停价': '· Limit down',
    '涨停封板 · 卖盘为空': 'Limit up locked · No asks', '跌停封板 · 买盘为空': 'Limit down locked · No bids',
    '物品': 'Item', '现价(鼠币)': 'Price (Rat Coins)', '涨跌幅': 'Chg', '走势': 'Trend',
    '点击物品看 K 线；选中后用上方「买入 / 卖出」交易 · 每 2–4 秒刷新': 'Click an item for its chart; select it, then use BUY / SELL above · ticks every 2–4s',
    '红涨绿跌 · 涨跌停 ±10%': 'Red = up, green = down · ±10% daily limit', '行情为本地随机模拟 · 非真实市场数据': 'Locally simulated market · Not real market data',
    '红涨绿跌': 'Red up · green down',
    '利好': 'Bullish', '利空': 'Bearish', '影响中': 'Active', '已消化': 'Digested', '快讯：': 'News: ',
    '利好 · 影响中': 'Bullish · Active', '利空 · 影响中': 'Bearish · Active',
    '财经快讯': 'Market News', '快讯为本地随机虚构，会加权影响关联物品的下一口报价，不构成投资建议。': 'News is locally simulated fiction. It biases the next tick of the related item and is not investment advice.',
    '我的持仓': 'My Holdings', '还没有持仓': 'No holdings yet',
    '初始 3,000 鼠币已到账：点击物品看 K 线，用上方「买入」开启第一笔交易。先来一点罐头，或者囤点抗生素？': 'Your starting 3,000 Rat Coins are ready: click an item for its chart, then use BUY above to make your first trade. Start with some canned food — or antibiotics?',
    '新账户初始资金 3,000.00 鼠币；重置仅清空当前服，资金回到 3,000.00 鼠币。': 'New accounts start with 3,000.00 Rat Coins; Reset only clears the current server and returns funds to 3,000.00 Rat Coins.',
    '旧账户已按新经济规则统一重置为 3,000 鼠币：持仓与委托已清空，K 线行情保留。': 'Legacy accounts were reset to 3,000 Rat Coins under the new economy: holdings and orders were cleared; K-line market data was kept.',
    '成本': 'Avg cost', '现价': 'Last', '盈亏': 'P&L', '卖出': 'Sell', '买入': 'Buy',
    '成本价含买入手续费；盈亏按最新价估算，未扣卖出费用。冻结中的持仓仍计入市值与盈亏。': 'Avg cost includes buy fees; P&L is marked to the last price before sell fees. Frozen units still count in value and P&L.',
    '我的委托': 'My Orders', '限价单 · 可撤单': 'Limit orders · cancellable', '撤单': 'Cancel',
    '限价': 'Limit', '冻结持仓': 'Frozen units', '现价触及限价即成交': 'Fills when last price reaches limit',
    '交易须知': 'Trading Rules',
    '红涨绿跌，涨跌停 ±10%（相对昨收）；封板方向无法成交并提示。': 'Red = up, green = down; ±10% daily limit vs prev close. Locked-side orders are blocked with a notice.',
    '，涨跌停 ±10%（相对昨收）；封板方向无法成交并提示。': ', ±10% daily limit vs prev close. Locked-side orders are blocked with a notice.',
    '市价单按最新价成交；': 'Market orders fill at the last price; ', '限价单': 'limit orders', '挂单等待触价，可在「我的委托」撤单，挂单期间冻结资金/持仓。': ' rest until the limit is touched and can be cancelled in My Orders; funds/units stay frozen while resting.',
    '手续费 0.1%（最低 0.01 鼠币）；T+0，买入后即可卖出。': 'Fee 0.1% (min 0.01 Rat Coins); T+0 — sell any time after buying.',
    '每服 13 只物品股（含 PDA 银行股 SURV），': '13 item stocks per server (including the PDA bank stock SURV). ', '两服行情、资金、持仓、委托、快讯完全独立': 'Prices, funds, holdings, orders and news are fully independent per server', '；日 K 为 45 日模拟数据（含今日实时）。': '; daily K covers 45 simulated days including today.',
    '血十字二服 7×24 全天交易；宝贝一服按本地时间 09:30–11:30 / 13:00–15:00（工作日），其余时间休市。': 'Blood Cross Server 2 trades 24/7. Baobei Server 1 trades 09:30–11:30 and 13:00–15:00 local time on weekdays; otherwise closed.',
    '纯属娱乐，虚拟货币，不涉及真实交易；行情与快讯均为本地随机生成的虚构内容。': 'Just for fun. Virtual currency, no real trading. Prices and news are locally generated fiction.',
    '纯属娱乐，虚拟货币，不涉及真实交易。': 'Just for fun. Virtual currency. No real trading.',
    '本模块为双服务器模拟交易所：行情由随机游走、模拟盘口与虚构快讯生成，所有物品股价、指数与快讯均不构成任何投资建议；鼠币为虚拟货币。数据仅保存在本机浏览器（localStorage：pz_stock_<服务器>_<账号>，未登录为 guest，登录后按邮箱分账），切换服务器互不影响；点击「重置」仅清空当前服的持仓、委托与行情。': 'A dual-server simulated exchange: prices come from random walks, a simulated order book and fictional news. All prices, the index and news are not investment advice; Rat Coins are virtual. Data stays in this browser (localStorage: pz_stock_<server>_<account>; guest when signed out, split by email when signed in). Servers are independent; Reset only clears the current server’s holdings, orders and market.',
    '诺克斯证券交易所 · 双服联市': 'KNOX STOCK EXCHANGE', '红涨绿跌 · 涨跌停 ±10%': 'Red up / green down · ±10% limit', '每 2–4 秒随机报价': 'Random ticks every 2–4s', '双服独立 · 纯前端模拟': 'Dual-server · front-end only',
    '当前浏览器禁用了本地存储（localStorage），本页行情与交易只保留在内存中，刷新后会丢失。': 'This browser has disabled localStorage. Market and trades only live in memory and will be lost on refresh.',
    '取消': 'Cancel', '确认重置': 'Confirm reset', '关闭交易弹层': 'Close trade dialog', '关闭重置确认': 'Close reset dialog',
    '重置当前服务器的资金与行情': 'Reset funds and market for this server', '选择服务器市场': 'Choose server market',
    '图表类型': 'Chart type', '交易方向': 'Trade side', '委托方式': 'Order type', '金额预览': 'Amount preview',
    '减少 1 份': 'Decrease by 1 unit', '增加 1 份': 'Increase by 1 unit',
    '全仓': 'Max', '全部': 'All', '半仓': 'Half', '市价': 'Market', '成交金额': 'Amount', '挂单金额（按限价）': 'Order amount (at limit)',
    '手续费（0.1%，最低 0.01 鼠币）': 'Fee (0.1%, min 0.01 Rat Coins)', '预计盈亏': 'Est. P&L', '合计扣款': 'Total debit', '预计到账': 'Est. proceeds',
    '预计冻结': 'Est. frozen', '预计到账（按限价）': 'Est. proceeds (at limit)', '确认买入': 'Confirm buy', '确认卖出': 'Confirm sell', '挂单买入': 'Place buy', '挂单卖出': 'Place sell',
    '数量（份）': 'Qty (units)', '鼠币 / 份': 'Rat Coins / unit', '限价': 'Limit price',
    '最新价': 'Last', '市价单以最新价成交 · 手续费 0.1%（最低 0.01 鼠币）· 虚拟鼠币，不涉及真实交易 · 娱乐用途': 'Market orders fill at the last price · Fee 0.1% (min 0.01 Rat Coins) · Virtual Rat Coins, no real trading · For fun',
    '将清空该服的持仓、未成交委托与交易记录，可用资金恢复为': 'Clears this server’s holdings, open orders and trade history; available funds return to', '，股价与 K 线回到初始模拟行情。': ', and prices / K-lines reset to the initial simulated market.',
    '另一个服务器的行情、持仓与资金不受影响。此操作不可撤销。': 'The other server’s market, holdings and funds are unaffected. This cannot be undone.',
    'RESET MARKET & FUNDS · 仅影响当前服务器': 'RESET MARKET & FUNDS · THIS SERVER ONLY',
    '请稍候': 'Please wait',
    '红涨绿跌 · 涨跌停 ±10%': 'Red up / green down · ±10% limit',
    '更新于': 'Updated',
    '较昨收 · ': 'vs prev close · ',
    '上涨': 'Advancers', '· 平盘': '· Flat', '· 下跌': '· Decliners',
    '日 K': 'Daily K', '分时': 'Intraday', '物品行情': 'Item Quotes', '盘口': 'Order Book',
    '最新价 ·': 'Last ·', '休市 · 最新价 ·': 'Closed · Last ·', '涨停封板 ·': 'Limit up locked ·', '跌停封板 ·': 'Limit down locked ·',
    '河畔镇超市货架被搬空，罐头遭整箱抢购，补货速度赶不上扫货速度。': 'Riverside supermarket shelves cleaned out: canned food bought by the case and restocking cannot keep up.',
    '一批罐头被曝保质期存疑，幸存者集体退货，收购商暂停收货。': 'A batch of canned food is suspected expired; survivors return it and buyers pause purchases.',
    '自来水厂停摆，瓶装水成硬通货，有人拿两瓶水换了一盒子弹。': 'Water plant offline: bottled water becomes hard currency — two bottles traded for a box of ammo.',
    '上游水源检测达标，瓶装水抢购潮降温，价格回落。': 'Upstream water tests pass; the bottled-water rush cools and prices ease.',
    '西点诊所绷带告急，轻伤都不舍得换药，绷带需求激增。': 'West Point clinic runs low on bandages; even minor wounds go undressed, so demand surges.',
    '一批医用绷带到货，诊所门口排起长队，黑市报价松动。': 'A medical bandage shipment arrives; queues form at the clinic and black-market quotes soften.',
    '夜间搜刮扭伤频发，止痛药销量走高，药房货架见底。': 'Night scavenging sprains pile up; painkiller sales climb and pharmacy shelves empty.',
    '阿司匹林库存被曝充足，止痛药炒作降温，价格回落。': 'Aspirin stockpiles turn out ample; painkiller speculation cools and prices ease.',
    '军方征用弹药，子弹按发计价，枪店门口排起长队。': 'Military requisitions ammo; bullets priced per round and queues form at the gun shop.',
    '靶场关闭、弹药入库，子弹成交骤降，黄牛降价出货。': 'Ranges close and ammo goes into storage; bullet trades slump and scalpers cut prices.',
    '西点枪店挂出「每人限购两支」，霰弹枪遭恐慌性抢购。': 'West Point gun shop limits sales to two per person; shotguns see panic buying.',
    '治安巡逻加强，枪械需求回落，二手霰弹枪价格走低。': 'Patrols tighten; firearm demand eases and used shotgun prices drift lower.',
    '加油站见底，汽油改按「瓶」卖，发电机与汽车抢油。': 'Gas stations run dry; gasoline sold by the bottle as generators and cars fight for fuel.',
    '一辆油罐车安全抵达，汽油供应恢复，排队车辆散去。': 'A tanker arrives safely; gasoline supply recovers and the queue disperses.',
    '昨夜大范围停电，发电机一夜之间被租空，订金翻倍。': 'A wide blackout last night emptied generator rentals overnight; deposits double.',
    '电网抢修进度超预期，发电机租赁价格回落。': 'Grid repairs run ahead of schedule; generator rental prices fall.',
    '避难所疯狂加固门窗，木板需求暴涨，建材店被搬空。': 'Shelters rush to board up doors and windows; plank demand spikes and the hardware store empties.',
    '林场恢复伐木，木板供应增加，封窗队开始压价。': 'Sawmills resume; plank supply rises and boarding crews bargain down prices.',
    '春耕临近，种子遭哄抢，农资店老板连夜改手写价目表。': 'Spring planting nears and seeds are snapped up; the farm-supply owner rewrites prices by hand overnight.',
    '种子仓库开仓放粮，供应宽松，囤种户开始出货。': 'Seed warehouses release stock; supply loosens and hoarders start selling.',
    '手电和收音机电池双双断货，电池按节卖，比硬币还抢手。': 'Flashlight and radio batteries both sell out; cells go for more than spare change.',
    '一批电池到货，便利店补货，电池价格回落。': 'A battery shipment lands; convenience stores restock and prices ease.',
    '抗生素被传可防感染，路易斯维尔黑市一颗难求，价格飙涨。': 'Antibiotics rumored to prevent infection; scarce on the Louisville black market as prices soar.',
    '一批抗生素顺利入库，紧缺局面缓解，囤货客开始抛售。': 'Antibiotic stock arrives safely; the shortage eases and hoarders begin dumping.',
    /* PDA / SURVIVOR.NET Bank（第 13 只） */
    'Survivor PDA 模组的 SURVIVOR.NET 银行股，PDA 里也能炒股': 'SURVIVOR.NET bank stock from the Survivor PDA mod — you can trade it inside the PDA too.',
    'Survivor PDA 模组的 SURVIVOR.NET 银行股，PDA 里也能炒股。交易商、季度分红与任务行情都会影响它。': 'SURVIVOR.NET, the bank stock of the Survivor PDA mod — trade it right inside the PDA. Traders, quarterly dividends and mission flow all move this stock.',
    'PDA BANK · 新挂牌 SURV': 'PDA BANK · NEW LISTING SURV',
    '查看 SURV →': 'View SURV →',
    'PDA 联动': 'PDA link',
    '：SURV 是 Survivor PDA 模组 SURVIVOR.NET 银行股（金融/科技）；交易商、季度分红与任务行情都会影响它。': ': SURV is the SURVIVOR.NET bank stock from the Survivor PDA mod (Fintech); traders, quarterly dividends and missions all move it.',
    'SURVIVOR.NET 交易商季度分红到账，PDA 里排队加仓银行股，SURV 成交放量。': 'SURVIVOR.NET trader quarterly dividends land; PDA users queue to add the bank stock and SURV volume swells.',
    'Survivor PDA 任务系统爆单，交易商佣金创新高，SURVIVOR.NET 银行股受追捧。': 'Survivor PDA missions surge, trader commissions hit records, and the SURVIVOR.NET bank stock is in demand.',
    'PDA 移动端开户数激增：玩家用鼠币开通 SURVIVOR.NET 账户，顺手买了两手 SURV。': 'PDA mobile sign-ups surge: players open SURVIVOR.NET accounts with Rat Coins and pick up a couple of SURV lots.',
    'PDA 银行系统例行维护，部分交易商暂停结算，SURVIVOR.NET 股价承压。': 'Routine PDA bank maintenance halts settlement at some traders; SURVIVOR.NET comes under pressure.',
    'SURVIVOR.NET 坏账传闻发酵，交易商下调分红预期，银行股遭抛售。': 'Bad-loan rumors spread at SURVIVOR.NET; traders cut dividend forecasts and the bank stock is sold off.',
    '新技能树带火交易商商店，PDA 用户集中提现鼠币，SURV 短线走低。': 'A new skill tree heats up trader shops; PDA users withdraw Rat Coins and SURV slips.',
    '价格': 'Price', '均价': 'Avg', '成交量（份）': 'Volume (units)', '今日': 'Today',
    '分时 · 每口 2–4 秒 · 鼠币': 'Intraday · tick 2–4s · Rat Coins', '日 K · 45 日 · 鼠币': 'Daily K · 45D · Rat Coins',
    '日 K · 30 日 · 鼠币': 'Daily K · 30D · Rat Coins',
    '请检查输入': 'Check input'
  };
  var EN_RULES = [
    [/^已买入 (\d[\d,]*) 份 (.+?) · 扣款 (.+?)（手续费 (.+?)）$/, 'Bought $1 units of $2 · Total $3 (fee $4)'],
    [/^已卖出 (\d[\d,]*) 份 (.+?) · 到账 (.+?)（手续费 (.+?)）$/, 'Sold $1 units of $2 · Proceeds $3 (fee $4)'],
    [/^已挂单：买入 (\d[\d,]*) 份 (.+?) @ (.+?) · 冻结 (.+?)（可撤单）$/, 'Limit order placed: Buy $1 units of $2 @ $3 · Frozen $4 (cancellable)'],
    [/^已挂单：卖出 (\d[\d,]*) 份 (.+?) @ (.+?) · 冻结 (\d[\d,]*) 份（可撤单）$/, 'Limit order placed: Sell $1 units of $2 @ $3 · Frozen $4 units (cancellable)'],
    [/^已撤单：买入 (\d[\d,]*) 份 (.+?) @ (.+)$/, 'Order cancelled: Buy $1 units of $2 @ $3'],
    [/^已撤单：卖出 (\d[\d,]*) 份 (.+?) @ (.+)$/, 'Order cancelled: Sell $1 units of $2 @ $3'],
    [/^委托成交：买入 (\d[\d,]*) 份 (.+?) @ (.+)$/, 'Limit order filled: Buy $1 units of $2 @ $3'],
    [/^委托成交：卖出 (\d[\d,]*) 份 (.+?) @ (.+)$/, 'Limit order filled: Sell $1 units of $2 @ $3'],
    [/^等 (\d+) 笔$/, '+$1 more fills'],
    [/^「(.+?)」已重置：可用资金恢复 (.+?)，行情回到初始模拟。$/, '$1 reset: available funds restored to $2; market back to its initial simulation.'],
    [/^(.+?) 当前休市（(.+?)），暂不能交易。$/, '$1 is closed ($2). Trading is paused.'],
    [/^当前休市（(.+?)），暂不能交易。$/, 'Market closed ($1). Trading is paused.'],
    [/^(.+?) 的本机存档损坏或版本不兼容，已恢复初始状态。$/, 'The local save for $1 was corrupted or incompatible; restored to its initial state.'],
    [/^当前休市（(.+?)），行情与交易暂停；可在「我的委托」撤单。$/, 'Market closed ($1). Prices and trading are paused; you can still cancel orders in My Orders.'],
    [/^最多可买 (\d[\d,]*) 份，可用资金不足。$/, 'You can buy at most $1 units — insufficient available funds.'],
    [/^最多可卖 (\d[\d,]*) 份（另有 (\d[\d,]*) 份冻结）。$/, 'You can sell at most $1 units ($2 more frozen in sell orders).'],
    [/^最多可卖 (\d[\d,]*) 份。$/, 'You can sell at most $1 units.'],
    [/^你还没有持有 (.+?)，暂时无法卖出。$/, 'You don’t hold $1 yet — nothing to sell.'],
    [/^可用资金不足，还差 (.+?)。$/, 'Insufficient available funds — short by $1.'],
    [/^限价需在跌停价 (.+?) 与涨停价 (.+?) 之间。$/, 'Limit must be between limit-down $1 and limit-up $2.'],
    [/^现价 (.+?) 尚未触及限价，提交后挂单等待成交；可随时在「我的委托」撤单。$/, 'Last price $1 has not reached the limit. The order will rest until touched; cancel it any time in My Orders.'],
    [/^限价可立即成交，将按现价 (.+?) 成交。$/, 'This limit is immediately marketable and will fill at the last price $1.'],
    [/^重置「(.+?)」资金与行情？$/, 'Reset “$1” funds & market?'],
    [/^最多可买 (\d[\d,]*) 份$/, 'Max buy $1 units'],
    [/^最多可卖 (\d[\d,]*) 份$/, 'Max sell $1 units'],
    [/^可卖 (\d[\d,]*) 份（冻结 (\d[\d,]*)）$/, 'Can sell $1 units (frozen $2)'],
    [/^可卖 (\d[\d,]*) 份$/, 'Can sell $1 units'],
    [/^可用 (.+)$/, 'Available $1'],
    [/^冻结 (\d[\d,]*)$/, 'Frozen $1'],
    [/^卖([1-5])$/, 'Ask $1'], [/^买([1-5])$/, 'Bid $1'],
    [/^(\d+) 只$/, '$1 items'],
    [/^(\d+) 条 · (\d+) 条影响中$/, '$1 items · $2 active'],
    [/^更新于 (.+)$/, 'Updated $1'],
    [/^昨收 ([\d.,]+)$/, 'Prev close $1'],
    [/^日 K · (\d+) 日 · 鼠币$/, 'Daily K · $1D · Rat Coins'], [/^日 K · (\d+) 日 · Rat Coins$/, 'Daily K · $1D · Rat Coins'],
    [/^(\d+) 份$/, '$1 units'],
    [/^撤单：买入 (\d[\d,]*) 份 (.+)$/, 'Cancel: Buy $1 units of $2'], [/^撤单：卖出 (\d[\d,]*) 份 (.+)$/, 'Cancel: Sell $1 units of $2'],
    [/^冻结 (\d+) 份（另有 (\d+) 份冻结）$/, '$1 units frozen in sell orders'],
    [/^确认买入 · (.+)$/, 'Confirm buy · $1'], [/^确认卖出 · 到账 (.+)$/, 'Confirm sell · Receive $1'],
    [/^挂单买入 · 冻结 (.+)$/, 'Place buy · Freeze $1'], [/^挂单卖出 · 冻结 (\d[\d,]*) 份$/, 'Place sell · Freeze $1 units'],
    [/^当前休市（(.+?)），暂不能交易。$/, 'Market closed ($1). Trading is paused.'],
    [/^(.+?) · 日 K（(\d+) 日）$/, '$1 · Daily K ($2D)'], [/^(.+?) · 日 K 线，(\d+) 日$/, '$1 daily K-line, $2 days'],
    [/^(.+?) 日 K 线，(\d+) 日$/, '$1 daily K-line, $2 days'], [/^(.+?) 日 K 线$/, '$1 daily K-line'],
    [/^KNOX COMPOSITE · (.+?) · 实时模拟$/, 'KNOX COMPOSITE · $1 · LIVE SIM'],
    [/^档位价差 (.+?) · 模拟盘口$/, 'Tick size $1 · Simulated book'],
    [/^昨收 (.+?) · 涨停 (.+?) \/ 跌停 (.+)$/, 'Prev close $1 · Limit up $2 / Limit down $3'],
    [/^(.+?) · 分时走势（价格 \/ 均价 \/ 昨收 \/ 成交量）$/, '$1 · Intraday (price / avg / prev close / volume)'], [/^(.+?) 分时走势$/, '$1 intraday chart'],
    [/^(.+?) 日 K 线$/, '$1 daily K-line']
  ];
  function displaySrvTag(t){ return IS_EN ? t : String(t == null ? '' : t).replace(/全天\s*24H/g, '全天 24 小时').replace(/^ACE 2$/, '血十字二服').replace(/^BAOBEI 1$/, '宝贝一服'); }
  function tr(raw) {
    if (!IS_EN || raw == null) return raw;
    var s = String(raw);
    if (!/[\u4e00-\u9fff]/.test(s)) return s;
    var m = s.match(/^(\s*)([\s\S]*?)(\s*)$/); var lead = m[1] || '', core = m[2], trail = m[3] || '';
    var out = Object.prototype.hasOwnProperty.call(EN_TEXT, core) ? EN_TEXT[core] : null;
    if (out == null) {
      var t = core;
      for (var k in EN_NAME) { if (Object.prototype.hasOwnProperty.call(EN_NAME, k) && t.indexOf(k) >= 0) t = t.split(k).join(EN_NAME[k]); }
      out = Object.prototype.hasOwnProperty.call(EN_TEXT, t) ? EN_TEXT[t] : null;
      if (out == null) {
        out = t;
        for (var i = 0; i < EN_RULES.length; i++) {
          if (EN_RULES[i][0].test(out)) { out = out.replace(EN_RULES[i][0], EN_RULES[i][1]); break; }
        }
      }
    }
    out = out.replace(/鼠币/g, 'Rat Coins').replace(/份/g, 'units').replace(/只/g, 'items').replace(/条/g, 'items').replace(/笔/g, 'fills');
    return lead + out + trail;
  }
  function localize(root) {
    if (!IS_EN || !root) return;
    if (root.nodeType === 3) { var nv = tr(root.nodeValue); if (nv !== root.nodeValue) root.nodeValue = nv; return; }
    if (root.nodeType !== 1 && root.nodeType !== 11 && root.nodeType !== 9) return;
    try {
      var w = document.createTreeWalker(root, 4, null, false); var n;
      while ((n = w.nextNode())) { if (n.parentNode && n.parentNode.nodeName === 'SCRIPT') continue; var v = tr(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; }
      var els = root.querySelectorAll ? root.querySelectorAll('[aria-label],[title],[placeholder]') : [];
      for (var i = 0; i < els.length; i++) {
        var e = els[i];
        for (var k = 0; k < 3; k++) { var a = ['aria-label', 'title', 'placeholder'][k]; var val = e.getAttribute(a); if (val) { var tv = tr(val); if (tv !== val) e.setAttribute(a, tv); } }
      }
      if (root.getAttribute) {
        for (var k2 = 0; k2 < 3; k2++) { var a2 = ['aria-label', 'title', 'placeholder'][k2]; var v2 = root.getAttribute(a2); if (v2) { var t2 = tr(v2); if (t2 !== v2) root.setAttribute(a2, t2); } }
      }
    } catch (e2) { /* ignore */ }
  }
  function localizeSection() { if (IS_EN && sectionEl) localize(sectionEl); }

  /* ======================================================================
   * 运行时状态
   * ==================================================================== */
  var STATES = {};               // { bao: state, ace: state }
  var ACTIVE = DEFAULT_SERVER;
  var MAINTENANCE = true;        // 维护模式：默认开启；仅暂停买卖/撤单/重置，行情/K线/盘口/快讯照常
  var MAINT_KEY = 'pz_stock_maintenance';
  var ACCOUNT_EMAIL = '';        // 当前登录邮箱（空 = 匿名）
  var ACCOUNT_ID = 'guest';      // 清理后的邮箱片段，用于 localStorage key 后缀
  var selectedStock = 'CND';
  var selectedByServer = { bao: 'CND', ace: 'CND' };
  var chartMode = 'k';           // 'k' | 'intraday'
  var storageOk = true;
  var memoryStore = {};
  var sectionEl = null, modalEl = null, sheetEl = null, tradeContentEl = null, toastEl = null;
  var modalMode = null;          // 'trade' | 'reset' | null
  var trade = null;              // { code, side, orderType, limit, qty }
  var lastFocus = null;
  var tickTimer = null, toastTimer = null, resizeTimer = null;
  var scrollLock = null;
  var booted = false;
  var openCache = {};
  var pendingRerender = false;
  var dom = {};

  /* ======================================================================
   * 市场时段
   * ==================================================================== */
  function sessionInfo(sid) {
    var srv = SERVER_BY_ID[sid] || SERVER_BY_ID[DEFAULT_SERVER];
    if (srv.mode === '24h') {
      return { open: true, label: IS_EN ? '交易中 · 全天 24 小时' : '交易中 · 全天 24 小时', sub: srv.name + ' · 7×24 全天可交易', short: '交易中', detail: '7×24 全天交易' };
    }
    var now = new Date(); var day = now.getDay(); var m = now.getHours() * 60 + now.getMinutes();
    var hours = '09:30–11:30 / 13:00–15:00';
    if (day === 0 || day === 6) return { open: false, label: '休市 · 周末休市', sub: srv.name + ' · ' + hours + '（工作日）', short: '休市', detail: '周末休市，周一 09:30 开市' };
    if (m >= 570 && m < 690) return { open: true, label: '交易中 · 09:30–11:30', sub: srv.name + ' · 上午盘 · 13:00–15:00 继续', short: '交易中', detail: '上午盘 09:30–11:30' };
    if (m >= 780 && m < 900) return { open: true, label: '交易中 · 13:00–15:00', sub: srv.name + ' · 下午盘 · 15:00 收盘', short: '交易中', detail: '下午盘 13:00–15:00' };
    if (m >= 690 && m < 780) return { open: false, label: '午间休市 · 13:00 开市', sub: srv.name + ' · ' + hours, short: '休市', detail: '午间休市，13:00 开市' };
    if (m < 570) return { open: false, label: '休市 · 09:30 开市', sub: srv.name + ' · ' + hours + '（工作日）', short: '休市', detail: '09:30 开市' };
    return { open: false, label: '已收盘 · 明日 09:30 开市', sub: srv.name + ' · ' + hours + '（工作日）', short: '休市', detail: '已收盘，明日 09:30 开市' };
  }

  /* ======================================================================
   * localStorage（两服各自独立）
   * ==================================================================== */
  function sanitizeAccountId(email) {
    return String(email || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48);
  }
  function detectSessionEmail() {
    try {
      var raw = null;
      try { raw = window.localStorage.getItem('pz_session'); } catch (e1) { raw = null; }
      if (!raw) { try { raw = window.sessionStorage.getItem('pz_session'); } catch (e2) { raw = null; } }
      if (raw) { var p = JSON.parse(raw); if (p && typeof p.email === 'string' && p.email.trim()) return p.email.trim(); }
    } catch (e) { /* ignore */ }
    return '';
  }
  /* 每个服务器 × 每个登录邮箱各自一个存档；未登录 = guest。
   * 例：pz_stock_ace_guest / pz_stock_bao_guest / pz_stock_ace_foo_example_com */
  function storageKeyFor(sid) { return 'pz_stock_' + sid + '_' + (ACCOUNT_ID || 'guest'); }
  function ownerHtml() {
    if (ACCOUNT_EMAIL) return '<span>玩家：' + esc(ACCOUNT_EMAIL) + '</span>';
    return '<span>匿名玩家（登录后按邮箱分账）</span>';
  }
  function loadServer(sid) {
    var srv = SERVER_BY_ID[sid]; var raw = null; var key = storageKeyFor(sid);
    try { raw = window.localStorage.getItem(key); } catch (e) { storageOk = false; raw = memoryStore[key] || null; }
    if (raw == null || raw === '') return { state: freshState(sid), notice: null };
    try {
      var parsed = JSON.parse(raw);
      var wasLegacyEcon = !!parsed && typeof parsed === 'object' && parsed.econ !== ECON_VERSION;
      var st = normalizeState(parsed, sid);
      if (st) {
        // 迁移结果立刻落盘（写入 econ=2 + 3,000 账户），确保一次性；之后新老用户都不会再被重置
        if (wasLegacyEcon) { STATES[sid] = st; saveServer(sid); }
        return { state: st, notice: wasLegacyEcon ? '旧账户已按新经济规则统一重置为 3,000 鼠币：持仓与委托已清空，K 线行情保留。' : null };
      }
    } catch (e2) { /* corrupt */ }
    try { window.localStorage.removeItem(key); } catch (e3) { /* ignore */ }
    return { state: freshState(sid), notice: srv.name + ' 的本机存档损坏或版本不兼容，已恢复初始状态。' };
  }
  function saveServer(sid) {
    if (!STATES[sid]) return false;
    var key = storageKeyFor(sid); var json;
    try { json = JSON.stringify(STATES[sid]); } catch (e) { return false; }
    memoryStore[key] = json;
    try {
      window.localStorage.setItem(key, json);
      if (!storageOk) { storageOk = true; syncStorageWarn(); }
      return true;
    } catch (e2) {
      if (storageOk) { storageOk = false; syncStorageWarn(); }
      return false;
    }
  }
  function syncStorageWarn() { if (dom.storageWarn) dom.storageWarn.hidden = storageOk; }

  /* ======================================================================
   * 行情数学
   * ==================================================================== */
  function limitUpOf(pc) { return r2(pc * (1 + LIMIT_PCT)); }
  function limitDownOf(pc) { return r2(pc * (1 - LIMIT_PCT)); }
  function indexOf(st, prices) {
    var cfg = SERVER_CFG[st.server]; var v = 0;
    for (var i = 0; i < ITEMS.length; i++) {
      var c = ITEMS[i].code;
      v += cfg.items[c].weight * (prices[c] / st.prevClose[c]);
    }
    return r2(v * 1000);
  }
  function pctOf(st, code) { return r2((st.prices[code] / st.prevClose[code] - 1) * 100); }
  function atLimitUp(st, code) { return st.prices[code] >= limitUpOf(st.prevClose[code]) - 1e-9; }
  function atLimitDown(st, code) { return st.prices[code] <= limitDownOf(st.prevClose[code]) + 1e-9; }
  function dayVolOf(st, code) { var d = st.daily[code]; return d && d.length ? d[d.length - 1].v : 0; }
  function dayAmountOf(st, code) { return r2(dayVolOf(st, code) * st.prices[code]); }
  function totalsOf(st) {
    var vol = 0, amt = 0;
    for (var i = 0; i < ITEMS.length; i++) { var c = ITEMS[i].code; var v = dayVolOf(st, c); vol += v; amt += v * st.prices[c]; }
    vol = Math.round(vol); amt = r2(amt);
    var up = 0, flat = 0, down = 0;
    for (i = 0; i < ITEMS.length; i++) { var c2 = ITEMS[i].code; var p = st.prices[c2], pc = st.prevClose[c2]; var d = dirOf((p - pc) / pc * 100); if (d > 0) up++; else if (d < 0) down++; else flat++; }
    return { vol: vol, amt: amt, up: up, flat: flat, down: down };
  }
  function activeNewsFor(st, code) {
    for (var i = st.news.length - 1; i >= 0; i--) { if (st.news[i].code === code && st.news[i].ttl > 0) return st.news[i]; }
    return null;
  }
  function latestNewsFor(st, code) {
    for (var i = st.news.length - 1; i >= 0; i--) { if (st.news[i].code === code) return st.news[i]; }
    return null;
  }
  function newsBiasOf(st, code) {
    var b = 0;
    for (var i = 0; i < st.news.length; i++) {
      var n = st.news[i];
      if (n.code === code && n.ttl > 0) b += n.dir * (0.65 + 0.35 * Math.min(1, n.ttl / 3));
    }
    return clamp(b, -1.6, 1.6);
  }
  function buyFee(qty, price) { if (!(qty > 0)) return 0; var amount = r2(qty * price); return Math.max(MIN_FEE, r2(amount * FEE_RATE)); }
  function buyTotal(qty, price) { if (!(qty > 0)) return 0; return r2(r2(qty * price) + buyFee(qty, price)); }
  function maxAffordable(cash, price) {
    if (!(cash > 0) || !(price > 0)) return 0;
    var q = Math.floor(cash / (price * (1 + FEE_RATE)));
    if (!isFinite(q) || q < 0) return 0;
    if (q > MAX_QTY) q = MAX_QTY;
    var guard = 0;
    while (q > 0 && buyTotal(q, price) > cash + 1e-9 && guard++ < 1000000) q--;
    while (q < MAX_QTY && buyTotal(q + 1, price) <= cash + 1e-9 && guard++ < 1000000) q++;
    return Math.max(0, q);
  }
  function availableCash(st) { return r2(st.cash - (st.frozenCash || 0)); }
  function availableQty(st, code) { var h = st.holdings[code]; var q = h ? h.qty : 0; return Math.max(0, q - ((st.frozenQty && st.frozenQty[code]) || 0)); }
  function accountInfo(st) {
    var mv = 0, cost = 0;
    for (var i = 0; i < ITEMS.length; i++) {
      var h = st.holdings[ITEMS[i].code];
      if (h && h.qty > 0) { mv += h.qty * st.prices[ITEMS[i].code]; cost += h.cost; }
    }
    mv = r2(mv); cost = r2(cost);
    var total = r2(st.cash + mv);
    return {
      availableCash: availableCash(st), total: total, mv: mv, cost: cost,
      unreal: r2(mv - cost), realized: r2(st.realized), frozenCash: r2(st.frozenCash || 0),
      fees: r2(st.fees), trades: st.trades, ret: r2(((total - INITIAL_CASH) / INITIAL_CASH) * 100)
    };
  }
  function snapshotServer(st) {
    var a = accountInfo(st); var prices = {};
    for (var i = 0; i < ITEMS.length; i++) prices[ITEMS[i].code] = st.prices[ITEMS[i].code];
    return { prices: prices, index: st.index, availableCash: a.availableCash, total: a.total, mv: a.mv, unreal: a.unreal, realized: a.realized, frozenCash: a.frozenCash, fees: a.fees, trades: a.trades, ret: a.ret };
  }
  function recomputeFrozen(st) {
    var cash = 0, qty = {};
    for (var i = 0; i < st.orders.length; i++) {
      var o = st.orders[i];
      if (o.side === 'buy') { if (!(o.reserve > 0)) o.reserve = buyTotal(o.qty, o.limit); cash += o.reserve; }
      else { qty[o.code] = (qty[o.code] || 0) + o.qty; }
    }
    st.frozenCash = r2(cash); st.frozenQty = qty;
  }

  /* 生成 44 日历史（以 base 收尾）+ 今日实时 K */
  function genDates() {
    var out = [], now = new Date();
    for (var i = DAY_COUNT - 1; i >= 0; i--) {
      var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      out.push(fmtDate(d));
    }
    out[DAY_COUNT - 1] = '今日';
    return out;
  }
  function genDailyHistory(base, drift, vol, n) {
    var arr = [], v = 1, i;
    for (i = 0; i < n; i++) {
      var gap = (Math.random() - 0.5) * 0.012;
      var o = v * (1 + gap);
      var ret = drift * 0.005 + (Math.random() * 2 - 1) * vol * 0.02;
      var c = o * (1 + ret);
      var hi = Math.max(o, c) * (1 + Math.random() * 0.008);
      var lo = Math.min(o, c) * (1 - Math.random() * 0.008);
      arr.push([o, hi, lo, c]); v = c;
    }
    var k = base / arr[n - 1][3];
    var out = [];
    for (i = 0; i < n; i++) {
      var o2 = Math.max(0.18, r2(arr[i][0] * k)), c2 = Math.max(0.18, r2(arr[i][3] * k));
      var h2 = Math.max(o2, c2, r2(arr[i][1] * k)), l2 = Math.max(0.15, Math.min(o2, c2, r2(arr[i][2] * k)));
      out.push({ o: o2, h: h2, l: l2, c: c2, v: Math.round(7000 + Math.random() * 24000) });
    }
    out[n - 1].c = base;
    out[n - 1].h = Math.max(out[n - 1].h, base, out[n - 1].o);
    out[n - 1].l = Math.min(out[n - 1].l, base, out[n - 1].o);
    return out;
  }
  function seedIntraday(open, price, ld, lu, volScale) {
    var n = INTRADAY_SEED, prices = [], vols = [], hi = Math.max(open, price), lo = Math.min(open, price);
    var baseVol = Math.round(700 + Math.random() * 1200);
    for (var j = 0; j < n; j++) {
      var t = j / (n - 1);
      var trend = open + (price - open) * t;
      var noise = (j === 0 || j === n - 1) ? 0 : (Math.random() - 0.5) * open * 0.01 * Math.sin(Math.PI * t);
      var p = clamp(r2(trend + noise), ld, lu);
      if (j === n - 1) p = price; if (j === 0) p = open;
      prices.push(p); vols.push(Math.max(1, Math.round(baseVol * (0.4 + Math.random() * 1.3) * (volScale || 1))));
      if (p > hi) hi = p; if (p < lo) lo = p;
    }
    return { prices: prices, vols: vols, high: hi, low: lo };
  }
  function makeNewsItem(st, usedTexts) {
    var t = null, i, tries = 0;
    while (tries++ < 40) {
      t = pick(NEWS_POOL);
      if (usedTexts[t.text]) continue;
      // 尽量不连续重复同一物品
      var recent = st.news && st.news.length ? st.news[st.news.length - 1] : null;
      if (recent && recent.code === t.code && Math.random() < 0.7) continue;
      break;
    }
    st.newsSeq = (st.newsSeq || 0) + 1;
    return { id: st.newsSeq, code: t.code, dir: t.dir, text: t.text, ttl: rint(3, 6) };
  }
  function seedNews(st) {
    st.news = []; st.newsSeq = 0; var used = {};
    // 初始快讯固定带一条 PDA / SURVIVOR.NET 银行股消息，让新挂牌的 SURV 一开市就有基本面话题
    var survPool = [];
    for (var k = 0; k < NEWS_POOL.length; k++) if (NEWS_POOL[k].code === 'SURV') survPool.push(NEWS_POOL[k]);
    var first = pick(survPool.length ? survPool : NEWS_POOL);
    used[first.text] = true; st.newsSeq = 1;
    st.news.push({ id: 1, code: first.code, dir: first.dir, text: first.text, ttl: rint(4, 6) });
    for (var i = 1; i < NEWS_MIN; i++) {
      var item = makeNewsItem(st, used); used[item.text] = true; st.news.push(item);
    }
    st.newsCountdown = rint(2, 4);
  }
  function freshState(sid) {
    var cfg = SERVER_CFG[sid]; var now = Date.now();
    var st = {
      v: VERSION, econ: ECON_VERSION, server: sid, initialCash: INITIAL_CASH, cash: INITIAL_CASH, holdings: {}, orders: [],
      frozenCash: 0, frozenQty: {}, orderSeq: 0,
      prices: {}, prevClose: {}, daily: {}, intraday: {}, intradayVol: {},
      dates: genDates(),
      index: 1000, indexPrevClose: 1000, indexPct: 0, indexOpen: 1000, indexHigh: 1000, indexLow: 1000,
      indexHistory: [],
      realized: 0, fees: 0, trades: 0,
      news: [], newsSeq: 0, newsCountdown: 3,
      updatedAt: now
    };
    var i;
    for (i = 0; i < ITEMS.length; i++) {
      var code = ITEMS[i].code; var cfgI = cfg.items[code]; var base = cfgI.base;
      st.prevClose[code] = base;
      var histLen = DAY_COUNT - 1;
      var arr = genDailyHistory(base, cfgI.drift, cfgI.vol, histLen);
      var ld = limitDownOf(base), lu = limitUpOf(base);
      var open = clamp(r2(base * (1 + rnd(-0.006, 0.006))), ld, lu);
      var init = clamp(r2(open * (1 + (Math.random() - 0.38) * 0.02)), ld, lu);
      var intra = seedIntraday(open, init, ld, lu, cfgI.vol / 0.6);
      arr.push({ o: open, h: Math.max(open, init, intra.high), l: Math.min(open, init, intra.low), c: init, v: rint(4000, 11000) });
      st.daily[code] = arr;
      st.prices[code] = init;
      st.intraday[code] = intra.prices;
      st.intradayVol[code] = intra.vols;
    }
    st.index = indexOf(st, st.prices);
    // 指数分时（与个股分时等长对齐）
    var ih = [];
    for (var j = 0; j < INTRADAY_SEED; j++) {
      var v = 0;
      for (i = 0; i < ITEMS.length; i++) { var c = ITEMS[i].code; v += cfg.items[c].weight * (st.intraday[c][j] / st.prevClose[c]); }
      ih.push(r2(v * 1000));
    }
    ih[ih.length - 1] = st.index;
    st.indexHistory = ih;
    var io = 0;
    for (i = 0; i < ITEMS.length; i++) { var c2 = ITEMS[i].code; io += cfg.items[c2].weight * (st.daily[c2][DAY_COUNT - 1].o / st.prevClose[c2]); }
    st.indexOpen = r2(io * 1000);
    st.indexHigh = Math.max.apply(null, ih.concat([st.index, st.indexOpen]));
    st.indexLow = Math.min.apply(null, ih.concat([st.index, st.indexOpen]));
    st.indexPct = r2((st.index / st.indexPrevClose - 1) * 100);
    seedNews(st);
    return st;
  }

  function normalizeState(raw, sid) {
    if (!raw || typeof raw !== 'object' || raw.v !== VERSION) return null;
    var cfg = SERVER_CFG[sid]; var i, j, code;
    var prev = {}, prices = {};
    for (i = 0; i < ITEMS.length; i++) {
      code = ITEMS[i].code;
      var pc = toNum(raw.prevClose && raw.prevClose[code], NaN);
      var p = toNum(raw.prices && raw.prices[code], NaN);
      if (!(pc > 0) || !isFinite(pc)) return null;
      if (!(p > 0) || !isFinite(p)) return null;
      pc = clamp(r2(pc), 0.2, 1e6); prev[code] = pc;
      prices[code] = clamp(r2(p), limitDownOf(pc), limitUpOf(pc));
    }
    var cash = toNum(raw.cash, NaN);
    if (!isFinite(cash) || cash < 0) return null;
    // 经济版本迁移（一次性、对全体新老用户）：任何没有 econ=2 标记的旧档——旧 10,000 经济、带交易/持仓/委托的旧档，
    // 以及上一版未带 econ 标记的 3,000 档——账户统一重置为 3,000 鼠币初始状态（清空持仓/委托/冻结/已实现/手续费/成交笔数）；
    // 行情（价格/K线/分时/指数/快讯）原样保留。迁移后写入 econ=2，之后不再重复重置（哪怕用户又去买卖）。
    var legacyEcon = raw.econ !== ECON_VERSION;
    if (legacyEcon) cash = INITIAL_CASH;
    var st = {
      v: VERSION, econ: ECON_VERSION, server: sid, initialCash: INITIAL_CASH, cash: Math.min(1e9, r2(cash)), holdings: {}, orders: [],
      frozenCash: 0, frozenQty: {}, orderSeq: 0,
      prices: prices, prevClose: prev, daily: {}, intraday: {}, intradayVol: {},
      dates: (Array.isArray(raw.dates) && raw.dates.length === DAY_COUNT && raw.dates.every(function (x) { return typeof x === 'string'; })) ? raw.dates.slice() : genDates(),
      index: 0, indexPrevClose: 1000, indexPct: 0, indexOpen: 0, indexHigh: 0, indexLow: 0, indexHistory: [],
      realized: legacyEcon ? 0 : clamp(r2(toNum(raw.realized, 0)), -1e12, 1e12),
      fees: legacyEcon ? 0 : Math.max(0, r2(toNum(raw.fees, 0))),
      trades: legacyEcon ? 0 : Math.max(0, Math.floor(toNum(raw.trades, 0))),
      news: [], newsSeq: 0, newsCountdown: 3, updatedAt: Date.now()
    };
    var rh = (!legacyEcon && raw.holdings && typeof raw.holdings === 'object') ? raw.holdings : {};
    for (i = 0; i < ITEMS.length; i++) {
      code = ITEMS[i].code; var h = rh[code]; if (!h || typeof h !== 'object') continue;
      var qty = Math.floor(toNum(h.qty, 0)); if (!(qty > 0)) continue;
      qty = Math.min(1e8, qty);
      var cost = toNum(h.cost, NaN);
      if (!isFinite(cost) || cost < 0) cost = r2(qty * prices[code]);
      st.holdings[code] = { qty: qty, cost: Math.min(1e12, r2(cost)) };
    }
    for (i = 0; i < ITEMS.length; i++) {
      code = ITEMS[i].code; var s = cfg.items[code]; var ld = limitDownOf(prev[code]), lu = limitUpOf(prev[code]);
      var arr = raw.daily && raw.daily[code];
      var okDaily = Array.isArray(arr) && arr.length === DAY_COUNT && arr.every(function (c) { return c && isFinite(c.o) && isFinite(c.h) && isFinite(c.l) && isFinite(c.c) && c.o > 0 && c.h > 0 && c.l > 0 && c.c > 0; });
      if (okDaily) {
        arr = arr.map(function (c) { return { o: clamp(r2(c.o), 0.05, 1e7), h: clamp(r2(c.h), 0.05, 1e7), l: clamp(r2(c.l), 0.05, 1e7), c: clamp(r2(c.c), 0.05, 1e7), v: Math.max(0, Math.round(toNum(c.v, 0))) }; });
      } else {
        arr = genDailyHistory(prev[code], s.drift, s.vol, DAY_COUNT - 1);
        var px = prices[code];
        arr.push({ o: prev[code], h: Math.max(prev[code], px), l: Math.min(prev[code], px), c: px, v: rint(5000, 12000) });
      }
      var last = arr[DAY_COUNT - 1];
      last.o = clamp(last.o, ld, lu); last.c = prices[code];
      last.h = clamp(Math.max(last.h, last.o, last.c), Math.max(last.o, last.c), lu);
      last.l = clamp(Math.min(last.l, last.o, last.c), ld, Math.min(last.o, last.c));
      if (last.h < Math.max(last.o, last.c)) last.h = Math.max(last.o, last.c);
      if (last.l > Math.min(last.o, last.c)) last.l = Math.min(last.o, last.c);
      st.daily[code] = arr;
      var ia = raw.intraday && raw.intraday[code]; var iv = raw.intradayVol && raw.intradayVol[code];
      var okIntra = Array.isArray(ia) && ia.length >= 2 && ia.every(function (v) { return isFinite(v) && v > 0; }) && Array.isArray(iv) && iv.length === ia.length;
      if (okIntra) {
        ia = ia.map(function (v) { return clamp(r2(v), ld, lu); });
        iv = iv.map(function (v) { return Math.max(0, Math.round(toNum(v, 0))); });
        ia[ia.length - 1] = prices[code];
        if (ia.length > MAX_INTRADAY) { ia = ia.slice(-MAX_INTRADAY); iv = iv.slice(-MAX_INTRADAY); }
      } else {
        var seeded = seedIntraday(last.o, prices[code], ld, lu, s.vol / 0.6);
        ia = seeded.prices; iv = seeded.vols;
      }
      st.intraday[code] = ia; st.intradayVol[code] = iv;
    }
    st.index = indexOf(st, st.prices);
    var ih = null;
    if (Array.isArray(raw.indexHistory) && raw.indexHistory.length >= 2 && raw.indexHistory.every(function (v) { return isFinite(v) && v > 0; })) {
      ih = raw.indexHistory.map(function (v) { return r2(v); });
      if (ih.length > MAX_INTRADAY) ih = ih.slice(-MAX_INTRADAY);
    } else {
      var minLen = MAX_INTRADAY;
      for (i = 0; i < ITEMS.length; i++) minLen = Math.min(minLen, st.intraday[ITEMS[i].code].length);
      ih = [];
      for (j = 0; j < minLen; j++) {
        var vv = 0;
        for (i = 0; i < ITEMS.length; i++) { var c3 = ITEMS[i].code; vv += cfg.items[c3].weight * (st.intraday[c3][st.intraday[c3].length - minLen + j] / st.prevClose[c3]); }
        ih.push(r2(vv * 1000));
      }
    }
    ih[ih.length - 1] = st.index;
    st.indexHistory = ih;
    var io = 0;
    for (i = 0; i < ITEMS.length; i++) { var c4 = ITEMS[i].code; io += cfg.items[c4].weight * (st.daily[c4][DAY_COUNT - 1].o / st.prevClose[c4]); }
    st.indexOpen = r2(io * 1000);
    st.indexHigh = Math.max.apply(null, ih.concat([st.index, st.indexOpen]));
    st.indexLow = Math.min.apply(null, ih.concat([st.index, st.indexOpen]));
    st.indexPrevClose = 1000;
    st.indexPct = r2((st.index / st.indexPrevClose - 1) * 100);

    /* 委托：从 raw.orders 重建；frozen 一律按有效委托重算（不信任存档里的 frozen 字段） */
    var orders = []; var usedCash = 0; var usedQty = {}; var seq = legacyEcon ? 0 : Math.max(0, Math.floor(toNum(raw.orderSeq, 0)));
    var rawOrders = (!legacyEcon && Array.isArray(raw.orders)) ? raw.orders.slice(0, 40) : [];
    for (i = 0; i < rawOrders.length; i++) {
      var o = rawOrders[i]; if (!o || typeof o !== 'object') continue;
      var oc = o.code; if (!ITEM_BY_CODE[oc]) continue;
      var oside = o.side === 'sell' ? 'sell' : (o.side === 'buy' ? 'buy' : null); if (!oside) continue;
      var oqty = Math.floor(toNum(o.qty, 0)); if (!(oqty > 0)) continue; oqty = Math.min(1e7, oqty);
      var olimit = toNum(o.limit, NaN); if (!isFinite(olimit) || olimit <= 0) continue; olimit = clamp(r2(olimit), 0.05, 1e6);
      var oid = (o.id != null && String(o.id)) ? String(o.id) : ('o' + (++seq));
      if (orders.some(function (x) { return x.id === oid; })) { seq++; oid = 'o' + seq; }
      if (oside === 'buy') {
        var reserve = buyTotal(oqty, olimit);
        if (reserve > st.cash - usedCash + 1e-9) continue;
        usedCash = r2(usedCash + reserve);
        orders.push({ id: oid, side: 'buy', code: oc, qty: oqty, limit: olimit, reserve: reserve, createdAt: toNum(o.createdAt, Date.now()) });
      } else {
        var oh = st.holdings[oc]; var avail = oh ? oh.qty - (usedQty[oc] || 0) : 0;
        if (oqty > avail) continue;
        usedQty[oc] = (usedQty[oc] || 0) + oqty;
        orders.push({ id: oid, side: 'sell', code: oc, qty: oqty, limit: olimit, reserve: 0, createdAt: toNum(o.createdAt, Date.now()) });
      }
    }
    st.orders = orders; st.orderSeq = Math.max(seq, orders.reduce(function (m, x) { var n = parseInt(String(x.id).replace(/[^\d]/g, ''), 10); return isFinite(n) ? Math.max(m, n) : m; }, 0));
    recomputeFrozen(st);

    /* 快讯（4–5 条；坏/缺则重新播种） */
    var news = [];
    if (Array.isArray(raw.news)) {
      for (i = 0; i < raw.news.length && news.length < NEWS_MAX; i++) {
        var n = raw.news[i]; if (!n || typeof n !== 'object' || !ITEM_BY_CODE[n.code]) continue;
        var ntext = typeof n.text === 'string' ? n.text.slice(0, 120) : ''; if (!ntext) continue;
        news.push({ id: Math.max(1, Math.floor(toNum(n.id, i + 1))), code: n.code, dir: n.dir === -1 ? -1 : 1, text: ntext, ttl: clamp(Math.floor(toNum(n.ttl, 0)), 0, 12) });
      }
    }
    st.newsSeq = Math.max(Math.floor(toNum(raw.newsSeq, 0)), news.reduce(function (m, x) { return Math.max(m, x.id); }, 0));
    st.newsCountdown = clamp(Math.floor(toNum(raw.newsCountdown, 3)), 1, 6);
    if (news.length < 3) { st.newsSeq = 0; seedNews(st); } else { st.news = news; }
    var ua = toNum(raw.updatedAt, NaN); st.updatedAt = isFinite(ua) ? ua : Date.now();
    return st;
  }

  /* 单步报价：2–4 秒一口；有趋势/波动；受快讯加权；±10% 涨跌停 */
  function nextPrice(st, sid, code) {
    var s = SERVER_CFG[sid].items[code];
    var pc = st.prevClose[code]; var price = st.prices[code];
    var lu = limitUpOf(pc), ld = limitDownOf(pc);
    var pct = (price / pc - 1) * 100;
    var nb = newsBiasOf(st, code);
    var reversion = -clamp(pct / 10, -1, 1) * 0.10;
    var upProb = clamp(0.5 + s.drift + nb * 0.32 + reversion, 0.12, 0.88);
    var dir = Math.random() < upProb ? 1 : -1;
    var mag = s.vol * (0.38 + Math.random() * 0.92);      // 约 0.2%–1.3% / 口
    if (nb !== 0) mag += 0.22 * Math.min(1.25, Math.abs(nb));
    var cents = Math.round(price * 100);
    var upC = Math.round(lu * 100), dnC = Math.round(ld * 100);
    var np = Math.round(price * (1 + dir * mag / 100) * 100);
    np = Math.max(dnC, Math.min(upC, np));
    if (np === cents) {
      if (cents >= upC && dir > 0) np = cents;            // 涨停封板：可维持
      else if (cents <= dnC && dir < 0) np = cents;       // 跌停封板：可维持
      else if (dir > 0 && cents < upC) np = cents + 1;
      else if (dir < 0 && cents > dnC) np = cents - 1;
      else np = cents < upC ? cents + 1 : (cents > dnC ? cents - 1 : cents);
    }
    return np / 100;
  }

  /* ======================================================================
   * 图标
   * ==================================================================== */
  var ICO_ATTR = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
  function ico(body, extra) { return '<svg ' + ICO_ATTR + (extra ? ' ' + extra : '') + '>' + body + '</svg>'; }
  var ICON = {
    trend: ico('<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>'),
    wallet: ico('<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H18v3"/><path d="M3 7.5v9A2.5 2.5 0 0 0 5.5 19H20V9H5.5A2.5 2.5 0 0 1 3 7.5z"/><path d="M16.5 13.5h1.5"/>'),
    news: ico('<path d="M4 5h12.5v13.5H5.5A1.5 1.5 0 0 1 4 17V5z"/><path d="M16.5 9H20v7.5a2 2 0 0 1-2 2H6"/><path d="M7.5 8.5h5.5M7.5 12h5.5M7.5 15.5h3.5"/>'),
    book: ico('<path d="M5 4h11a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2V4z"/><path d="M5 16h13"/><path d="M9 8h6M9 11h4"/>'),
    reset: ico('<path d="M20 11a8 8 0 0 0-14.6-3.4"/><path d="M4 4v4.5h4.5"/><path d="M4 13a8 8 0 0 0 14.6 3.4"/><path d="M20 20v-4.5h-4.5"/>'),
    close: ico('<path d="M6 6l12 12M18 6L6 18"/>'),
    info: ico('<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><path d="M12 7.6v.2"/>'),
    chevron: ico('<path d="M9 5l7 7-7 7"/>', 'class="pzs-wl-go"'),
    empty: ico('<path d="M4 19V5"/><path d="M4 19h16"/><path d="M7 15l3.5-4.5 3 3L18 7"/><path d="M14.5 7H18v3.5"/>'),
    alert: ico('<path d="M12 4l9 16H3L12 4z"/><path d="M12 10v4.5"/><path d="M12 17.2v.2"/>'),
    orders: ico('<path d="M7 4h10l2 3v13H5V7l2-3z"/><path d="M9 10h6M9 14h6M9 18h3"/>')
  };

  /* ======================================================================
   * SVG sparkline / 图表
   * ==================================================================== */
  function gradId(d) { return d > 0 ? 'pzs-g-up' : d < 0 ? 'pzs-g-down' : 'pzs-g-flat'; }
  function smoothD(pts) {
    if (!pts.length) return '';
    var f = function (x) { return Math.round(x * 10) / 10; };
    var d = 'M' + f(pts[0][0]) + ' ' + f(pts[0][1]);
    for (var i = 0; i < pts.length - 1; i++) {
      var p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      var c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
      var c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
      d += ' C' + f(c1x) + ' ' + f(c1y) + ' ' + f(c2x) + ' ' + f(c2y) + ' ' + f(p2[0]) + ' ' + f(p2[1]);
    }
    return d;
  }
  function sparkPaths(vals, w, h, pad) {
    var n = vals ? vals.length : 0;
    if (n < 2) return { line: '', area: '', y: h / 2 };
    var min = vals[0], max = vals[0], i;
    for (i = 1; i < n; i++) { if (vals[i] < min) min = vals[i]; if (vals[i] > max) max = vals[i]; }
    var span = max - min; if (!(span > 0)) span = Math.max(Math.abs(max) * 0.01, 0.01);
    var pts = [];
    for (i = 0; i < n; i++) pts.push([(i / (n - 1)) * w, pad + (1 - (vals[i] - min) / span) * (h - pad * 2)]);
    var line = smoothD(pts);
    var area = line + ' L ' + (Math.round(w * 10) / 10) + ' ' + h + ' L 0 ' + h + ' Z';
    return { line: line, area: area, y: pts[n - 1][1] };
  }
  function sparkHtml(vals, dir, w, h, pad, big) {
    var sp = sparkPaths(vals, w, h, pad);
    var cls = 'pzs-spark ' + (big ? 'pzs-spark--index ' : '') + dirClass(dir);
    return '<svg class="' + cls + '" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" aria-hidden="true" focusable="false">'
      + '<path class="pzs-spark-area" d="' + sp.area + '" fill="url(#' + gradId(dir) + ')"></path>'
      + '<path class="pzs-spark-line" d="' + sp.line + '"></path></svg>';
  }
  function movingAvg(closes, endIdx, n) {
    if (endIdx < n - 1) return null;
    var s = 0; for (var i = endIdx - n + 1; i <= endIdx; i++) s += closes[i];
    return s / n;
  }

  /* 日 K：蜡烛 + MA5/MA10/MA20 + 量柱 */
  function klineSvg(st, code, W, H) {
    var item = ITEM_BY_CODE[code]; var daily = st.daily[code]; var pd = st.prevClose[code];
    var count = W < 430 ? 30 : DAY_COUNT;
    var start = daily.length - count;
    var vis = daily.slice(start);
    var closes = daily.map(function (d) { return d.c; });
    var allMA = { 5: [], 10: [], 20: [] };
    [5, 10, 20].forEach(function (n) {
      for (var i = 0; i < daily.length; i++) if (i >= start) allMA[n].push(movingAvg(closes, i, n));
    });
    var hi = -Infinity, lo = Infinity;
    vis.forEach(function (d) { if (d.h > hi) hi = d.h; if (d.l < lo) lo = d.l; });
    [5, 10, 20].forEach(function (n) { allMA[n].forEach(function (v) { if (v != null) { if (v > hi) hi = v; if (v < lo) lo = v; } }); });
    if (!(hi > lo)) { hi = lo * 1.02 + 0.01; lo = lo * 0.98 - 0.01; }
    var span = hi - lo; hi += span * 0.07; lo -= span * 0.07;
    var padL = 6, padR = 50, padT = 10, padB = 16;
    var x0 = padL, x1 = W - padR, plotW = x1 - x0;
    var availH = H - padT - padB;
    var priceH = Math.round(availH * 0.68);
    var volTop = padT + priceH + 12;
    var volBottom = H - padB - 11;
    var volH = Math.max(18, volBottom - volTop);
    function y(p) { return padT + (hi - p) / (hi - lo) * priceH; }
    var step = plotW / count;
    var bw = Math.max(2, Math.min(9, step * 0.62));
    var out = [];
    // grid + 右侧价格刻度
    for (var g = 0; g <= 3; g++) {
      var gy = padT + (priceH / 3) * g;
      var gp = hi - (hi - lo) * g / 3;
      out.push('<line x1="' + x0 + '" y1="' + gy.toFixed(1) + '" x2="' + x1 + '" y2="' + gy.toFixed(1) + '" stroke="rgba(0,0,0,.055)" stroke-width="1"/>');
      out.push('<text x="' + (x1 + 6) + '" y="' + (gy + 3.2).toFixed(1) + '" font-size="9" fill="#86868b">' + fmtNum(gp, 2) + '</text>');
    }
    // 昨收虚线
    if (pd > lo && pd < hi) {
      out.push('<line x1="' + x0 + '" y1="' + y(pd).toFixed(1) + '" x2="' + x1 + '" y2="' + y(pd).toFixed(1) + '" stroke="rgba(0,0,0,.2)" stroke-width="1" stroke-dasharray="3 3"/>');
      out.push('<text x="' + (x0 + 2) + '" y="' + (y(pd) - 3).toFixed(1) + '" font-size="8.5" fill="#a1a1a6">昨收</text>');
    }
    // 量柱
    var maxV = 1; vis.forEach(function (d) { if (d.v > maxV) maxV = d.v; });
    for (var vi = 0; vi < count; vi++) {
      var dd = vis[vi]; var vx = x0 + step * (vi + 0.5) - bw / 2;
      var vh = Math.max(1, (dd.v / maxV) * volH);
      var upDay = dd.c >= dd.o;
      out.push('<rect x="' + vx.toFixed(1) + '" y="' + (volTop + volH - vh).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + vh.toFixed(1) + '" rx="1" fill="' + (upDay ? 'rgba(255,59,48,.5)' : 'rgba(52,199,89,.55)') + '"/>');
    }
    out.push('<text x="' + (x0 + 1) + '" y="' + (volTop - 3) + '" font-size="8.5" fill="#a1a1a6">成交量（份）</text>');
    // 蜡烛
    for (var i = 0; i < count; i++) {
      var d = vis[i]; var cx = x0 + step * (i + 0.5);
      var up = d.c >= d.o; var col = up ? '#ff3b30' : '#34c759';
      var yO = y(d.o), yC = y(d.c), top = Math.min(yO, yC), bh = Math.max(1.2, Math.abs(yC - yO));
      out.push('<line x1="' + cx.toFixed(1) + '" y1="' + y(d.h).toFixed(1) + '" x2="' + cx.toFixed(1) + '" y2="' + y(d.l).toFixed(1) + '" stroke="' + col + '" stroke-width="1"/>');
      out.push('<rect x="' + (cx - bw / 2).toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="0.8" fill="' + col + '"/>');
    }
    // MA 线
    var maDefs = [{ n: 5, c: '#f5a623' }, { n: 10, c: '#0071e3' }, { n: 20, c: '#af52de' }];
    maDefs.forEach(function (m) {
      var pts = [];
      allMA[m.n].forEach(function (v, i) { if (v != null) pts.push((x0 + step * (i + 0.5)).toFixed(1) + ',' + y(v).toFixed(1)); });
      if (pts.length > 1) out.push('<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + m.c + '" stroke-width="1.25" stroke-linejoin="round" stroke-linecap="round" opacity=".92"/>');
    });
    // 日期轴
    var labelIdx = [0, Math.floor((count - 1) * 0.25), Math.floor((count - 1) * 0.5), Math.floor((count - 1) * 0.75), count - 1];
    labelIdx.forEach(function (idx, k) {
      var lab = st.dates[start + idx] || '';
      var anchor = k === 0 ? 'start' : (k === labelIdx.length - 1 ? 'end' : 'middle');
      var lx = x0 + step * (idx + 0.5);
      out.push('<text x="' + lx.toFixed(1) + '" y="' + (H - 3) + '" font-size="8.5" fill="#86868b" text-anchor="' + anchor + '">' + esc(lab) + '</text>');
    });
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(item.name + ' ' + item.code + ' 日 K 线，' + count + ' 日') + '" style="width:100%;height:auto;display:block">'
      + '<title>' + esc(item.name + ' ' + item.code + ' · 日 K（' + count + ' 日）') + '</title>' + out.join('') + '</svg>';
    var last = {}; [5, 10, 20].forEach(function (n) { last[n] = allMA[n][allMA[n].length - 1]; });
    var legend = '<span class="pzs-lg"><i style="background:#f5a623"></i>MA5 <b>' + (last[5] != null ? fmtNum(last[5], 2) : '—') + '</b></span>'
      + '<span class="pzs-lg"><i style="background:#0071e3"></i>MA10 <b>' + (last[10] != null ? fmtNum(last[10], 2) : '—') + '</b></span>'
      + '<span class="pzs-lg"><i style="background:#af52de"></i>MA20 <b>' + (last[20] != null ? fmtNum(last[20], 2) : '—') + '</b></span>'
      + '<span class="pzs-lg" style="margin-left:auto">日 K · ' + count + ' 日 · 鼠币</span>';
    return { svg: svg, legend: legend };
  }

  /* 分时：价格 + 均价（VWAP）+ 昨收 + 量柱 */
  function intradaySvg(st, code, W, H) {
    var item = ITEM_BY_CODE[code]; var arr = st.intraday[code]; var vols = st.intradayVol[code]; var pc = st.prevClose[code];
    var n = arr.length; var denom = n <= 60 ? 59 : n - 1;
    var avg = [], cumPV = 0, cumV = 0;
    for (var i = 0; i < n; i++) { cumPV += arr[i] * vols[i]; cumV += vols[i]; avg.push(cumV > 0 ? cumPV / cumV : arr[i]); }
    var hi = Math.max(pc, arr[0]), lo = Math.min(pc, arr[0]);
    for (i = 0; i < n; i++) { if (arr[i] > hi) hi = arr[i]; if (arr[i] < lo) lo = arr[i]; if (avg[i] > hi) hi = avg[i]; if (avg[i] < lo) lo = avg[i]; }
    if (!(hi > lo)) { hi = lo * 1.01 + 0.01; lo = lo * 0.99 - 0.01; }
    var span = hi - lo; hi += span * 0.08; lo -= span * 0.08;
    var padL = 6, padR = 50, padT = 10, padB = 16;
    var x0 = padL, x1 = W - padR, plotW = x1 - x0;
    var availH = H - padT - padB;
    var priceH = Math.round(availH * 0.68);
    var volTop = padT + priceH + 12;
    var volBottom = H - padB - 11;
    var volH = Math.max(18, volBottom - volTop);
    function x(i) { return x0 + plotW * (i / denom); }
    function y(p) { return padT + (hi - p) / (hi - lo) * priceH; }
    var lastDir = dirOf((arr[n - 1] - pc) / pc * 100);
    var mainCol = lastDir > 0 ? '#ff3b30' : (lastDir < 0 ? '#34c759' : '#8e8e93');
    var out = [];
    for (var g = 0; g <= 3; g++) {
      var gy = padT + (priceH / 3) * g; var gp = hi - (hi - lo) * g / 3;
      out.push('<line x1="' + x0 + '" y1="' + gy.toFixed(1) + '" x2="' + x1 + '" y2="' + gy.toFixed(1) + '" stroke="rgba(0,0,0,.055)" stroke-width="1"/>');
      out.push('<text x="' + (x1 + 6) + '" y="' + (gy + 3.2).toFixed(1) + '" font-size="9" fill="#86868b">' + fmtNum(gp, 2) + '</text>');
    }
    // 昨收虚线
    out.push('<line x1="' + x0 + '" y1="' + y(pc).toFixed(1) + '" x2="' + x1 + '" y2="' + y(pc).toFixed(1) + '" stroke="rgba(0,0,0,.2)" stroke-width="1" stroke-dasharray="3 3"/>');
    out.push('<text x="' + (x0 + 2) + '" y="' + (y(pc) - 3).toFixed(1) + '" font-size="8.5" fill="#a1a1a6">昨收 ' + fmtNum(pc, 2) + '</text>');
    // 量柱
    var maxV = 1; vols.forEach(function (v) { if (v > maxV) maxV = v; });
    var vstep = plotW / denom; var vw = Math.max(1.5, vstep * 0.62);
    for (i = 0; i < n; i++) {
      var vh = Math.max(1, (vols[i] / maxV) * volH);
      var upDot = i === 0 ? arr[0] >= pc : arr[i] >= arr[i - 1];
      out.push('<rect x="' + (x(i) - vw / 2).toFixed(1) + '" y="' + (volTop + volH - vh).toFixed(1) + '" width="' + vw.toFixed(1) + '" height="' + vh.toFixed(1) + '" rx="0.8" fill="' + (upDot ? 'rgba(255,59,48,.45)' : 'rgba(52,199,89,.5)') + '"/>');
    }
    out.push('<text x="' + (x0 + 1) + '" y="' + (volTop - 3) + '" font-size="8.5" fill="#a1a1a6">成交量（份）</text>');
    // 价格面积 + 线
    var linePts = [], areaPts = [];
    for (i = 0; i < n; i++) linePts.push(x(i).toFixed(1) + ',' + y(arr[i]).toFixed(1));
    var lineD = 'M' + linePts.join(' L');
    var baseY = volTop + volH;
    var areaD = lineD + ' L' + x(n - 1).toFixed(1) + ',' + baseY + ' L' + x(0).toFixed(1) + ',' + baseY + ' Z';
    out.push('<path d="' + areaD + '" fill="url(#' + (lastDir > 0 ? 'pzs-g-up' : lastDir < 0 ? 'pzs-g-down' : 'pzs-g-flat') + ')" opacity=".85"/>');
    out.push('<path d="' + lineD + '" fill="none" stroke="' + mainCol + '" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>');
    // 均价线
    var avgPts = [];
    for (i = 0; i < n; i++) avgPts.push(x(i).toFixed(1) + ',' + y(avg[i]).toFixed(1));
    out.push('<polyline points="' + avgPts.join(' ') + '" fill="none" stroke="#f5a623" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round" opacity=".9"/>');
    // 最新点
    out.push('<circle cx="' + x(n - 1).toFixed(1) + '" cy="' + y(arr[n - 1]).toFixed(1) + '" r="2.6" fill="' + mainCol + '"/>');
    // 时间轴
    [['09:30', 0, 'start'], ['10:30', 15, 'middle'], ['11:30', 30, 'middle'], ['14:00', 45, 'middle'], ['15:00', 59, 'end']].forEach(function (t) {
      var tx = x(Math.min(t[1], denom));
      out.push('<text x="' + tx.toFixed(1) + '" y="' + (H - 3) + '" font-size="8.5" fill="#86868b" text-anchor="' + t[2] + '">' + t[0] + '</text>');
    });
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(item.name + ' ' + item.code + ' 分时走势') + '" style="width:100%;height:auto;display:block">'
      + '<title>' + esc(item.name + ' ' + item.code + ' · 分时走势（价格 / 均价 / 昨收 / 成交量）') + '</title>' + out.join('') + '</svg>';
    var legend = '<span class="pzs-lg"><i style="background:' + mainCol + '"></i>价格 <b>' + fmtNum(arr[n - 1], 2) + '</b></span>'
      + '<span class="pzs-lg"><i style="background:#f5a623"></i>均价 <b>' + fmtNum(avg[n - 1], 2) + '</b></span>'
      + '<span class="pzs-lg"><i style="background:#b0b0b5"></i>昨收 <b>' + fmtNum(pc, 2) + '</b></span>'
      + '<span class="pzs-lg" style="margin-left:auto">分时 · 每口 2–4 秒 · 鼠币</span>';
    return { svg: svg, legend: legend };
  }

  function drawChart() {
    if (!dom.chartStage || !dom.chartLegend) return;
    var st = STATES[ACTIVE]; if (!st) return;
    var code = selectedStock; if (!st.daily[code]) return;
    var item = ITEM_BY_CODE[code];
    var W = Math.max(280, Math.round(dom.chartStage.clientWidth || 640));
    var isK = chartMode === 'k';
    var H = isK ? (W < 480 ? 250 : 300) : (W < 480 ? 200 : 232);
    var res = isK ? klineSvg(st, code, W, H) : intradaySvg(st, code, W, H);
    dom.chartStage.innerHTML = res.svg;
    dom.chartLegend.innerHTML = res.legend;
    var tabs = dom.chartTabs || [];
    for (var i = 0; i < tabs.length; i++) tabs[i].setAttribute('aria-pressed', tabs[i].getAttribute('data-pzs-chart') === chartMode ? 'true' : 'false');
    if (IS_EN) { localize(dom.chartStage); localize(dom.chartLegend); }
  }

  /* ======================================================================
   * HTML：整段骨架
   * ==================================================================== */
  function defsHtml() {
    return '<svg class="pzs-defs" width="0" height="0" aria-hidden="true" focusable="false" style="position:absolute;width:0;height:0;overflow:hidden"><defs>'
      + '<linearGradient id="pzs-g-up" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff3b30" stop-opacity=".26"/><stop offset="1" stop-color="#ff3b30" stop-opacity="0"/></linearGradient>'
      + '<linearGradient id="pzs-g-down" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34c759" stop-opacity=".26"/><stop offset="1" stop-color="#34c759" stop-opacity="0"/></linearGradient>'
      + '<linearGradient id="pzs-g-flat" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8e8e93" stop-opacity=".22"/><stop offset="1" stop-color="#8e8e93" stop-opacity="0"/></linearGradient>'
      + '</defs></svg>';
  }
  function deltaInner(pts, pct) {
    var d = dirOf(pct); if (d === 0) d = dirOf(pts);
    return '<span class="pzs-tri" aria-hidden="true">' + tri(d) + '</span><span>' + fmtSignedNum(pts) + '</span><small>(' + fmtSignedPct(pct) + ')</small>';
  }
  function indexCardHtml() {
    var st = STATES[ACTIVE]; var srv = SERVER_BY_ID[ACTIVE]; var cfg = SERVER_CFG[ACTIVE];
    var dir = dirOf(st.indexPct); var pts = r2(st.index - st.indexPrevClose);
    var spark = sparkHtml(st.indexHistory.slice(-48), dir, 560, 150, 12, true);
    return '<article class="pzs-card pzs-index" id="pzs-index-card" aria-labelledby="pzs-index-name">'
      + '<div class="pzs-index-head"><div><div class="pzs-kicker">' + (IS_EN ? 'KNOX COMPOSITE' : '诺克斯综合指数') + ' · ' + esc(srv.name) + ' · 实时模拟</div>'
      + '<h3 class="pzs-index-name" id="pzs-index-name">诺克斯综合指数 <span class="pzs-index-ticker">KNX</span></h3></div>'
      + '<span class="pzs-chip"><span class="pzs-live-dot" aria-hidden="true"></span>2–4 秒行情</span></div>'
      + '<div class="pzs-index-body"><div class="pzs-index-quote">'
      + '<div class="pzs-index-points" id="pzs-index-points">' + fmtNum(st.index, 2) + '</div>'
      + '<div class="pzs-index-delta ' + dirClass(dir) + '" id="pzs-index-delta">' + deltaInner(pts, st.indexPct) + '</div>'
      + '<div class="pzs-index-sub">较昨收 · <span id="pzs-index-time">更新于 ' + fmtTime(st.updatedAt) + '</span></div>'
      + '<div class="pzs-quote-hl" id="pzs-index-hl">' + indexHlHtml(st) + '</div>'
      + '</div><div class="pzs-index-chart ' + dirClass(dir) + '" id="pzs-index-spark">' + spark + '</div></div>'
      + '<div class="pzs-index-foot"><div class="pzs-breadth" id="pzs-breadth">' + breadthHtml(st) + '</div>'
      + '<div class="pzs-turnover" id="pzs-turnover">' + turnoverHtml(st) + '</div></div>'
      + '</article>';
  }
  function indexHlHtml(st) {
    return '<span>今开<b>' + fmtNum(st.indexOpen, 2) + '</b></span><span>昨收<b>' + fmtNum(st.indexPrevClose, 2) + '</b></span>'
      + '<span>最高<b>' + fmtNum(st.indexHigh, 2) + '</b></span><span>最低<b>' + fmtNum(st.indexLow, 2) + '</b></span>';
  }
  function breadthHtml(st) {
    var t = totalsOf(st);
    return '上涨 <b class="pzs-up">' + t.up + '</b> · 平盘 <b>' + t.flat + '</b> · 下跌 <b class="pzs-down">' + t.down + '</b>';
  }
  function turnoverHtml(st) {
    var t = totalsOf(st);
    return '<span>成交额 <b>' + fmtAmount(t.amt) + '</b></span><span>成交量 <b>' + fmtVol(t.vol) + '</b> 份</span>';
  }
  function accountCardHtml() {
    var st = STATES[ACTIVE]; var a = accountInfo(st); var srv = SERVER_BY_ID[ACTIVE];
    return '<aside class="pzs-account" aria-labelledby="pzs-account-title">'
      + '<div class="pzs-account-head"><div><div class="pzs-kicker pzs-kicker--dark">MY FUNDS · <span id="pzs-account-server">' + esc(srv.short) + '</span></div><h3 id="pzs-account-title">我的资金</h3>'
      + '<div class="pzs-account-owner"><span aria-hidden="true">👤</span> ' + ownerHtml() + '</div></div>'
      + '<button type="button" class="pzs-reset' + (MAINTENANCE ? ' is-maint' : '') + '" data-pzs-reset aria-label="重置当前服务器的资金与行情"' + (MAINTENANCE ? ' aria-disabled="true"' : '') + '>' + ICON.reset + '<span>重置</span></button></div>'
      + '<div class="pzs-cash-label">可用资金 <span class="pzs-en">AVAILABLE</span></div>'
      + '<div class="pzs-cash"><span id="pzs-cash">' + fmtNum(a.availableCash, 2) + '</span><span class="pzs-cash-unit" aria-hidden="true">鼠币</span></div>'
      + '<div class="pzs-total-line"><span>总资产 <b id="pzs-total">' + fmtMoney(a.total) + '</b></span><span class="pzs-ret">累计 <b id="pzs-ret" class="' + toneClass(a.ret) + '">' + fmtSignedPct(a.ret) + '</b></span></div>'
      + '<dl class="pzs-acct-grid">'
      + '<div><dt>持仓市值</dt><dd id="pzs-mv">' + fmtMoney(a.mv) + '</dd></div>'
      + '<div><dt>持仓盈亏</dt><dd id="pzs-unreal" class="' + toneClass(a.unreal) + '">' + fmtSignedMoney(a.unreal) + '</dd></div>'
      + '<div><dt>已实现盈亏</dt><dd id="pzs-realized" class="' + toneClass(a.realized) + '">' + fmtSignedMoney(a.realized) + '</dd></div>'
      + '<div><dt>冻结资金</dt><dd id="pzs-frozen">' + fmtMoney(a.frozenCash) + '</dd></div>'
      + '<div><dt>累计手续费</dt><dd id="pzs-fees">' + fmtMoney(a.fees) + '</dd></div>'
      + '<div><dt>成交笔数</dt><dd id="pzs-trades">' + fmtNum(a.trades, 0) + '</dd></div>'
      + '</dl>'
      + '<p class="pzs-account-note">初始资金 3,000.00 鼠币 · 手续费 0.1%（最低 0.01 鼠币）· 限价单可撤单 · 登录后按邮箱分账</p>'
      + '</aside>';
  }
  function watchRowHtml(item) {
    var st = STATES[ACTIVE]; var code = item.code; var price = st.prices[code]; var pct = pctOf(st, code); var d = dirOf(pct);
    var selected = code === selectedStock;
    var news = activeNewsFor(st, code);
    var spark = sparkHtml(st.intraday[code].slice(-24), d, 60, 24, 3, false);
    return '<li><button type="button" class="pzs-wl" data-pzs-wl="' + code + '"' + (selected ? ' aria-current="true"' : '') + '>'
      + '<span class="pzs-wl-id"><span class="pzs-item-emoji">' + item.emoji + '</span><span class="pzs-wl-names"><b>' + esc(item.name) + '<span class="pzs-wl-code">' + code + '</span></b>'
      + '<small><span class="pzs-wl-news' + (news ? (news.dir > 0 ? ' is-up' : ' is-down') : '') + '" data-pzs-wl-news' + (news ? '' : ' hidden') + '>' + (news ? (news.dir > 0 ? '利好' : '利空') : '') + '</span><span class="pzs-wl-sub">' + esc(IS_EN ? item.en : item.name) + ' · ' + esc(item.cat) + '</span></small></span></span>'
      + '<span class="pzs-wl-price" data-pzs-wl-price>' + fmtMoney(price) + '</span>'
      + '<span class="pzs-wl-chg ' + dirClass(d) + '" data-pzs-wl-chg><span class="pzs-tri" aria-hidden="true">' + tri(d) + '</span><span>' + fmtSignedPct(pct) + '</span></span>'
      + '<span class="pzs-wl-vol" data-pzs-wl-vol>' + fmtVol(dayVolOf(st, code)) + '</span>'
      + '<span class="pzs-wl-spark" data-pzs-wl-spark>' + spark + '</span>'
      + ICON.chevron
      + '</button></li>';
  }
  function watchRowsHtml() {
    var out = [];
    for (var i = 0; i < ITEMS.length; i++) out.push(watchRowHtml(ITEMS[i]));
    return out.join('');
  }
  function buildViewHtml() {
    var st = STATES[ACTIVE]; var srv = SERVER_BY_ID[ACTIVE];
    var tabs = '';
    for (var i = 0; i < SERVER_LIST.length; i++) {
      var s = SERVER_LIST[i]; var sel = s.id === ACTIVE;
      tabs += '<button type="button" role="tab" id="pzs-tab-' + s.id + '" class="pzs-srv-tab" data-pzs-server="' + s.id + '" aria-selected="' + (sel ? 'true' : 'false') + '" aria-controls="pzs-market" tabindex="' + (sel ? '0' : '-1') + '">'
        + '<span class="pzs-srv-dot" aria-hidden="true"></span><span class="pzs-srv-copy"><b>' + esc(s.name) + '</b><small>' + esc(IS_EN ? s.short : s.name) + ' · ' + esc(displaySrvTag(s.tag)) + '</small></span>'
        + '<span class="pzs-srv-tag">' + esc(s.tag) + '</span></button>';
    }
    return '<div class="pzs-wrap">' + defsHtml()
      + (MAINTENANCE ? maintenanceBannerHtml() : '')
      + '<header class="pzs-head"><p class="pzs-eyebrow">KNOX STOCK EXCHANGE · 双服联市</p>'
      + '<h2 class="pzs-title" id="pzs-title">诺克斯<span class="pzs-grad">股市。</span></h2>'
      + '<p class="pzs-lead">两座服务器，两场独立行情。把罐头、绷带和子弹当成股票，体验一场真正的末日 K 线。</p></header>'
      + '<p class="pzs-storage-warn" id="pzs-storage-warn" role="status" hidden>' + ICON.alert + '<span>当前浏览器禁用了本地存储（localStorage），本页行情与交易只保留在内存中，刷新后会丢失。</span></p>'
      + '<div class="pzs-srvbar"><div class="pzs-srv-tabs" role="tablist" aria-label="选择服务器市场">' + tabs + '</div>'
      + '<div class="pzs-session" id="pzs-session"><span class="pzs-session-dot" aria-hidden="true"></span><b id="pzs-session-text"></b><small id="pzs-session-sub"></small></div></div>'
      + '<div class="pzs-pda" id="pzs-pda"><span class="pzs-pda-ico" aria-hidden="true">📟</span><div class="pzs-pda-txt"><b class="pzs-pda-title">' + (IS_EN ? 'PDA BANK' : 'PDA 银行') + ' · 新挂牌 SURV</b><span class="pzs-pda-desc">Survivor PDA 模组的 SURVIVOR.NET 银行股，PDA 里也能炒股。交易商、季度分红与任务行情都会影响它。</span></div><button type="button" class="pzs-pda-btn" data-pzs-pda-select="SURV">查看 SURV →</button></div>'
      + '<div class="pzs-market" id="pzs-market" role="tabpanel" aria-labelledby="pzs-tab-' + ACTIVE + '">'
      + '<div class="pzs-hero">' + indexCardHtml() + accountCardHtml() + '</div>'
      + '<div class="pzs-main"><div class="pzs-col">'
      + '<article class="pzs-card pzs-chartcard" id="pzs-chart-card" aria-labelledby="pzs-chart-title">'
      + '<div id="pzs-sel-info"></div>'
      + '<div class="pzs-chart-toolbar"><div class="pzs-chart-tabs" role="group" aria-label="图表类型">'
      + '<button type="button" class="pzs-ctab" data-pzs-chart="k" aria-pressed="' + (chartMode === 'k' ? 'true' : 'false') + '">日 K <small>DAY</small></button>'
      + '<button type="button" class="pzs-ctab" data-pzs-chart="intraday" aria-pressed="' + (chartMode === 'intraday' ? 'true' : 'false') + '">分时 <small>INTRADAY</small></button>'
      + '</div><div class="pzs-trade-actions">'
      + '<button type="button" class="pzs-tradebtn pzs-tradebtn--buy' + (MAINTENANCE ? ' is-maint' : '') + '" data-pzs-trade="buy"' + (MAINTENANCE ? ' aria-disabled="true"' : '') + '>买入 <small>BUY</small></button>'
      + '<button type="button" class="pzs-tradebtn pzs-tradebtn--sell' + (MAINTENANCE ? ' is-maint' : '') + '" data-pzs-trade="sell"' + (MAINTENANCE ? ' aria-disabled="true"' : '') + '>卖出 <small>SELL</small></button>'
      + '</div></div>'
      + '<div class="pzs-chart-legend" id="pzs-chart-legend"></div>'
      + '<div class="pzs-chart-stage" id="pzs-chart-stage"></div>'
      + '<div class="pzs-sel-stats" id="pzs-sel-stats"></div>'
      + '</article>'
      + '<article class="pzs-card pzs-watch" aria-labelledby="pzs-watch-title">'
      + '<div class="pzs-card-head"><div><h3 class="pzs-card-title" id="pzs-watch-title">物品行情 <span class="pzs-en">ITEM QUOTES</span></h3>'
      + '<p class="pzs-card-sub">点击物品看 K 线；选中后用上方「买入 / 卖出」交易 · 每 2–4 秒刷新</p></div><span class="pzs-chip">' + ITEMS.length + ' 只</span></div>'
      + '<div class="pzs-cols" aria-hidden="true"><span>物品</span><span>现价(鼠币)</span><span>涨跌幅</span><span>成交量</span><span>走势</span><span></span></div>'
      + '<ul class="pzs-rows" id="pzs-wl-body">' + watchRowsHtml() + '</ul>'
      + '<div class="pzs-board-foot"><span>红涨绿跌 · 涨跌停 ±10%</span><span>行情为本地随机模拟 · 非真实市场数据</span></div>'
      + '</article>'
      + '</div><div class="pzs-col">'
      + '<article class="pzs-card pzs-sidecard pzs-obcard" aria-labelledby="pzs-ob-title">'
      + '<div class="pzs-card-head"><h3 class="pzs-card-title" id="pzs-ob-title">盘口 <span class="pzs-en">ORDER BOOK</span></h3><span class="pzs-ob-chip" id="pzs-ob-chip">五档</span></div>'
      + '<div class="pzs-ob-head" aria-hidden="true"><span>档位</span><span>价格(鼠币)</span><span>数量(份)</span></div>'
      + '<div id="pzs-ob-body"></div>'
      + '<p class="pzs-card-foot pzs-ob-foot" id="pzs-ob-foot"></p>'
      + '</article>'
      + '<article class="pzs-card pzs-sidecard pzs-holdings" aria-labelledby="pzs-holdings-title">'
      + '<div class="pzs-card-head"><h3 class="pzs-card-title" id="pzs-holdings-title">我的持仓 <span class="pzs-en">HOLDINGS</span> <span class="pzs-count" id="pzs-hold-count">0</span></h3><span class="pzs-card-note">红涨绿跌</span></div>'
      + '<div id="pzs-holdings-body"></div>'
      + '</article>'
      + '<article class="pzs-card pzs-sidecard pzs-orders" id="pzs-orders-card" aria-labelledby="pzs-orders-title" hidden>'
      + '<div class="pzs-card-head"><h3 class="pzs-card-title" id="pzs-orders-title">我的委托 <span class="pzs-en">OPEN ORDERS</span> <span class="pzs-count" id="pzs-order-count">0</span></h3><span class="pzs-card-note">限价单 · 可撤单</span></div>'
      + '<div id="pzs-orders-body"></div>'
      + '</article>'
      + '<article class="pzs-card pzs-sidecard pzs-news" aria-labelledby="pzs-news-title">'
      + '<div class="pzs-card-head"><h3 class="pzs-card-title" id="pzs-news-title">财经快讯 <span class="pzs-en">NEWS</span></h3><span class="pzs-card-note" id="pzs-news-count"></span></div>'
      + '<div class="pzs-news-list" id="pzs-news-list"></div>'
      + '<p class="pzs-card-foot">快讯为本地随机虚构，会加权影响关联物品的下一口报价，不构成投资建议。</p>'
      + '</article>'
      + '<article class="pzs-card pzs-sidecard pzs-rules" aria-labelledby="pzs-rules-title">'
      + '<div class="pzs-card-head"><h3 class="pzs-card-title" id="pzs-rules-title">交易须知 <span class="pzs-en">RULES</span></h3></div>'
      + '<ul class="pzs-rulelist">'
      + '<li><b>红涨绿跌</b>，涨跌停 ±10%（相对昨收）；封板方向无法成交并提示。</li>'
      + '<li>市价单按最新价成交；<b>限价单</b>挂单等待触价，可在「我的委托」撤单，挂单期间冻结资金/持仓。</li>'
      + '<li>手续费 0.1%（最低 0.01 鼠币）；T+0，买入后即可卖出。</li>'
      + '<li>新账户初始资金 3,000.00 鼠币；重置仅清空当前服，资金回到 3,000.00 鼠币。</li>'
      + '<li>每服 13 只物品股（含 PDA 银行股 SURV），<b>两服行情、资金、持仓、委托、快讯完全独立</b>；日 K 为 45 日模拟数据（含今日实时）。</li>'
      + '<li><b>PDA 联动</b>：SURV 是 Survivor PDA 模组 SURVIVOR.NET 银行股（金融/科技）；交易商、季度分红与任务行情都会影响它。</li>'
      + '<li>血十字二服 7×24 全天交易；宝贝一服按本地时间 09:30–11:30 / 13:00–15:00（工作日），其余时间休市。</li>'
      + '<li>纯属娱乐，虚拟货币，不涉及真实交易；行情与快讯均为本地随机生成的虚构内容。</li>'
      + '</ul></article>'
      + '</div></div></div>'
      + '<footer class="pzs-foot"><p class="pzs-disclaimer">' + ICON.info + '<span><strong>纯属娱乐，虚拟货币，不涉及真实交易。</strong> 本模块为双服务器模拟交易所：行情由随机游走、模拟盘口与虚构快讯生成，所有物品股价、指数与快讯均不构成任何投资建议；鼠币为虚拟货币。数据仅保存在本机浏览器（localStorage：pz_stock_&lt;服务器&gt;_&lt;账号&gt;，未登录为 guest，登录后按邮箱分账），切换服务器互不影响；点击「重置」仅清空当前服的持仓、委托与行情。</span></p>'
      + '<p class="pzs-meta"><span>诺克斯证券交易所 · 双服联市</span><span>红涨绿跌 · 涨跌停 ±10%</span><span>每 2–4 秒随机报价</span><span>双服独立 · 纯前端模拟</span></p></footer>'
      + '</div>';
  }

  /* ======================================================================
   * 局部 HTML 构建（选中物品 / 盘口 / 持仓 / 委托 / 快讯）
   * ==================================================================== */
  function selInfoHtml() {
    var st = STATES[ACTIVE]; var item = ITEM_BY_CODE[selectedStock]; var srv = SERVER_BY_ID[ACTIVE];
    var price = st.prices[selectedStock], pct = pctOf(st, selectedStock), d = dirOf(pct);
    var up = atLimitUp(st, selectedStock), dn = atLimitDown(st, selectedStock);
    return '<div class="pzs-sel-head"><div class="pzs-sel-id"><span class="pzs-item-emoji pzs-item-emoji--lg" aria-hidden="true">' + item.emoji + '</span>'
      + '<div><h3 id="pzs-chart-title">' + esc(item.name) + ' <span class="pzs-code">' + item.code + '</span>'
      + (up ? '<span class="pzs-limit-chip pzs-limit-chip--up">涨停</span>' : '') + (dn ? '<span class="pzs-limit-chip pzs-limit-chip--down">跌停</span>' : '') + '</h3>'
      + '<p class="pzs-sel-meta">' + esc(IS_EN ? item.en : item.name) + ' · ' + esc(item.cat) + '<span class="pzs-srv-pill">' + esc(srv.name) + '</span></p></div></div>'
      + '<div class="pzs-sel-quote"><b class="pzs-sel-price ' + dirClass(d) + '" data-pzs-sel-price>' + fmtMoney(price) + '</b>'
      + '<span class="pzs-stock-chg ' + dirClass(d) + '" data-pzs-sel-chg><span class="pzs-tri" aria-hidden="true">' + tri(d) + '</span><span>' + fmtSignedPct(pct) + '</span></span></div></div>'
      + (item.desc ? '<p class="pzs-sel-desc"><span aria-hidden="true">📟</span> ' + esc(item.desc) + '</p>' : '');
  }
  function selStatsHtml() {
    var st = STATES[ACTIVE]; var code = selectedStock; var item = ITEM_BY_CODE[code]; var ps = st.prices[code], pc = st.prevClose[code];
    var day = st.daily[code][DAY_COUNT - 1];
    var amp = pc > 0 ? r2((day.h - day.l) / pc * 100) : 0;
    var html = '<span>今开<b>' + fmtNum(day.o, 2) + '</b></span><span>最高<b>' + fmtNum(day.h, 2) + '</b></span><span>最低<b>' + fmtNum(day.l, 2) + '</b></span><span>昨收<b>' + fmtNum(pc, 2) + '</b></span>'
      + '<span>涨停<b class="pzs-up">' + fmtNum(limitUpOf(pc), 2) + '</b></span><span>跌停<b class="pzs-down">' + fmtNum(limitDownOf(pc), 2) + '</b></span>'
      + '<span>振幅<b>' + fmtNum(amp, 2) + '%</b></span><span>成交量<b>' + fmtVol(dayVolOf(st, code)) + '</b> 份</span><span>成交额<b>' + fmtAmount(dayAmountOf(st, code)) + '</b></span>';
    var news = latestNewsFor(st, code);
    if (news) {
      var active = news.ttl > 0;
      html += '<p class="pzs-sel-news ' + (active ? (news.dir > 0 ? 'pzs-news-up' : 'pzs-news-down') : 'is-off') + '"><span class="pzs-news-flag">' + (active ? (news.dir > 0 ? '利好' : '利空') + ' · 影响中' : '已消化') + '</span><span><b>快讯：</b>' + esc(news.text) + '</span></p>';
    }
    var sess = sessionInfo(ACTIVE);
    if (!sess.open) html += '<p class="pzs-sel-news is-off"><span class="pzs-news-flag">休市</span><span>当前休市（' + esc(sess.detail) + '），行情与交易暂停；可在「我的委托」撤单。</span></p>';
    return html;
  }
  /* 五档盘口：价格围绕最新价；涨停/跌停时对应一侧封板为空 */
  function orderBookData(st, code) {
    var price = st.prices[code]; var pc = st.prevClose[code];
    var up = atLimitUp(st, code), dn = atLimitDown(st, code);
    var step = price >= 100 ? 0.1 : (price >= 20 ? 0.05 : 0.01);
    var asks = [], bids = [];
    var i, lvl;
    if (up) {
      for (i = 0; i < 5; i++) bids.push({ label: '买' + (i + 1), price: limitUpOf(pc), qty: rint(9000, 24000) - i * 900 });
    } else if (dn) {
      for (i = 0; i < 5; i++) asks.push({ label: '卖' + (i + 1), price: limitDownOf(pc), qty: rint(9000, 24000) - i * 900 });
    } else {
      for (i = 0; i < 5; i++) {
        var ap = r2(Math.min(limitUpOf(pc), price + step * (i + 1))), bp = r2(Math.max(limitDownOf(pc), price - step * (i + 1)));
        asks.push({ label: '卖' + (i + 1), price: ap, qty: Math.max(12, Math.round(rint(30, 640) - i * 50 * Math.random())) });
        bids.push({ label: '买' + (i + 1), price: bp, qty: Math.max(12, Math.round(rint(30, 580) - i * 40 * Math.random())) });
      }
    }
    return { asks: asks, bids: bids, up: up, dn: dn, step: step };
  }
  function obRowsHtml(rows, side, maxQty, pc) {
    var out = [];
    for (var k = 0; k < rows.length; k++) {
      var i = side === 'ask' ? rows.length - 1 - k : k;
      var r = rows[i]; var pctv = dirOf((r.price - pc) / pc * 100);
      var w = Math.max(4, Math.min(100, Math.round(r.qty / maxQty * 100)));
      out.push('<div class="pzs-ob-row ' + (side === 'ask' ? 'is-ask' : 'is-bid') + '"><i class="pzs-ob-bar" style="width:' + w + '%"></i>'
        + '<span class="pzs-ob-lv">' + r.label + '</span><span class="pzs-ob-px ' + dirClass(pctv) + '">' + fmtNum(r.price, 2) + '</span><span class="pzs-ob-qty">' + fmtNum(r.qty, 0) + '</span></div>');
    }
    return out.join('');
  }
  function renderOrderbook() {
    if (!dom.obBody) return;
    var st = STATES[ACTIVE]; var code = selectedStock; var pc = st.prevClose[code]; var price = st.prices[code];
    var ob = orderBookData(st, code);
    var maxQty = 1;
    ob.asks.concat(ob.bids).forEach(function (r) { if (r.qty > maxQty) maxQty = r.qty; });
    var askHtml = ob.asks.length ? obRowsHtml(ob.asks, 'ask', maxQty, pc) : '<div class="pzs-ob-empty">涨停封板 · 卖盘为空</div>';
    var bidHtml = ob.bids.length ? obRowsHtml(ob.bids, 'bid', maxQty, pc) : '<div class="pzs-ob-empty">跌停封板 · 买盘为空</div>';
    var pct = pctOf(st, code); var d = dirOf(pct); var srv = SERVER_BY_ID[ACTIVE]; var sess = sessionInfo(ACTIVE);
    var midTag = ob.up ? '涨停封板' : (ob.dn ? '跌停封板' : (sess.open ? '最新价' : '休市 · 最新价'));
    dom.obBody.innerHTML = askHtml
      + '<div class="pzs-ob-mid"><b class="pzs-ob-last ' + dirClass(d) + '">' + fmtNum(price, 2) + '</b><small>' + (ob.up ? '涨停' : ob.dn ? '跌停' : '') + '</small>'
      + '<span class="pzs-ob-midtag">' + midTag + ' · <span class="' + dirClass(d) + '">' + fmtSignedPct(pct) + '</span></span></div>'
      + bidHtml;
    if (dom.obChip) {
      dom.obChip.className = 'pzs-ob-chip' + (ob.up ? ' is-up' : ob.dn ? ' is-down' : '');
      dom.obChip.textContent = ob.up ? '涨停封板' : (ob.dn ? '跌停封板' : '五档盘口');
    }
    if (dom.obFoot) dom.obFoot.innerHTML = '<span>涨停价 <b class="pzs-up">' + fmtMoney(limitUpOf(pc)) + '</b> · 跌停价 <b class="pzs-down">' + fmtMoney(limitDownOf(pc)) + '</b></span><span>档位价差 ' + fmtMoney(ob.step) + ' · 模拟盘口</span>';
  }
  function holdingsInnerHtml() {
    var st = STATES[ACTIVE];
    var held = [];
    for (var i = 0; i < ITEMS.length; i++) { var h = st.holdings[ITEMS[i].code]; if (h && h.qty > 0) held.push(ITEMS[i]); }
    if (!held.length) {
      return '<div class="pzs-empty"><span class="pzs-empty-icon">' + ICON.empty + '</span><b>还没有持仓 <span class="pzs-en">NO HOLDINGS</span></b>'
        + '<p>初始 3,000 鼠币已到账：点击物品看 K 线，用上方「买入」开启第一笔交易。先来一点罐头，或者囤点抗生素？</p></div>';
    }
    held.sort(function (a, b) { return st.holdings[b.code].qty * st.prices[b.code] - st.holdings[a.code].qty * st.prices[a.code]; });
    var out = ['<div class="pzs-holds">'];
    for (var k = 0; k < held.length; k++) {
      var s = held[k]; var hh = st.holdings[s.code]; var price = st.prices[s.code];
      var pnl = r2(hh.qty * price - hh.cost); var pnlPct = hh.cost > 0 ? pnl / hh.cost * 100 : 0;
      var frozen = (st.frozenQty && st.frozenQty[s.code]) || 0;
      out.push('<div class="pzs-hold" data-pzs-hold="' + s.code + '">'
        + '<div class="pzs-hold-head"><span class="pzs-hold-emoji" aria-hidden="true">' + s.emoji + '</span><b class="pzs-hold-name">' + esc(s.name) + '</b><span class="pzs-hold-code">' + s.code + '</span>'
        + (frozen > 0 ? '<span class="pzs-frozen-tag">冻结 ' + frozen + '</span>' : '')
        + '<span class="pzs-hold-qty">' + fmtNum(hh.qty, 0) + ' 份</span>'
        + '<button type="button" class="pzs-sell-mini' + (MAINTENANCE ? ' is-maint' : '') + '" data-pzs-sell="' + s.code + '"' + (MAINTENANCE ? ' aria-disabled="true"' : '') + '>卖出</button></div>'
        + '<div class="pzs-hold-grid">'
        + '<div><span>成本</span><b>' + fmtMoney(hh.cost / hh.qty) + '</b></div>'
        + '<div><span>现价</span><b data-pzs-h-price>' + fmtMoney(price) + '</b></div>'
        + '<div><span>盈亏</span><b data-pzs-h-pnl class="' + toneClass(pnl) + '">' + fmtSignedMoney(pnl) + '</b><i data-pzs-h-pct class="' + toneClass(pnlPct) + '">' + fmtSignedPct(pnlPct) + '</i></div>'
        + '</div></div>');
    }
    out.push('</div><p class="pzs-card-foot">成本价含买入手续费；盈亏按最新价估算，未扣卖出费用。冻结中的持仓仍计入市值与盈亏。</p>');
    return out.join('');
  }
  function renderHoldings() {
    if (!dom.holdingsBody) return;
    var st = STATES[ACTIVE]; var n = 0;
    for (var i = 0; i < ITEMS.length; i++) { var h = st.holdings[ITEMS[i].code]; if (h && h.qty > 0) n++; }
    dom.holdingsBody.innerHTML = holdingsInnerHtml();
    if (dom.holdCount) dom.holdCount.textContent = String(n);
  }
  function renderOrders() {
    if (!dom.ordersCard || !dom.ordersBody) return;
    var st = STATES[ACTIVE]; var list = st.orders || [];
    if (!list.length) { dom.ordersCard.hidden = true; dom.ordersBody.innerHTML = ''; if (dom.orderCount) dom.orderCount.textContent = '0'; return; }
    dom.ordersCard.hidden = false;
    if (dom.orderCount) dom.orderCount.textContent = String(list.length);
    var out = [];
    for (var i = list.length - 1; i >= 0; i--) {
      var o = list[i]; var item = ITEM_BY_CODE[o.code];
      out.push('<div class="pzs-order" data-pzs-order="' + esc(String(o.id)) + '">'
        + '<div class="pzs-order-head"><span class="pzs-order-side ' + (o.side === 'buy' ? 'is-buy' : 'is-sell') + '">' + (o.side === 'buy' ? '买入' : '卖出') + '</span>'
        + '<span class="pzs-order-name">' + item.emoji + ' ' + esc(item.name) + ' <em>' + o.code + '</em></span><span class="pzs-order-qty">' + fmtNum(o.qty, 0) + ' 份</span>'
        + '<button type="button" class="pzs-cancel' + (MAINTENANCE ? ' is-maint' : '') + '" data-pzs-cancel="' + esc(String(o.id)) + '" aria-label="撤单：' + (o.side === 'buy' ? '买入' : '卖出') + ' ' + fmtNum(o.qty, 0) + ' 份 ' + esc(item.name) + '"' + (MAINTENANCE ? ' aria-disabled="true"' : '') + '>撤单</button></div>'
        + '<div class="pzs-order-meta"><span>限价 <b>' + fmtMoney(o.limit) + '</b></span>'
        + (o.side === 'buy' ? '<span>冻结资金 <b>' + fmtMoney(o.reserve) + '</b></span>' : '<span>冻结持仓 <b>' + fmtNum(o.qty, 0) + ' 份</b></span>')
        + '<span>现价触及限价即成交</span></div></div>');
    }
    dom.ordersBody.innerHTML = '<div class="pzs-orders-list">' + out.join('') + '</div>';
  }
  function renderNews() {
    if (!dom.newsList) return;
    var st = STATES[ACTIVE]; var list = st.news || [];
    var activeCnt = 0; for (var i = 0; i < list.length; i++) if (list[i].ttl > 0) activeCnt++;
    if (dom.newsCount) dom.newsCount.textContent = list.length + ' 条 · ' + activeCnt + ' 条影响中';
    var out = [];
    for (var k = list.length - 1; k >= 0; k--) {
      var n = list[k]; var item = ITEM_BY_CODE[n.code]; var active = n.ttl > 0;
      out.push('<div class="pzs-news-item' + (active ? ' is-active' : ' is-done') + (n.dir > 0 ? ' is-up' : ' is-down') + '">'
        + '<div class="pzs-news-top"><span class="pzs-news-tag pzs-news-tag--' + (n.dir > 0 ? 'up' : 'down') + '">' + (n.dir > 0 ? '利好' : '利空') + '</span>'
        + '<span class="pzs-news-item-name">' + item.emoji + ' ' + esc(item.name) + ' <em>' + n.code + '</em></span>'
        + '<span class="pzs-news-state">' + (active ? '影响中' : '已消化') + '</span></div>'
        + '<p class="pzs-news-text">' + esc(n.text) + '</p></div>');
    }
    dom.newsList.innerHTML = out.join('');
  }
  function cacheDom() {
    var q = function (sel) { return $(sel, sectionEl); };
    dom.session = q('#pzs-session'); dom.sessionText = q('#pzs-session-text'); dom.sessionSub = q('#pzs-session-sub');
    dom.indexPoints = q('#pzs-index-points'); dom.indexDelta = q('#pzs-index-delta'); dom.indexTime = q('#pzs-index-time');
    dom.indexSpark = q('#pzs-index-spark'); dom.indexHl = q('#pzs-index-hl'); dom.breadth = q('#pzs-breadth'); dom.turnover = q('#pzs-turnover');
    dom.cash = q('#pzs-cash'); dom.total = q('#pzs-total'); dom.ret = q('#pzs-ret'); dom.mv = q('#pzs-mv'); dom.unreal = q('#pzs-unreal');
    dom.realized = q('#pzs-realized'); dom.frozen = q('#pzs-frozen'); dom.fees = q('#pzs-fees'); dom.tradesEl = q('#pzs-trades');
    dom.selInfo = q('#pzs-sel-info'); dom.selStats = q('#pzs-sel-stats'); dom.chartStage = q('#pzs-chart-stage'); dom.chartLegend = q('#pzs-chart-legend');
    dom.chartTabs = sectionEl.querySelectorAll('[data-pzs-chart]');
    dom.tradeBtns = sectionEl.querySelectorAll('[data-pzs-trade]');
    dom.obBody = q('#pzs-ob-body'); dom.obChip = q('#pzs-ob-chip'); dom.obFoot = q('#pzs-ob-foot');
    dom.newsList = q('#pzs-news-list'); dom.newsCount = q('#pzs-news-count');
    dom.holdingsBody = q('#pzs-holdings-body'); dom.holdCount = q('#pzs-hold-count');
    dom.ordersCard = q('#pzs-orders-card'); dom.ordersBody = q('#pzs-orders-body'); dom.orderCount = q('#pzs-order-count');
    dom.storageWarn = q('#pzs-storage-warn');
    dom.rows = {};
    var rows = sectionEl.querySelectorAll('[data-pzs-wl]');
    for (var i = 0; i < rows.length; i++) {
      var b = rows[i]; var code = b.getAttribute('data-pzs-wl');
      dom.rows[code] = {
        root: b, price: b.querySelector('[data-pzs-wl-price]'), chg: b.querySelector('[data-pzs-wl-chg]'),
        vol: b.querySelector('[data-pzs-wl-vol]'), spark: b.querySelector('[data-pzs-wl-spark]'), news: b.querySelector('[data-pzs-wl-news]')
      };
    }
    dom.serverTabs = sectionEl.querySelectorAll('[data-pzs-server]');
  }

  /* ======================================================================
   * 数字动画 / 闪色
   * ==================================================================== */
  function animateNumber(el, from, to, fmt, dur) {
    if (!el) return;
    from = toNum(from, to); to = toNum(to, 0);
    if (REDUCED || !isFinite(from) || !isFinite(to) || Math.abs(to - from) < 0.005) { el.textContent = fmt(to); return; }
    var token = (el.__pzsAnimToken || 0) + 1; el.__pzsAnimToken = token;
    var start = null;
    function frame(ts) {
      if (el.__pzsAnimToken !== token) return;
      if (start === null) start = ts;
      var t = Math.min(1, (ts - start) / (dur || 480));
      var e = 1 - Math.pow(1 - t, 3);
      el.textContent = fmt(from + (to - from) * e);
      if (t < 1) raf(frame);
    }
    raf(frame);
  }
  function flash(el, dir, dur) {
    if (!el || REDUCED || dir === 0 || !el.animate) return;
    var c = dir > 0 ? '255,59,48' : '52,199,89';
    try { el.animate([{ backgroundColor: 'rgba(' + c + ',.15)' }, { backgroundColor: 'rgba(' + c + ',0)' }], { duration: dur || 700, easing: 'ease-out' }); } catch (e) { /* ignore */ }
  }
  function pop(el, dir) {
    if (!el || REDUCED || !el.animate) return;
    try { el.animate([{ transform: 'scale(1.06)' }, { transform: 'scale(1)' }], { duration: 320, easing: 'cubic-bezier(.22,.61,.36,1)' }); } catch (e) { /* ignore */ }
  }
  function setTone(el, n) { if (!el) return; el.classList.remove('pzs-up', 'pzs-down', 'pzs-flat'); el.classList.add(toneClass(n)); }

  /* ======================================================================
   * 局部刷新
   * ==================================================================== */
  function refreshSessionUi() {
    var sess = sessionInfo(ACTIVE);
    if (dom.session) dom.session.classList.toggle('is-closed', !sess.open);
    if (dom.sessionText) dom.sessionText.textContent = sess.label;
    if (dom.sessionSub) dom.sessionSub.textContent = sess.sub;
    if (dom.serverTabs) {
      for (var i = 0; i < dom.serverTabs.length; i++) {
        var t = dom.serverTabs[i]; var on = t.getAttribute('data-pzs-server') === ACTIVE;
        t.setAttribute('aria-selected', on ? 'true' : 'false'); t.setAttribute('tabindex', on ? '0' : '-1');
      }
    }
    if (dom.tradeBtns) {
      for (var k = 0; k < dom.tradeBtns.length; k++) dom.tradeBtns[k].classList.toggle('is-off', !sess.open);
    }
  }

  function updateIndexUi(before) {
    var st = STATES[ACTIVE]; var a = accountInfo(st); var t = totalsOf(st);
    var dir = dirOf(st.indexPct); var pts = r2(st.index - st.indexPrevClose);
    animateNumber(dom.indexPoints, before ? before.index : st.index, st.index, fmtNum2, 520);
    if (dom.indexDelta) { dom.indexDelta.className = 'pzs-index-delta ' + dirClass(dir); dom.indexDelta.innerHTML = deltaInner(pts, st.indexPct); }
    flash(dom.indexPoints, dir, 800); pop(dom.indexDelta, dir);
    if (dom.indexTime) dom.indexTime.textContent = '更新于 ' + fmtTime(st.updatedAt);
    if (dom.indexHl) dom.indexHl.innerHTML = indexHlHtml(st);
    if (dom.indexSpark) { dom.indexSpark.className = 'pzs-index-chart ' + dirClass(dir); dom.indexSpark.innerHTML = sparkHtml(st.indexHistory.slice(-48), dir, 560, 150, 12, true); }
    if (dom.breadth) dom.breadth.innerHTML = breadthHtml(st);
    if (dom.turnover) dom.turnover.innerHTML = turnoverHtml(st);
  }
  function refreshAccountUi(before) {
    var a = accountInfo(STATES[ACTIVE]);
    var b = before || { availableCash: a.availableCash, total: a.total, mv: a.mv, unreal: a.unreal, realized: a.realized, frozenCash: a.frozenCash, fees: a.fees, ret: a.ret };
    animateNumber(dom.cash, b.availableCash, a.availableCash, fmtNum2, 460);
    animateNumber(dom.total, b.total, a.total, fmtMoney, 500);
    animateNumber(dom.mv, b.mv, a.mv, fmtMoney, 500);
    animateNumber(dom.unreal, b.unreal, a.unreal, fmtSignedMoney, 500);
    animateNumber(dom.realized, b.realized, a.realized, fmtSignedMoney, 500);
    animateNumber(dom.frozen, b.frozenCash, a.frozenCash, fmtMoney, 500);
    animateNumber(dom.fees, b.fees, a.fees, fmtMoney, 500);
    animateNumber(dom.ret, b.ret, a.ret, fmtSignedPct, 500);
    if (dom.tradesEl) dom.tradesEl.textContent = fmtNum(a.trades, 0);
    setTone(dom.unreal, a.unreal); setTone(dom.realized, a.realized); setTone(dom.ret, a.ret);
  }
  function updateWatchlistUi(before) {
    var st = STATES[ACTIVE];
    for (var i = 0; i < ITEMS.length; i++) {
      var item = ITEMS[i]; var code = item.code; var r = dom.rows[code]; if (!r) continue;
      var price = st.prices[code]; var pct = pctOf(st, code); var d = dirOf(pct);
      var oldPrice = before && before.prices[code] != null ? before.prices[code] : price;
      animateNumber(r.price, oldPrice, price, fmtMoney, 440);
      if (r.chg) { r.chg.className = 'pzs-wl-chg ' + dirClass(d); r.chg.innerHTML = '<span class="pzs-tri" aria-hidden="true">' + tri(d) + '</span><span>' + fmtSignedPct(pct) + '</span>'; }
      if (r.spark) r.spark.innerHTML = sparkHtml(st.intraday[code].slice(-24), d, 60, 24, 3, false);
      if (r.vol) r.vol.textContent = fmtVol(dayVolOf(st, code));
      if (r.news) {
        var news = activeNewsFor(st, code);
        if (news) { r.news.hidden = false; r.news.className = 'pzs-wl-news ' + (news.dir > 0 ? 'is-up' : 'is-down'); r.news.textContent = news.dir > 0 ? '利好' : '利空'; }
        else { r.news.hidden = true; r.news.textContent = ''; }
      }
      flash(r.price, d, 700);
    }
  }
  function updateHoldingsLive(before) {
    if (!dom.holdingsBody) return;
    var st = STATES[ACTIVE];
    var nodes = dom.holdingsBody.querySelectorAll('[data-pzs-hold]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i]; var code = el.getAttribute('data-pzs-hold'); var h = st.holdings[code]; if (!h || !(h.qty > 0)) continue;
      var price = st.prices[code]; var oldPrice = before && before.prices[code] != null ? before.prices[code] : price;
      var pnl = r2(h.qty * price - h.cost), oldPnl = r2(h.qty * oldPrice - h.cost);
      var pnlPct = h.cost > 0 ? (pnl / h.cost) * 100 : 0, oldPct = h.cost > 0 ? (oldPnl / h.cost) * 100 : 0;
      var pEl = el.querySelector('[data-pzs-h-price]'), pnlEl = el.querySelector('[data-pzs-h-pnl]'), pctEl = el.querySelector('[data-pzs-h-pct]');
      animateNumber(pEl, oldPrice, price, fmtMoney, 460);
      animateNumber(pnlEl, oldPnl, pnl, fmtSignedMoney, 500);
      animateNumber(pctEl, oldPct, pnlPct, fmtSignedPct, 500);
      setTone(pnlEl, pnl); setTone(pctEl, pnlPct);
    }
  }
  function renderSelectedInfo() {
    if (dom.selInfo) dom.selInfo.innerHTML = selInfoHtml();
    if (dom.selStats) dom.selStats.innerHTML = selStatsHtml();
  }
  function updateActiveMarketUi(before, fills) {
    var st = STATES[ACTIVE];
    updateIndexUi(before);
    refreshAccountUi(before);
    updateWatchlistUi(before);
    renderSelectedInfo();
    renderOrderbook();
    renderNews();
    if (fills && fills.length) { renderHoldings(); renderOrders(); } else { updateHoldingsLive(before); }
    renderOrdersSafeCount();
    drawChart();
    refreshSessionUi();
    localizeSection();
    // 弹层开着时实时刷新报价/金额/可用数量，避免挂单或成交按过期价格计算
    refreshTradeLive();
  }
  function renderOrdersSafeCount() {
    // 无成交时委托数量不变；成交时 renderOrders 已调用。这里仅保证卡片显隐/计数在页面切换等场景一致。
    if (!dom.ordersCard) return;
    var list = STATES[ACTIVE].orders || [];
    if (!list.length) { dom.ordersCard.hidden = true; if (dom.orderCount) dom.orderCount.textContent = '0'; }
    else { dom.ordersCard.hidden = false; if (dom.orderCount) dom.orderCount.textContent = String(list.length); }
  }
  function applyOrderChange(before) {
    refreshAccountUi(before);
    renderHoldings();
    renderOrders();
    localizeSection();
  }

  /* ======================================================================
   * 行情时钟
   * ==================================================================== */
  function scheduleTick() {
    if (tickTimer) { clearTimeout(tickTimer); tickTimer = null; }
    tickTimer = setTimeout(function () {
      var changed = syncOpenState();
      if (!changed || !modalEl || modalEl.hidden) {
        // 若 syncOpenState 已触发 renderAll，也继续推进最新状态
        tickAll();
      } else {
        tickAll();
      }
    }, TICK_MIN + Math.random() * (TICK_MAX - TICK_MIN));
  }
  function syncOpenState() {
    var any = false;
    for (var i = 0; i < SERVER_LIST.length; i++) {
      var srv = SERVER_LIST[i]; var o = sessionInfo(srv.id).open;
      if (openCache[srv.id] !== undefined && openCache[srv.id] !== o) any = true;
      openCache[srv.id] = o;
    }
    if (!any) return false;
    if (modalEl && !modalEl.hidden) { pendingRerender = true; refreshTradeLive(); return false; }
    renderAll();
    return true;
  }
  function expireNews(st) {
    var i;
    for (i = 0; i < st.news.length; i++) if (st.news[i].ttl > 0) st.news[i].ttl--;
    st.newsCountdown = (st.newsCountdown == null ? 3 : st.newsCountdown) - 1;
    if (st.newsCountdown <= 0) {
      var used = {}; for (i = 0; i < st.news.length; i++) used[st.news[i].text] = true;
      var item = makeNewsItem(st, used); st.news.push(item);
      while (st.news.length > NEWS_MAX) st.news.shift();
      st.newsCountdown = rint(3, 5);
      return item;
    }
    return null;
  }
  function fillOrders(sid) {
    if (MAINTENANCE) return [];   // 维护期间暂停撮合成交；已有委托保留，恢复后再检查触价
    var st = STATES[sid]; var fills = []; var remain = [];
    for (var i = 0; i < st.orders.length; i++) {
      var o = st.orders[i]; var price = st.prices[o.code];
      var hit = o.side === 'buy' ? price <= o.limit + 1e-9 : price >= o.limit - 1e-9;
      if (!hit) { remain.push(o); continue; }
      if (o.side === 'buy') {
        var amount = r2(o.qty * price), fee = Math.max(MIN_FEE, r2(amount * FEE_RATE)), total = r2(amount + fee);
        // 冻结资金按限价预扣；实际成交价 ≤ 限价，总额不会超过冻结额
        var h = st.holdings[o.code]; if (!h) h = st.holdings[o.code] = { qty: 0, cost: 0 };
        h.qty += o.qty; h.cost = r2(h.cost + total);
        st.cash = r2(st.cash - total);
        st.fees = r2(st.fees + fee); st.trades += 1;
        fills.push({ side: 'buy', code: o.code, qty: o.qty, price: price, total: total, fee: fee, orderId: o.id });
      } else {
        var h2 = st.holdings[o.code];
        if (!h2 || h2.qty < o.qty) { continue; } // 数据异常则放弃该委托（frozen 重算会释放）
        var amt = r2(o.qty * price), fe = Math.max(MIN_FEE, r2(amt * FEE_RATE)), proceeds = r2(amt - fe);
        var cp = o.qty === h2.qty ? h2.cost : r2(h2.cost * o.qty / h2.qty);
        var pnl = r2(proceeds - cp);
        h2.qty -= o.qty; if (h2.qty <= 0) delete st.holdings[o.code]; else h2.cost = Math.max(0, r2(h2.cost - cp));
        st.cash = r2(st.cash + proceeds); st.realized = r2(st.realized + pnl);
        st.fees = r2(st.fees + fe); st.trades += 1;
        fills.push({ side: 'sell', code: o.code, qty: o.qty, price: price, total: proceeds, fee: fe, orderId: o.id });
      }
    }
    if (fills.length) { st.orders = remain; recomputeFrozen(st); }
    return fills;
  }
  function tickServer(sid, st) {
    var cfg = SERVER_CFG[sid]; var i;
    var newNews = expireNews(st);
    var changes = [];
    for (i = 0; i < ITEMS.length; i++) {
      var code = ITEMS[i].code; var oldP = st.prices[code];
      var np = nextPrice(st, sid, code);
      st.prices[code] = np; changes.push({ code: code, old: oldP, price: np });
      var arr = st.daily[code]; var last = arr[arr.length - 1];
      last.c = np; if (np > last.h) last.h = np; if (np < last.l) last.l = np;
      var s = cfg.items[code];
      var addVol = Math.max(1, Math.round((300 + Math.random() * 1600) * (s.vol / 0.6)));
      last.v += addVol;
      var ia = st.intraday[code], iv = st.intradayVol[code];
      ia.push(np); iv.push(addVol);
      if (ia.length > MAX_INTRADAY) { ia.shift(); iv.shift(); }
      st.intraday[code] = ia; st.intradayVol[code] = iv;
    }
    st.index = indexOf(st, st.prices);
    st.indexHistory.push(st.index); if (st.indexHistory.length > MAX_INTRADAY) st.indexHistory.shift();
    st.indexPct = r2((st.index / st.indexPrevClose - 1) * 100);
    st.indexHigh = Math.max(st.indexHigh, st.index); st.indexLow = Math.min(st.indexLow, st.index);
    st.updatedAt = Date.now();
    var fills = fillOrders(sid);
    saveServer(sid);
    return fills;
  }
  function tickAll() {
    var activeBefore = null, activeFills = null;
    for (var i = 0; i < SERVER_LIST.length; i++) {
      var srv = SERVER_LIST[i]; var sid = srv.id;
      if (!sessionInfo(sid).open) continue;
      var st = STATES[sid]; var before = snapshotServer(st);
      var fills = tickServer(sid, st);
      if (sid === ACTIVE) { activeBefore = before; activeFills = fills; }
    }
    if (activeBefore) {
      updateActiveMarketUi(activeBefore, activeFills);
      if (activeFills && activeFills.length) announceFills(activeFills);
    }
    scheduleTick();
  }
  function announceFills(fills) {
    var parts = [];
    for (var i = 0; i < Math.min(2, fills.length); i++) {
      var f = fills[i]; var item = ITEM_BY_CODE[f.code];
      parts.push('委托成交：' + (f.side === 'buy' ? '买入' : '卖出') + ' ' + fmtNum(f.qty, 0) + ' 份 ' + item.name + ' @ ' + fmtMoney(f.price));
    }
    if (fills.length > 2) parts.push('等 ' + fills.length + ' 笔');
    toast(parts.join('；'));
  }

  /* ======================================================================
   * 交易：报价 / 预览 / 下单 / 撤单
   * ==================================================================== */
  function defaultLimit(code, side) {
    var st = STATES[ACTIVE]; var price = st.prices[code]; var lu = limitUpOf(st.prevClose[code]), ld = limitDownOf(st.prevClose[code]);
    var lim = side === 'buy' ? r2(price * 0.99) : r2(price * 1.01);
    return clamp(lim, ld, lu);
  }
  function defaultQty(code, side, orderType, limitStr) {
    var st = STATES[ACTIVE]; var price = st.prices[code];
    if (side === 'sell') { var aq = availableQty(st, code); return aq > 0 ? 1 : 0; }
    var lim = toNum(limitStr, NaN); var eff = (orderType === 'limit' && isFinite(lim) && lim > 0) ? lim : price;
    return maxAffordable(availableCash(st), eff) > 0 ? 1 : 0;
  }
  function quoteTrade() {
    if (!trade) return null;
    var st = STATES[ACTIVE]; var srv = SERVER_BY_ID[ACTIVE]; var item = ITEM_BY_CODE[trade.code]; if (!item) return null;
    var code = trade.code; var side = trade.side === 'sell' ? 'sell' : 'buy'; var orderType = trade.orderType === 'limit' ? 'limit' : 'market';
    var price = st.prices[code], pc = st.prevClose[code]; var lu = limitUpOf(pc), ld = limitDownOf(pc);
    var up = atLimitUp(st, code), dn = atLimitDown(st, code);
    var sess = sessionInfo(ACTIVE);
    var qtyEl = tradeContentEl ? tradeContentEl.querySelector('#pzs-qty') : null;
    var qty = parseQty(qtyEl ? qtyEl.value : trade.qty);
    var limit = NaN, limitRaw = '', limitErr = '';
    if (orderType === 'limit') {
      var limEl = tradeContentEl ? tradeContentEl.querySelector('#pzs-limit-price') : null;
      limitRaw = limEl ? String(limEl.value) : String(trade.limit || '');
      limit = toNum(limitRaw, NaN);
      if (limitRaw.trim() === '' || !isFinite(limit) || !(limit > 0)) limitErr = '请输入有效的限价。';
      else {
        limit = r2(limit);
        if (limit < ld - 0.0001 || limit > lu + 0.0001) limitErr = '限价需在跌停价 ' + fmtMoney(ld) + ' 与涨停价 ' + fmtMoney(lu) + ' 之间。';
      }
    }
    var pending = false, execPrice = price;
    if (orderType === 'limit' && !limitErr) {
      if ((side === 'buy' && limit < price - 1e-9) || (side === 'sell' && limit > price + 1e-9)) { pending = true; execPrice = limit; }
    }
    var heldH = st.holdings[code]; var held = heldH ? heldH.qty : 0; var frozen = (st.frozenQty && st.frozenQty[code]) || 0;
    var aq = Math.max(0, held - frozen); var ac = availableCash(st);
    var maxBuy = maxAffordable(ac, execPrice); var maxSell = aq;
    var amount = r2(qty * execPrice); var fee = qty > 0 ? Math.max(MIN_FEE, r2(amount * FEE_RATE)) : 0;
    var total = side === 'buy' ? r2(amount + fee) : r2(amount - fee);
    var costPortion = 0, pnl = 0, error = '';
    if (MAINTENANCE) error = IS_EN ? '🛠 Knox Exchange is under maintenance: trading is paused.' : '🛠 诺克斯股市维护中：暂不开放买卖，行情仍可查看。';
    else if (!sess.open) error = '当前休市（' + sess.detail + '），暂不能交易。';
    else if (orderType === 'limit' && limitErr) error = limitErr;
    else if (side === 'buy' && up) error = '已涨停封板，暂无卖盘，无法买入。';
    else if (side === 'sell' && dn) error = '已跌停封板，暂无买盘，无法卖出。';
    else if (side === 'buy') {
      if (qty <= 0) error = maxBuy <= 0 ? '可用资金不足，暂时买不起 1 份。' : '请输入要买入的数量（1 份起）。';
      else if (qty > maxBuy) error = '最多可买 ' + fmtNum(maxBuy, 0) + ' 份，可用资金不足。';
      else if (total > ac + 1e-9) error = '可用资金不足，还差 ' + fmtMoney(Math.max(0, total - ac)) + '。';
    } else {
      if (held <= 0) error = '你还没有持有 ' + item.name + '，暂时无法卖出。';
      else if (frozen > 0 && aq <= 0) error = '持仓已全部冻结在卖单中，可先到「我的委托」撤单。';
      else if (qty <= 0) error = '请输入要卖出的数量（1 份起）。';
      else if (qty > aq) error = '最多可卖 ' + fmtNum(aq, 0) + ' 份' + (frozen > 0 ? '（另有 ' + fmtNum(frozen, 0) + ' 份冻结）' : '') + '。';
      else { costPortion = qty === held ? heldH.cost : r2(heldH.cost * qty / held); pnl = r2(total - costPortion); }
    }
    if (!isFinite(total) || !isFinite(amount)) { if (!error) error = '金额超出可处理范围。'; }
    return {
      code: code, item: item, side: side, orderType: orderType, qty: qty, price: price, prevClose: pc, limitUp: lu, limitDown: ld,
      limit: limit, limitRaw: limitRaw, limitErr: limitErr, pending: pending, marketable: orderType === 'limit' && !limitErr && !pending,
      execPrice: execPrice, atUp: up, atDown: dn, amount: amount, fee: fee, total: total, pnl: pnl, costPortion: costPortion,
      held: held, frozen: frozen, availQty: aq, availCash: ac, maxBuy: maxBuy, maxSell: maxSell,
      error: error, ok: !error, open: sess.open, session: sess
    };
  }
  function setTradeText(sel, text) { var el = tradeContentEl ? tradeContentEl.querySelector(sel) : null; if (el) el.textContent = text; }
  function updateTradePreview() {
    var q = quoteTrade(); if (!q || !tradeContentEl) return;
    var pending = q.pending, side = q.side;
    // 报价区
    var pel = tradeContentEl.querySelector('[data-pzs-t-price]'); var pelOld = tradeContentEl.querySelector('[data-pzs-t-prev]');
    if (pel) { pel.textContent = fmtMoney(q.price); pel.className = 'pzs-trade-price ' + toneClass(pctOf(STATES[ACTIVE], q.code)); }
    if (pelOld) pelOld.textContent = '昨收 ' + fmtNum(q.prevClose, 2) + ' · 涨停 ' + fmtNum(q.limitUp, 2) + ' / 跌停 ' + fmtNum(q.limitDown, 2);
    var cel = tradeContentEl.querySelector('[data-pzs-t-chg]');
    if (cel) { var pct = pctOf(STATES[ACTIVE], q.code); var dd = dirOf(pct); cel.className = 'pzs-trade-chg ' + dirClass(dd); cel.innerHTML = '<span class="pzs-tri" aria-hidden="true">' + tri(dd) + '</span><span>' + fmtSignedPct(pct) + '</span>'; }
    // 可用/最大
    setTradeText('[data-pzs-t-max]', side === 'buy' ? ('可用 ' + fmtMoney(q.availCash)) : ('可卖 ' + fmtNum(q.availQty, 0) + ' 份' + (q.frozen > 0 ? '（冻结 ' + fmtNum(q.frozen, 0) + '）' : '')));
    setTradeText('[data-pzs-t-hint]', side === 'buy' ? ('最多可买 ' + fmtNum(q.maxBuy, 0) + ' 份') : ('最多可卖 ' + fmtNum(q.maxSell, 0) + ' 份'));
    // 摘要
    setTradeText('[data-pzs-sum-amt-label]', pending ? '挂单金额（按限价）' : '成交金额');
    setTradeText('[data-pzs-sum-amount]', fmtMoney(q.amount));
    setTradeText('[data-pzs-sum-fee]', fmtMoney(q.fee));
    setTradeText('[data-pzs-sum-total]', fmtMoney(q.total));
    setTradeText('[data-pzs-sum-label]', pending ? (side === 'buy' ? '预计冻结' : '预计到账（按限价）') : (side === 'buy' ? '合计扣款' : '预计到账'));
    var pnlRow = tradeContentEl.querySelector('[data-pzs-sum-pnl-row]');
    if (pnlRow) {
      var showPnl = side === 'sell' && q.ok;
      pnlRow.hidden = !showPnl;
      if (showPnl) { var pnlEl = tradeContentEl.querySelector('[data-pzs-sum-pnl]'); if (pnlEl) { pnlEl.textContent = fmtSignedMoney(q.pnl); pnlEl.className = toneClass(q.pnl); } }
    }
    // 提示
    var note = tradeContentEl.querySelector('[data-pzs-order-note]');
    if (note) {
      var nt = '';
      if (q.orderType === 'limit' && !q.limitErr) {
        if (pending) nt = '现价 ' + fmtMoney(q.price) + ' 尚未触及限价，提交后挂单等待成交；可随时在「我的委托」撤单。';
        else nt = '限价可立即成交，将按现价 ' + fmtMoney(q.price) + ' 成交。';
      }
      note.textContent = nt; note.hidden = !nt;
    }
    var msg = tradeContentEl.querySelector('[data-pzs-t-msg]');
    if (msg) msg.textContent = q.error || '';
    var submit = tradeContentEl.querySelector('[data-pzs-submit]');
    if (submit) {
      submit.disabled = !q.ok;
      if (pending) submit.textContent = q.ok ? ('挂单' + (side === 'buy' ? '买入' : '卖出') + (side === 'buy' ? ' · 冻结 ' + fmtMoney(q.total) : ' · 冻结 ' + fmtNum(q.qty, 0) + ' 份')) : ('挂单' + (side === 'buy' ? '买入' : '卖出'));
      else submit.textContent = q.ok ? (side === 'buy' ? '确认买入 · ' + fmtMoney(q.total) : '确认卖出 · 到账 ' + fmtMoney(q.total)) : (side === 'buy' ? '确认买入' : '确认卖出');
    }
    if (IS_EN) localize(tradeContentEl);
  }
  function refreshTradeLive() {
    if (!trade || modalMode !== 'trade' || !tradeContentEl) return;
    updateTradePreview();
  }
  function tradeModalHtml() {
    var st = STATES[ACTIVE]; var item = ITEM_BY_CODE[trade.code]; var price = st.prices[trade.code]; var pct = pctOf(st, trade.code); var d = dirOf(pct);
    var side = trade.side; var orderType = trade.orderType === 'limit' ? 'limit' : 'market';
    var allLabel = side === 'buy' ? '全仓' : '全部';
    var limitVal = orderType === 'limit' ? String(trade.limit || '') : '';
    return '<div class="pzs-trade-head"><div class="pzs-trade-id"><span class="pzs-item-emoji pzs-item-emoji--lg" aria-hidden="true">' + item.emoji + '</span>'
      + '<div><h3 id="pzs-trade-title">' + esc(item.name) + ' <span class="pzs-code">' + item.code + '</span></h3><small>' + esc(IS_EN ? item.en : item.name) + ' · ' + esc(item.cat) + ' · ' + esc(SERVER_BY_ID[ACTIVE].name) + '</small></div></div>'
      + '<button type="button" class="pzs-icon-btn" data-pzs-close aria-label="关闭交易弹层">' + ICON.close + '</button></div>'
      + '<div class="pzs-trade-quote"><div><span class="pzs-trade-qlabel">最新价 <span class="pzs-en">LAST</span></span><b class="pzs-trade-price" data-pzs-t-price>' + fmtMoney(price) + '</b></div>'
      + '<div class="pzs-trade-sideq"><span class="pzs-trade-chg ' + dirClass(d) + '" data-pzs-t-chg><span class="pzs-tri" aria-hidden="true">' + tri(d) + '</span><span>' + fmtSignedPct(pct) + '</span></span>'
      + '<span class="pzs-trade-limits" data-pzs-t-prev>昨收 ' + fmtNum(st.prevClose[trade.code], 2) + ' · 涨停 ' + fmtNum(limitUpOf(st.prevClose[trade.code]), 2) + ' / 跌停 ' + fmtNum(limitDownOf(st.prevClose[trade.code]), 2) + '</span></div></div>'
      + '<div class="pzs-seg" role="group" aria-label="交易方向">'
      + '<button type="button" class="pzs-seg-btn" data-pzs-side="buy" aria-pressed="' + (side === 'buy' ? 'true' : 'false') + '">买入 <span class="pzs-en">BUY</span></button>'
      + '<button type="button" class="pzs-seg-btn" data-pzs-side="sell" aria-pressed="' + (side === 'sell' ? 'true' : 'false') + '">卖出 <span class="pzs-en">SELL</span></button></div>'
      + '<div class="pzs-ordrow"><span class="pzs-ordrow-label">委托方式 <small>ORDER TYPE</small></span>'
      + '<div class="pzs-seg pzs-seg--sm" role="group" aria-label="委托方式">'
      + '<button type="button" class="pzs-seg-btn" data-pzs-ordtype="market" aria-pressed="' + (orderType === 'market' ? 'true' : 'false') + '">市价</button>'
      + '<button type="button" class="pzs-seg-btn" data-pzs-ordtype="limit" aria-pressed="' + (orderType === 'limit' ? 'true' : 'false') + '">限价</button></div></div>'
      + '<div class="pzs-limit-row" data-pzs-limit-row' + (orderType === 'limit' ? '' : ' hidden') + '><label for="pzs-limit-price">限价</label>'
      + '<input id="pzs-limit-price" class="pzs-limit-input" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="' + esc(limitVal) + '"><span class="pzs-limit-unit">鼠币 / 份</span></div>'
      + '<form class="pzs-trade-form" data-pzs-trade-form novalidate>'
      + '<div class="pzs-qty-row"><label for="pzs-qty">数量（份）</label><span class="pzs-qty-max" data-pzs-t-max></span></div>'
      + '<div class="pzs-qty-control"><button type="button" class="pzs-step" data-pzs-step="-1" aria-label="减少 1 份">−</button>'
      + '<input id="pzs-qty" class="pzs-qty-input" name="qty" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" spellcheck="false" value="' + String(trade.qty) + '" aria-describedby="pzs-trade-hint">'
      + '<button type="button" class="pzs-step" data-pzs-step="1" aria-label="增加 1 份">+</button></div>'
      + '<div class="pzs-quick"><button type="button" class="pzs-quick-btn" data-pzs-quick="all">' + allLabel + '</button><button type="button" class="pzs-quick-btn" data-pzs-quick="half">半仓</button>'
      + '<span class="pzs-qty-hint" id="pzs-trade-hint" data-pzs-t-hint></span></div>'
      + '<div class="pzs-summary" aria-label="金额预览">'
      + '<div class="pzs-sum-row"><span data-pzs-sum-amt-label>成交金额</span><b data-pzs-sum-amount>0.00 鼠币</b></div>'
      + '<div class="pzs-sum-row"><span>手续费（0.1%，最低 0.01 鼠币）</span><b data-pzs-sum-fee>0.00 鼠币</b></div>'
      + '<div class="pzs-sum-row pzs-sum-row--pnl" data-pzs-sum-pnl-row hidden><span>预计盈亏</span><b data-pzs-sum-pnl>0.00 鼠币</b></div>'
      + '<div class="pzs-sum-row pzs-sum-row--total"><span data-pzs-sum-label>合计扣款</span><b data-pzs-sum-total>0.00 鼠币</b></div></div>'
      + '<p class="pzs-order-note" data-pzs-order-note hidden></p>'
      + '<p class="pzs-trade-msg" data-pzs-t-msg role="status" aria-live="polite"></p>'
      + '<button type="submit" class="pzs-submit" data-pzs-submit data-side="' + side + '">' + (side === 'buy' ? '确认买入' : '确认卖出') + '</button>'
      + '<p class="pzs-trade-note">市价单以最新价成交 · 手续费 0.1%（最低 0.01 鼠币）· 虚拟鼠币，不涉及真实交易 · 娱乐用途</p>'
      + '</form>';
  }
  function resetModalHtml() {
    var srv = SERVER_BY_ID[ACTIVE];
    return '<div class="pzs-trade-head"><div class="pzs-trade-id"><span class="pzs-trade-id-ico" style="display:grid;place-items:center;width:44px;height:44px;border-radius:14px;background:#fff0ef;color:#d70015">' + ICON.reset + '</span>'
      + '<div><h3 id="pzs-trade-title">重置「' + esc(srv.name) + '」资金与行情？</h3><small>RESET MARKET &amp; FUNDS · 仅影响当前服务器</small></div></div>'
      + '<button type="button" class="pzs-icon-btn" data-pzs-close aria-label="关闭重置确认">' + ICON.close + '</button></div>'
      + '<div class="pzs-reset-body"><p>将清空该服的持仓、未成交委托与交易记录，可用资金恢复为 <b>3,000.00 鼠币</b>，股价与 K 线回到初始模拟行情。</p>'
      + '<p class="pzs-reset-warn">另一个服务器的行情、持仓与资金不受影响。此操作不可撤销。</p></div>'
      + '<div class="pzs-reset-actions"><button type="button" class="pzs-btn pzs-btn--ghost" data-pzs-close>取消 <span class="pzs-en">CANCEL</span></button>'
      + '<button type="button" class="pzs-btn pzs-btn--danger" data-pzs-reset-confirm>确认重置 <span class="pzs-en" style="color:rgba(255,255,255,.75)">RESET</span></button></div>';
  }
  function renderTradeModal() {
    if (!tradeContentEl || !trade) return;
    tradeContentEl.innerHTML = tradeModalHtml();
    updateTradePreview();
  }

  /* ---------- 弹层开关 / 焦点 / 滚动锁 ---------- */
  function lockScroll() {
    if (scrollLock) return;
    var body = document.body, html = document.documentElement;
    scrollLock = { htmlOverflow: html.style.overflow, bodyOverflow: body.style.overflow, bodyPad: body.style.paddingRight, sw: Math.max(0, window.innerWidth - html.clientWidth) };
    html.style.overflow = 'hidden'; body.style.overflow = 'hidden';
    if (scrollLock.sw > 0) { var cur = parseFloat(window.getComputedStyle(body).paddingRight) || 0; body.style.paddingRight = (cur + scrollLock.sw) + 'px'; }
  }
  function unlockScroll() {
    if (!scrollLock) return;
    document.documentElement.style.overflow = scrollLock.htmlOverflow;
    document.body.style.overflow = scrollLock.bodyOverflow;
    document.body.style.paddingRight = scrollLock.bodyPad;
    scrollLock = null;
  }
  function showModal() {
    if (!modalEl) return;
    modalEl.hidden = false; lockScroll();
    if (sheetEl) { sheetEl.scrollTop = 0; try { sheetEl.focus({ preventScroll: true }); } catch (e) { try { sheetEl.focus(); } catch (e2) { /* ignore */ } } }
  }
  function restoreFocusTo(target, code) {
    var el = target;
    var ok = !!(el && el.focus && el.getClientRects && el.getClientRects().length && document.documentElement.contains(el) && el !== document.body && el !== document.documentElement);
    if (!ok && code && sectionEl) { el = sectionEl.querySelector('[data-pzs-wl="' + code + '"]'); ok = !!el; }
    if (!ok && sectionEl) el = sectionEl.querySelector('[data-pzs-wl="' + selectedStock + '"]') || sectionEl.querySelector('[data-pzs-reset]');
    if (el && el.focus) { try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) { /* ignore */ } } }
  }
  function closeModal(skipFocus) {
    if (!modalEl || modalEl.hidden) return;
    var target = lastFocus; var code = trade && trade.code;
    modalEl.hidden = true; unlockScroll(); modalMode = null; trade = null; lastFocus = null;
    if (!skipFocus) restoreFocusTo(target, code);
    if (pendingRerender) { pendingRerender = false; renderAll(); }
  }
  function openTrade(code, side, trigger) {
    if (!ITEM_BY_CODE[code]) return;
    if (MAINTENANCE) { maintToast(); return; }
    var sess = sessionInfo(ACTIVE);
    if (!sess.open) { toast(SERVER_BY_ID[ACTIVE].name + ' 当前休市（' + sess.detail + '），暂不能交易。'); return; }
    if (!modalEl) ensureModal();
    var norm = side === 'sell' ? 'sell' : 'buy';
    lastFocus = trigger || document.activeElement;
    trade = { code: code, side: norm, orderType: 'market', limit: '', qty: defaultQty(code, norm, 'market', '') };
    modalMode = 'trade';
    renderTradeModal();
    showModal();
  }
  function openResetConfirm(trigger) {
    if (MAINTENANCE) { maintToast(); return; }
    if (!modalEl) ensureModal();
    lastFocus = trigger || document.activeElement;
    trade = null; modalMode = 'reset';
    tradeContentEl.innerHTML = resetModalHtml();
    if (IS_EN) localize(tradeContentEl);
    showModal();
  }
  function switchTradeSide(side) {
    if (!trade || (side !== 'buy' && side !== 'sell') || trade.side === side) return;
    trade.side = side; trade.orderType = 'market'; trade.limit = '';
    trade.qty = defaultQty(trade.code, side, 'market', '');
    renderTradeModal();
    var btn = tradeContentEl ? tradeContentEl.querySelector('[data-pzs-side="' + side + '"]') : null; if (btn) { try { btn.focus(); } catch (e) { /* ignore */ } }
  }
  function switchOrderType(ot) {
    if (!trade || (ot !== 'market' && ot !== 'limit') || trade.orderType === ot) return;
    trade.orderType = ot;
    trade.limit = ot === 'limit' ? String(defaultLimit(trade.code, trade.side)) : '';
    trade.qty = defaultQty(trade.code, trade.side, ot, trade.limit);
    renderTradeModal();
    var btn = tradeContentEl ? tradeContentEl.querySelector('[data-pzs-ordtype="' + ot + '"]') : null; if (btn) { try { btn.focus(); } catch (e) { /* ignore */ } }
  }
  function stepQty(delta) {
    var q = quoteTrade(); if (!q || !tradeContentEl) return;
    var input = tradeContentEl.querySelector('#pzs-qty'); if (!input) return;
    var max = q.side === 'buy' ? q.maxBuy : q.maxSell;
    var cur = parseQty(input.value); var next = Math.max(0, Math.min(max, cur + delta));
    input.value = String(next); updateTradePreview();
  }
  function applyQuick(kind) {
    var q = quoteTrade(); if (!q || !tradeContentEl) return;
    var input = tradeContentEl.querySelector('#pzs-qty'); if (!input) return;
    var max = q.side === 'buy' ? q.maxBuy : q.maxSell;
    var n = kind === 'all' ? max : Math.floor(max / 2);
    input.value = String(n); updateTradePreview();
  }
  function finishTradeClose(code) {
    var target = lastFocus;
    closeModal(true);
    restoreFocusTo(target, code);
  }
  function executeImmediate(q) {
    if (MAINTENANCE) { maintToast(); return false; }
    var st = STATES[ACTIVE]; var before = snapshotServer(st); var item = q.item;
    if (q.side === 'buy') {
      var h = st.holdings[q.code]; if (!h) h = st.holdings[q.code] = { qty: 0, cost: 0 };
      h.qty += q.qty; h.cost = r2(h.cost + q.total); st.cash = r2(st.cash - q.total);
      st.fees = r2(st.fees + q.fee); st.trades += 1;
    } else {
      var hh = st.holdings[q.code]; if (!hh || hh.qty < q.qty) { updateTradePreview(); return false; }
      var cp = q.qty === hh.qty ? hh.cost : r2(hh.cost * q.qty / hh.qty);
      var pnl = r2(q.total - cp);
      hh.qty -= q.qty; if (hh.qty <= 0) delete st.holdings[q.code]; else hh.cost = Math.max(0, r2(hh.cost - cp));
      st.cash = r2(st.cash + q.total); st.realized = r2(st.realized + pnl);
      st.fees = r2(st.fees + q.fee); st.trades += 1;
    }
    saveServer(ACTIVE);
    refreshAccountUi(before); renderHoldings(); renderOrders();
    localizeSection();
    finishTradeClose(q.code);
    toast(q.side === 'buy'
      ? '已买入 ' + fmtNum(q.qty, 0) + ' 份 ' + item.name + ' · 扣款 ' + fmtMoney(q.total) + '（手续费 ' + fmtMoney(q.fee) + '）'
      : '已卖出 ' + fmtNum(q.qty, 0) + ' 份 ' + item.name + ' · 到账 ' + fmtMoney(q.total) + '（手续费 ' + fmtMoney(q.fee) + '）');
    return true;
  }
  function placeLimitOrder(q) {
    if (MAINTENANCE) { maintToast(); return false; }
    var st = STATES[ACTIVE]; var before = snapshotServer(st); var item = q.item;
    var order = { id: 'o' + (++st.orderSeq), side: q.side, code: q.code, qty: q.qty, limit: q.limit, reserve: q.side === 'buy' ? q.total : 0, createdAt: Date.now() };
    st.orders.push(order);
    recomputeFrozen(st);
    saveServer(ACTIVE);
    refreshAccountUi(before); renderHoldings(); renderOrders();
    localizeSection();
    finishTradeClose(q.code);
    toast('已挂单：' + (q.side === 'buy' ? '买入' : '卖出') + ' ' + fmtNum(q.qty, 0) + ' 份 ' + item.name + ' @ ' + fmtMoney(q.limit) + ' · ' + (q.side === 'buy' ? '冻结 ' + fmtMoney(q.total) : '冻结 ' + fmtNum(q.qty, 0) + ' 份') + '（可撤单）');
    return true;
  }
  function submitTrade() {
    if (!trade || modalMode !== 'trade') return;
    if (MAINTENANCE) { maintToast(); return; }
    var q = quoteTrade(); if (!q) return;
    if (!q.ok) { updateTradePreview(); var el = tradeContentEl.querySelector(q.orderType === 'limit' && q.limitErr ? '#pzs-limit-price' : '#pzs-qty'); if (el) { try { el.focus(); } catch (e) { /* ignore */ } } return; }
    if (q.orderType === 'limit' && q.limitErr) return;
    if (q.pending) placeLimitOrder(q); else executeImmediate(q);
  }
  function cancelOrder(id) {
    if (MAINTENANCE) { maintToast(); return; }
    var st = STATES[ACTIVE]; var idx = -1;
    for (var i = 0; i < st.orders.length; i++) if (String(st.orders[i].id) === String(id)) { idx = i; break; }
    if (idx < 0) return;
    var o = st.orders[idx]; var item = ITEM_BY_CODE[o.code]; var before = snapshotServer(st);
    st.orders.splice(idx, 1); recomputeFrozen(st); saveServer(ACTIVE);
    applyOrderChange(before);
    toast('已撤单：' + (o.side === 'buy' ? '买入' : '卖出') + ' ' + fmtNum(o.qty, 0) + ' 份 ' + item.name + ' @ ' + fmtMoney(o.limit));
    var row = sectionEl ? sectionEl.querySelector('[data-pzs-wl="' + selectedStock + '"]') : null;
    if (row) { try { row.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }
  function doReset() {
    if (MAINTENANCE) { maintToast(); return; }
    closeModal(true);
    var srv = SERVER_BY_ID[ACTIVE]; var before = STATES[ACTIVE];
    STATES[ACTIVE] = freshState(ACTIVE); saveServer(ACTIVE);
    selectedByServer[ACTIVE] = 'CND'; selectedStock = 'CND'; chartMode = 'k';
    pendingRerender = false; openCache[ACTIVE] = sessionInfo(ACTIVE).open;
    renderAll();
    var btn = sectionEl ? sectionEl.querySelector('[data-pzs-reset]') : null; if (btn) { try { btn.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    toast('「' + srv.name + '」已重置：可用资金恢复 3,000.00 鼠币，行情回到初始模拟。');
  }

  /* ======================================================================
   * 弹层 DOM / toast / 事件
   * ==================================================================== */
  function ensureToast() {
    if (toastEl && document.body.contains(toastEl)) return toastEl;
    toastEl = document.createElement('div'); toastEl.className = 'pzs-toast'; toastEl.id = 'pzs-toast';
    toastEl.setAttribute('role', 'status'); toastEl.setAttribute('aria-live', 'polite'); toastEl.setAttribute('data-i18n-skip', '');
    document.body.appendChild(toastEl); return toastEl;
  }
  function toast(msg) {
    var el = ensureToast(); el.textContent = tr(msg); el.classList.remove('is-show'); void el.offsetWidth; el.classList.add('is-show');
    if (toastTimer) clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.classList.remove('is-show'); }, 3600);
  }

  /* ---------- 维护模式：默认开启；暂停买卖/撤单/重置，行情/K线/盘口/快讯照常 ---------- */
  function readMaintenance() {
    try {
      var v = window.localStorage.getItem(MAINT_KEY);
      if (v === null || v === '') return true;               // 默认：维护中
      return !(v === 'false' || v === '0' || v === 'off');
    } catch (e) { return true; }
  }
  function maintenanceBannerHtml() {
    if (IS_EN) {
      return '<div class="pzs-maint" id="pzs-maint" role="status" aria-live="polite"><div class="pzs-maint-txt"><b class="pzs-maint-main">🛠 Knox Exchange is under maintenance · Currency system upgrade — trading is paused</b><span class="pzs-maint-sub">Buying, selling, cancelling orders and resetting funds are temporarily disabled. Market data, K-line and order book remain viewable.</span></div><span class="pzs-maint-chip">TRADING PAUSED</span></div>';
    }
    return '<div class="pzs-maint" id="pzs-maint" role="status" aria-live="polite"><div class="pzs-maint-txt"><b class="pzs-maint-main">🛠 诺克斯股市维护中 · 货币体系升级中，暂不开放买卖</b><span class="pzs-maint-sub">Maintenance in progress · Buying, selling, cancelling orders and resetting are temporarily disabled. Market data, K-line and order book remain viewable.</span></div><span class="pzs-maint-chip">暂停交易</span></div>';
  }
  function maintToast() { toast(IS_EN ? '🛠 Knox Exchange is under maintenance: trading is paused. Market data remains viewable.' : '🛠 诺克斯股市维护中：暂不开放买卖，行情仍可查看。'); }
  function setMaintenance(on) {
    var next = !(on === false || on === 0 || on === 'false' || on === '0' || on === 'off' || on === '');
    var changed = next !== MAINTENANCE;
    MAINTENANCE = next;
    try { window.localStorage.setItem(MAINT_KEY, next ? 'true' : 'false'); } catch (e) { /* 存储被禁用时仅本次会话生效 */ }
    if (modalEl && !modalEl.hidden) closeModal(true);
    if (booted && sectionEl) renderAll();
    if (changed) toast(next ? (IS_EN ? 'Maintenance mode enabled — trading is paused. Market data remains viewable.' : '已开启维护模式：暂不开放买卖，行情仍可查看。') : (IS_EN ? 'Maintenance ended — trading has resumed.' : '维护结束：已恢复交易。'));
    return MAINTENANCE;
  }
  function ensureModal() {
    if (modalEl) return;
    modalEl = document.createElement('div'); modalEl.className = 'pzs-modal'; modalEl.id = 'pzs-modal'; modalEl.hidden = true;
    modalEl.setAttribute('data-i18n-skip', '');
    modalEl.innerHTML = '<div class="pzs-modal-backdrop" data-pzs-close></div>'
      + '<div class="pzs-sheet" role="dialog" aria-modal="true" aria-labelledby="pzs-trade-title" tabindex="-1"><div id="pzs-trade-content"></div></div>';
    document.body.appendChild(modalEl);
    sheetEl = modalEl.querySelector('.pzs-sheet'); tradeContentEl = modalEl.querySelector('#pzs-trade-content');
    modalEl.addEventListener('click', onModalClick);
    modalEl.addEventListener('input', onModalInput);
    modalEl.addEventListener('submit', onModalSubmit);
  }
  function onSectionClick(e) {
    if (MAINTENANCE) {
      var blocked = closestEl(e.target, '[data-pzs-trade], [data-pzs-sell], [data-pzs-cancel], [data-pzs-reset]');
      if (blocked) { e.preventDefault(); maintToast(); return; }
    }
    var el = closestEl(e.target, '[data-pzs-server]');
    if (el) { switchServer(el.getAttribute('data-pzs-server'), true); return; }
    el = closestEl(e.target, '[data-pzs-wl]');
    if (el) { selectStock(el.getAttribute('data-pzs-wl'), el); return; }
    el = closestEl(e.target, '[data-pzs-pda-select]');
    if (el) { selectStock(el.getAttribute('data-pzs-pda-select'), null); return; }
    el = closestEl(e.target, '[data-pzs-chart]');
    if (el) { setChartMode(el.getAttribute('data-pzs-chart'), el); return; }
    el = closestEl(e.target, '[data-pzs-trade]');
    if (el) { openTrade(selectedStock, el.getAttribute('data-pzs-trade'), el); return; }
    el = closestEl(e.target, '[data-pzs-sell]');
    if (el) { openTrade(el.getAttribute('data-pzs-sell'), 'sell', el); return; }
    el = closestEl(e.target, '[data-pzs-cancel]');
    if (el) { cancelOrder(el.getAttribute('data-pzs-cancel')); return; }
    el = closestEl(e.target, '[data-pzs-reset]');
    if (el) { openResetConfirm(el); return; }
  }
  function onSectionKeydown(e) {
    var tab = closestEl(e.target, '[data-pzs-server]');
    if (!tab) return;
    var key = e.key || '';
    if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return;
    e.preventDefault();
    var ids = SERVER_LIST.map(function (s) { return s.id; }); var idx = ids.indexOf(ACTIVE);
    if (key === 'ArrowLeft') idx = (idx - 1 + ids.length) % ids.length;
    else if (key === 'ArrowRight') idx = (idx + 1) % ids.length;
    else if (key === 'Home') idx = 0; else idx = ids.length - 1;
    switchServer(ids[idx], true);
  }
  function onModalClick(e) {
    if (closestEl(e.target, '[data-pzs-close]')) { closeModal(); return; }
    if (modalMode === 'reset') { if (closestEl(e.target, '[data-pzs-reset-confirm]')) doReset(); return; }
    if (!trade) return;
    var el = closestEl(e.target, '[data-pzs-side]'); if (el) { switchTradeSide(el.getAttribute('data-pzs-side')); return; }
    el = closestEl(e.target, '[data-pzs-ordtype]'); if (el) { switchOrderType(el.getAttribute('data-pzs-ordtype')); return; }
    el = closestEl(e.target, '[data-pzs-step]'); if (el) { stepQty(parseInt(el.getAttribute('data-pzs-step'), 10) || 0); return; }
    el = closestEl(e.target, '[data-pzs-quick]'); if (el) { applyQuick(el.getAttribute('data-pzs-quick')); return; }
  }
  function onModalInput(e) {
    var t = e.target; if (!t || !t.id) return;
    if (t.id === 'pzs-qty') {
      var v = String(t.value == null ? '' : t.value).replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '');
      if (v.length > 8) v = v.slice(0, 8);
      if (v !== t.value) t.value = v;
      updateTradePreview();
    } else if (t.id === 'pzs-limit-price') {
      var raw = String(t.value == null ? '' : t.value).replace(/[^\d.]/g, '');
      var parts = raw.split('.'); var head = parts.shift(); if (head.length > 6) head = head.slice(0, 6);
      raw = head + (parts.length ? '.' + parts.join('').slice(0, 2) : '');
      if (raw !== t.value) t.value = raw;
      updateTradePreview();
    }
  }
  function onModalSubmit(e) {
    var f = closestEl(e.target, '[data-pzs-trade-form]'); if (!f) return;
    e.preventDefault(); submitTrade();
  }
  function focusableInSheet() {
    if (!sheetEl) return [];
    var nodes = sheetEl.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
    var list = [];
    for (var i = 0; i < nodes.length; i++) if (nodes[i].getClientRects().length) list.push(nodes[i]);
    return list;
  }
  function onDocKeydown(e) {
    if (!modalEl || modalEl.hidden) return;
    var key = e.key || ''; var kc = e.keyCode || e.which;
    if (key === 'Escape' || key === 'Esc' || kc === 27) { e.preventDefault(); closeModal(); return; }
    if (key === 'Tab' || kc === 9) {
      var list = focusableInSheet();
      if (!list.length) { e.preventDefault(); if (sheetEl) sheetEl.focus(); return; }
      var first = list[0], last = list[list.length - 1], active = document.activeElement;
      if (e.shiftKey) { if (active === first || active === sheetEl || !sheetEl.contains(active)) { e.preventDefault(); last.focus(); } }
      else if (active === last || active === sheetEl || !sheetEl.contains(active)) { e.preventDefault(); first.focus(); }
    }
  }
  function bindEvents() {
    if (sectionEl) { sectionEl.addEventListener('click', onSectionClick); sectionEl.addEventListener('keydown', onSectionKeydown); }
    document.addEventListener('keydown', onDocKeydown, false);
    // 站点登录 / 登出 / 切换账号时，按邮箱切换独立资金存档（未登录 = guest）
    document.addEventListener('pz-auth-change', function (ev) {
      var detail = ev && ev.detail;
      var email;
      if (detail && Object.prototype.hasOwnProperty.call(detail, 'user')) email = detail.user && detail.user.email ? detail.user.email : '';
      else email = detectSessionEmail();
      applyAccountScope(email);
    });
    window.addEventListener('resize', function () {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () { drawChart(); }, 160);
    });
    // 其他标签页修改 localStorage['pz_stock_maintenance'] 时同步维护开关
    window.addEventListener('storage', function (ev) {
      if (!ev || ev.key !== MAINT_KEY) return;
      var next = readMaintenance();
      if (next === MAINTENANCE) return;
      MAINTENANCE = next;
      if (modalEl && !modalEl.hidden) closeModal(true);
      if (sectionEl) renderAll();
      toast(next ? (IS_EN ? 'Maintenance mode enabled — trading is paused.' : '已开启维护模式：暂不开放买卖，行情仍可查看。') : (IS_EN ? 'Maintenance ended — trading has resumed.' : '维护结束：已恢复交易。'));
    });
  }
  function applyAccountScope(email) {
    var ne = String(email == null ? '' : email).trim();
    var nid = sanitizeAccountId(ne) || 'guest';
    if (nid === ACCOUNT_ID && ne === ACCOUNT_EMAIL) return;
    ACCOUNT_EMAIL = ne; ACCOUNT_ID = nid;
    closeModal(true);
    var notices = [];
    for (var i = 0; i < SERVER_LIST.length; i++) {
      var sv = SERVER_LIST[i]; var loaded = loadServer(sv.id);
      STATES[sv.id] = loaded.state; if (loaded.notice) notices.push(loaded.notice);
      openCache[sv.id] = sessionInfo(sv.id).open;
    }
    selectedByServer = { bao: 'CND', ace: 'CND' }; selectedStock = 'CND';
    renderAll();
    if (window.PZ_STOCKS) setApiAccount();
    if (notices.length) setTimeout(function () { toast(notices.join(' ')); }, 350);
  }

  /* ======================================================================
   * 切换 / 选择 / 全量渲染
   * ==================================================================== */
  function switchServer(sid, focusTab) {
    if (!STATES[sid] || !SERVER_BY_ID[sid]) return;
    if (sid === ACTIVE) { if (focusTab) { var cur = sectionEl && sectionEl.querySelector('[data-pzs-server="' + sid + '"]'); if (cur) cur.focus(); } return; }
    closeModal(true);
    ACTIVE = sid;
    selectedStock = selectedByServer[sid] || 'CND';
    if (!ITEM_BY_CODE[selectedStock]) selectedStock = 'CND';
    renderAll();
    if (focusTab) { var t = sectionEl && sectionEl.querySelector('[data-pzs-server="' + sid + '"]'); if (t) { try { t.focus({ preventScroll: true }); } catch (e) { /* ignore */ } } }
  }
  function selectStock(code, trigger) {
    if (!ITEM_BY_CODE[code] || !STATES[ACTIVE].daily[code]) return;
    selectedStock = code; selectedByServer[ACTIVE] = code;
    renderAll();
    if (window.innerWidth <= 640) {
      var c = document.getElementById('pzs-chart-card');
      if (c) { try { c.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' }); } catch (e) { try { c.scrollIntoView(); } catch (e2) { /* ignore */ } } }
    } else {
      var row = sectionEl.querySelector('[data-pzs-wl="' + code + '"]');
      if (row) { try { row.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    }
  }
  function setChartMode(mode, btn) {
    if (mode !== 'k' && mode !== 'intraday') return;
    chartMode = mode; drawChart();
    if (btn) { try { btn.focus(); } catch (e) { /* ignore */ } }
  }
  function renderAll() {
    if (!sectionEl) sectionEl = ensureSection();
    sectionEl.innerHTML = buildViewHtml();
    cacheDom();
    renderSelectedInfo();
    renderOrderbook();
    renderNews();
    renderHoldings();
    renderOrders();
    drawChart();
    syncStorageWarn();
    refreshSessionUi();
    localizeSection();
    var st = STATES[ACTIVE]; openCache[ACTIVE] = sessionInfo(ACTIVE).open;
  }
  function injectCss() {
    if (document.getElementById('pzs-css')) return;
    var st = document.createElement('style'); st.id = 'pzs-css'; st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  }
  function ensureSection() {
    var el = document.getElementById('stocks');
    if (!el) {
      el = document.createElement('section'); el.id = 'stocks'; el.className = 'section pzs-section';
      var live = document.getElementById('server-live'); var multi = document.getElementById('multi'); var feed = document.getElementById('feed'); var servers = document.getElementById('servers');
      if (live && live.parentNode) live.parentNode.insertBefore(el, live.nextSibling);
      else if (multi && multi.parentNode) multi.parentNode.insertBefore(el, multi.nextSibling);
      else if (feed && feed.parentNode) feed.parentNode.insertBefore(el, feed);
      else if (servers && servers.parentNode) servers.parentNode.insertBefore(el, servers.nextSibling);
      else { var footer = document.querySelector('.site-footer, footer'); if (footer && footer.parentNode) footer.parentNode.insertBefore(el, footer); else document.body.appendChild(el); }
    } else { el.classList.add('pzs-section'); }
    el.setAttribute('aria-labelledby', 'pzs-title');
    el.setAttribute('data-pzs-stocks', '2');
    // 本模块仅中文（按需求）；EN 模式下让站点 i18n 的 MutationObserver 整段跳过，避免只翻译到部分词条而中英混杂
    el.setAttribute('data-i18n-skip', '');
    sectionEl = el;
    return el;
  }

  /* ======================================================================
   * 启动 / 调试 API
   * ==================================================================== */
  function setApiAccount() {
    if (!window.PZ_STOCKS) return;
    window.PZ_STOCKS.storageKeys = { bao: storageKeyFor('bao'), ace: storageKeyFor('ace') };
    window.PZ_STOCKS.accountEmail = ACCOUNT_EMAIL;
  }
  function exposeApi() {
    try {
      window.PZ_STOCKS = {
        version: '2.0.0',
        servers: SERVER_LIST.map(function (s) { return s.id; }),
        storageKeys: { bao: storageKeyFor('bao'), ace: storageKeyFor('ace') },
        accountEmail: ACCOUNT_EMAIL,
        getStorageKey: function (sid) { return storageKeyFor(sid || ACTIVE); },
        getAccountEmail: function () { return ACCOUNT_EMAIL; },
        getActiveServer: function () { return ACTIVE; },
        switchServer: function (sid) { switchServer(sid, false); },
        selectStock: function (code) { selectStock(code, null); },
        getState: function (sid) { var st = STATES[sid || ACTIVE]; return st ? JSON.parse(JSON.stringify(st)) : null; },
        getAccount: function (sid) { var st = STATES[sid || ACTIVE]; return st ? accountInfo(st) : null; },
        isOpen: function (sid) { return sessionInfo(sid || ACTIVE).open; },
        session: function (sid) { return sessionInfo(sid || ACTIVE); },
        newsBias: function (code, sid) { var st = STATES[sid || ACTIVE]; return st ? newsBiasOf(st, code) : 0; },
        tick: function () { tickAll(); },
        openTrade: function (code, side) { if (ITEM_BY_CODE[code]) openTrade(code, side === 'sell' ? 'sell' : 'buy', null); },
        resetAccount: function () { doReset(); },
        setMaintenance: function (on) { return setMaintenance(on); },
        getMaintenance: function () { return MAINTENANCE; },
        isMaintenance: function () { return MAINTENANCE; },
        maintenanceKey: MAINT_KEY
      };
      window.PZStocks = {
        version: '2.0.0',
        setMaintenance: function (on) { return setMaintenance(on); },
        getMaintenance: function () { return MAINTENANCE; },
        isMaintenance: function () { return MAINTENANCE; },
        maintenanceKey: MAINT_KEY
      };
    } catch (e) { /* ignore */ }
  }
  function boot() {
    if (booted || !document.body) return;
    booted = true;
    IS_EN = isEnglishDoc();
    MAINTENANCE = readMaintenance();
    ACCOUNT_EMAIL = detectSessionEmail();
    ACCOUNT_ID = sanitizeAccountId(ACCOUNT_EMAIL) || 'guest';
    injectCss();
    sectionEl = ensureSection();
    ensureModal(); ensureToast();
    var notices = [];
    for (var i = 0; i < SERVER_LIST.length; i++) {
      var srv = SERVER_LIST[i]; var loaded = loadServer(srv.id);
      STATES[srv.id] = loaded.state;
      if (loaded.notice) notices.push(loaded.notice);
      openCache[srv.id] = sessionInfo(srv.id).open;
    }
    ACTIVE = DEFAULT_SERVER;
    selectedStock = selectedByServer[ACTIVE] || 'CND';
    if (!ITEM_BY_CODE[selectedStock]) selectedStock = 'CND';
    renderAll();
    bindEvents();
    scheduleTick();
    exposeApi();
    if (notices.length) {
      var seenN = {}, uniqN = [];
      for (var ni = 0; ni < notices.length; ni++) { if (!seenN[notices[ni]]) { seenN[notices[ni]] = 1; uniqN.push(notices[ni]); } }
      var uniqNotices = uniqN;
      setTimeout(function () { toast(uniqNotices.join(' ')); }, 450);
    }
    try { document.dispatchEvent(new CustomEvent('pz-stocks:ready')); } catch (e) { /* ignore */ }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
