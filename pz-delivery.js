/*!
 * pz-delivery.js — 《僵尸毁灭工程》玩家自建官网「补给商店」纯前端自动发货逻辑
 * ---------------------------------------------------------------------------
 * 版本：1.0.0（2026-12-22）
 * 依赖：无。无外链库、无后端、无真实支付。全部逻辑运行在浏览器本地。
 *
 * 说明（重要）：
 *   - 本站商店为玩家自建站功能：下单、支付、发货、订单查询均在本机浏览器记录。
 *   - 不接微信 / 支付宝，不会真实扣款；服务类商品不会真实开服 / 救援 / 寄送。
 *   - 兑换码是站内码，没有真实兑换后端，不代表任何真实商品或现金权益。
 *   - 文件类交付物是脚本现场生成、带 DEMO 标记的示例 PDF，并非完整商品。
 *
 * 集成方式（由 index.html / pz-design 负责，本脚本不改 index.html）：
 *   <script src="pz-delivery.js" defer></script>
 *
 * DOM 契约：
 *   - 商店容器：<section id="shop" data-shop>（或任意 [data-shop] / #shop）
 *   - 购买按钮：<button type="button" class="buy" data-sku="route-pdf" data-item="中文名">立即购买</button>
 *     同时兼容旧版 .buy[data-item]（按中文名映射）与任意 [data-sku] 按钮（事件委托）。
 *     带外链 href 的 .buy（Steam 官方卡）不会被拦截。
 *   - 订单入口：[data-orders-trigger]（如 .orders-btn）；旧 #cartBtn 也会被接管为「我的订单」。
 *     若页面完全没有入口、或本机已有订单，脚本自动显示右下角悬浮「我的订单」。
 *   - 若页面没有可用的 #shop / [data-shop] 或没有任何购买按钮，脚本会自建「补给商店」挂载区。
 *   - 弹层、toast、悬浮入口全部由本脚本创建并注入样式（#pz-delivery-css）。
 *
 * 公开 API（window.PZShop）：
 *   PZShop.open(sku, hint?)      打开某商品的确认订单弹层
 *   PZShop.openOrders(query?)    打开「我的订单」并可选预填查询
 *   PZShop.orders(query?)        读取本机订单（返回数组）
 *   PZShop.skus                  商品目录（副本）
 *   PZShop.setCodeGenerator(fn)  自定义兑换码算法；fn({ sku, orderId, random, existingCodes }) → 字符串
 *   PZShop.reconcile()           收尾异常中断的「已支付未发货」订单
 *   PZShop.version / PZShop.storageKey
 *   PZShop.createCore(options)   纯逻辑工厂（测试 / 二次集成用）
 *
 * localStorage：
 *   pz_orders — 订单数组（新→旧），最多保留 MAX_ORDERS 条；下单邮箱等均只存本机。
 *
 * 兼容性：现代浏览器（Chrome / Edge / Safari / Firefox 近两年版本）。无构建步骤。
 */
(function (root) {
  'use strict';

  if (root.PZShop && root.PZShop.__pzDelivery) return;

  var VERSION = '1.0.0';
  var STORAGE_KEY = 'pz_orders';
  var MAX_ORDERS = 100;
  var MAX_INLINE_FILES = 8;
  var WALLET_KEY = 'pz_wallets';
  var INVENTORY_KEY = 'pz_inventory';
  var TRADES_KEY = 'pz_trades';
  var STOCK_KEY = 'pz_stock';
  var DELIVERIES_KEY = 'pz_deliveries';
  var SERVER_STORAGE_KEY = 'pz_shop_server';
  var SERVERS = [
    { id: 'bao', name: '宝贝一服', en: '宝贝一服' },
    { id: 'ace', name: '血十字二服', en: '血十字二服' }
  ];
  function normalizeServer(value) {
    var v = trimStr(value).toLowerCase();
    return (v === 'bao' || v === 'ace') ? v : '';
  }
  function serverInfo(value) {
    var v = normalizeServer(value);
    for (var i = 0; i < SERVERS.length; i++) if (SERVERS[i].id === v) return { id: v, name: SERVERS[i].name, en: SERVERS[i].en };
    return { id: '', name: '未选择服务器', en: 'NO SERVER' };
  }
  function serverNameOf(value) { return serverInfo(value).name; }
  function serverPrefix(value) {
    var info = serverInfo(value);
    return info.id ? ('服务器：' + info.name + '（' + info.en + '）') : '服务器：未选择';
  }
  var WALLET_LOG_KEY = 'pz_wallet_log';
  var WALLET_CLAIMS_KEY = 'pz_wallet_claims';
  var WALLET_MIGRATION_KEY = 'pz_wallet_migration';
  var WALLET_MIGRATION_VERSION = 'v2-3000';
  var TIPS_KEY = 'pz_tips';
  var TIP_MAX_SINGLE = 500;
  var TIP_DAILY_LIMIT = 2000;
  var INITIAL_COINS = 3000;
  var TOPUP_COINS = 50; // 每日领取上限 50 鼠币（每天一次；本地日期跨天重置）
  var PAY_DELAY_MS = 420;      // 点击「我已支付」→ 模拟支付成功
  var FULFILL_DELAY_MS = 190;  // 模拟支付成功 → 自动发货完成（总计约 610ms < 1s）
  var DEFAULT_CONTACT_EMAIL = '3876358890@qq.com';
  var CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  /* ======================================================================
   * 1. 基础工具
   * ==================================================================== */

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function trimStr(value) {
    return value == null ? '' : String(value).replace(/^\s+|\s+$/g, '');
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }

  /** 压缩空白并转小写，用于 SKU / 中文商品名匹配。 */
  function compactKey(value) {
    return trimStr(value).toLowerCase().replace(/[\s\u3000]+/g, '');
  }

  function formatPrice(value) {
    var n = Number(value);
    if (!isFinite(n)) n = 0;
    n = Math.round(n * 100) / 100;
    return String(n) + ' 鼠币';
  }

  function formatDateTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function dateStamp(d) {
    return String(d.getFullYear()) + pad2(d.getMonth() + 1) + pad2(d.getDate());
  }

  function asDate(value) {
    if (value instanceof Date) return isNaN(value.getTime()) ? new Date() : value;
    var d = new Date(value == null ? Date.now() : value);
    return isNaN(d.getTime()) ? new Date() : d;
  }

  function resolveNow(provider) {
    try {
      var v = typeof provider === 'function' ? provider() : provider;
      if (v == null) return new Date();
      return asDate(v);
    } catch (e) {
      return new Date();
    }
  }

  function shopError(code, message) {
    var err = new Error(message || '操作失败，请稍后重试。');
    err.name = 'PZShopError';
    err.code = code || 'PZ_SHOP_ERROR';
    return err;
  }

  function isValidEmail(value) {
    var v = trimStr(value);
    if (v.length === 0 || v.length > 120 || !EMAIL_RE.test(v)) return false;
    var at = v.indexOf('@');
    if (at <= 0 || at !== v.lastIndexOf('@')) return false;
    var local = v.slice(0, at);
    var domain = v.slice(at + 1);
    if (local.length > 64 || domain.length > 253) return false;
    if (local.charAt(0) === '.' || local.charAt(local.length - 1) === '.') return false;
    if (domain.charAt(0) === '.' || domain.charAt(domain.length - 1) === '.') return false;
    if (local.indexOf('..') >= 0 || domain.indexOf('..') >= 0) return false;
    return true;
  }

  function normalizeType(value) {
    var v = trimStr(value).toLowerCase();
    if (v === 'code' || v === 'cdk') return 'code';
    if (v === 'item' || v === 'file' || v === 'digital' || v === 'service' || v === 'manual' || v === 'goods' || v === 'trade') return 'item';
    return '';
  }

  function normalizePaymentMethod(value) {
    var v = trimStr(value).toLowerCase();
    if (v === 'wechat' || v === 'wx' || v === 'weixin') return 'wechat';
    if (v === 'alipay' || v === 'ali') return 'alipay';
    return '';
  }

  function paymentLabel(method) {
    return method === 'alipay' ? '支付宝' : '微信支付';
  }

  function parsePriceValue(value) {
    if (value == null || value === '') return null;
    if (typeof value === 'number') {
      return isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : null;
    }
    var m = String(value).replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
    if (!m) return null;
    var n = parseFloat(m[1]);
    return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
  }

  function defaultRandom() {
    try {
      var c = root.crypto || (typeof crypto !== 'undefined' ? crypto : null);
      if (c && typeof c.getRandomValues === 'function') {
        var a = new Uint32Array(1);
        c.getRandomValues(a);
        return a[0] / 4294967296;
      }
    } catch (e) { /* fall through */ }
    return Math.random();
  }

  function randomToken(len, random) {
    var rnd = typeof random === 'function' ? random : defaultRandom;
    var out = '';
    for (var i = 0; i < len; i++) {
      var v = Number(rnd());
      if (!isFinite(v) || v < 0) v = 0;
      if (v >= 1) v = v - Math.floor(v);
      out += CODE_ALPHABET.charAt(Math.floor(v * CODE_ALPHABET.length));
    }
    return out;
  }

  /** 把纯 ASCII 字符串编码为 base64（PDF 生成器使用，避免依赖 btoa/Buffer）。 */
  function base64Ascii(str) {
    var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    var out = '';
    var len = str.length;
    for (var i = 0; i < len; i += 3) {
      var a = str.charCodeAt(i) & 255;
      var b = i + 1 < len ? str.charCodeAt(i + 1) & 255 : 0;
      var c = i + 2 < len ? str.charCodeAt(i + 2) & 255 : 0;
      out += chars.charAt(a >> 2) + chars.charAt(((a & 3) << 4) | (b >> 4));
      out += i + 1 < len ? chars.charAt(((b & 15) << 2) | (c >> 6)) : '=';
      out += i + 2 < len ? chars.charAt(c & 63) : '=';
    }
    return out;
  }

  function createMemoryStorage() {
    var map = Object.create(null);
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
      setItem: function (k, v) { map[k] = String(v); },
      removeItem: function (k) { delete map[k]; },
      __memory: true
    };
  }

  /**
   * 选择存储：优先 localStorage；被禁用 / 无痕受限 / 配额异常时退回内存存储。
   * 返回 { storage, canPersist }。
   */
  function pickStorage(explicit) {
    if (explicit) {
      var explicitOk = true;
      try {
        explicit.setItem('__pz_shop_probe__', '1');
        explicit.removeItem('__pz_shop_probe__');
      } catch (probeErr) {
        explicitOk = false;
      }
      return { storage: explicit, canPersist: explicitOk };
    }
    try {
      var s = root.localStorage;
      if (!s) throw new Error('no localStorage');
      var probe = '__pz_shop_probe__';
      s.setItem(probe, '1');
      s.removeItem(probe);
      return { storage: s, canPersist: true };
    } catch (e) {
      return { storage: createMemoryStorage(), canPersist: false };
    }
  }

  /* ---------------- 维护中 / 暂停交易（默认营业开放） ---------------- */
  var MAINTENANCE_KEY = 'pz_shop_maintenance';
  var MAINT_TOAST = '🛠 游戏商店维护中 · 暂不开放买卖，敬请期待';
  /** 默认 false（未设置 / 非法值均视为正常营业）；localStorage['pz_shop_maintenance'] = '1'|'true'|'on' 时进入维护。 */
  function maintenanceOn() {
    try {
      var v = root.localStorage.getItem(MAINTENANCE_KEY);
      if (v === '0' || v === 'false' || v === 'off') return false;
      if (v === '1' || v === 'true' || v === 'on') return true;
    } catch (e) { /* noop */ }
    return false;
  }

  /* ======================================================================
   * 2. 商品目录（SKU）与别名
   * ==================================================================== */

  var BASE_CATALOG = [
    { sku: "canned-food", name: "罐头", price: 12, type: "item", emoji: "🥫", cat: "食物饮料", stock: 999, desc: "开罐即食，顶饿又省心。囤几罐在背包里，搜刮路上不慌。", aliases: ["罐头", "食物", "canned"] },
    { sku: "water-bottle", name: "瓶装水", price: 8, type: "item", emoji: "💧", cat: "食物饮料", stock: 999, desc: "干净的饮用水，解渴首选。出门搜刮前记得先喝一口。", aliases: ["瓶装水", "水", "water"] },
    { sku: "biscuits", name: "饼干", price: 10, type: "item", emoji: "🍪", cat: "食物饮料", stock: 999, desc: "轻便顶饿的干粮，塞进背包不占地方。", aliases: ["饼干", "biscuits"] },
    { sku: "chips", name: "薯片", price: 9, type: "item", emoji: "🍟", cat: "食物饮料", stock: 999, desc: "高热量零食，能快速补点饥饿值，就是不太顶饱。", aliases: ["薯片", "chips"] },
    { sku: "canned-soup", name: "罐装汤", price: 16, type: "item", emoji: "🍲", cat: "食物饮料", stock: 999, desc: "热一热更舒服，没条件时开罐也能喝。", aliases: ["罐装汤", "汤", "soup"] },
    { sku: "coffee", name: "咖啡", price: 14, type: "item", emoji: "☕", cat: "食物饮料", stock: 999, desc: "提神醒脑，熬夜守夜必备。", aliases: ["咖啡", "coffee"] },
    { sku: "beer", name: "啤酒", price: 11, type: "item", emoji: "🍺", cat: "食物饮料", stock: 999, desc: "解压神器，但喝多了会影响判断和体力。", aliases: ["啤酒", "beer"] },
    { sku: "soda", name: "汽水", price: 7, type: "item", emoji: "🥤", cat: "食物饮料", stock: 999, desc: "甜甜的碳酸饮料，解渴还能缓解一点无聊。", aliases: ["汽水", "可乐", "soda"] },
    { sku: "energy-bar", name: "能量棒", price: 10, type: "item", emoji: "🍫", cat: "食物饮料", stock: 999, desc: "高热量便携补给，塞口袋里随时能吃。", aliases: ["能量棒", "巧克力", "energy-bar"] },
    { sku: "cereal", name: "麦片", price: 10, type: "item", emoji: "🥣", cat: "食物饮料", stock: 999, desc: "冲水就能吃的早餐，也能干嚼。", aliases: ["麦片", "cereal"] },
    { sku: "bandage", name: "绷带", price: 15, type: "item", emoji: "🩹", cat: "医疗", stock: 999, desc: "包扎伤口，止血防感染。被丧尸抓伤后第一时间用上。", aliases: ["绷带", "急救", "bandage"] },
    { sku: "painkiller", name: "止痛药", price: 20, type: "item", emoji: "💊", cat: "医疗", stock: 999, desc: "缓解疼痛，让你在受伤时还能走得动、打得准。", aliases: ["止痛药", "药", "painkiller"] },
    { sku: "disinfectant", name: "消毒水", price: 18, type: "item", emoji: "🧴", cat: "医疗", stock: 999, desc: "清理伤口，降低感染风险。和绷带一起用更安心。", aliases: ["消毒水", "消毒", "disinfectant"] },
    { sku: "antibiotics", name: "抗生素", price: 32, type: "item", emoji: "💉", cat: "医疗", stock: 999, desc: "对付细菌感染，别和丧尸咬伤混为一谈。", aliases: ["抗生素", "antibiotics"] },
    { sku: "suture-needle", name: "缝合针", price: 36, type: "item", emoji: "🪡", cat: "医疗", stock: 999, desc: "处理较深的撕裂伤，手稳一点，别扎到自己。", aliases: ["缝合针", "缝合", "suture"] },
    { sku: "first-aid-kit", name: "急救包", price: 48, type: "item", emoji: "⛑️", cat: "医疗", stock: 999, desc: "绷带、消毒水、止痛药一包配齐，出门带上更稳。", aliases: ["急救包", "first-aid"] },
    { sku: "vitamins", name: "维生素", price: 18, type: "item", emoji: "🍋", cat: "医疗", stock: 999, desc: "补充营养，长期搜刮别忘了照顾身体。", aliases: ["维生素", "vitamins"] },
    { sku: "baseball-bat", name: "棒球棒", price: 35, type: "item", emoji: "🏏", cat: "武器", stock: 999, desc: "顺手又耐用的近战武器，新手第一根棍子。", aliases: ["棒球棒", "球棒", "bat"] },
    { sku: "crowbar", name: "撬棍", price: 48, type: "item", emoji: "🪝", cat: "武器", stock: 999, desc: "能撬门、能打丧尸，耐久还特别高。", aliases: ["撬棍", "crowbar"] },
    { sku: "fire-axe", name: "消防斧", price: 95, type: "item", emoji: "🪓", cat: "武器", stock: 999, desc: "劈门劈丧尸都够狠，就是挥起来有点慢。", aliases: ["消防斧", "斧头", "axe"] },
    { sku: "hunting-knife", name: "猎刀", price: 70, type: "item", emoji: "🔪", cat: "武器", stock: 999, desc: "近身防身小刀，出手快，别被围住。", aliases: ["猎刀", "小刀", "knife"] },
    { sku: "shotgun", name: "双管霰弹枪", price: 150, type: "item", emoji: "🔫", cat: "武器", stock: 999, desc: "近距离一枪一个，但枪声会引来整条街。记得配霰弹。", aliases: ["霰弹枪", "猎枪", "shotgun"] },
    { sku: "pistol", name: "手枪", price: 130, type: "item", emoji: "🔫", cat: "武器", stock: 999, desc: "比霰弹枪安静一些，但子弹有限，省着点用。", aliases: ["手枪", "pistol"] },
    { sku: "machete", name: "砍刀", price: 60, type: "item", emoji: "🗡️", cat: "武器", stock: 999, desc: "挥砍利落的近战武器，清理小股丧尸很顺手。", aliases: ["砍刀", "machete"] },
    { sku: "ammo-9mm", name: "9mm 子弹（30 发）", price: 30, type: "item", emoji: "🎯", cat: "弹药", stock: 999, desc: "手枪弹 30 发，清剿小股尸群时别省着。", aliases: ["子弹", "9mm", "9毫米子弹", "ammo"] },
    { sku: "shotgun-shells", name: "霰弹（8 发）", price: 28, type: "item", emoji: "💥", cat: "弹药", stock: 999, desc: "近距离威力大、声音也大。开一枪，整条街都听见。", aliases: ["霰弹", "霰弹枪子弹", "shells"] },
    { sku: "rifle-ammo", name: "步枪子弹（20 发）", price: 36, type: "item", emoji: "🔸", cat: "弹药", stock: 999, desc: "步枪用弹药，远距离点射更稳。", aliases: ["步枪子弹", "rifle-ammo"] },
    { sku: "arrows", name: "箭矢（12 支）", price: 20, type: "item", emoji: "🏹", cat: "弹药", stock: 999, desc: "弓弩用箭矢，安静又省钱，就是得捡回来。", aliases: ["箭矢", "弓箭", "arrows"] },
    { sku: "ammo-box", name: "子弹盒", price: 80, type: "item", emoji: "📦", cat: "弹药", stock: 999, desc: "一盒混装弹药，适合囤货党。", aliases: ["子弹盒", "ammo-box"] },
    { sku: "hammer", name: "锤子", price: 30, type: "item", emoji: "🔨", cat: "工具", stock: 999, desc: "钉木板、修门窗的基础工具，包里常备一把。", aliases: ["锤子", "hammer"] },
    { sku: "saw", name: "锯子", price: 35, type: "item", emoji: "🪚", cat: "工具", stock: 999, desc: "拆家具、做木板都离不开它。", aliases: ["锯子", "saw"] },
    { sku: "screwdriver", name: "螺丝刀", price: 22, type: "item", emoji: "🪛", cat: "工具", stock: 999, desc: "拆电器、修门锁、卸零件，小工具大用处。", aliases: ["螺丝刀", "screwdriver"] },
    { sku: "wrench", name: "扳手", price: 28, type: "item", emoji: "🔧", cat: "工具", stock: 999, desc: "修车、拆机器都靠它，车辆零件的好搭档。", aliases: ["扳手", "wrench"] },
    { sku: "flashlight", name: "手电筒", price: 24, type: "item", emoji: "🔦", cat: "工具", stock: 999, desc: "夜里搜刮和停电后的必备品，记得带备用电池。", aliases: ["手电筒", "手电", "flashlight"] },
    { sku: "lighter", name: "打火机", price: 12, type: "item", emoji: "🔥", cat: "工具", stock: 999, desc: "点火、照明、烧东西，小小一个能救命。", aliases: ["打火机", "lighter"] },
    { sku: "toolbox", name: "工具箱", price: 80, type: "item", emoji: "🧰", cat: "工具", stock: 999, desc: "锤子、锯子、螺丝刀一箱配齐，修门、拆家具、搭安全屋都靠它。", aliases: ["工具箱", "toolbox", "工具"] },
    { sku: "duct-tape", name: "胶带", price: 16, type: "item", emoji: "📎", cat: "工具", stock: 999, desc: "临时修补、固定东西；应急时也能凑合包一下伤口。", aliases: ["胶带", "duct-tape"] },
    { sku: "backpack", name: "战术背包", price: 60, type: "item", emoji: "🎒", cat: "生存", stock: 999, desc: "多装几格，搜刮效率直接翻倍。撤离时别忘了背上它。", aliases: ["背包", "战术背包", "backpack"] },
    { sku: "canteen", name: "水壶", price: 25, type: "item", emoji: "🚰", cat: "生存", stock: 999, desc: "随身储水，比一瓶瓶水更省背包空间。", aliases: ["水壶", "canteen"] },
    { sku: "generator", name: "发电机", price: 120, type: "item", emoji: "⚡", cat: "生存", stock: 999, desc: "停电后的续命神器。记得放通风处，并备好汽油。", aliases: ["发电机", "generator", "电"] },
    { sku: "gas-can", name: "汽油桶", price: 45, type: "item", emoji: "⛽", cat: "生存", stock: 999, desc: "给发电机和载具续命。没有油，再好的车也只是铁壳。", aliases: ["汽油", "汽油桶", "gas", "gas-can", "燃料"] },
    { sku: "sleeping-bag", name: "睡袋", price: 40, type: "item", emoji: "🛏️", cat: "生存", stock: 999, desc: "找个安全角落睡个好觉，恢复体力和状态。", aliases: ["睡袋", "sleeping-bag"] },
    { sku: "tent", name: "帐篷", price: 70, type: "item", emoji: "⛺", cat: "生存", stock: 999, desc: "野外过夜的临时庇护所，记得选个隐蔽的地方。", aliases: ["帐篷", "tent"] },
    { sku: "campfire-kit", name: "篝火套件", price: 32, type: "item", emoji: "🏕️", cat: "生存", stock: 999, desc: "生火取暖、照明、烤点东西，注意别引来不速之客。", aliases: ["篝火", "campfire"] },
    { sku: "rope", name: "绳子", price: 18, type: "item", emoji: "🪢", cat: "生存", stock: 999, desc: "做床单绳、捆东西、搭简易设施都用得上。", aliases: ["绳子", "rope"] },
    { sku: "map", name: "诺克斯县地图", price: 22, type: "item", emoji: "🗺️", cat: "生存", stock: 999, desc: "标出主要城镇与公路，路痴救星。", aliases: ["地图", "map"] },
    { sku: "planks", name: "木板 ×10", price: 25, type: "item", emoji: "🪵", cat: "建材", stock: 999, desc: "封窗钉门的基础材料，十块一捆，够你把一楼先封一圈。", aliases: ["木板", "planks", "木头"] },
    { sku: "nails", name: "钉子 ×20", price: 15, type: "item", emoji: "🔩", cat: "建材", stock: 999, desc: "把木板牢牢钉在窗户上。没有钉子，木板只是一块木头。", aliases: ["钉子", "nails", "钉"] },
    { sku: "door-lock", name: "门锁", price: 32, type: "item", emoji: "🔐", cat: "建材", stock: 999, desc: "给安全屋加一道保险，别让不速之客轻易进门。", aliases: ["门锁", "锁", "door-lock"] },
    { sku: "cement", name: "水泥", price: 38, type: "item", emoji: "🧱", cat: "建材", stock: 999, desc: "加固墙体与路障，干透之前别乱碰。", aliases: ["水泥", "cement"] },
    { sku: "sheet-rope", name: "床单绳", price: 16, type: "item", emoji: "🧵", cat: "建材", stock: 999, desc: "从二楼翻窗逃生的救命绳，提前系好。", aliases: ["床单绳", "sheet-rope"] },
    { sku: "barricade-kit", name: "路障套件", price: 50, type: "item", emoji: "🚧", cat: "建材", stock: 999, desc: "木板、钉子和支架一整套，快速封住门窗。", aliases: ["路障", "barricade"] },
    { sku: "tire", name: "轮胎", price: 55, type: "item", emoji: "🛞", cat: "车辆零件", stock: 999, desc: "爆胎抛锚时的救星，换好才能继续上路。", aliases: ["轮胎", "tire"] },
    { sku: "battery", name: "电瓶", price: 50, type: "item", emoji: "🔋", cat: "车辆零件", stock: 999, desc: "车辆启动的关键，亏电时只能干瞪眼。", aliases: ["电瓶", "电池", "battery"] },
    { sku: "engine-parts", name: "引擎零件", price: 110, type: "item", emoji: "⚙️", cat: "车辆零件", stock: 999, desc: "发动机大修必备，贵但值得。", aliases: ["引擎零件", "发动机", "engine-parts"] },
    { sku: "brake-parts", name: "刹车片", price: 42, type: "item", emoji: "🛑", cat: "车辆零件", stock: 999, desc: "想让车停得住，刹车片不能省。", aliases: ["刹车片", "brake"] },
    { sku: "car-key", name: "车钥匙", price: 24, type: "item", emoji: "🔑", cat: "车辆零件", stock: 999, desc: "没有钥匙，再好的车也开不走。", aliases: ["车钥匙", "key"] },
    { sku: "jacket", name: "皮夹克", price: 65, type: "item", emoji: "🧥", cat: "衣物书籍", stock: 999, desc: "防咬又保暖，冬天出门的体面选择。", aliases: ["皮夹克", "夹克", "jacket"] },
    { sku: "boots", name: "军靴", price: 50, type: "item", emoji: "🥾", cat: "衣物书籍", stock: 999, desc: "走路稳、护脚踝，长途转移的好伙伴。", aliases: ["军靴", "靴子", "boots"] },
    { sku: "jeans", name: "牛仔裤", price: 35, type: "item", emoji: "👖", cat: "衣物书籍", stock: 999, desc: "耐磨耐脏，出门搜刮的经典穿搭。", aliases: ["牛仔裤", "jeans"] },
    { sku: "survival-book", name: "生存手册", price: 30, type: "item", emoji: "📖", cat: "衣物书籍", stock: 999, desc: "开局七天的图文攻略，照着做少走弯路。", aliases: ["生存手册", "书", "book"] },
    { sku: "magazine", name: "旧杂志", price: 12, type: "item", emoji: "📰", cat: "衣物书籍", stock: 999, desc: "无聊时翻翻能缓解压力，也能垫桌脚。", aliases: ["杂志", "magazine"] },
    { sku: "ski-mask", name: "头套", price: 28, type: "item", emoji: "🎭", cat: "衣物书籍", stock: 999, desc: "防寒又防咬，就是看起来有点吓人。", aliases: ["头套", "面罩", "mask"] },
    { sku: "cabbage-seeds", name: "卷心菜种子", price: 12, type: "item", emoji: "🥬", cat: "种子", stock: 999, desc: "阳台种菜第一步，耐心浇水就有收成。", aliases: ["卷心菜种子", "种子", "cabbage"] },
    { sku: "potato-seeds", name: "土豆种子", price: 10, type: "item", emoji: "🥔", cat: "种子", stock: 999, desc: "好种又好存，末日粮仓的性价比之王。", aliases: ["土豆种子", "土豆", "potato"] },
    { sku: "strawberry-seeds", name: "草莓种子", price: 14, type: "item", emoji: "🍓", cat: "种子", stock: 999, desc: "种点甜的，给漫长的冬天一点盼头。", aliases: ["草莓种子", "草莓", "strawberry"] },
    {"sku": "vehicle-pickup", "name": "皮卡", "price": 260, "type": "item", "emoji": "🛻", "cat": "车辆", "stock": 999, "desc": "官方车型 · 重型 · 2 座 · Base.PickUpTruck。可靠的货运皮卡，后斗能装下整周的补给。车牌与颜色随车登记，购买后登记到角色名下。", "aliases": ["皮卡", "pickup", "货车", "PickUpTruck", "Base.PickUpTruck"], "vehicle": true, "plate": "鼠A·23147", "color": "军绿色", "vtype": "重型", "seats": 2, "gameId": "Base.PickUpTruck"},
    {"sku": "vehicle-van", "name": "厢式车", "price": 260, "type": "item", "emoji": "🚐", "cat": "车辆", "stock": 999, "desc": "官方车型 · 重型 · 2 座 · Base.StepVan。大空间厢式车，适合搬家式搜刮与物资转运；车身大，巷子里掉头要小心。", "aliases": ["厢式车", "厢式货车", "StepVan", "van", "货车", "Base.StepVan"], "vehicle": true, "plate": "鼠A·56208", "color": "米白色", "vtype": "重型", "seats": 2, "gameId": "Base.StepVan"},
    {"sku": "vehicle-police", "name": "警车", "price": 240, "type": "item", "emoji": "🚓", "cat": "车辆", "stock": 999, "desc": "本站特别车型 · 标准 · 4 座。带警灯的退役警车，皮实耐造、后备箱能装；警笛已经拆了，别指望还有人出警。", "aliases": ["警车", "police", "警用车辆", "PoliceCar"], "vehicle": true, "plate": "鼠A·11039", "color": "警蓝白", "vtype": "标准", "seats": 4},
    {"sku": "vehicle-suv", "name": "越野车", "price": 160, "type": "item", "emoji": "🚙", "cat": "车辆", "stock": 999, "desc": "官方车型 · 标准 · 2 座 · Base.OffRoad。底盘高、通过性好，烂路与林地都不在话下。油耗偏高，记得备桶汽油。", "aliases": ["越野车", "suv", "吉普", "OffRoad", "Base.OffRoad"], "vehicle": true, "plate": "鼠A·83461", "color": "沙黄色", "vtype": "标准", "seats": 2, "gameId": "Base.OffRoad"},
    {"sku": "vehicle-rv", "name": "房车", "price": 300, "type": "item", "emoji": "🚌", "cat": "车辆", "stock": 999, "desc": "本站特别车型 · 重型 · 4 座。移动的安全屋：能睡、能储物、能烧水做饭。目标太大，停车位置要想清楚。", "aliases": ["房车", "rv", "露营车", "Motorhome"], "vehicle": true, "plate": "鼠A·77015", "color": "奶白色", "vtype": "重型", "seats": 4},
    {"sku": "vehicle-sedan", "name": "轿车", "price": 160, "type": "item", "emoji": "🚗", "cat": "车辆", "stock": 999, "desc": "官方车型 · 标准 · 4 座 · Base.CarNormal。省油、好开、好停车，适合城镇短途代步；后备箱装不了太多东西。", "aliases": ["轿车", "小轿车", "sedan", "汽车", "CarNormal", "Base.CarNormal"], "vehicle": true, "plate": "鼠A·30982", "color": "银灰色", "vtype": "标准", "seats": 4, "gameId": "Base.CarNormal"},
    {"sku": "vehicle-motorcycle", "name": "摩托", "price": 120, "type": "item", "emoji": "🏍️", "cat": "车辆", "stock": 999, "desc": "本站特别车型 · 标准 · 2 座。轻便省油、钻巷子一流，堵车时也能溜走；没有车壳保护，下雨天可不太舒服。", "aliases": ["摩托", "摩托车", "motorcycle", "moto"], "vehicle": true, "plate": "鼠A·45126", "color": "暗红色", "vtype": "标准", "seats": 2},
    {"sku": "vehicle-vanambulance", "name": "救护车", "price": 260, "type": "item", "emoji": "🚑", "cat": "车辆", "stock": 999, "desc": "官方车型 · 重型 · 2 座 · Base.VanAmbulance。带救护舱的厢式车，空间大、皮实耐用，末日里也能当移动医疗站。", "aliases": ["救护车", "VanAmbulance", "Base.VanAmbulance"], "vehicle": true, "plate": "鼠A·60001", "color": "奶白色", "vtype": "重型", "seats": 2, "gameId": "Base.VanAmbulance"},
    {"sku": "vehicle-carstationwagon", "name": "旅行车", "price": 160, "type": "item", "emoji": "🚙", "cat": "车辆", "stock": 999, "desc": "官方车型 · 标准 · 4 座 · Base.CarStationWagon。后备箱能装下一家人的行李，适合长途转移。", "aliases": ["旅行车", "CarStationWagon", "Base.CarStationWagon"], "vehicle": true, "plate": "鼠A·60002", "color": "沙黄色", "vtype": "标准", "seats": 4, "gameId": "Base.CarStationWagon"},
    {"sku": "vehicle-sportscar", "name": "跑车", "price": 200, "type": "item", "emoji": "🏎️", "cat": "车辆", "stock": 999, "desc": "官方车型 · 运动 · 2 座 · Base.SportsCar。速度快、声音大，甩掉尸群很在行，就是装不了多少物资。", "aliases": ["跑车", "SportsCar", "Base.SportsCar"], "vehicle": true, "plate": "鼠A·60003", "color": "暗红色", "vtype": "运动", "seats": 2, "gameId": "Base.SportsCar"},
    {"sku": "vehicle-smallcar", "name": "小型车", "price": 160, "type": "item", "emoji": "🚗", "cat": "车辆", "stock": 999, "desc": "官方车型 · 标准 · 4 座 · Base.SmallCar。灵巧好停车，钻小巷和找车位都方便。", "aliases": ["小型车", "SmallCar", "Base.SmallCar"], "vehicle": true, "plate": "鼠A·60004", "color": "银灰色", "vtype": "标准", "seats": 4, "gameId": "Base.SmallCar"},
    {"sku": "vehicle-moderncar02", "name": "现代轿车", "price": 200, "type": "item", "emoji": "🚗", "cat": "车辆", "stock": 999, "desc": "官方车型 · 运动 · 4 座 · Base.ModernCar02。线条现代的轿车，舒适度和动力都不错。", "aliases": ["现代轿车", "ModernCar02", "Base.ModernCar02"], "vehicle": true, "plate": "鼠A·60005", "color": "警蓝白", "vtype": "运动", "seats": 4, "gameId": "Base.ModernCar02"},
    {"sku": "vehicle-pickupvan", "name": "皮卡厢式车", "price": 260, "type": "item", "emoji": "🛻", "cat": "车辆", "stock": 999, "desc": "官方车型 · 重型 · 2 座 · Base.PickUpVan。皮卡底盘加封闭货厢，既能拉货也能挡风挡雨。", "aliases": ["皮卡厢式车", "PickUpVan", "Base.PickUpVan"], "vehicle": true, "plate": "鼠A·60006", "color": "军绿色", "vtype": "重型", "seats": 2, "gameId": "Base.PickUpVan"},
    {"sku": "vehicle-moderncar", "name": "现代轿车", "price": 200, "type": "item", "emoji": "🚗", "cat": "车辆", "stock": 999, "desc": "官方车型 · 运动 · 4 座 · Base.ModernCar。另一款现代轿车，日常代步与短途搜刮都合适。", "aliases": ["现代轿车", "ModernCar", "Base.ModernCar"], "vehicle": true, "plate": "鼠A·60007", "color": "米白色", "vtype": "运动", "seats": 4, "gameId": "Base.ModernCar"},
    {"sku": "vehicle-basesuv", "name": "全地形SUV", "price": 260, "type": "item", "emoji": "🚙", "cat": "车辆", "stock": 999, "desc": "官方车型 · 重型 · 4 座 · Base.SUV。四驱全地形 SUV，空间与通过性兼顾，适合一家人的主力座驾。", "aliases": ["全地形SUV", "SUV", "Base.SUV", "全地形"], "vehicle": true, "plate": "鼠A·60008", "color": "沙黄色", "vtype": "重型", "seats": 4, "gameId": "Base.SUV"},
    {"sku": "vehicle-vanseats", "name": "六座面包车", "price": 260, "type": "item", "emoji": "🚐", "cat": "车辆", "stock": 999, "desc": "官方车型 · 重型 · 6 座 · Base.VanSeats。六座大面包，拉人拉货都在行，是避难所小队的通勤首选。", "aliases": ["六座面包车", "VanSeats", "Base.VanSeats"], "vehicle": true, "plate": "鼠A·60009", "color": "米白色", "vtype": "重型", "seats": 6, "gameId": "Base.VanSeats"},
    {"sku": "vehicle-basevan", "name": "面包车", "price": 260, "type": "item", "emoji": "🚐", "cat": "车辆", "stock": 999, "desc": "官方车型 · 重型 · 2 座 · Base.Van。经典面包车，皮实能装，是末日搬迁的好帮手。", "aliases": ["面包车", "Van", "Base.Van"], "vehicle": true, "plate": "鼠A·60010", "color": "奶白色", "vtype": "重型", "seats": 2, "gameId": "Base.Van"},
    {"sku": "vehicle-vanradio", "name": "电台转播车", "price": 260, "type": "item", "emoji": "🚐", "cat": "车辆", "stock": 999, "desc": "官方车型 · 重型 · 2 座 · Base.VanRadio。带电台设备的转播车，在末日里守住电波与消息。", "aliases": ["电台转播车", "VanRadio", "Base.VanRadio"], "vehicle": true, "plate": "鼠A·60011", "color": "银灰色", "vtype": "重型", "seats": 2, "gameId": "Base.VanRadio"},
    {"sku": "vehicle-smallcar02", "name": "小型车", "price": 160, "type": "item", "emoji": "🚗", "cat": "车辆", "stock": 999, "desc": "官方车型 · 标准 · 4 座 · Base.SmallCar02。另一款小型车，轻快省油，适合城镇穿梭。", "aliases": ["小型车", "SmallCar02", "Base.SmallCar02"], "vehicle": true, "plate": "鼠A·60012", "color": "奶白色", "vtype": "标准", "seats": 4, "gameId": "Base.SmallCar02"},
    {"sku": "vehicle-carluxury", "name": "豪华轿车", "price": 200, "type": "item", "emoji": "🚘", "cat": "车辆", "stock": 999, "desc": "官方车型 · 运动 · 2 座 · Base.CarLuxury。真皮座椅配大排量，末日前是身份象征，末日后是安静的庇护所。", "aliases": ["豪华轿车", "CarLuxury", "Base.CarLuxury"], "vehicle": true, "plate": "鼠A·60013", "color": "暗红色", "vtype": "运动", "seats": 2, "gameId": "Base.CarLuxury"},
    {"sku": "vehicle-racecar12", "name": "赛车", "price": 200, "type": "item", "emoji": "🏎️", "cat": "车辆", "stock": 999, "desc": "官方车型 · 运动 · 4 座 · Base.RaceCar12。为速度而生，引擎声能传遍整条街。", "aliases": ["赛车", "RaceCar12", "Base.RaceCar12"], "vehicle": true, "plate": "鼠A·60014", "color": "暗红色", "vtype": "运动", "seats": 4, "gameId": "Base.RaceCar12"},
    {"sku": "vehicle-trailer-horsebox", "name": "运马拖车", "price": 80, "type": "item", "emoji": "🚛", "cat": "车辆", "stock": 999, "desc": "官方车型 · 拖车 · 0 座 · Base.Trailer_Horsebox。运马用的厢式拖车，也能改造成临时货仓。", "aliases": ["运马拖车", "Trailer_Horsebox", "Base.Trailer_Horsebox"], "vehicle": true, "plate": "鼠A·60015", "color": "棕褐色", "vtype": "拖车", "seats": 0, "gameId": "Base.Trailer_Horsebox"},
    {"sku": "vehicle-trailer-livestock", "name": "牲畜拖车", "price": 80, "type": "item", "emoji": "🚛", "cat": "车辆", "stock": 999, "desc": "官方车型 · 拖车 · 0 座 · Base.Trailer_Livestock。栏栅式牲畜拖车，通风好、容量大。", "aliases": ["牲畜拖车", "Trailer_Livestock", "Base.Trailer_Livestock"], "vehicle": true, "plate": "鼠A·60016", "color": "棕褐色", "vtype": "拖车", "seats": 0, "gameId": "Base.Trailer_Livestock"},
    {"sku": "vehicle-trailer", "name": "拖车", "price": 80, "type": "item", "emoji": "🚛", "cat": "车辆", "stock": 999, "desc": "官方车型 · 拖车 · 0 座 · Base.Trailer。基础平板拖车，拉货、搬物资都靠它。", "aliases": ["拖车", "Trailer", "Base.Trailer"], "vehicle": true, "plate": "鼠A·60017", "color": "军绿色", "vtype": "拖车", "seats": 0, "gameId": "Base.Trailer"},
    {"sku": "vehicle-traileradvert", "name": "广告拖车", "price": 80, "type": "item", "emoji": "🚛", "cat": "车辆", "stock": 999, "desc": "官方车型 · 拖车 · 0 座 · Base.TrailerAdvert。带广告牌的拖车，醒目又实用。", "aliases": ["广告拖车", "TrailerAdvert", "Base.TrailerAdvert"], "vehicle": true, "plate": "鼠A·60018", "color": "米白色", "vtype": "拖车", "seats": 0, "gameId": "Base.TrailerAdvert"},
    {"sku": "vehicle-trailercover", "name": "篷布拖车", "price": 80, "type": "item", "emoji": "🚛", "cat": "车辆", "stock": 999, "desc": "官方车型 · 拖车 · 0 座 · Base.TrailerCover。带篷布的拖车，遮风挡雨，物资不易受潮。", "aliases": ["篷布拖车", "TrailerCover", "Base.TrailerCover"], "vehicle": true, "plate": "鼠A·60019", "color": "沙黄色", "vtype": "拖车", "seats": 0, "gameId": "Base.TrailerCover"},
    { sku: "supply-code", name: "神秘补给兑换码", price: 39, type: "code", emoji: "🎟️", cat: "兑换码", stock: 999, desc: "自动发码：支付后立刻生成 PZ-XXXX-XXXX 兑换码，可复制保存并在「我的订单」回查。站内兑换码，暂不支持真实兑换。", aliases: ["code-supply", "pz-code", "code", "兑换码", "补给兑换码", "神秘补给兑换码", "PZ 玩家补给兑换码", "PZ 玩家补给兑换码"] },
    { sku: "adult-condoms", name: "避孕套", price: 18, type: "item", emoji: "🛡️", cat: "成人用品", stock: 999, desc: "末日防护，安全第一：18+ 虚拟道具，仅供娱乐。", aliases: ["避孕套", "安全套", "Condoms", "condoms", "adult-condoms"], adult: true },
    { sku: "adult-dildo", name: "假阳具", price: 88, type: "item", emoji: "🍆", cat: "成人用品", stock: 999, desc: "末日也要找点乐子：18+ 虚拟道具，仅供娱乐。", aliases: ["假阳具", "假吊", "情趣用品", "Dildo", "dildo", "adult-dildo"], adult: true },
    { sku: "adult-lube", name: "润滑液", price: 30, type: "item", emoji: "💧", cat: "成人用品", stock: 999, desc: "成年人的小默契：18+ 虚拟道具，仅供娱乐。", aliases: ["润滑液", "润滑剂", "Lube", "lube", "adult-lube"], adult: true },
    { sku: "adult-lingerie", name: "情趣内衣", price: 48, type: "item", emoji: "👙", cat: "成人用品", stock: 999, desc: "末日穿搭的隐藏款：18+ 虚拟道具，仅供娱乐。", aliases: ["情趣内衣", "内衣", "Lingerie", "lingerie", "adult-lingerie"], adult: true },
  ];
  var CATALOG = [];
  var CATALOG_BY_SKU = Object.create(null);
  var ALIAS_INDEX = Object.create(null);
  var CATALOG_CUSTOM_KEY = 'pz_catalog_custom';
  var CATALOG_CATS = ['食物饮料', '医疗', '武器', '弹药', '工具', '生存', '建材', '车辆零件', '娱乐', '成人用品', '车辆', '衣物书籍', '种子', '兑换码'];
  var VEHICLES_KEY = 'pz_vehicles';

  function catalogStorage() { try { return root.localStorage; } catch (e) { return null; } }
  function catalogCustomEmpty() { return { version: 1, added: [], overrides: {}, hidden: [], deleted: [] }; }
  function catalogCleanText(v, max) { return trimStr(v).replace(/\s+/g, ' ').slice(0, max || 24); }
  function catalogCleanPrice(v) { var n = Number(v); if (!isFinite(n)) return null; n = Math.round(n * 100) / 100; if (n < 0 || n > 99999) return null; return n; }
  function catalogCleanStock(v) { var n = Math.floor(Number(v)); if (!isFinite(n) || n < 0 || n > 99999) return null; return n; }
  function catalogCleanEmoji(v) {
    var t = trimStr(v);
    try { if (typeof Array.from === 'function') return Array.from(t).slice(0, 4).join(''); } catch (e) { /* noop */ }
    return t.slice(0, 8);
  }
  function catalogBaseSkuSet() { var set = Object.create(null); for (var i = 0; i < BASE_CATALOG.length; i++) set[BASE_CATALOG[i].sku] = true; return set; }

  function sanitizeCatalogCustom(obj) {
    var out = catalogCustomEmpty();
    if (!obj || typeof obj !== 'object') return out;
    var baseSet = catalogBaseSkuSet();
    var seen = {};
    for (var k in baseSet) seen[k] = true;
    if (Array.isArray(obj.added)) {
      for (var i = 0; i < obj.added.length; i++) {
        var a = obj.added[i]; if (!a || typeof a !== 'object') continue;
        var sku = String(a.sku || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
        if (!sku || seen[sku]) continue;
        var name = catalogCleanText(a.name, 30); if (!name) continue;
        var price = catalogCleanPrice(a.price); if (price == null) price = 10;
        var stock = catalogCleanStock(a.stock); if (stock == null) stock = 999;
        var type = a.type === 'code' ? 'code' : 'item';
        var cat = catalogCleanText(a.cat, 12) || '其他';
        var rec = { sku: sku, name: name, emoji: catalogCleanEmoji(a.emoji) || '📦', cat: cat, price: price, stock: stock, desc: trimStr(a.desc).slice(0, 300), type: type, aliases: [name], custom: true };
        if (a.vehicle || cat === '车辆') { rec.vehicle = true; rec.plate = trimStr(a.plate).slice(0, 20); rec.color = trimStr(a.color).slice(0, 20); }
        out.added.push(rec); seen[sku] = true;
      }
    }
    if (obj.overrides && typeof obj.overrides === 'object' && !Array.isArray(obj.overrides)) {
      for (var sku2 in obj.overrides) {
        if (!Object.prototype.hasOwnProperty.call(obj.overrides, sku2)) continue;
        var ov = obj.overrides[sku2]; if (!ov || typeof ov !== 'object') continue;
        var clean = {};
        if (ov.name != null) { var nm = catalogCleanText(ov.name, 30); if (nm) clean.name = nm; }
        if (ov.emoji != null) { var em = catalogCleanEmoji(ov.emoji); if (em) clean.emoji = em; }
        if (ov.cat != null) { var ct = catalogCleanText(ov.cat, 12); if (ct) clean.cat = ct; }
        if (ov.price != null) { var pr = catalogCleanPrice(ov.price); if (pr != null) clean.price = pr; }
        if (ov.stock != null) { var st = catalogCleanStock(ov.stock); if (st != null) clean.stock = st; }
        if (ov.desc != null) clean.desc = trimStr(ov.desc).slice(0, 300);
        if (ov.plate != null) clean.plate = trimStr(ov.plate).slice(0, 20);
        if (ov.color != null) clean.color = trimStr(ov.color).slice(0, 20);
        if (ov.vehicle != null) clean.vehicle = !!ov.vehicle;
        if (Object.keys(clean).length) out.overrides[sku2] = clean;
      }
    }
    function uniqList(arr, skipBase) {
      var outL = [];
      if (!Array.isArray(arr)) return outL;
      for (var i = 0; i < arr.length; i++) {
        var x = String(arr[i] || '');
        if (!x || outL.indexOf(x) >= 0) continue;
        if (skipBase && !baseSet[x]) continue;
        outL.push(x);
      }
      return outL;
    }
    out.hidden = uniqList(obj.hidden, false);
    out.deleted = uniqList(obj.deleted, true);
    return out;
  }

  function readCatalogCustom() {
    var st = catalogStorage(); if (!st) return catalogCustomEmpty();
    try { var raw = st.getItem(CATALOG_CUSTOM_KEY); return sanitizeCatalogCustom(raw ? JSON.parse(raw) : null); } catch (e) { return catalogCustomEmpty(); }
  }
  function writeCatalogCustom(data) {
    var st = catalogStorage(); if (!st) return false;
    try { st.setItem(CATALOG_CUSTOM_KEY, JSON.stringify(sanitizeCatalogCustom(data))); return true; } catch (e) { return false; }
  }
  function catalogApplyOverride(base, ov) {
    var p = {};
    for (var k in base) if (Object.prototype.hasOwnProperty.call(base, k)) p[k] = base[k];
    if (ov) {
      for (var f in ov) if (Object.prototype.hasOwnProperty.call(ov, f) && ov[f] !== undefined) p[f] = ov[f];
      p.customized = true;
    }
    return p;
  }
  var allItemsMerged = false;
  /* 「娱乐」分类：乐器 / 书籍漫画 / 纪念品 / 体育用品 / 收音机电视通讯（整类）+ 部分电子娱乐、烟花派对、桌游棋牌、乐器箱包（按 gameId 精选）。 */
  var ENTERTAINMENT_SOURCE_TAGS = { 'Instruments': true, 'Literature': true, 'Mementos': true, 'Sports': true, 'Communication': true };
  var ENTERTAINMENT_GAME_IDS = {
    'CDplayer': true, 'Earbuds': true, 'Headphones': true, 'VideoGame': true, 'Microphone': true, 'Speaker': true, 'Amplifier': true,
    'RadioReceiver': true, 'RadioTransmitter': true, 'Receiver': true, 'Remote': true,
    'Firecracker': true, 'Firecracker_Crafted': true, 'NoiseTrap': true, 'NoiseTrapTriggered': true,
    'Sparklers': true,
    'CheckerBoard': true, 'ChessBlack': true, 'ChessWhite': true, 'Dice': true, 'Dice_Bone': true, 'Dice_Wood': true, 'CardDeck': true, 'PokerChips': true,
    'Guitarcase': true, 'Bag_FluteCase': true, 'Bag_SaxophoneCase': true, 'Bag_TrumpetCase': true, 'Bag_ViolinCase': true, 'DiceBag': true
  };
  /** 把 window.PZ_ITEMS_ALL（3673 件全量物品）并入 BASE_CATALOG；原有 74 件在前，按 sku 去重，不修改原对象。 */
  function mergeAllItemsIntoBase() {
    if (allItemsMerged) return;
    var ext = [];
    try { ext = (root && Array.isArray(root.PZ_ITEMS_ALL)) ? root.PZ_ITEMS_ALL : []; } catch (e) { ext = []; }
    if (!ext.length) return;
    allItemsMerged = true;
    var seen = Object.create(null);
    for (var i = 0; i < BASE_CATALOG.length; i++) seen[BASE_CATALOG[i].sku] = true;
    for (var j = 0; j < ext.length; j++) {
      var x = ext[j];
      if (!x || typeof x !== 'object') continue;
      var sku = trimStr(x.sku);
      if (!sku || seen[sku]) continue;
      var name = trimStr(x.name) || sku;
      var price = Number(x.price);
      if (!isFinite(price) || price < 0) price = 10;
      var cat = trimStr(x.cat) || '其他';
      var aliases = [];
      if (Array.isArray(x.aliases)) {
        for (var k = 0; k < x.aliases.length && aliases.length < 8; k++) { var al = trimStr(x.aliases[k]); if (al && aliases.indexOf(al) < 0) aliases.push(al); }
      }
      if (aliases.indexOf(name) < 0) aliases.unshift(name);
      var rec = {
        sku: sku,
        name: name,
        price: Math.round(price * 100) / 100,
        type: 'item',
        emoji: trimStr(x.emoji) || '📦',
        cat: cat,
        stock: (typeof x.stock === 'number' && isFinite(x.stock) && x.stock >= 0) ? Math.floor(x.stock) : 999,
        desc: trimStr(x.desc) || ('《僵毁》游戏物品 · ' + cat),
        aliases: aliases,
        gameId: trimStr(x.gameId),
        allItem: true
      };
      var _origTag = '';
      var _dm = /·\s*(.+)$/.exec(rec.desc || '');
      if (_dm) _origTag = _dm[1].trim();
      var _gid = rec.gameId.indexOf('Base.') === 0 ? rec.gameId.slice(5) : rec.gameId;
      if (ENTERTAINMENT_SOURCE_TAGS[_origTag] || ENTERTAINMENT_GAME_IDS[_gid]) {
        rec.origCat = rec.cat;
        rec.origTag = _origTag;
        rec.cat = '娱乐';
      }
      seen[sku] = true;
      BASE_CATALOG.push(rec);
    }
  }

  function rebuildCatalog() {
    mergeAllItemsIntoBase();
    var cust = readCatalogCustom();
    var hidden = Object.create(null), deleted = Object.create(null);
    for (var i = 0; i < cust.hidden.length; i++) hidden[cust.hidden[i]] = true;
    for (var j = 0; j < cust.deleted.length; j++) deleted[cust.deleted[j]] = true;
    var out = [], by = Object.create(null), alias = Object.create(null);
    function push(p) {
      p._search = ((p.name || '') + ' ' + (p.cat || '') + ' ' + (p.origCat || '') + ' ' + (p.sku || '') + ' ' + (p.desc || '') + ' ' + (p.gameId || '') + ' ' + (p.plate || '') + ' ' + (p.color || '') + ' ' + ((p.aliases || []).join(' '))).toLowerCase();
      out.push(p); by[p.sku] = p;
      var names = [p.sku, p.name].concat(p.aliases || []);
      for (var n = 0; n < names.length; n++) {
        var key = compactKey(names[n]);
        if (key && !alias[key]) alias[key] = p.sku;
      }
    }
    for (var b = 0; b < BASE_CATALOG.length; b++) {
      var bp = BASE_CATALOG[b];
      if (deleted[bp.sku] || hidden[bp.sku]) continue;
      push(catalogApplyOverride(bp, cust.overrides[bp.sku]));
    }
    for (var a = 0; a < cust.added.length; a++) {
      var ap = cust.added[a];
      if (deleted[ap.sku] || hidden[ap.sku]) continue;
      var ova = catalogApplyOverride(ap, cust.overrides[ap.sku]);
      ova.custom = true;
      push(ova);
    }
    CATALOG = out; CATALOG_BY_SKU = by; ALIAS_INDEX = alias;
    return cust;
  }
  function isCatalogSkuBlocked(sku) {
    var s = trimStr(sku); if (!s) return false;
    var cust = readCatalogCustom();
    return cust.hidden.indexOf(s) >= 0 || cust.deleted.indexOf(s) >= 0;
  }
  function catalogSkuExists(sku, cust) {
    for (var i = 0; i < BASE_CATALOG.length; i++) if (BASE_CATALOG[i].sku === sku) return true;
    for (var j = 0; j < cust.added.length; j++) if (cust.added[j].sku === sku) return true;
    return false;
  }
  function catalogReadStockMap() {
    var st = catalogStorage(); if (!st) return {};
    try { var m = JSON.parse(st.getItem('pz_stock') || '{}'); return m && typeof m === 'object' && !Array.isArray(m) ? m : {}; } catch (e) { return {}; }
  }
  function catalogWriteStock(sku, stock) {
    var st = catalogStorage(); if (!st) return false;
    var m = catalogReadStockMap(); m[sku] = stock;
    try { st.setItem('pz_stock', JSON.stringify(m)); return true; } catch (e) { return false; }
  }
  function catalogEffectiveStock(sku, fallback) {
    var m = catalogReadStockMap();
    return typeof m[sku] === 'number' ? m[sku] : (typeof fallback === 'number' ? fallback : 0);
  }
  /** 管理端：全部 SKU（含已下架/已删除；已删除默认商品可恢复）。 */
  function catalogAdminList() {
    var cust = readCatalogCustom();
    var hidden = Object.create(null), deleted = Object.create(null);
    for (var i = 0; i < cust.hidden.length; i++) hidden[cust.hidden[i]] = true;
    for (var j = 0; j < cust.deleted.length; j++) deleted[cust.deleted[j]] = true;
    var items = [];
    var stockMap = catalogReadStockMap();
    function _eff(sku, fallback) { return typeof stockMap[sku] === 'number' ? stockMap[sku] : (typeof fallback === 'number' ? fallback : 0); }
    for (var b = 0; b < BASE_CATALOG.length; b++) {
      var bp = BASE_CATALOG[b];
      var p = catalogApplyOverride(bp, cust.overrides[bp.sku]);
      p._base = true; p._custom = false;
      p._hidden = !!hidden[bp.sku]; p._deleted = !!deleted[bp.sku];
      p._stock = _eff(bp.sku, p.stock);
      items.push(p);
    }
    for (var a = 0; a < cust.added.length; a++) {
      var ap = cust.added[a];
      var q = catalogApplyOverride(ap, cust.overrides[ap.sku]);
      q._base = false; q._custom = true; q.custom = true;
      q._hidden = !!hidden[ap.sku]; q._deleted = false;
      q._stock = _eff(ap.sku, q.stock);
      items.push(q);
    }
    return { items: items, custom: cust };
  }
  function catalogFindAdmin(sku) {
    var list = catalogAdminList().items;
    for (var i = 0; i < list.length; i++) if (list[i].sku === sku) return list[i];
    return null;
  }
  function catalogNewSku(cust) {
    var base = 'custom-' + Date.now().toString(36);
    for (var n = 0; n < 80; n++) {
      var cand = base + (n ? '-' + n : '');
      if (!catalogSkuExists(cand, cust)) return cand;
    }
    return 'custom-' + Math.random().toString(36).slice(2, 8);
  }
  /**
   * 管理端保存（新增或编辑）。input: { sku?, name, emoji, cat, price, stock, desc, plate?, color?, type? }
   * 新增：写入 added；编辑默认商品：写入 overrides（+ 库存 pz_stock）；编辑自定义商品：直接改 added。
   * 返回 { ok, sku?, error? }。
   */
  function catalogAdminSave(input) {
    input = input || {};
    var cust = readCatalogCustom();
    var wantSku = trimStr(input.sku).toLowerCase();
    var editing = wantSku ? catalogFindAdmin(wantSku) : null;
    if (wantSku && !editing) return { ok: false, error: '未找到要编辑的商品（可能已被删除）。' };
    var name = catalogCleanText(input.name, 30);
    if (!name) return { ok: false, error: '请填写商品名称（1–30 个字符）。' };
    var emoji = catalogCleanEmoji(input.emoji);
    if (!emoji) return { ok: false, error: '请填写商品 emoji 图标。' };
    var cat = catalogCleanText(input.cat, 12);
    if (!cat) return { ok: false, error: '请选择或填写商品分类。' };
    var price = catalogCleanPrice(input.price);
    if (price == null) return { ok: false, error: '鼠币价格需为 0–99999 之间的数字。' };
    var stock = catalogCleanStock(input.stock);
    if (stock == null) return { ok: false, error: '库存需为 0–99999 的整数（0 = 售罄）。' };
    var desc = trimStr(input.desc).slice(0, 300);
    var plate = trimStr(input.plate).slice(0, 20);
    var color = trimStr(input.color).slice(0, 20);
    var isVehicleCat = cat === '车辆';
    var sku = wantSku;
    var wasAdded = false;
    if (!editing) {
      sku = catalogNewSku(cust);
      var rec = { sku: sku, name: name, emoji: emoji, cat: cat, price: price, stock: stock, desc: desc, type: input.type === 'code' ? 'code' : 'item', aliases: [name], custom: true };
      if (isVehicleCat) { rec.vehicle = true; rec.plate = plate || ''; rec.color = color || ''; }
      cust.added.push(rec);
    } else if (editing._custom) {
      for (var i = 0; i < cust.added.length; i++) {
        if (cust.added[i].sku === sku) {
          var a = cust.added[i];
          a.name = name; a.emoji = emoji; a.cat = cat; a.price = price; a.stock = stock; a.desc = desc; a.aliases = [name];
          if (isVehicleCat) { a.vehicle = true; a.plate = plate; a.color = color; }
          else { a.vehicle = false; a.plate = ''; a.color = ''; }
          break;
        }
      }
      delete cust.overrides[sku];
      wasAdded = true;
    } else {
      var ov = cust.overrides[sku] || {};
      ov.name = name; ov.emoji = emoji; ov.cat = cat; ov.price = price; ov.stock = stock; ov.desc = desc;
      ov.vehicle = isVehicleCat;
      if (isVehicleCat) { ov.plate = plate; ov.color = color; }
      else { delete ov.plate; delete ov.color; }
      cust.overrides[sku] = ov;
    }
    if (!writeCatalogCustom(cust)) return { ok: false, error: '写入 localStorage 失败，商品未保存。' };
    if (editing && editing._base && !isVehicleCat && !editing.vehicle) {
      // 分类从车辆改为非车辆时，移除 override 里的车辆字段
      var c2 = readCatalogCustom(); var ov2 = c2.overrides[sku]; if (ov2) { delete ov2.plate; delete ov2.color; writeCatalogCustom(c2); }
    }
    catalogWriteStock(sku, stock);
    rebuildCatalog();
    return { ok: true, sku: sku, added: !editing, wasAdded: wasAdded };
  }
  function catalogAdminSetHidden(sku, hide) {
    var s = trimStr(sku); if (!s || !catalogFindAdmin(s)) return false;
    var cust = readCatalogCustom();
    var idx = cust.hidden.indexOf(s);
    if (hide && idx < 0) cust.hidden.push(s);
    if (!hide && idx >= 0) cust.hidden.splice(idx, 1);
    if (!writeCatalogCustom(cust)) return false;
    rebuildCatalog();
    return true;
  }
  function catalogAdminDelete(sku) {
    var s = trimStr(sku); var item = catalogFindAdmin(s); if (!item) return false;
    var cust = readCatalogCustom();
    if (item._base) {
      if (cust.deleted.indexOf(s) < 0) cust.deleted.push(s);
      cust.hidden = cust.hidden.filter(function (x) { return x !== s; });
      delete cust.overrides[s];
    } else {
      cust.added = cust.added.filter(function (x) { return x.sku !== s; });
      delete cust.overrides[s];
      cust.hidden = cust.hidden.filter(function (x) { return x !== s; });
    }
    if (!writeCatalogCustom(cust)) return false;
    rebuildCatalog();
    return true;
  }
  function catalogAdminRestore(sku) {
    var s = trimStr(sku); var cust = readCatalogCustom();
    cust.deleted = cust.deleted.filter(function (x) { return x !== s; });
    cust.hidden = cust.hidden.filter(function (x) { return x !== s; });
    if (!writeCatalogCustom(cust)) return false;
    rebuildCatalog();
    return true;
  }
  function catalogAdminReset() {
    var st = catalogStorage(); if (!st) return false;
    try { st.removeItem(CATALOG_CUSTOM_KEY); st.removeItem('pz_stock'); } catch (e) { return false; }
    rebuildCatalog();
    return true;
  }

  /* ---------------- 车管所：名下车辆（pz_vehicles） ---------------- */
  var DEMO_VEHICLE_POOL = [
    { model: '皮卡', emoji: '🛻', prefix: '鼠A' },
    { model: '厢式货车', emoji: '🚐', prefix: '鼠A' },
    { model: '警车', emoji: '🚓', prefix: '鼠A' },
    { model: '越野车', emoji: '🚙', prefix: '鼠B' },
    { model: '房车', emoji: '🚌', prefix: '鼠B' },
    { model: '小轿车', emoji: '🚗', prefix: '鼠C' },
    { model: '摩托', emoji: '🏍️', prefix: '鼠D' }
  ];
  var DEMO_VEHICLE_COLORS = ['军绿色', '米白色', '警蓝白', '沙黄色', '奶白色', '银灰色', '暗红色', '棕褐色'];
  var DEMO_VEHICLE_STATUS = [
    { key: 'driving', label: '可驾驶' },
    { key: 'parked', label: '停放中' },
    { key: 'service', label: '需维修' },
    { key: 'lowfuel', label: '缺油' },
    { key: 'modified', label: '已改装' }
  ];
  function vehicleHash(str) {
    var h = 2166136261 >>> 0;
    var t = String(str || '');
    for (var i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  function vehicleDisplayName(name) { return trimStr(name).replace(/\s+/g, ' ').slice(0, 40); }
  function vehicleKeyOf(name) { return vehicleDisplayName(name).toLowerCase(); }
  function generateDemoVehicles(gameName) {
    var name = vehicleDisplayName(gameName);
    if (!name) return [];
    var h = vehicleHash(name);
    var count = 1 + (h % 4);
    var out = [];
    var statusOffset = (h >>> 5) % DEMO_VEHICLE_STATUS.length;
    for (var i = 0; i < count; i++) {
      var hh = vehicleHash(name + '|' + i + '|pz-vehicle');
      var model = DEMO_VEHICLE_POOL[(h + i * 2 + ((h >>> 3) % 2)) % DEMO_VEHICLE_POOL.length];
      var color = DEMO_VEHICLE_COLORS[(hh + i) % DEMO_VEHICLE_COLORS.length];
      var st = DEMO_VEHICLE_STATUS[(statusOffset + i) % DEMO_VEHICLE_STATUS.length];
      var digits = String(10000 + (hh % 90000));
      out.push({
        id: 'VH-DEMO-' + h.toString(36).toUpperCase() + '-' + i,
        gameName: name,
        model: model.model,
        emoji: model.emoji,
        plate: model.prefix + '·' + digits,
        color: color,
        status: st.key,
        statusLabel: st.label,
        server: (i % 2 === 0) ? 'bao' : 'ace',
        serverName: (i % 2 === 0) ? '宝贝一服' : '血十字二服',
        source: 'demo',
        note: '名下车辆（按玩家游戏名生成）',
        acquiredAt: ''
      });
    }
    return out;
  }
  function readVehicleMapRaw() {
    var st = catalogStorage(); if (!st) return {};
    try { var m = JSON.parse(st.getItem(VEHICLES_KEY) || '{}'); return m && typeof m === 'object' && !Array.isArray(m) ? m : {}; } catch (e) { return {}; }
  }
  function writeVehicleMapRaw(map) {
    var st = catalogStorage(); if (!st) return false;
    try { st.setItem(VEHICLES_KEY, JSON.stringify(map)); return true; } catch (e) { return false; }
  }
  var PZVehicles = {
    storageKey: VEHICLES_KEY,
    norm: vehicleKeyOf,
    /** 车管所查询：返回该角色名下车辆数组（没有则按名字确定性生成 1–4 辆车辆并保存）。 */
    forPlayer: function (gameName) {
      var name = vehicleDisplayName(gameName);
      var key = vehicleKeyOf(name);
      if (!name) return [];
      var map = readVehicleMapRaw();
      var list = Array.isArray(map[key]) ? map[key] : [];
      if (!list.length) { list = generateDemoVehicles(name); map[key] = list; writeVehicleMapRaw(map); }
      return JSON.parse(JSON.stringify(list));
    },
    listAll: function () {
      var map = readVehicleMapRaw(); var all = [];
      for (var k in map) if (Object.prototype.hasOwnProperty.call(map, k) && Array.isArray(map[k])) all = all.concat(map[k]);
      return JSON.parse(JSON.stringify(all));
    },
    demo: function (gameName) { return generateDemoVehicles(gameName); },
    serverNames: function () { return { bao: '宝贝一服', ace: '血十字二服' }; }
  };
  root.PZVehicles = PZVehicles;

  rebuildCatalog();

  function cloneProduct(product) {
    var out = {};
    for (var k in product) {
      if (Object.prototype.hasOwnProperty.call(product, k)) {
        out[k] = product[k];
      }
    }
    return out;
  }

  function getCatalogProduct(input) {
    var key = compactKey(input);
    if (!key) return null;
    var sku = ALIAS_INDEX[key];
    return sku ? CATALOG_BY_SKU[sku] : null;
  }

  function typeFallbackTag(type) {
    if (type === 'code') return '兑换码 · 自动发码';
    return '游戏物品';
  }

  function iconForType(type) {
    if (type === 'code') return 'code';
    return 'backpack';
  }

  /**
   * 解析任意 [data-sku] / data-item 商品，永不返回 null：
   *   - 命中目录 → 返回目录 SKU（保证价格以脚本为准）；
   *   - code-* → 自动生成站内兑换码商品（默认 ¥9.9，可被 data-price 覆盖）；
   *   - 其余未知 SKU → 虚拟商品，从 data-name / data-item / data-price / 邻近卡片文本兜底。
   */
  function resolveProduct(skuInput, hint) {
    hint = hint || {};
    var raw = trimStr(skuInput);
    var known = getCatalogProduct(raw);
    if (known) return cloneProduct(known);

    var hintName = trimStr(hint.name);
    var name = hintName || raw || '自定义商品';
    var price = parsePriceValue(hint.price);
    if (price == null) price = parsePriceValue(hint.nearbyPrice);
    var type = normalizeType(hint.type);
    var lower = raw.toLowerCase();
    var isCode = lower.indexOf('code-') === 0 || lower.indexOf('code') === 0;
    if (!type) {
      if (isCode || /兑换码|激活码|礼包码|cdk/i.test(name + ' ' + raw)) type = 'code';
      else type = 'item';
    }
    if (price == null) price = isCode ? 39 : 0;
    var desc = trimStr(hint.desc) || (type === 'code'
      ? '自动发码体验：即时生成 PZ-XXXX-XXXX 站内兑换码，无真实兑换权益。'
      : '游戏物品 · 站内商品。购买后自动发放到「我的背包」，游戏内到账以服务器同步为准。');
    var emoji = trimStr(hint.emoji) || (type === 'code' ? '🎟️' : '📦');
    return {
      sku: raw || ('custom-' + randomToken(6)),
      name: name,
      price: price,
      type: type,
      emoji: emoji,
      tag: typeFallbackTag(type),
      icon: iconForType(type),
      desc: desc,
      virtual: true,
      aliases: []
    };
  }

  /* ======================================================================
   * 3. 内置 PDF 生成器（纯 ASCII 文本 + 矢量图形；无外链、无字体嵌入）
   *    生成的是带 DEMO 标识的示例交付物，并非完整商品。
   * ==================================================================== */

  var PdfKit = (function () {
    var K = 0.5522847498;
    var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

    function num(n) {
      if (!isFinite(n)) n = 0;
      return String(Math.round(n * 100) / 100);
    }

    function colorParts(hex) {
      var m = /^#?([0-9a-fA-F]{6})$/.exec(hex || '');
      var v = m ? m[1] : '1d1d1f';
      return [
        parseInt(v.slice(0, 2), 16) / 255,
        parseInt(v.slice(2, 4), 16) / 255,
        parseInt(v.slice(4, 6), 16) / 255
      ];
    }

    function rgb(hex) {
      var c = colorParts(hex);
      return num(c[0]) + ' ' + num(c[1]) + ' ' + num(c[2]);
    }

    /** PDF 字符串转义：非 ASCII 替换为空格，保证 byteLength === length。 */
    function pdfEscape(s) {
      return String(s == null ? '' : s)
        .replace(/[^\x20-\x7E]/g, ' ')
        .replace(/\\/g, '\\\\')
        .replace(/\(/g, '\\(')
        .replace(/\)/g, '\\)');
    }

    /** 粗略估算 Helvetica 文本宽度（用于对齐与折行，不需要精确）。 */
    function textWidth(str, size, bold) {
      var w = 0;
      var s = String(str == null ? '' : str);
      for (var i = 0; i < s.length; i++) {
        var ch = s.charAt(i);
        var f;
        if (ch === ' ') f = 0.28;
        else if ("ilI.,:;'|!".indexOf(ch) >= 0) f = 0.28;
        else if ('mwMW@'.indexOf(ch) >= 0) f = 0.86;
        else if (ch >= 'A' && ch <= 'Z') f = 0.67;
        else if (ch >= '0' && ch <= '9') f = 0.56;
        else f = 0.53;
        w += f;
      }
      return w * size * (bold ? 1.06 : 1);
    }

    function Page(w, h) {
      this.w = w;
      this.h = h;
      this.ops = [];
    }

    Page.prototype._y = function (top) { return this.h - top; };

    Page.prototype.raw = function (op) { this.ops.push(op); return this; };

    Page.prototype.bg = function (color) {
      this.ops.push('q ' + rgb(color) + ' rg 0 0 ' + num(this.w) + ' ' + num(this.h) + ' re f Q');
      return this;
    };

    Page.prototype.clip = function (x, top, w, h) {
      this.ops.push('q ' + num(x) + ' ' + num(this.h - top - h) + ' ' + num(w) + ' ' + num(h) + ' re W n');
      return this;
    };

    Page.prototype.unclip = function () { this.ops.push('Q'); return this; };

    Page.prototype.text = function (x, top, str, opts) {
      opts = opts || {};
      var size = opts.size || 10;
      var txt = pdfEscape(str);
      var xPos = x;
      if (opts.align === 'right') xPos = x - textWidth(txt, size, opts.bold);
      else if (opts.align === 'center') xPos = x - textWidth(txt, size, opts.bold) / 2;
      this.ops.push('BT /' + (opts.bold ? 'F2' : 'F1') + ' ' + num(size) + ' Tf ' +
        rgb(opts.color || '#1d1d1f') + ' rg 1 0 0 1 ' + num(xPos) + ' ' + num(this._y(top)) +
        ' Tm (' + txt + ') Tj ET');
      return this;
    };

    /** 自动折行段落，返回下一行基线位置（top 坐标）。 */
    Page.prototype.wrap = function (x, top, str, maxWidth, opts) {
      opts = opts || {};
      var size = opts.size || 9;
      var lh = opts.lineHeight || size * 1.5;
      var words = String(str == null ? '' : str).replace(/\s+/g, ' ').split(' ');
      var lines = [];
      var line = '';
      for (var i = 0; i < words.length; i++) {
        var test = line ? line + ' ' + words[i] : words[i];
        if (line && textWidth(test, size, opts.bold) > maxWidth) {
          lines.push(line);
          line = words[i];
        } else {
          line = test;
        }
      }
      if (line) lines.push(line);
      for (var j = 0; j < lines.length; j++) {
        this.text(x, top + j * lh, lines[j], {
          size: size,
          color: opts.color || '#1d1d1f',
          bold: !!opts.bold
        });
      }
      return top + lines.length * lh;
    };

    Page.prototype.rect = function (x, top, w, h, opts) {
      opts = opts || {};
      var r = opts.radius ? Math.min(opts.radius, w / 2, h / 2) : 0;
      var y0 = top;
      var y1 = top + h;
      var x0 = x;
      var x1 = x + w;
      var self = this;
      function Y(v) { return num(self.h - v); }
      function X(v) { return num(v); }
      var path;
      if (r > 0) {
        var k = K * r;
        path = [
          X(x0 + r) + ' ' + Y(y0) + ' m',
          X(x1 - r) + ' ' + Y(y0) + ' l',
          X(x1 - r + k) + ' ' + Y(y0) + ' ' + X(x1) + ' ' + Y(y0 + r - k) + ' ' + X(x1) + ' ' + Y(y0 + r) + ' c',
          X(x1) + ' ' + Y(y1 - r) + ' l',
          X(x1) + ' ' + Y(y1 - r + k) + ' ' + X(x1 - r + k) + ' ' + Y(y1) + ' ' + X(x1 - r) + ' ' + Y(y1) + ' c',
          X(x0 + r) + ' ' + Y(y1) + ' l',
          X(x0 + r - k) + ' ' + Y(y1) + ' ' + X(x0) + ' ' + Y(y1 - r + k) + ' ' + X(x0) + ' ' + Y(y1 - r) + ' c',
          X(x0) + ' ' + Y(y0 + r) + ' l',
          X(x0) + ' ' + Y(y0 + r - k) + ' ' + X(x0 + r - k) + ' ' + Y(y0) + ' ' + X(x0 + r) + ' ' + Y(y0) + ' c',
          'h'
        ].join(' ');
      } else {
        path = num(x) + ' ' + num(this.h - top - h) + ' ' + num(w) + ' ' + num(h) + ' re';
      }
      var op = 'q ';
      if (opts.fill) op += rgb(opts.fill) + ' rg ';
      if (opts.stroke) op += rgb(opts.stroke) + ' RG ' + num(opts.lw || 0.8) + ' w ';
      if (opts.fill && opts.stroke) op += path + ' B Q';
      else if (opts.fill) op += path + ' f Q';
      else if (opts.stroke) op += path + ' S Q';
      else op += 'Q';
      this.ops.push(op);
      return this;
    };

    Page.prototype.line = function (x1, top1, x2, top2, opts) {
      opts = opts || {};
      var op = 'q ' + rgb(opts.color || '#1d1d1f') + ' RG ' + num(opts.lw || 0.8) + ' w 1 J 1 j ';
      if (opts.dash) op += '[' + opts.dash.join(' ') + '] 0 d ';
      op += num(x1) + ' ' + num(this._y(top1)) + ' m ' + num(x2) + ' ' + num(this._y(top2)) + ' l S Q';
      this.ops.push(op);
      return this;
    };

    /** 折线（仅描边，可虚线）。points: [[x, top], ...] */
    Page.prototype.path = function (points, opts) {
      opts = opts || {};
      var op = 'q ' + rgb(opts.color || '#1d1d1f') + ' RG ' + num(opts.lw || 1) + ' w 1 J 1 j ';
      if (opts.dash) op += '[' + opts.dash.join(' ') + '] 0 d ';
      for (var i = 0; i < points.length; i++) {
        op += num(points[i][0]) + ' ' + num(this._y(points[i][1])) + ' ' + (i ? 'l' : 'm') + ' ';
      }
      op += 'S Q';
      this.ops.push(op);
      return this;
    };

    /** 多边形（填充和/或描边）。points: [[x, top], ...] */
    Page.prototype.poly = function (points, opts) {
      opts = opts || {};
      var op = 'q ';
      if (opts.fill) op += rgb(opts.fill) + ' rg ';
      if (opts.stroke) op += rgb(opts.stroke) + ' RG ' + num(opts.lw || 0.8) + ' w 1 J 1 j ';
      for (var i = 0; i < points.length; i++) {
        op += num(points[i][0]) + ' ' + num(this._y(points[i][1])) + ' ' + (i ? 'l' : 'm') + ' ';
      }
      op += 'h ';
      op += (opts.fill && opts.stroke) ? 'B Q' : (opts.fill ? 'f Q' : 'S Q');
      this.ops.push(op);
      return this;
    };

    Page.prototype.circle = function (cx, top, r, opts) {
      opts = opts || {};
      var k = K * r;
      var X = cx;
      var Y = this._y(top);
      var p = [
        num(X + r) + ' ' + num(Y) + ' m',
        num(X + r) + ' ' + num(Y + k) + ' ' + num(X + k) + ' ' + num(Y + r) + ' ' + num(X) + ' ' + num(Y + r) + ' c',
        num(X - k) + ' ' + num(Y + r) + ' ' + num(X - r) + ' ' + num(Y + k) + ' ' + num(X - r) + ' ' + num(Y) + ' c',
        num(X - r) + ' ' + num(Y - k) + ' ' + num(X - k) + ' ' + num(Y - r) + ' ' + num(X) + ' ' + num(Y - r) + ' c',
        num(X + k) + ' ' + num(Y - r) + ' ' + num(X + r) + ' ' + num(Y - k) + ' ' + num(X + r) + ' ' + num(Y) + ' c',
        'h'
      ].join(' ');
      var op = 'q ';
      if (opts.fill) op += rgb(opts.fill) + ' rg ';
      if (opts.stroke) op += rgb(opts.stroke) + ' RG ' + num(opts.lw || 0.8) + ' w ';
      op += p + ((opts.fill && opts.stroke) ? ' B Q' : (opts.fill ? ' f Q' : ' S Q'));
      this.ops.push(op);
      return this;
    };

    function pdfDate(value) {
      var d = asDate(value);
      try {
        return 'D:' + d.toISOString().replace(/[-:T]/g, '').slice(0, 14) + 'Z';
      } catch (e) {
        return 'D:20260101000000Z';
      }
    }

    function build(pages, meta) {
      meta = meta || {};
      var objs = [];
      var n = pages.length;
      var i, id;
      objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
      var kids = [];
      for (i = 0; i < n; i++) kids.push((6 + i * 2) + ' 0 R');
      objs[2] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + n + ' >>';
      objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
      objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
      objs[5] = '<< /Title (' + pdfEscape(meta.title || 'PZ Supply Demo') + ')' +
        ' /Author (' + pdfEscape(meta.author || 'PZ Supply - fan-made demo') + ')' +
        ' /Subject (' + pdfEscape(meta.subject || 'Demo delivery PDF') + ')' +
        ' /Creator (pz-delivery.js) /Producer (PZ Supply demo PDF builder)' +
        ' /CreationDate (' + pdfDate(meta.date) + ') >>';
      for (i = 0; i < n; i++) {
        var page = pages[i];
        var content = page.ops.join('\n');
        objs[6 + i * 2] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + num(page.w) + ' ' + num(page.h) + ']' +
          ' /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + (7 + i * 2) + ' 0 R >>';
        objs[7 + i * 2] = '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream';
      }
      var out = '%PDF-1.4\n%PZ Supply demo PDF\n';
      var offsets = [];
      for (id = 1; id < objs.length; id++) {
        offsets[id] = out.length;
        out += id + ' 0 obj\n' + objs[id] + '\nendobj\n';
      }
      var xref = out.length;
      out += 'xref\n0 ' + objs.length + '\n';
      out += '0000000000 65535 f \n';
      for (id = 1; id < objs.length; id++) {
        out += String(offsets[id]).padStart(10, '0') + ' 00000 n \n';
      }
      out += 'trailer\n<< /Size ' + objs.length + ' /Root 1 0 R /Info 5 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
      return out;
    }

    return {
      Page: Page,
      build: build,
      textWidth: textWidth,
      base64: function (ascii) { return base64Ascii(ascii); }
    };
  })();

  /* ======================================================================
   * 4. 示例 PDF 内容：路线图（2 页，A4 横向）与新手手册（4 页，A4 纵向）
   * ==================================================================== */

  function drawPdfArrow(page, x1, top1, x2, top2, color, lw) {
    page.line(x1, top1, x2, top2, { color: color, lw: lw, dash: [3.6, 3.2] });
    var ang = Math.atan2(top2 - top1, x2 - x1);
    var len = 7.5;
    var a1 = ang + Math.PI - 0.45;
    var a2 = ang + Math.PI + 0.45;
    page.poly([
      [x2, top2],
      [x2 + Math.cos(a1) * len, top2 + Math.sin(a1) * len],
      [x2 + Math.cos(a2) * len, top2 + Math.sin(a2) * len]
    ], { fill: color });
  }

  function makeRouteMapPdf(order) {
    var W = 842;
    var H = 595;
    var orderId = (order && order.id) || 'PZ-DEMO';
    var issued = formatDateTime(order && order.createdAt ? order.createdAt : new Date()).slice(0, 10);
    var p = new PdfKit.Page(W, H);

    var ink = '#1d1d1f';
    var muted = '#6e6e73';
    var green = '#1f7a4d';
    var greenDark = '#145235';
    var paper = '#f6f4ef';
    var hair = '#d9d5cc';
    var paper2 = '#e8ece3';

    p.bg(paper);

    // ---- 页眉 ----
    p.rect(42, 33, 3, 11, { fill: green, radius: 1.5 });
    p.text(51, 43, 'PZ SUPPLY  /  FIELD GUIDE  /  DEMO', { size: 7.4, bold: true, color: green });
    p.text(800, 43, 'ROUTE MAP  /  01', { size: 7.4, bold: true, color: muted, align: 'right' });
    p.text(42, 78, 'Knox County Route Map', { size: 27, bold: true, color: ink });
    p.text(42, 96, 'A player-made opening route for Project Zomboid. Schematic only - not to scale.', { size: 9.2, color: muted });
    p.rect(684, 58, 116, 21, { radius: 10.5, fill: '#e7f0ea', stroke: '#c6dccf', lw: 0.7 });
    p.text(742, 72, 'DEMO PDF  /  2 PAGES', { size: 6.8, bold: true, color: greenDark, align: 'center' });
    p.line(42, 109, 800, 109, { color: hair, lw: 0.8 });

    // ---- 地图面板 ----
    var mapX = 42;
    var mapY = 122;
    var mapW = 496;
    var mapH = 402;
    p.rect(mapX, mapY, mapW, mapH, { radius: 18, fill: paper2 });

    p.clip(44, 124, 492, 398);
    // 等高线装饰
    p.circle(150, 340, 92, { stroke: '#dbe2d5', lw: 0.8 });
    p.circle(150, 340, 66, { stroke: '#dbe2d5', lw: 0.8 });
    p.circle(368, 322, 126, { stroke: '#dbe2d5', lw: 0.8 });
    p.circle(368, 322, 96, { stroke: '#dde4d8', lw: 0.8 });
    p.circle(238, 470, 74, { stroke: '#dde4d8', lw: 0.8 });

    // 河流
    var river = [
      [36, 172], [96, 152], [148, 156], [194, 181], [238, 197], [288, 193],
      [326, 181], [362, 166], [404, 152], [446, 149], [486, 160], [522, 184], [542, 196]
    ];
    p.path(river, { color: '#c9dfeb', lw: 28 });
    p.path(river, { color: '#dcecf5', lw: 19 });
    p.text(458, 143, 'OHIO RIVER', { size: 6.6, bold: true, color: '#4d7f9e', align: 'center' });

    // 公路网（白色描边 + 灰色线）
    var roads = [
      [[128, 388], [150, 409], [188, 421], [244, 428]],
      [[244, 428], [278, 429], [304, 423], [330, 414], [356, 402]],
      [[356, 402], [375, 372], [381, 336], [375, 302], [366, 272], [356, 242]],
      [[128, 388], [150, 360], [166, 322], [190, 282], [218, 252]],
      [[218, 252], [264, 220], [306, 218], [334, 230], [356, 242]],
      [[356, 242], [400, 218], [438, 202], [470, 196]],
      [[470, 196], [488, 220], [500, 252]]
    ];
    var r;
    for (r = 0; r < roads.length; r++) p.path(roads[r], { color: '#f4f1ea', lw: 5.2 });
    for (r = 0; r < roads.length; r++) p.path(roads[r], { color: '#b9bdb3', lw: 1.7 });

    // 逃生路线（黑色虚线箭头）
    drawPdfArrow(p, 128, 388, 64, 474, '#5f6461', 1.1);
    drawPdfArrow(p, 470, 196, 524, 160, '#5f6461', 1.1);

    // 公路小标签
    p.text(168, 446, 'HWY 31W', { size: 6.2, color: '#7e827a', align: 'center' });
    p.text(307, 446, 'HWY 60', { size: 6.2, color: '#7e827a', align: 'center' });
    p.text(399, 344, 'HWY 63', { size: 6.2, color: '#7e827a' });
    p.text(430, 226, 'DIXIE HWY', { size: 6.2, color: '#7e827a', align: 'center' });
    p.text(498, 274, 'TO THE CITY', { size: 5.9, color: '#8a8f86', align: 'center' });

    // 推荐路线（白色底 + 绿色线）
    var route = [
      [128, 388], [154, 408], [188, 420], [244, 428], [278, 429], [304, 423], [330, 414], [356, 402],
      [375, 372], [381, 336], [375, 302], [366, 272], [356, 242], [326, 236], [292, 240], [258, 244], [218, 252],
      [246, 226], [280, 212], [318, 204], [350, 188], [386, 176], [420, 180], [446, 190], [470, 196]
    ];
    p.path(route, { color: '#ffffff', lw: 5.6 });
    p.path(route, { color: green, lw: 2.6 });

    // 安全屋 / 加油站标记
    function safehouse(x, y, letter) {
      p.rect(x - 8, y - 8, 16, 16, { radius: 4, fill: '#1f7a4d', stroke: '#ffffff', lw: 1.6 });
      p.text(x, y + 3, letter, { size: 7.8, bold: true, color: '#ffffff', align: 'center' });
    }
    function fuel(x, y) {
      p.rect(x - 6.5, y - 6.5, 13, 13, { radius: 3.5, fill: '#c97b1e', stroke: '#ffffff', lw: 1.4 });
      p.text(x, y + 2.7, 'F', { size: 7.2, bold: true, color: '#ffffff', align: 'center' });
    }
    safehouse(104, 338, 'A');
    safehouse(316, 478, 'B');
    safehouse(414, 286, 'C');
    fuel(192, 398);
    fuel(388, 354);
    fuel(446, 182);

    // 站点编号与地名
    var stops = [
      { n: '01', x: 128, y: 388, fill: '#1f7a4d', name: 'MULDRAUGH', sub: 'START  /  DAYS 1-3', lx: 128, ly: 425, ls: 437, align: 'center' },
      { n: '02', x: 244, y: 428, fill: ink, name: 'ROSEWOOD', sub: 'DAYS 4-6', lx: 244, ly: 461, ls: 472, align: 'center' },
      { n: '03', x: 356, y: 402, fill: ink, name: 'MARCH RIDGE', sub: 'DAYS 7-8', lx: 356, ly: 435, ls: 446, align: 'center' },
      { n: '04', x: 356, y: 242, fill: ink, name: 'WEST POINT', sub: 'DAYS 9-11', lx: 356, ly: 211, ls: 222, align: 'center' },
      { n: '05', x: 218, y: 252, fill: ink, name: 'RIVERSIDE', sub: 'DAYS 12-14', lx: 218, ly: 287, ls: 298, align: 'center' },
      { n: '06', x: 470, y: 196, fill: '#b45309', name: 'LOUISVILLE', sub: 'DAY 15+', lx: 470, ly: 230, ls: 241, align: 'center' }
    ];
    for (var s = 0; s < stops.length; s++) {
      var st = stops[s];
      p.circle(st.x, st.y, 14, { fill: '#ffffff' });
      p.circle(st.x, st.y, 11.4, { fill: st.fill });
      p.text(st.x, st.y + 3.1, st.n, { size: 8.2, bold: true, color: '#ffffff', align: 'center' });
      p.text(st.lx, st.ly, st.name, { size: 8.8, bold: true, color: ink, align: st.align });
      p.text(st.lx, st.ls, st.sub, { size: 6.3, bold: true, color: muted, align: st.align });
    }

    p.text(516, 500, 'SCHEMATIC  /  NOT TO SCALE', { size: 6.2, color: '#7e827a', align: 'right' });
    p.unclip();

    // 面板描边
    p.rect(mapX, mapY, mapW, mapH, { radius: 18, stroke: '#d3d9cd', lw: 1 });

    // 图例
    var ly = 542;
    p.line(42, ly - 2, 62, ly - 2, { color: green, lw: 2.6 });
    p.text(67, ly, 'Suggested route', { size: 6.9, color: muted });
    p.circle(148, ly - 2, 5.5, { fill: ink });
    p.text(158, ly, 'Stop / day window', { size: 6.9, color: muted });
    p.rect(238, ly - 8, 11, 11, { radius: 2.5, fill: green });
    p.text(254, ly, 'Safehouse A/B/C', { size: 6.9, color: muted });
    p.rect(336, ly - 8, 11, 11, { radius: 2.5, fill: '#c97b1e' });
    p.text(352, ly, 'Fuel stop', { size: 6.9, color: muted });
    p.line(406, ly - 2, 426, ly - 2, { color: '#5f6461', lw: 1.1, dash: [3.6, 3.2] });
    p.text(431, ly, 'Exit route', { size: 6.9, color: muted });

    // ---- 右侧路线栏 ----
    var sx = 554;
    var sy = 122;
    var sw = 246;
    var sh = 402;
    p.rect(sx, sy, sw, sh, { radius: 18, fill: '#ffffff', stroke: '#e2ded6', lw: 1 });
    p.text(572, 148, 'SUGGESTED ROUTE', { size: 7.2, bold: true, color: green });
    p.text(782, 148, '6 STOPS', { size: 6.8, bold: true, color: muted, align: 'right' });
    p.text(572, 169, 'Start slow. Move when ready.', { size: 12.2, bold: true, color: ink });
    p.line(572, 180, 782, 180, { color: '#ece9e2', lw: 0.8 });

    var rows = [
      ['01', 'Muldraugh', 'DAYS 1-3', 'Low density. Starter loot, garages, motel.'],
      ['02', 'Rosewood', 'DAYS 4-6', 'Fire station, tools, clinic, police station.'],
      ['03', 'March Ridge', 'DAYS 7-8', 'Quiet residential loot; military surplus.'],
      ['04', 'West Point', 'DAYS 9-11', 'Hardware and gun store. High risk.'],
      ['05', 'Riverside', 'DAYS 12-14', 'Bookstore, riverside houses, calmer loot.'],
      ['06', 'Louisville', 'DAY 15+', 'Endgame loot, highest zombie density.']
    ];
    for (var ri = 0; ri < rows.length; ri++) {
      var yc = 204 + ri * 43.2;
      var row = rows[ri];
      p.text(572, yc + 1, row[0], { size: 8.2, bold: true, color: green });
      p.text(594, yc + 1, row[1], { size: 10.2, bold: true, color: ink });
      p.text(782, yc, row[2], { size: 6.6, bold: true, color: muted, align: 'right' });
      p.text(594, yc + 13, row[3], { size: 7.2, color: '#4a4a4e' });
      p.line(594, yc + 22.5, 782, yc + 22.5, { color: '#f0eee9', lw: 0.8 });
    }

    p.rect(572, 450, 210, 56, { radius: 12, fill: '#f1f5ee' });
    p.text(584, 467, 'RULE OF THUMB', { size: 6.6, bold: true, color: green });
    p.text(584, 480, 'Loot only what you can carry. Leave a back', { size: 7.1, color: '#3f4a43' });
    p.text(584, 491, 'door open, and never sleep in an uncleared house.', { size: 7.1, color: '#3f4a43' });

    // ---- 页脚 ----
    p.line(42, 557, 800, 557, { color: hair, lw: 0.8 });
    p.text(42, 572, 'Demo sample PDF - not an official Project Zomboid asset. Fan-made for the PZ Supply store demo.', { size: 6.7, color: muted });
    p.text(800, 572, 'ORDER ' + orderId + '  /  ' + issued, { size: 6.7, bold: true, color: ink, align: 'right' });

    // ---- 第 2 页：出发前检查清单 ----
    var q = new PdfKit.Page(W, H);
    q.bg(paper);
    q.rect(42, 33, 3, 11, { fill: green, radius: 1.5 });
    q.text(51, 43, 'PZ SUPPLY  /  FIELD GUIDE  /  DEMO', { size: 7.4, bold: true, color: green });
    q.text(800, 43, 'ROUTE MAP  /  02', { size: 7.4, bold: true, color: muted, align: 'right' });
    q.text(42, 78, 'Before you leave the house', { size: 27, bold: true, color: ink });
    q.text(42, 96, 'Three short lists for the first run. Read them once, then trust your instincts.', { size: 9.2, color: muted });
    q.line(42, 109, 800, 109, { color: hair, lw: 0.8 });

    var colX = [42, 300, 558];
    var colW = 242;
    var colY = 128;
    var colH = 308;
    for (var ci = 0; ci < 3; ci++) {
      q.rect(colX[ci], colY, colW, colH, { radius: 16, fill: '#ffffff', stroke: '#e5e1d9', lw: 1 });
      q.rect(colX[ci] + 20, colY + 20, 22, 3, { radius: 1.5, fill: ci === 0 ? green : (ci === 1 ? '#b45309' : '#5b6d8a') });
    }

    // 清单 1：PACK FIRST
    q.text(62, 152, 'PACK FIRST', { size: 7.4, bold: true, color: green });
    q.text(62, 173, 'The bare minimum', { size: 14, bold: true, color: ink });
    q.text(62, 188, 'If it does not fit in one bag, it is not essential.', { size: 7.4, color: muted });
    var pack = ['Water bottles x2', 'Canned food for 2 days', 'Can opener', 'Bandage x2 + disinfectant', 'Hammer + nails', 'Saw + screwdriver', 'Backpack / duffel bag', 'Flashlight + spare battery'];
    for (var pi = 0; pi < pack.length; pi++) {
      var py = 214 + pi * 25;
      q.rect(62, py - 8, 9, 9, { radius: 2, stroke: '#9aa096', lw: 0.8, fill: '#ffffff' });
      q.text(79, py, pack[pi], { size: 9.1, color: ink });
    }
    q.text(62, 412, 'Also: check sinks, bathtubs and toilets for water.', { size: 7.3, color: muted });

    // 清单 2：ON THE ROAD
    q.text(320, 152, 'ON THE ROAD', { size: 7.4, bold: true, color: '#b45309' });
    q.text(320, 173, 'Move like a local', { size: 14, bold: true, color: ink });
    q.text(320, 188, 'Noise is the real enemy. Walk more than you run.', { size: 7.4, color: muted });
    var roadTips = [
      'Clear houses one room at a time.',
      'Keep a second exit in sight.',
      'Shove, backpedal, and breathe.',
      'Fight one or two zombies - not five.',
      'Eat and drink before the moodles bite.',
      'Never fight while tired or overloaded.',
      'If it is loud, you are already late.'
    ];
    for (var ti = 0; ti < roadTips.length; ti++) {
      var ty = 216 + ti * 28;
      q.circle(324, ty - 3, 2.2, { fill: '#b45309' });
      q.text(335, ty, roadTips[ti], { size: 9.1, color: ink });
    }

    // 清单 3：IF IT GOES WRONG
    q.text(578, 152, 'IF IT GOES WRONG', { size: 7.4, bold: true, color: '#5b6d8a' });
    q.text(578, 173, 'Break contact, not bones', { size: 14, bold: true, color: ink });
    q.text(578, 188, 'Live to loot another day. Panic kills faster than bites.', { size: 7.4, color: muted });
    var wrongTips = [
      'Break line of sight - do not lead them home.',
      'Run only when the path is clear.',
      'Drop the heavy bag if you must.',
      'Clean and bandage every wound.',
      'A bite is effectively fatal. Do not gamble.',
      'Log out, breathe, and restart tomorrow.'
    ];
    for (var wi = 0; wi < wrongTips.length; wi++) {
      var wy = 216 + wi * 30;
      q.text(578, wy, '0' + (wi + 1), { size: 7.4, bold: true, color: '#5b6d8a' });
      q.wrap(596, wy, wrongTips[wi], 182, { size: 8.7, color: ink, lineHeight: 11.5 });
    }

    // 底部安全屋条
    q.rect(42, 456, 758, 74, { radius: 16, fill: '#eef3ec', stroke: '#d4e0d2', lw: 1 });
    q.text(62, 479, 'SAFEHOUSE BASICS', { size: 7.4, bold: true, color: green });
    q.text(62, 497, 'Two exits. Stairs cleared. Water and food for three days. A backup save before touching mods.', { size: 9.4, color: ink });
    q.text(62, 514, 'A sheet rope, a spare weapon by the bed, and a go-bag you can grab in the dark.', { size: 9.4, color: ink });

    q.line(42, 557, 800, 557, { color: hair, lw: 0.8 });
    q.text(42, 572, 'Demo sample PDF - not an official Project Zomboid asset. Fan-made for the PZ Supply store demo.', { size: 6.7, color: muted });
    q.text(800, 572, 'ORDER ' + orderId + '  /  ' + issued, { size: 6.7, bold: true, color: ink, align: 'right' });

    return PdfKit.build([p, q], {
      title: 'Knox County Route Map - Demo Sample',
      subject: 'PZ Supply demo delivery - route map',
      date: order && order.createdAt
    });
  }

  function makeHandbookPdf(order) {
    var W = 595;
    var H = 842;
    var orderId = (order && order.id) || 'PZ-DEMO';
    var issued = formatDateTime(order && order.createdAt ? order.createdAt : new Date()).slice(0, 10);
    var ink = '#1d1d1f';
    var muted = '#6e6e73';
    var green = '#1f7a4d';
    var greenDark = '#145235';
    var paper = '#f7f5f0';
    var hair = '#d9d5cc';

    var pages = [];

    // ================= 第 1 页：封面 =================
    var c = new PdfKit.Page(W, H);
    c.bg('#13261f');
    c.circle(512, 652, 150, { stroke: '#2a4638', lw: 1 });
    c.circle(512, 652, 108, { stroke: '#2a4638', lw: 1 });
    c.circle(512, 652, 66, { fill: '#1d3a2c' });
    c.rect(42, 46, 3, 11, { fill: '#6fcf97', radius: 1.5 });
    c.text(52, 56, 'PZ SUPPLY  /  FIELD GUIDE  /  DEMO', { size: 7.4, bold: true, color: '#9ed3b4' });
    c.text(553, 56, 'HANDBOOK  /  SAMPLE', { size: 7.4, bold: true, color: '#8ea99a', align: 'right' });

    c.rect(42, 206, 5, 216, { fill: '#6fcf97', radius: 2.5 });
    c.text(66, 228, 'THE FIRST', { size: 58, bold: true, color: '#f7f4ec' });
    c.text(66, 296, 'SEVEN DAYS', { size: 58, bold: true, color: '#f7f4ec' });
    c.text(68, 338, "A beginner's survival handbook for Project Zomboid.", { size: 13.5, color: '#d5e0d8' });
    c.text(68, 361, 'Demo sample  /  4 pages of 48  /  includes order ' + orderId, { size: 8.8, color: '#9bb7a7' });

    c.rect(68, 672, 236, 86, { radius: 14, fill: '#1c352a', stroke: '#2e4f3e', lw: 1 });
    c.text(86, 696, 'ISSUED TO', { size: 6.8, bold: true, color: '#8fbfa4' });
    c.text(86, 715, 'Demo buyer  /  ' + issued, { size: 10, bold: true, color: '#f2efe7' });
    c.text(86, 734, 'Fan-made guide. Not an official product.', { size: 7.6, color: '#9bb7a7' });

    c.line(42, 786, 553, 786, { color: '#2e4f3e', lw: 0.8 });
    c.text(42, 804, 'PZ SUPPLY  /  fan-made demo PDF  /  not affiliated with The Indie Stone', { size: 6.9, color: '#8ea99a' });
    c.text(553, 804, '01 / 04', { size: 7.2, bold: true, color: '#d5e0d8', align: 'right' });
    pages.push(c);

    // 通用内页页眉 / 页脚
    function chrome(page, running, pageNo) {
      page.bg(paper);
      page.rect(42, 34, 3, 10, { fill: green, radius: 1.5 });
      page.text(51, 43, 'PZ SUPPLY  /  THE FIRST SEVEN DAYS', { size: 7.2, bold: true, color: green });
      page.text(553, 43, running, { size: 7.2, bold: true, color: muted, align: 'right' });
      page.line(42, 56, 553, 56, { color: hair, lw: 0.8 });
      page.line(42, 796, 553, 796, { color: hair, lw: 0.8 });
      page.text(42, 812, 'Demo sample - 4 of 48 pages. Not an official Project Zomboid asset. Order ' + orderId, { size: 6.7, color: muted });
      page.text(553, 812, '0' + pageNo + ' / 04', { size: 6.9, bold: true, color: ink, align: 'right' });
    }

    // ================= 第 2 页：Day 1-3 =================
    var p2 = new PdfKit.Page(W, H);
    chrome(p2, 'DAY 1-3  /  SECURE THE BASICS', 2);
    p2.text(42, 96, 'Day 1-3: Secure the basics', { size: 25, bold: true, color: ink });
    p2.wrap(42, 118, 'The first three days are about information, not heroics. Find a safe room, learn what your character needs, and get a feel for how zombies move. The goal is simple: wake up on day four alive, fed and rested.', 511, { size: 9.4, color: '#55555a', lineHeight: 14.5 });

    var cards2 = [
      {
        x: 42, y: 182, accent: green, k: '01  /  BASE',
        title: 'Pick a quiet base',
        lines: [
          'Second floor, two exits, clear stairs.',
          'A house near water beats a fancy house far away.',
          'Avoid glass doors and rooms with one exit.',
          'If you can, rig a sheet rope before you need it.',
          'Clear the building before you sleep in it.'
        ]
      },
      {
        x: 305, y: 182, accent: '#b45309', k: '02  /  LOOT',
        title: 'Loot the essentials',
        lines: [
          'Water: bottles, then sinks, baths and toilets.',
          'Food: canned goods and a can opener first.',
          'Medical: bandages, disinfectant, painkillers.',
          'Tools: hammer, nails, saw, screwdriver, backpack.',
          'Books and a flashlight make long nights easier.'
        ]
      },
      {
        x: 42, y: 390, accent: '#5b6d8a', k: '03  /  COMBAT',
        title: 'Learn to fight gently',
        lines: [
          'Shove to make space; backpedal while you swing.',
          'Deal with one or two zombies, never a crowd.',
          'Never fight while exhausted or overloaded.',
          'Avoid guns early - the noise brings the street.',
          'Walk away. There is always another house.'
        ]
      },
      {
        x: 305, y: 390, accent: '#8a4f7d', k: '04  /  BODY',
        title: 'Watch your moodles',
        lines: [
          'Hunger, thirst and fatigue make you weak.',
          'Panic makes your aim and swings worse.',
          'Heavy load slows and tires you quickly.',
          'Eat, drink and rest before the bars turn red.',
          'Clean and bandage every scratch and cut.'
        ]
      }
    ];
    for (var ci2 = 0; ci2 < cards2.length; ci2++) {
      var card = cards2[ci2];
      p2.rect(card.x, card.y, 246, 190, { radius: 15, fill: '#ffffff', stroke: '#e5e1d9', lw: 1 });
      p2.rect(card.x + 18, card.y + 18, 22, 3, { radius: 1.5, fill: card.accent });
      p2.text(card.x + 18, card.y + 40, card.k, { size: 6.8, bold: true, color: card.accent });
      p2.text(card.x + 18, card.y + 60, card.title, { size: 14.5, bold: true, color: ink });
      for (var li = 0; li < card.lines.length; li++) {
        var ly2 = card.y + 84 + li * 19;
        p2.circle(card.x + 22, ly2 - 3, 1.8, { fill: card.accent });
        p2.wrap(card.x + 31, ly2, card.lines[li], 198, { size: 8.5, color: '#3c3c40', lineHeight: 12 });
      }
    }

    p2.rect(42, 604, 509, 150, { radius: 16, fill: '#eef3ec', stroke: '#d4e0d2', lw: 1 });
    p2.text(62, 630, 'BEFORE DAY 4, TRY TO HAVE', { size: 7.4, bold: true, color: green });
    var checkTitles = ['A safe bed', '3 days of water', '3 days of food', 'A first-aid kit', 'A backup save', 'A go-bag'];
    for (var bi = 0; bi < checkTitles.length; bi++) {
      var bx = 62 + (bi % 3) * 162;
      var by = 658 + Math.floor(bi / 3) * 32;
      p2.rect(bx, by - 9, 10, 10, { radius: 2.5, stroke: '#87a894', lw: 0.9, fill: '#ffffff' });
      p2.text(bx + 17, by, checkTitles[bi], { size: 9.4, color: ink });
    }
    p2.text(62, 731, 'Save often. A backup copy of your save folder is cheaper than a rescue.', { size: 8.4, color: muted });
    pages.push(p2);

    // ================= 第 3 页：Day 4-7 =================
    var p3 = new PdfKit.Page(W, H);
    chrome(p3, 'DAY 4-7  /  SETTLE IN, STAY QUIET', 3);
    p3.text(42, 96, 'Day 4-7: Settle in, stay quiet', { size: 25, bold: true, color: ink });
    p3.wrap(42, 118, 'You have a bed and a bag. Now turn a building into a routine: water, food, rest, repairs. Most runs end because of boredom or greed, not because the zombies were clever. Slow down.', 511, { size: 9.4, color: '#55555a', lineHeight: 14.5 });

    p3.rect(42, 182, 246, 236, { radius: 15, fill: '#ffffff', stroke: '#e5e1d9', lw: 1 });
    p3.rect(304, 182, 247, 236, { radius: 15, fill: '#ffffff', stroke: '#e5e1d9', lw: 1 });
    p3.rect(42, 434, 246, 236, { radius: 15, fill: '#ffffff', stroke: '#e5e1d9', lw: 1 });
    p3.rect(304, 434, 247, 236, { radius: 15, fill: '#ffffff', stroke: '#e5e1d9', lw: 1 });

    // 水与食物
    p3.rect(60, 200, 22, 3, { radius: 1.5, fill: '#1f7a4d' });
    p3.text(60, 222, 'WATER & FOOD', { size: 6.8, bold: true, color: green });
    p3.text(60, 242, 'Make every drop count', { size: 13.5, bold: true, color: ink });
    var waterLines = [
      'Set pots, bowls and buckets outside to catch rain.',
      'Sinks, bathtubs and toilets hold water - bottle it.',
      'Boil questionable water before drinking it.',
      'Canned food is safe cold; cook when you can for a morale boost.',
      'Do not eat wild berries or mushrooms unless you know them.',
      'Ration first. A full stomach today is an empty shelf tomorrow.'
    ];
    for (var wl = 0; wl < waterLines.length; wl++) {
      var wy3 = 270 + wl * 23;
      p3.circle(65, wy3 - 3, 1.8, { fill: green });
      p3.wrap(74, wy3, waterLines[wl], 198, { size: 8.6, color: '#3c3c40', lineHeight: 12.5 });
    }

    // 基地升级
    p3.rect(322, 200, 22, 3, { radius: 1.5, fill: '#b45309' });
    p3.text(322, 222, 'BASE UPGRADES', { size: 6.8, bold: true, color: '#b45309' });
    p3.text(322, 242, 'Build a place worth keeping', { size: 13.5, bold: true, color: ink });
    var baseLines = [
      'Barricade ground-floor windows; clear corpses nearby.',
      'Keep a second exit - stairs plus sheet rope.',
      'Store water, food and medicine on the upper floor.',
      'Make a go-bag: water, food, bandage, weapon, flashlight.',
      'Write down what you have; hoarding without a list wastes time.',
      'Keep lights off at night when you can. Avoid attention.'
    ];
    for (var bl = 0; bl < baseLines.length; bl++) {
      var by3 = 270 + bl * 23;
      p3.circle(327, by3 - 3, 1.8, { fill: '#b45309' });
      p3.wrap(336, by3, baseLines[bl], 200, { size: 8.6, color: '#3c3c40', lineHeight: 12.5 });
    }

    // 战斗进阶
    p3.rect(60, 452, 22, 3, { radius: 1.5, fill: '#5b6d8a' });
    p3.text(60, 474, 'FIGHT SMART', { size: 6.8, bold: true, color: '#5b6d8a' });
    p3.text(60, 494, 'Keep your feet moving', { size: 13.5, bold: true, color: ink });
    var fightLines = [
      'Always keep walking backwards - never stand still.',
      'Use a shove when a zombie gets too close.',
      'A crowbar or baseball bat is a reliable early weapon.',
      'Do not swing when exhausted; break line of sight first.',
      'Stairs, fences and windows can slow a chase.',
      'If a fight is not going your way, leave. Items are replaceable.'
    ];
    for (var fl = 0; fl < fightLines.length; fl++) {
      var fy3 = 522 + fl * 23;
      p3.circle(65, fy3 - 3, 1.8, { fill: '#5b6d8a' });
      p3.wrap(74, fy3, fightLines[fl], 198, { size: 8.6, color: '#3c3c40', lineHeight: 12.5 });
    }

    // 不要做
    p3.rect(322, 452, 22, 3, { radius: 1.5, fill: '#a23b3b' });
    p3.text(322, 474, 'DON\'T DO THIS', { size: 6.8, bold: true, color: '#a23b3b' });
    p3.text(322, 494, 'Mistakes that end runs', { size: 13.5, bold: true, color: ink });
    var dontLines = [
      'Do not fire a gun in town during week one.',
      'Do not sprint everywhere - noise and stamina both cost you.',
      'Do not sleep in an uncleared building.',
      'Do not ignore a bite. It is almost always over.',
      'Do not add or remove map mods carelessly on an existing save.',
      'Do not hoard until you can barely walk.'
    ];
    for (var dl = 0; dl < dontLines.length; dl++) {
      var dy3 = 522 + dl * 23;
      p3.text(327, dy3, 'x', { size: 8.6, bold: true, color: '#a23b3b' });
      p3.wrap(339, dy3, dontLines[dl], 196, { size: 8.6, color: '#3c3c40', lineHeight: 12.5 });
    }
    pages.push(p3);

    // ================= 第 4 页：速查与兜底 =================
    var p4 = new PdfKit.Page(W, H);
    chrome(p4, 'QUICK REFERENCE  /  WHEN THINGS GO WRONG', 4);
    p4.text(42, 96, 'When things go wrong', { size: 25, bold: true, color: ink });
    p4.wrap(42, 118, 'Bad things still happen. Most of them are survivable, and almost all of them are easier with a backup. Keep this page handy.', 511, { size: 9.4, color: '#55555a', lineHeight: 14.5 });

    // 左列：存档与急救
    p4.rect(42, 182, 246, 252, { radius: 15, fill: '#ffffff', stroke: '#e5e1d9', lw: 1 });
    p4.text(60, 206, 'YOUR SAVE IS PRECIOUS', { size: 6.8, bold: true, color: green });
    p4.text(60, 226, 'Back it up before mods', { size: 13.5, bold: true, color: ink });
    p4.wrap(60, 248, 'Windows save folder (default):', 210, { size: 8.2, color: muted, lineHeight: 12 });
    p4.rect(60, 262, 210, 42, { radius: 9, fill: '#f5f3ee', stroke: '#e8e4dc', lw: 0.8 });
    p4.text(70, 279, 'C:\\Users\\<you>\\Zomboid\\Saves', { size: 8.6, bold: true, color: ink });
    p4.text(70, 294, 'Copy it before adding mods or editing files.', { size: 7.3, color: muted });
    var saveLines = [
      'Back up the whole Saves folder to another drive.',
      'Add or remove mods one at a time; test after each change.',
      'Keep a "known good" save from before a new modpack.',
      'If the game crashes on load, read the latest log file first.',
      'When in doubt, start a fresh test save - not your main one.'
    ];
    for (var sl = 0; sl < saveLines.length; sl++) {
      var sy4 = 326 + sl * 20;
      p4.circle(65, sy4 - 3, 1.8, { fill: green });
      p4.wrap(74, sy4, saveLines[sl], 198, { size: 8.4, color: '#3c3c40', lineHeight: 12.2 });
    }

    // 右列：受伤处理 + 求助
    p4.rect(304, 182, 247, 252, { radius: 15, fill: '#ffffff', stroke: '#e5e1d9', lw: 1 });
    p4.text(322, 206, 'WOUNDS & BITES', { size: 6.8, bold: true, color: '#a23b3b' });
    p4.text(322, 226, 'Know what you are dealing with', { size: 13.5, bold: true, color: ink });
    var woundLines = [
      ['Scratch / laceration', 'Disinfect, bandage, and keep moving. There is still a risk of infection.'],
      ['Bite', 'In vanilla, a bite is effectively a death sentence. Isolate, treat, and plan accordingly.'],
      ['Ordinary infection', 'A dirty wound can get infected without zombie infection. Keep it clean.'],
      ['When to run', 'If you are tired, hurt, or outnumbered, disengage. Come back later.']
    ];
    var wy4 = 256;
    for (var w4 = 0; w4 < woundLines.length; w4++) {
      p4.text(322, wy4, woundLines[w4][0], { size: 8.8, bold: true, color: ink });
      wy4 = p4.wrap(322, wy4 + 13, woundLines[w4][1], 210, { size: 8.1, color: '#4a4a4e', lineHeight: 11.6 }) + 10;
    }

    // 底部求助卡
    p4.rect(42, 450, 509, 190, { radius: 16, fill: '#13261f' });
    p4.text(62, 478, 'NEED A HAND?', { size: 7.2, bold: true, color: '#8fbfa4' });
    p4.text(62, 502, 'Save rescue is one email away.', { size: 17, bold: true, color: '#f7f4ec' });
    p4.wrap(62, 524, 'If your save will not load, a mod conflict is eating your world, or you have lost a character, the store offers a one-off save rescue service. Include your order number and a copy of the save - never send your only copy.', 360, { size: 8.6, color: '#cddcd2', lineHeight: 13 });
    p4.text(62, 600, 'Support email: see the store contact page  /  order ' + orderId, { size: 8, bold: true, color: '#f7f4ec' });
    p4.text(62, 620, 'Demo note: this 4-page file is a sample, not the full 48-page handbook.', { size: 7.6, color: '#9bb7a7' });

    p4.line(42, 668, 553, 668, { color: hair, lw: 0.8 });
    p4.text(42, 690, 'Official game: projectzomboid.com  /  Steam App 108600', { size: 8.2, bold: true, color: ink });
    p4.text(42, 706, 'This is a fan-made demo guide. Project Zomboid and its assets belong to The Indie Stone.', { size: 7.8, color: muted });
    p4.text(42, 722, 'Full handbook: 48 pages of routes, base builds, combat drills, mod notes and troubleshooting.', { size: 7.8, color: muted });
    p4.wrap(42, 744, 'Delivery note: the demo store is a pure front-end simulation. This PDF was generated locally in your browser from the order number - no file was downloaded from a server. The full product is not included in this demo.', 500, { size: 7.2, color: '#8a8a8e', lineHeight: 11 });
    pages.push(p4);

    return PdfKit.build(pages, {
      title: 'The First Seven Days - Demo Sample',
      subject: 'PZ Supply demo delivery - beginner handbook sample',
      date: order && order.createdAt
    });
  }

  /* ======================================================================
   * 5. 自动发货：兑换码 / 示例文件 dataURL / 服务受理单
   * ==================================================================== */

  function defaultCodeGenerator(ctx) {
    var random = ctx && typeof ctx.random === 'function' ? ctx.random : defaultRandom;
    return 'PZ-' + randomToken(4, random) + '-' + randomToken(4, random);
  }

  var CODE_RE = /^[A-Z0-9][A-Z0-9-]{3,47}$/;
  var TICKET_RE = /^[A-Z0-9][A-Z0-9-]{3,47}$/;

  function cloneData(value) {
    if (value == null) return value;
    return JSON.parse(JSON.stringify(value));
  }

  /** 给管理面板直接可读的顶层交付摘要（code / ticket / message）。 */
  function deliveryMessage(order, delivery) {
    if (!delivery || typeof delivery !== 'object') return '';
    if (delivery.type === 'item' && (delivery.vehicle || (order && order.vehicle))) {
      var veh = delivery.vehicleInfo || (order && order.vehicleInfo) || {};
      return serverPrefix(order && order.server) + '｜已发放到角色 ' + (delivery.gameName || (order && order.gameName) || '未绑定角色') + ' 名下车辆：' + (delivery.emoji || '🚗') + ' ' + (delivery.name || '') + '（车牌 ' + (veh.plate || (order && order.plate) || '—') + ' · ' + (veh.color || (order && order.color) || '—') + ' · 等待服务器同步）';
    }
    if (delivery.type === 'item') {
      return serverPrefix(order && order.server) + '｜已发放到角色 ' + (delivery.gameName || (order && order.gameName) || '未绑定角色') + '：' + (delivery.emoji || '') + ' ' + (delivery.name || '') + ' ×' + (delivery.qty || 1) + '（服务器同步后出现在背包旁）';
    }
    if (delivery.type === 'trade') {
      return delivery.message || (serverPrefix(order && order.server) + '｜玩家交易成交：' + (delivery.itemName || '') + ' ×' + (delivery.qty || 1) + '，' + (delivery.total || 0) + ' 鼠币（游戏货币）');
    }
    if (delivery.type === 'code') {
      return serverPrefix(order && order.server) + '｜兑换码 ' + (delivery.code || '') + ' 已发放（站内码，无真实兑换权益）';
    }
    if (delivery.type === 'file') {
      var kb = delivery.bytes ? Math.round(delivery.bytes / 1024 * 10) / 10 : 0;
      return '已生成示例文件 ' + (delivery.fileName || '') + (kb ? '（' + kb + ' KB，dataURL 下载）' : '（dataURL 下载）');
    }
    if (delivery.type === 'service') {
      return (delivery.title || '服务已受理') + '，受理编号 ' + (delivery.ticket || '') +
        '，客服将发送邮件至 ' + (order && order.email ? order.email : '下单邮箱') + ' 跟进';
    }
    return '已发货';
  }

  /** 把 delivery 里的关键信息同步到订单顶层，方便管理面板 / 外部脚本读取。 */
  function syncDeliveryFields(order) {
    if (!order) return order;
    var dv = order.delivery;
    if (!dv || typeof dv !== 'object') {
      if (order.code == null) order.code = '';
      if (order.ticket == null) order.ticket = '';
      if (order.message == null) order.message = '';
      return order;
    }
    order.code = dv.type === 'code' ? (dv.code || '') : '';
    order.ticket = dv.ticket || '';
    order.message = deliveryMessage(order, dv);
    return order;
  }

  function sortOrders(list) {
    return list.slice().sort(function (a, b) {
      var ta = Date.parse(a && a.createdAt);
      var tb = Date.parse(b && b.createdAt);
      if (isNaN(ta)) ta = 0;
      if (isNaN(tb)) tb = 0;
      return tb - ta;
    });
  }

  function productFromOrder(order) {
    var known = getCatalogProduct(order.sku);
    if (known) return known;
    var type = normalizeType(order.type) || 'service';
    return {
      sku: order.sku,
      name: order.name || '自定义商品',
      price: Number(order.price) || 0,
      type: type,
      icon: iconForType(type),
      tag: typeFallbackTag(type),
      desc: order.desc || '',
      emoji: order.emoji || '📦',
      vehicle: !!order.vehicle,
      plate: order.plate || '',
      color: order.color || '',
      virtual: true
    };
  }

  function makeTicket(ctx, prefix) {
    var safePrefix = String(prefix || 'SVC').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5) || 'SVC';
    var stamp = dateStamp(ctx.date);
    var existing = Object.create(null);
    for (var i = 0; i < ctx.orders.length; i++) {
      var dv = ctx.orders[i] && ctx.orders[i].delivery;
      if (dv && dv.ticket) existing[String(dv.ticket).toUpperCase()] = true;
    }
    for (var n = 0; n < 50; n++) {
      var ticket = safePrefix + '-' + stamp + '-' + randomToken(4, ctx.random);
      if (TICKET_RE.test(ticket) && !existing[ticket]) return ticket;
    }
    throw shopError('TICKET_FAILED', '受理编号生成失败，请稍后重试。');
  }

  function buildFileDelivery(product, order) {
    if (product && product.fileKind === 'route-map') {
      var mapPdf = makeRouteMapPdf(order);
      return {
        type: 'file',
        title: '路线图 PDF 已生成',
        fileKind: 'pdf',
        fileName: product.fileName || 'PZ-全图路线图.pdf',
        mime: 'application/pdf',
        dataUrl: 'data:application/pdf;base64,' + base64Ascii(mapPdf),
        bytes: mapPdf.length,
        note: '示例交付：这是脚本现场生成的 2 页示例路线图 PDF（带 SAMPLE 与订单号），并非完整商品；正式交付以店主为准。'
      };
    }
    if (product && product.fileKind === 'handbook') {
      var bookPdf = makeHandbookPdf(order);
      return {
        type: 'file',
        title: '新手生存手册示例 PDF 已生成',
        fileKind: 'pdf',
        fileName: product.fileName || 'PZ-新手生存手册-示例版.pdf',
        mime: 'application/pdf',
        dataUrl: 'data:application/pdf;base64,' + base64Ascii(bookPdf),
        bytes: bookPdf.length,
        note: '示例交付：这是 4 页示例 PDF（并非完整 48 页手册，带 SAMPLE 与订单号）；正式交付以店主为准。'
      };
    }
    // 未知 / 自定义文件类商品：给一份真正的文本 dataURL 占位交付物
    var lines = [
      'PZ SUPPLY · 交付说明',
      '========================================',
      '订单号：' + order.id,
      '商品：' + (order.name || order.sku),
      '下单邮箱：' + order.email,
      '生成时间：' + formatDateTime(order.deliveredAt || order.createdAt),
      '',
      '这是一份由 pz-delivery.js 在浏览器本地自动生成的占位交付文件。',
      '该自定义商品没有配置专属文件，因此用本说明代替下载内容。',
      '如需正式交付，请用下单邮箱联系店主，并附上订单号。',
      '',
      '说明：本商店为玩家自建站的站内商店，支付为站内记录，不涉及真实货币交易。'
    ];
    var text = lines.join('\r\n');
    return {
      type: 'file',
      title: '电子文件已生成',
      fileKind: 'text',
      fileName: 'PZ-' + order.id + '-交付说明.txt',
      mime: 'text/plain;charset=utf-8',
      dataUrl: 'data:text/plain;charset=utf-8,' + encodeURIComponent(text),
      bytes: text.length,
      note: '示例交付：该商品未配置专属文件，本文件为自动生成的占位说明，并非真实商品。'
    };
  }

  function buildServiceDelivery(product, order, ctx) {
    var svc = product && product.service && typeof product.service === 'object' ? product.service : null;
    var ticket = makeTicket(ctx, (svc && svc.ticketPrefix) || 'SVC');
    var steps = svc && svc.steps && svc.steps.length ? svc.steps.slice() : [
      '客服会在 24 小时内通过邮箱联系你，确认需求与交付安排。',
      '请保留订单号，回复邮件时附上可加快处理。',
      '如需补充信息，直接回复客服邮件即可。'
    ];
    return {
      type: 'service',
      title: (svc && svc.title) || '服务已受理',
      ticket: ticket,
      summary: (svc && svc.summary) || '你的申请已受理，客服会通过邮箱跟进。',
      steps: steps,
      contactEmail: ctx.contactEmail || DEFAULT_CONTACT_EMAIL,
      note: (svc && svc.note) || '站内环境仅登记受理，不会直接提供对应服务；正式服务需与店主邮件确认。',
      issuedAt: ctx.date.toISOString()
    };
  }

  /* ======================================================================
   * 6. 核心逻辑工厂 createCore(options)
   *    options: { storage?, now?, random?, codeGenerator?, contactEmail? }
   *    - storage：实现 getItem / setItem / removeItem 的对象；缺省用 localStorage。
   *    - now：Date | number | () => Date（测试注入时钟）。
   *    - random：() => [0,1)（测试注入确定性随机）。
   *    - codeGenerator：({sku, orderId, random, existingCodes}) => string。
   *    不依赖 DOM，可在 Node 中直接测试。
   * ==================================================================== */

  function createCore(options) {
    options = options || {};
    var picked = pickStorage(options.storage);
    var state = {
      storage: picked.storage,
      canPersist: picked.canPersist,
      persistFailed: false,
      sessionOnly: [],
      now: options.now == null ? null : options.now,
      random: typeof options.random === 'function' ? options.random : defaultRandom,
      codeGenerator: typeof options.codeGenerator === 'function' ? options.codeGenerator : defaultCodeGenerator,
      contactEmail: trimStr(options.contactEmail) || DEFAULT_CONTACT_EMAIL
    };

    function nowDate() { return resolveNow(state.now); }

    function readRaw() {
      var raw;
      try {
        raw = state.storage.getItem(STORAGE_KEY);
      } catch (e) {
        return [];
      }
      if (!raw) return [];
      var parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (e) {
        return [];
      }
      if (!Array.isArray(parsed)) return [];
      var out = [];
      for (var i = 0; i < parsed.length; i++) {
        if (parsed[i] && typeof parsed[i] === 'object' && typeof parsed[i].id === 'string') {
          out.push(parsed[i]);
        }
      }
      return out;
    }

    /** 读取全部订单（新→旧）。写入失败时以内存中的 sessionOnly 为权威，避免丢单。 */
    function readAll() {
      if (state.persistFailed) return sortOrders(state.sessionOnly.map(cloneData));
      return sortOrders(readRaw());
    }

    function writeAll(list) {
      var trimmed = list.slice(0, MAX_ORDERS);
      // 控制 localStorage 体积：只有最近 MAX_INLINE_FILES 笔文件订单内联保存 dataURL，
      // 更早的文件订单在查询时由 hydrateOrder() 依据订单号 / 时间确定性重算（结果一致）。
      var inlineLeft = MAX_INLINE_FILES;
      var compact = [];
      for (var c = 0; c < trimmed.length; c++) {
        var item = trimmed[c];
        if (item && item.delivery && item.delivery.type === 'file' && item.delivery.dataUrl) {
          if (inlineLeft > 0) {
            inlineLeft--;
            compact.push(item);
            continue;
          }
          var stripped = cloneData(item);
          delete stripped.delivery.dataUrl;
          stripped.delivery.dataUrlOmitted = true;
          compact.push(stripped);
          continue;
        }
        compact.push(item);
      }
      try {
        state.storage.setItem(STORAGE_KEY, JSON.stringify(compact));
        state.sessionOnly = [];
        state.persistFailed = false;
        return true;
      } catch (e) {
        state.sessionOnly = trimmed;
        state.persistFailed = true;
        return false;
      }
    }

    /** 为缺少 dataURL 的旧文件订单按需重算下载链接（PDF 内容由订单号 / 时间确定，结果一致）。 */
    function hydrateOrder(order) {
      if (!order) return order;
      if (order.delivery && order.delivery.type === 'file' && !order.delivery.dataUrl) {
        try {
          var product = getCatalogProduct(order.sku) || productFromOrder(order);
          var fresh = buildFileDelivery(product, order);
          var merged = {};
          var k;
          for (k in order.delivery) {
            if (Object.prototype.hasOwnProperty.call(order.delivery, k)) merged[k] = order.delivery[k];
          }
          for (k in fresh) {
            if (Object.prototype.hasOwnProperty.call(fresh, k)) merged[k] = fresh[k];
          }
          delete merged.dataUrlOmitted;
          order.delivery = merged;
        } catch (e) { /* 保留 metadata，只是暂时没有下载链接 */ }
      }
      syncDeliveryFields(order);
      return order;
    }

    function readPublic() {
      return readAll().map(function (o) { return hydrateOrder(cloneData(o)); });
    }

    function findOrderIndex(orders, orderId) {
      var target = trimStr(orderId).toUpperCase();
      if (!target) return -1;
      for (var i = 0; i < orders.length; i++) {
        if (String(orders[i].id || '').toUpperCase() === target) return i;
      }
      return -1;
    }

    function issueOrderId(orders, date) {
      var stamp = dateStamp(date);
      for (var i = 0; i < 40; i++) {
        var id = 'PZ' + stamp + '-' + randomToken(4, state.random);
        var exists = false;
        for (var j = 0; j < orders.length; j++) {
          if (String(orders[j].id).toUpperCase() === id) { exists = true; break; }
        }
        if (!exists) return id;
      }
      throw shopError('ORDER_ID_FAILED', '订单号生成失败，请稍后重试。');
    }

    /** 生成兑换码：默认 PZ-XXXX-XXXX；可被自定义算法覆盖，失败 / 重复时回退默认算法。 */
    function issueCode(orders, order) {
      var existing = Object.create(null);
      for (var i = 0; i < orders.length; i++) {
        var dv = orders[i] && orders[i].delivery;
        if (dv && dv.code) existing[String(dv.code).toUpperCase()] = true;
      }
      var existingList = Object.keys(existing);
      for (var attempt = 0; attempt < 12; attempt++) {
        var candidate = '';
        try {
          candidate = state.codeGenerator({
            sku: order.sku,
            orderId: order.id,
            random: state.random,
            existingCodes: existingList.slice()
          });
        } catch (e) {
          candidate = '';
        }
        candidate = trimStr(candidate).toUpperCase();
        if (!candidate || !CODE_RE.test(candidate) || existing[candidate]) continue;
        return candidate;
      }
      for (var n = 0; n < 80; n++) {
        var code = 'PZ-' + randomToken(4, state.random) + '-' + randomToken(4, state.random);
        if (!existing[code]) return code;
      }
      throw shopError('CODE_GENERATION_FAILED', '兑换码生成失败，请稍后重试。');
    }

    /* ---------------- 鼠币钱包 / 背包 / 玩家交易市场 ---------------- */

    function roundCoin(n) { return Math.round(Number(n) * 100) / 100; }
    function walletKey(email) { return trimStr(email).toLowerCase(); }
    /** 账户 + 服务器作用域 key（如 bao|a@example.com）；钱包与背包按服务器隔离。 */
    function scopedKey(email, server) {
      var k = walletKey(email);
      var sv = normalizeServer(server);
      return sv ? (sv + '|' + k) : k;
    }
    function readJSONKey(key, fallback) {
      try {
        var raw = state.storage.getItem(key);
        if (!raw) return fallback;
        var v = JSON.parse(raw);
        return v == null ? fallback : v;
      } catch (e) { return fallback; }
    }
    function writeJSONKey(key, value) {
      try { state.storage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
    }
    /** 一次性迁移 v2-3000：所有已有钱包（无论余额）统一设为 3000；写 walletMigration / pz_wallet_migration；清空旧的一次性领取记录。 */
    function migrateWalletsV2() {
      try {
        if (state.storage.getItem(WALLET_MIGRATION_KEY) === WALLET_MIGRATION_VERSION) return;
        var ws = readJSONKey(WALLET_KEY, {});
        if (!ws || typeof ws !== 'object' || Array.isArray(ws)) ws = {};
        var keys = Object.keys(ws);
        for (var i = 0; i < keys.length; i++) {
          var rec = ws[keys[i]];
          if (rec && typeof rec === 'object') {
            rec.balance = INITIAL_COINS;
            rec.walletMigration = WALLET_MIGRATION_VERSION;
            rec.updatedAt = nowDate().toISOString();
            delete rec.claimed; delete rec.claimedAt; delete rec.lastClaimDate;
          }
        }
        writeJSONKey(WALLET_KEY, ws);
        try { state.storage.removeItem(WALLET_CLAIMS_KEY); } catch (e1) { /* noop */ }
        try { state.storage.setItem(WALLET_MIGRATION_KEY, WALLET_MIGRATION_VERSION); } catch (e2) { /* noop */ }
      } catch (e) { /* noop */ }
    }
    function readWallets() {
      migrateWalletsV2();
      var w = readJSONKey(WALLET_KEY, {});
      return w && typeof w === 'object' && !Array.isArray(w) ? w : {};
    }
    function ensureWalletRecord(wallets, key, email, server) {
      var sv = normalizeServer(server);
      if (!wallets[key] || typeof wallets[key].balance !== 'number' || !isFinite(wallets[key].balance)) {
        wallets[key] = { email: walletKey(email || key), server: sv, serverName: sv ? serverInfo(sv).name : '', balance: INITIAL_COINS, walletMigration: WALLET_MIGRATION_VERSION, updatedAt: nowDate().toISOString(), demo: true };
      } else if (sv) {
        wallets[key].email = walletKey(email || wallets[key].email || key);
        wallets[key].server = sv;
        wallets[key].serverName = serverInfo(sv).name;
      }
      return wallets[key];
    }
    function readInventory() {
      var inv = readJSONKey(INVENTORY_KEY, {});
      return inv && typeof inv === 'object' && !Array.isArray(inv) ? inv : {};
    }
    function addInventoryTo(key, server, sku, name, emoji, qty) {
      if (!key || !sku) return;
      var sv = normalizeServer(server);
      var invKey = scopedKey(key, sv);
      var inv = readInventory();
      var bucket = inv[invKey];
      if (!bucket || typeof bucket !== 'object') bucket = inv[invKey] = {};
      var rec = bucket[sku];
      if (!rec || typeof rec !== 'object') rec = bucket[sku] = { sku: sku, name: name || sku, emoji: emoji || '📦', qty: 0, server: sv, serverName: sv ? serverInfo(sv).name : '' };
      rec.name = name || rec.name || sku;
      rec.emoji = emoji || rec.emoji || '📦';
      rec.qty = (Number(rec.qty) || 0) + (Number(qty) || 0);
      rec.server = sv;
      rec.serverName = sv ? serverInfo(sv).name : '';
      rec.updatedAt = nowDate().toISOString();
      writeJSONKey(INVENTORY_KEY, inv);
    }
    function inventoryQtyOf(key, server, sku) {
      if (!key || !sku) return 0;
      var inv = readInventory();
      var bucket = inv[scopedKey(key, server)];
      if (!bucket || typeof bucket !== 'object') return 0;
      var rec = bucket[sku];
      return rec ? Math.max(0, Number(rec.qty) || 0) : 0;
    }
    function readWalletLog() {
      var a = readJSONKey(WALLET_LOG_KEY, []);
      return Array.isArray(a) ? a : [];
    }
    function pushWalletLog(entries) {
      if (!entries || !entries.length) return;
      var log = readWalletLog();
      for (var i = entries.length - 1; i >= 0; i--) log.unshift(entries[i]);
      writeJSONKey(WALLET_LOG_KEY, log.slice(0, 300));
    }
    function readTrades() {
      var a = readJSONKey(TRADES_KEY, []);
      return Array.isArray(a) ? a.filter(function (t) { return t && typeof t.id === 'string'; }) : [];
    }
    function writeTrades(list) { return writeJSONKey(TRADES_KEY, list.slice(0, 300)); }
    function sortTrades(list) {
      return list.slice().sort(function (a, b) {
        var ta = Date.parse(a && a.createdAt); var tb = Date.parse(b && b.createdAt);
        if (isNaN(ta)) ta = 0; if (isNaN(tb)) tb = 0;
        return tb - ta;
      });
    }

    function stockOf(sku) {
      var p = CATALOG_BY_SKU[sku];
      if (!p || typeof p.stock !== 'number') return null;
      var m = readJSONKey(STOCK_KEY, {});
      if (!m || typeof m !== 'object' || Array.isArray(m)) m = {};
      return typeof m[sku] === 'number' ? m[sku] : p.stock;
    }
    function takeStock(sku, qty) {
      var p = CATALOG_BY_SKU[sku];
      if (!p || typeof p.stock !== 'number') return;
      var m = readJSONKey(STOCK_KEY, {});
      if (!m || typeof m !== 'object' || Array.isArray(m)) m = {};
      var cur = typeof m[sku] === 'number' ? m[sku] : p.stock;
      var dec = Math.max(1, Math.floor(Number(qty) || 1));
      m[sku] = Math.max(0, cur - dec);
      writeJSONKey(STOCK_KEY, m);
    }
    function getStock(sku) { return stockOf(sku); }

    function readDeliveries() {
      var a = readJSONKey(DELIVERIES_KEY, []);
      return Array.isArray(a) ? a : [];
    }
    function pushDelivery(rec) {
      var a = readDeliveries();
      a.unshift(rec);
      writeJSONKey(DELIVERIES_KEY, a.slice(0, 300));
    }
    function listDeliveries() { return readDeliveries().map(cloneData); }

    /** 本地日期键 YYYY-MM-DD（跨天重置用）。 */
    function localDateKey(d) {
      var x = d || nowDate();
      function p2(n) { return n < 10 ? '0' + n : '' + n; }
      return x.getFullYear() + '-' + p2(x.getMonth() + 1) + '-' + p2(x.getDate());
    }
    /** 每日领取记录：pz_wallet_claims = { email: 'YYYY-MM-DD' }（兼容旧对象 { date/day }）。 */
    function readWalletClaims() {
      var a = readJSONKey(WALLET_CLAIMS_KEY, {});
      return (a && typeof a === 'object' && !Array.isArray(a)) ? a : {};
    }
    function claimValueIsToday(v, today) {
      if (typeof v === 'string') return v === today;
      if (v && typeof v === 'object') return v.date === today || v.day === today || v.claimedDate === today;
      return false;
    }
    /** 账号级「今日是否已领」：pz_wallet_claims[email] 是今天，或任一服务器钱包 lastClaimDate 是今天。跨天自动恢复可领。 */
    function walletClaimed(email) {
      var key = walletKey(email);
      if (!key) return false;
      var today = localDateKey();
      try { if (claimValueIsToday(readWalletClaims()[key], today)) return true; } catch (e) { /* noop */ }
      try {
        var ws = readWallets();
        for (var k in ws) {
          if (Object.prototype.hasOwnProperty.call(ws, k) && ws[k] && String(ws[k].email || '').toLowerCase() === key && ws[k].lastClaimDate === today) return true;
        }
      } catch (e2) { /* noop */ }
      return false;
    }

    /** 查询 / 初始化当前账号在指定服务器的鼠币钱包（每服独立，新钱包初始 3000 鼠币，游戏货币，无真实价值）。 */
    function getWallet(email, server) {
      var key = walletKey(email);
      var sv = normalizeServer(server);
      if (!key) return { email: '', server: sv, serverName: sv ? serverInfo(sv).name : '', balance: 0, claimed: false, demo: true };
      var sk = scopedKey(key, sv);
      var wallets = readWallets();
      var existed = !!wallets[sk];
      var rec = ensureWalletRecord(wallets, sk, key, sv);
      if (!existed) writeJSONKey(WALLET_KEY, wallets);
      return { email: key, server: sv, serverName: sv ? serverInfo(sv).name : '', serverEn: sv ? serverInfo(sv).en : '', balance: roundCoin(rec.balance), updatedAt: rec.updatedAt, claimed: walletClaimed(key), demo: true, walletKey: sk };
    }

    /** 每日领取鼠币（每天一次，单次上限 50；账号级记录 pz_wallet_claims[email] = 本地日期；跨天恢复；游戏货币，站内使用）。 */
    function topUp(email, amount, server) {
      var key = walletKey(email);
      if (!key) throw shopError('AUTH_REQUIRED', '请先登录后再领取鼠币。');
      var sv = normalizeServer(server);
      if (!sv) throw shopError('SERVER_REQUIRED', '请先选择服务器后再领取鼠币。');
      if (walletClaimed(key)) throw shopError('ALREADY_CLAIMED', '今日已领（50/50），明天再来');
      var amt = Number(amount);
      if (!isFinite(amt) || amt <= 0 || amt > TOPUP_COINS) amt = TOPUP_COINS;
      var d = nowDate();
      var today = localDateKey(d);
      var sk = scopedKey(key, sv);
      var wallets = readWallets();
      var rec = ensureWalletRecord(wallets, sk, key, sv);
      rec.balance = roundCoin(rec.balance + amt);
      rec.updatedAt = d.toISOString();
      rec.lastClaimDate = today;
      delete rec.claimed; delete rec.claimedAt;
      writeJSONKey(WALLET_KEY, wallets);
      var claims = readWalletClaims();
      claims[key] = today;
      writeJSONKey(WALLET_CLAIMS_KEY, claims);
      pushWalletLog([{ id: 'WL' + dateStamp(d) + '-' + randomToken(4, state.random), email: key, server: sv, serverName: serverInfo(sv).name, delta: roundCoin(amt), balance: rec.balance, reason: '每日领取鼠币', createdAt: d.toISOString(), demo: true }]);
      return { email: key, server: sv, serverName: serverInfo(sv).name, balance: roundCoin(rec.balance), added: roundCoin(amt), claimed: true, claimDate: today, dailyLimit: TOPUP_COINS, demo: true };
    }

    /* ---------------- 打赏（游戏转账）：鼠币从付款人钱包 → 收款人钱包 ---------------- */
    function readTips() {
      var a = readJSONKey(TIPS_KEY, []);
      if (!Array.isArray(a)) return [];
      var out = [];
      for (var i = 0; i < a.length; i++) if (a[i] && typeof a[i] === 'object') out.push(a[i]);
      return out;
    }
    function tipFail(code, message, extra) {
      var o = { ok: false, code: code || 'TIP_ERROR', message: message || '打赏失败，请稍后重试。' };
      if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) o[k] = extra[k];
      return o;
    }
    function tipResultFrom(t, idempotent) {
      return {
        ok: true, code: 'OK', tipId: t.tipId || t.id, id: t.tipId || t.id,
        from: t.from || t.fromEmail || '', fromEmail: t.fromEmail || t.from || '',
        to: t.to || t.toEmail || '', toEmail: t.toEmail || t.to || '',
        amount: Number(t.amount) || 0, note: t.note || '',
        server: t.server || '', serverName: t.serverName || '', serverEn: t.serverEn || '',
        balance: Number(t.fromBalance) || 0, fromBalance: Number(t.fromBalance) || 0, toBalance: Number(t.toBalance) || 0,
        idempotent: !!idempotent, postId: t.postId || '', createdAt: t.createdAt || '', date: t.date || '',
        tip: JSON.parse(JSON.stringify(t))
      };
    }
    /**
     * 打赏（内部核心）：同步返回结果对象，业务失败不抛异常。
     * fromEmail / toEmail 为登录邮箱；server 作用域：opts.server → 当前商店服务器 → 'bao'。
     * 校验：邮箱、不能给自己、金额>0、单笔≤500、付款人本地日累计≤2000（跨服合计）、付款人余额充足。
     * opts.tipId 幂等：同 tipId 同参数不重复扣款；同 tipId 不同参数 → TIP_ID_CONFLICT。
     */
    function tip(fromEmail, toEmail, amount, note, opts) {
      opts = opts || {};
      try {
        var fromRaw = trimStr(fromEmail).toLowerCase();
        var toRaw = trimStr(toEmail).toLowerCase();
        if (!fromRaw || !isValidEmail(fromRaw)) return tipFail('INVALID_FROM', '付款人邮箱无效，请先登录后再打赏。');
        if (!toRaw || !isValidEmail(toRaw)) return tipFail('INVALID_TO', '请填写收款人的登录邮箱（例如 123456@qq.com）。');
        if (fromRaw === toRaw) return tipFail('SELF_TIP', '不能给自己打赏。');
        var amt = roundCoin(Number(amount));
        if (!isFinite(amt) || amt <= 0) return tipFail('INVALID_AMOUNT', '打赏金额需大于 0 鼠币。');
        if (amt > TIP_MAX_SINGLE) return tipFail('TIP_LIMIT_EXCEEDED', '单笔打赏上限为 ' + TIP_MAX_SINGLE + ' 鼠币。', { maxSingle: TIP_MAX_SINGLE });
        var forcedId = trimStr(opts.tipId || opts.id || '');
        if (forcedId && !/^[A-Za-z0-9_.:\-]{1,64}$/.test(forcedId)) return tipFail('INVALID_TIP_ID', '打赏编号格式无效（仅字母/数字/_ . : -，最多 64 字符）。');
        var sv = normalizeServer(opts.server) || normalizeServer(storeServer) || 'bao';
        var info = serverInfo(sv);
        var tipNote = trimStr(note).slice(0, 120);
        var postId = trimStr(opts.postId || opts.post || '').slice(0, 80);
        var d = nowDate();
        var today = localDateKey(d);
        var tips = readTips();
        if (forcedId) {
          for (var i = 0; i < tips.length; i++) {
            var old = tips[i];
            if (old && (old.tipId === forcedId || old.id === forcedId)) {
              if (String(old.from || old.fromEmail || '').toLowerCase() === fromRaw &&
                  String(old.to || old.toEmail || '').toLowerCase() === toRaw &&
                  roundCoin(Number(old.amount)) === amt && normalizeServer(old.server) === sv) return tipResultFrom(old, true);
              return tipFail('TIP_ID_CONFLICT', '该打赏编号已被使用且内容不一致，请更换 tipId 后重试。', { tipId: forcedId });
            }
          }
        }
        var usedToday = 0;
        for (var t = 0; t < tips.length; t++) {
          var tt = tips[t];
          if (tt && String(tt.from || tt.fromEmail || '').toLowerCase() === fromRaw && (tt.date || '') === today) usedToday += Number(tt.amount) || 0;
        }
        usedToday = roundCoin(usedToday);
        if (usedToday + amt > TIP_DAILY_LIMIT + 1e-9) {
          var leftToday = roundCoin(Math.max(0, TIP_DAILY_LIMIT - usedToday));
          return tipFail('TIP_DAILY_LIMIT', '今日打赏累计上限为 ' + TIP_DAILY_LIMIT + ' 鼠币（已打赏 ' + usedToday + '，今日剩余 ' + leftToday + '）。', { usedToday: usedToday, remainingToday: leftToday, dailyLimit: TIP_DAILY_LIMIT });
        }
        var wallets = readWallets();
        var fromSk = scopedKey(fromRaw, sv), toSk = scopedKey(toRaw, sv);
        var fromRec = ensureWalletRecord(wallets, fromSk, fromRaw, sv);
        var toRec = ensureWalletRecord(wallets, toSk, toRaw, sv);
        if (fromRec.balance + 1e-9 < amt) {
          var shortfall = roundCoin(amt - fromRec.balance);
          return tipFail('INSUFFICIENT_COINS', '鼠币不足，还差 ' + shortfall + ' 鼠币，无法打赏。', { shortfall: shortfall, balance: roundCoin(fromRec.balance), server: sv });
        }
        var tipId = forcedId;
        if (!tipId) {
          tipId = 'TIP' + dateStamp(d) + '-' + randomToken(5, state.random);
          for (var c = 0; c < 8; c++) {
            var exists = false;
            for (var q = 0; q < tips.length; q++) if (tips[q].tipId === tipId || tips[q].id === tipId) { exists = true; break; }
            if (!exists) break;
            tipId = 'TIP' + dateStamp(d) + '-' + randomToken(6, state.random);
          }
        }
        fromRec.balance = roundCoin(fromRec.balance - amt);
        fromRec.updatedAt = d.toISOString();
        toRec.balance = roundCoin(toRec.balance + amt);
        toRec.updatedAt = d.toISOString();
        var okW = writeJSONKey(WALLET_KEY, wallets);
        if (!okW) return tipFail('STORAGE_ERROR', '本机存储不可用，打赏未完成。');
        var rec = {
          id: tipId, tipId: tipId, kind: 'tip', from: fromRaw, fromEmail: fromRaw, to: toRaw, toEmail: toRaw,
          amount: amt, note: tipNote, server: sv, serverName: info.name, serverEn: info.en,
          fromBalance: roundCoin(fromRec.balance), toBalance: roundCoin(toRec.balance),
          createdAt: d.toISOString(), date: today, postId: postId
        };
        tips.unshift(rec);
        try { writeJSONKey(TIPS_KEY, tips); } catch (eT) { /* noop */ }
        pushWalletLog([
          { id: 'WL' + dateStamp(d) + '-' + randomToken(4, state.random), email: fromRaw, server: sv, serverName: info.name, delta: -amt, balance: fromRec.balance, reason: '打赏给 ' + toRaw + (tipNote ? ' · ' + tipNote.slice(0, 30) : ''), kind: 'tip', tipId: tipId, fromEmail: fromRaw, toEmail: toRaw, postId: postId, note: tipNote, createdAt: d.toISOString(), demo: true },
          { id: 'WL' + dateStamp(d) + '-' + randomToken(4, state.random), email: toRaw, server: sv, serverName: info.name, delta: amt, balance: toRec.balance, reason: '收到 ' + fromRaw + ' 的打赏' + (tipNote ? ' · ' + tipNote.slice(0, 30) : ''), kind: 'tip', tipId: tipId, fromEmail: fromRaw, toEmail: toRaw, postId: postId, note: tipNote, createdAt: d.toISOString(), demo: true }
        ]);
        return { ok: true, code: 'OK', tipId: tipId, id: tipId, from: fromRaw, fromEmail: fromRaw, to: toRaw, toEmail: toRaw, amount: amt, note: tipNote, server: sv, serverName: info.name, serverEn: info.en, balance: roundCoin(fromRec.balance), fromBalance: roundCoin(fromRec.balance), toBalance: roundCoin(toRec.balance), idempotent: false, postId: postId, createdAt: d.toISOString(), date: today, tip: JSON.parse(JSON.stringify(rec)) };
      } catch (e) {
        return tipFail('TIP_ERROR', '打赏失败，请稍后重试。');
      }
    }
    /** 查询打赏记录（新→旧）；filter: { email?, server?, postId?, tipId? }，email 匹配付款方或收款方。 */
    function listTips(filter) {
      filter = filter || {};
      var a = readTips();
      var email = walletKey(filter.email || filter.account || '');
      var sv = normalizeServer(filter.server);
      var tipId = trimStr(filter.tipId || filter.id || '');
      var postId = trimStr(filter.postId || '');
      var out = [];
      for (var i = 0; i < a.length; i++) {
        var t = a[i];
        if (!t) continue;
        if (email && String(t.fromEmail || t.from || '').toLowerCase() !== email && String(t.toEmail || t.to || '').toLowerCase() !== email) continue;
        if (sv && normalizeServer(t.server) !== sv) continue;
        if (tipId && t.tipId !== tipId && t.id !== tipId) continue;
        if (postId && String(t.postId || '') !== postId) continue;
        out.push(JSON.parse(JSON.stringify(t)));
      }
      return out;
    }
    function getTip(tipId) {
      var id = trimStr(tipId);
      if (!id) return null;
      var a = readTips();
      for (var i = 0; i < a.length; i++) if (a[i] && (a[i].tipId === id || a[i].id === id)) return JSON.parse(JSON.stringify(a[i]));
      return null;
    }

    /** 读取账号在指定服务器的背包（购买 / 成交获得）；按服务器隔离。 */
    function getInventory(email, server) {
      var key = walletKey(email);
      var sv = normalizeServer(server);
      if (!key) return [];
      var inv = readInventory();
      var bucket = inv[scopedKey(key, sv)];
      if (!bucket || typeof bucket !== 'object') return [];
      var list = [];
      for (var sku in bucket) {
        if (Object.prototype.hasOwnProperty.call(bucket, sku) && bucket[sku] && Number(bucket[sku].qty) > 0) {
          list.push({
            sku: sku,
            name: bucket[sku].name || sku,
            emoji: bucket[sku].emoji || '📦',
            qty: Number(bucket[sku].qty) || 0,
            server: bucket[sku].server || sv,
            serverName: sv ? serverInfo(sv).name : (bucket[sku].serverName || ''),
            updatedAt: bucket[sku].updatedAt || ''
          });
        }
      }
      list.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
      return list;
    }

    /** 全部玩家挂单（新→旧；包含挂单中与已成交记录）；传 server 则仅返回该服务器挂单。 */
    function listTrades(server) {
      var sv = normalizeServer(server);
      var list = readTrades();
      if (sv) list = list.filter(function (t) { return normalizeServer(t.server) === sv; });
      return sortTrades(list).map(cloneData);
    }
    function getTrade(listingId) {
      var id = trimStr(listingId).toUpperCase();
      var trades = readTrades();
      for (var i = 0; i < trades.length; i++) if (String(trades[i].id).toUpperCase() === id) return cloneData(trades[i]);
      return null;
    }

    /**
     * 发布挂单：type='sell' 出售 / 'buy' 求购；itemSku 取目录；qty 1-99；unitPrice > 0（鼠币）。
     */
    function createTrade(input) {
      input = input || {};
      var key = walletKey(input.email);
      if (!key) throw shopError('AUTH_REQUIRED', '请先登录后再发布挂单。');
      var srv = normalizeServer(input.server);
      if (!srv) throw shopError('SERVER_REQUIRED', '请先选择服务器后再发布挂单。');
      var srvInfo = serverInfo(srv);
      var type = input.type === 'buy' ? 'buy' : 'sell';
      var product = getCatalogProduct(input.itemSku);
      if (!product) throw shopError('INVALID_ITEM', '请选择要交易的游戏物品。');
      var qty = Math.floor(Number(input.qty));
      if (!isFinite(qty) || qty < 1 || qty > 99) throw shopError('INVALID_QTY', '数量需为 1–99 的整数。');
      var unitPrice = roundCoin(input.unitPrice);
      if (!isFinite(unitPrice) || unitPrice <= 0 || unitPrice > 99999) throw shopError('INVALID_PRICE', '单价需为大于 0 的鼠币数（最多 99999）。');
      /** 出售单：发布时校验并预占（从背包扣减）对应数量，防止超卖 / 复制；删除未成交挂单时返还。 */
      if (type === 'sell') {
        var availQty = inventoryQtyOf(key, srv, product.sku);
        if (availQty < qty) {
          throw shopError('INSUFFICIENT_ITEM', '背包里「' + product.name + '」不足：现有 ' + availQty + ' 件，无法挂出售 ' + qty + ' 件。请先到游戏商店购买，或减少出售数量。');
        }
      }
      var d = nowDate();
      var trades = readTrades();
      var id = '';
      for (var n = 0; n < 40; n++) {
        var candidate = 'TR' + dateStamp(d) + '-' + randomToken(4, state.random);
        var clash = false;
        for (var j = 0; j < trades.length; j++) if (String(trades[j].id).toUpperCase() === candidate) { clash = true; break; }
        if (!clash) { id = candidate; break; }
      }
      if (!id) throw shopError('TRADE_ID_FAILED', '挂单编号生成失败，请重试。');
      var ownerName = trimStr(input.ownerName) || key.split('@')[0] || '玩家';
      var listing = {
        id: id,
        type: type,
        itemSku: product.sku,
        itemName: product.name,
        emoji: product.emoji || '📦',
        qty: qty,
        unitPrice: unitPrice,
        total: roundCoin(unitPrice * qty),
        note: trimStr(input.note).slice(0, 100),
        gameId: trimStr(input.gameId).slice(0, 40),
        ownerEmail: key,
        ownerName: ownerName,
        ownerGameName: trimStr(input.gameName).slice(0, 40),
        server: srv,
        serverName: srvInfo.name,
        serverEn: srvInfo.en,
        reserved: type === 'sell',
        reservedQty: type === 'sell' ? qty : 0,
        inventoryDeducted: false,
        status: 'open',
        buyerEmail: '',
        sellerEmail: '',
        buyerName: '',
        sellerName: '',
        tradeOrderId: '',
        createdAt: d.toISOString(),
        completedAt: null
      };
      if (type === 'sell') addInventoryTo(key, srv, product.sku, product.name, product.emoji || '📦', -qty);
      trades.unshift(listing);
      writeTrades(trades);
      return cloneData(listing);
    }

    /**
     * 站内成交：购买（sell 单）或接单（buy 单）。原子完成：扣买家鼠币 → 加卖家鼠币 → 挂单 completed →
     * 写一条 kind='trade' 的订单到 pz_orders（管理面板可全量查看）→ 买家背包 +qty → 鼠币流水。
     * @returns {{ order, listing, buyer, seller, total }}
     */
    function settleTrade(listingId, actorEmail, actorName, actorGameName, actorServer) {
      var actorKey = walletKey(actorEmail);
      if (!actorKey) throw shopError('AUTH_REQUIRED', '请先登录后再交易。');
      var actorSrv = normalizeServer(actorServer);
      if (!actorSrv) throw shopError('SERVER_REQUIRED', '请先选择服务器后再交易。');
      var trades = readTrades();
      var idx = -1;
      var target = trimStr(listingId).toUpperCase();
      for (var i = 0; i < trades.length; i++) if (String(trades[i].id).toUpperCase() === target) { idx = i; break; }
      if (idx < 0) throw shopError('TRADE_NOT_FOUND', '这笔挂单已不存在，可能已被删除。');
      var t = trades[idx];
      if (t.status !== 'open') throw shopError('TRADE_CLOSED', '手慢了，这笔挂单已经成交或被删除。');
      if (normalizeServer(t.server) !== actorSrv) {
        throw shopError('SERVER_MISMATCH', '这笔挂单属于「' + serverNameOf(t.server) + '」，请先切换到对应服务器后再交易。');
      }
      var ownerKey = walletKey(t.ownerEmail);
      if (ownerKey === actorKey) throw shopError('SELF_TRADE', '不能购买或接取自己发布的挂单。');
      var isSell = t.type === 'sell';
      var buyerKey = isSell ? actorKey : ownerKey;
      var sellerKey = isSell ? ownerKey : actorKey;
      var actorNameSafe = trimStr(actorName) || actorKey.split('@')[0] || '玩家';
      var buyerName = isSell ? actorNameSafe : (t.ownerName || ownerKey.split('@')[0]);
      var sellerName = isSell ? (t.ownerName || ownerKey.split('@')[0]) : actorNameSafe;
      var actorGame = trimStr(actorGameName).slice(0, 40);
      var ownerGame = trimStr(t.ownerGameName || '').slice(0, 40);
      var buyerGameName = isSell ? actorGame : ownerGame;
      var sellerGameName = isSell ? ownerGame : actorGame;
      var total = roundCoin(Number(t.unitPrice) * Number(t.qty));
      var d = nowDate();

      var tInfo = serverInfo(t.server);
      var wallets = readWallets();
      var buyerRec = ensureWalletRecord(wallets, scopedKey(buyerKey, actorSrv), buyerKey, actorSrv);
      var sellerRec = ensureWalletRecord(wallets, scopedKey(sellerKey, actorSrv), sellerKey, actorSrv);
      if (buyerRec.balance + 1e-9 < total) {
        throw shopError('INSUFFICIENT_COINS', '买家鼠币不足，还差 ' + roundCoin(total - buyerRec.balance) + ' 鼠币，暂时无法成交。');
      }
      /* 物品库存（防超卖 / 复制）：
         - 出售单：发布时已预占并扣减卖家背包；老数据没有预占标记时，成交前校验并补扣。
         - 求购单：接单者（卖家）必须在背包里拥有对应数量，成交时校验并扣减。 */
      if (isSell) {
        if (!t.reserved) {
          var sellAvail = inventoryQtyOf(ownerKey, actorSrv, t.itemSku);
          if (sellAvail < Number(t.qty)) {
            throw shopError('INSUFFICIENT_ITEM', '卖家背包里「' + t.itemName + '」不足（现有 ' + sellAvail + ' 件，需要 ' + t.qty + ' 件），无法成交。');
          }
          addInventoryTo(ownerKey, actorSrv, t.itemSku, t.itemName, t.emoji || '📦', -Number(t.qty));
        }
      } else {
        var acceptAvail = inventoryQtyOf(actorKey, actorSrv, t.itemSku);
        if (acceptAvail < Number(t.qty)) {
          throw shopError('INSUFFICIENT_ITEM', '接单需要背包里有「' + t.itemName + '」×' + t.qty + '（现有 ' + acceptAvail + ' 件）；请先到游戏商店购买，或让求购方减少数量。');
        }
        addInventoryTo(actorKey, actorSrv, t.itemSku, t.itemName, t.emoji || '📦', -Number(t.qty));
      }
      buyerRec.balance = roundCoin(buyerRec.balance - total);
      buyerRec.updatedAt = d.toISOString();
      sellerRec.balance = roundCoin(sellerRec.balance + total);
      sellerRec.updatedAt = d.toISOString();
      writeJSONKey(WALLET_KEY, wallets);

      var order = null;
      var orders = readAll();
      var newId = issueOrderId(orders, d);
      var message = serverPrefix(t.server) + '｜玩家交易成交：' + (t.emoji || '📦') + ' ' + t.itemName + ' ×' + t.qty + '，' + total + ' 鼠币；买家 ' + buyerName + (buyerGameName ? '（角色 ' + buyerGameName + '）' : '') + '，卖家 ' + sellerName + (sellerGameName ? '（角色 ' + sellerGameName + '）' : '') + ' · 站内交易';
      order = {
        id: newId,
        kind: 'trade',
        sku: 'trade:' + t.type + ':' + t.itemSku,
        name: '玩家交易 · ' + t.itemName + ' ×' + t.qty,
        price: total,
        amount: total,
        qty: t.qty,
        currency: 'COIN',
        type: 'trade',
        emoji: t.emoji || '📦',
        desc: '玩家交易市场成交（鼠币（游戏货币））',
        virtual: false,
        server: actorSrv,
        serverName: tInfo.name,
        serverEn: tInfo.en,
        listingServer: tInfo.name,
        email: buyerKey,
        buyerEmail: buyerKey,
        sellerEmail: sellerKey,
        buyerName: buyerName,
        sellerName: sellerName,
        buyerGameName: buyerGameName,
        sellerGameName: sellerGameName,
        gameName: buyerGameName,
        accountKey: buyerKey,
        status: 'delivered',
        demo: true,
        createdAt: d.toISOString(),
        paidAt: d.toISOString(),
        deliveredAt: d.toISOString(),
        payment: { method: 'coins', label: '鼠币（游戏货币）', simulated: true, paidAt: d.toISOString() },
        delivery: {
          type: 'trade',
          title: '玩家交易成交',
          listingId: t.id,
          listingType: t.type,
          itemSku: t.itemSku,
          itemName: t.itemName,
          emoji: t.emoji || '📦',
          qty: t.qty,
          unitPrice: t.unitPrice,
          total: total,
          buyerEmail: buyerKey,
          sellerEmail: sellerKey,
          buyerName: buyerName,
          sellerName: sellerName,
          buyerGameName: buyerGameName,
          sellerGameName: sellerGameName,
          gameName: buyerGameName,
          server: actorSrv,
          serverName: tInfo.name,
          serverEn: tInfo.en,
          note: t.note || '',
          gameId: t.gameId || '',
          message: message,
          issuedAt: d.toISOString()
        },
        code: '',
        ticket: '',
        message: message
      };
      t.status = 'completed';
      t.buyerEmail = buyerKey;
      t.sellerEmail = sellerKey;
      t.buyerName = buyerName;
      t.sellerName = sellerName;
      t.buyerGameName = buyerGameName;
      t.sellerGameName = sellerGameName;
      t.reserved = false;
      t.reservedQty = 0;
      t.inventoryDeducted = true;
      t.completedAt = d.toISOString();
      t.tradeOrderId = order.id;
      writeTrades(trades);
      orders.unshift(order);
      writeAll(orders);
      addInventoryTo(buyerKey, actorSrv, t.itemSku, t.itemName, t.emoji, t.qty);
      pushDelivery({
        id: 'DL' + dateStamp(d) + '-' + randomToken(4, state.random),
        orderId: order.id,
        email: buyerKey,
        gameName: buyerGameName,
        server: actorSrv,
        serverName: tInfo.name,
        serverEn: tInfo.en,
        itemSku: t.itemSku,
        item: t.itemName,
        emoji: t.emoji || '📦',
        qty: t.qty,
        time: d.toISOString(),
        status: '待发放',
        note: '玩家交易所得 · 等待服务器同步后出现在角色背包旁',
        kind: 'trade',
        demo: true
      });
      pushWalletLog([
        { id: 'WL' + dateStamp(d) + '-' + randomToken(4, state.random), email: buyerKey, server: actorSrv, serverName: tInfo.name, delta: roundCoin(-total), balance: buyerRec.balance, reason: (isSell ? '购买挂单' : '求购成交') + '：' + t.itemName + ' ×' + t.qty, orderId: order.id, createdAt: d.toISOString(), demo: true },
        { id: 'WL' + dateStamp(d) + '-' + randomToken(4, state.random), email: sellerKey, server: actorSrv, serverName: tInfo.name, delta: roundCoin(total), balance: sellerRec.balance, reason: (isSell ? '出售成交' : '接单出售') + '：' + t.itemName + ' ×' + t.qty, orderId: order.id, createdAt: d.toISOString(), demo: true }
      ]);
      return {
        order: cloneData(order),
        listing: cloneData(t),
        buyer: { email: buyerKey, name: buyerName, balance: buyerRec.balance, gameName: buyerGameName, server: actorSrv },
        seller: { email: sellerKey, name: sellerName, balance: sellerRec.balance, gameName: sellerGameName, server: actorSrv },
        server: actorSrv,
        serverName: tInfo.name,
        serverEn: tInfo.en,
        total: total
      };
    }

    /** 删除自己的挂单（挂单中 / 已成交记录均可删；成交订单仍保留在 pz_orders）。 */
    function deleteTrade(listingId, email) {
      var key = walletKey(email);
      if (!key) throw shopError('AUTH_REQUIRED', '请先登录后再操作挂单。');
      var trades = readTrades();
      var target = trimStr(listingId).toUpperCase();
      var idx = -1;
      for (var i = 0; i < trades.length; i++) if (String(trades[i].id).toUpperCase() === target) { idx = i; break; }
      if (idx < 0) throw shopError('TRADE_NOT_FOUND', '这笔挂单已不存在。');
      if (walletKey(trades[idx].ownerEmail) !== key) throw shopError('FORBIDDEN', '只能删除自己发布的挂单。');
      var dt = trades[idx];
      if (dt.status === 'open' && dt.type === 'sell' && dt.reserved) {
        addInventoryTo(key, normalizeServer(dt.server), dt.itemSku, dt.itemName, dt.emoji || '📦', Number(dt.reservedQty || dt.qty) || 0);
      }
      trades.splice(idx, 1);
      writeTrades(trades);
      return true;
    }

    /** 我发布的挂单（含已成交）；传 server 则按服务器过滤。 */
    function myTrades(email, server) {
      var key = walletKey(email);
      var sv = normalizeServer(server);
      if (!key) return [];
      return sortTrades(readTrades().filter(function (t) {
        if (walletKey(t.ownerEmail) !== key) return false;
        if (sv && normalizeServer(t.server) !== sv) return false;
        return true;
      })).map(cloneData);
    }

    function makeDelivery(order, product, ctx) {
      var type = normalizeType(product && product.type) || normalizeType(order.type) || 'item';
      if (type === 'code') {
        var code = issueCode(ctx.orders, order);
        return {
          type: 'code',
          title: '兑换码已生成',
          qty: 1,
          code: code,
          server: order.server || '',
          serverName: serverInfo(order.server).name,
          serverEn: serverInfo(order.server).en,
          gameName: order.gameName || '',
          summary: '神秘补给兑换码已自动生成，请复制保存。',
          note: '站内兑换码：仅用于本站游戏内补给登记，当前未接入真实兑换后端，不可兑换真实游戏物品或服务。',
          issuedAt: ctx.date.toISOString()
        };
      }
      var prod = product || productFromOrder(order);
      return {
        type: 'item',
        title: order.vehicle ? '已登记到角色名下车辆' : '已发放到角色',
        vehicle: !!(order.vehicle || (product && product.vehicle)),
        vehicleInfo: order.vehicleInfo || null,
        gameName: order.gameName || '',
        server: order.server || '',
        serverName: serverInfo(order.server).name,
        serverEn: serverInfo(order.server).en,
        itemSku: order.sku,
        name: prod.name || order.name || '游戏物品',
        emoji: prod.emoji || order.emoji || '📦',
        qty: Math.max(1, Math.floor(Number(order.qty || order.quantity) || 1)),
        note: '说明：游戏物品已自动发放到「我的背包」（本机存档），游戏内到账以服务器同步为准；「鼠币」为游戏货币。',
        issuedAt: ctx.date.toISOString()
      };
    }

    /** 车辆购买：登记到 pz_vehicles（按游戏角色名），返回车辆记录。 */
    function registerPurchasedVehicle(order, product, date) {
      var gameName = vehicleDisplayName(order.gameName || '');
      if (!gameName) return null;
      var key = vehicleKeyOf(gameName);
      var map = readJSONKey(VEHICLES_KEY, {});
      if (!map || typeof map !== 'object' || Array.isArray(map)) map = {};
      var list = Array.isArray(map[key]) ? map[key] : [];
      if (!list.length) list = generateDemoVehicles(gameName);
      var used = {};
      for (var i = 0; i < list.length; i++) used[list[i].plate] = true;
      var basePlate = trimStr(product && product.plate) || trimStr(order.plate) || '鼠A·00000';
      var plate = basePlate;
      if (used[plate]) {
        var prefix = String(basePlate).split('·')[0] || '鼠A';
        for (var n = 0; n < 60; n++) {
          var cand = prefix + '·' + String(10000 + Math.floor(state.random() * 90000));
          if (!used[cand]) { plate = cand; break; }
        }
      }
      var rec = {
        id: 'VH' + dateStamp(date) + '-' + randomToken(4, state.random),
        gameName: gameName,
        model: (product && product.name) || order.name || '车辆',
        emoji: (product && product.emoji) || order.emoji || '🚗',
        plate: plate,
        color: trimStr(product && product.color) || trimStr(order.color) || '未指定',
        status: 'registered',
        statusLabel: '已登记 · 待服务器同步',
        server: order.server || '',
        serverName: serverNameOf(order.server),
        source: 'purchase',
        sku: order.sku || '',
        gameId: trimStr(product && product.gameId) || trimStr(order && order.gameId) || '',
        vehicleType: trimStr(product && product.vtype) || '',
        seats: (product && typeof product.seats === 'number') ? product.seats : null,
        orderId: order.id || '',
        note: '商店购买所得 · 等待服务器同步到角色名下车辆',
        acquiredAt: date.toISOString()
      };
      list.push(rec);
      map[key] = list;
      writeJSONKey(VEHICLES_KEY, map);
      return rec;
    }

    /** 把某笔已支付订单推进为已发货（就地修改 orders[index]）。 */
    function applyFulfill(orders, index, date) {
      var order = orders[index];
      var oQty = Math.max(1, Math.floor(Number(order.qty || order.quantity) || 1));
      order.qty = oQty; order.quantity = oQty;
      var product = getCatalogProduct(order.sku) || productFromOrder(order);
      var delivery = makeDelivery(order, product, {
        orders: orders,
        date: date,
        random: state.random,
        contactEmail: state.contactEmail
      });
      order.type = normalizeType(product.type) || 'item';
      order.icon = product.icon || iconForType(order.type);
      order.emoji = product.emoji || order.emoji || '📦';
      order.delivery = delivery;
      order.status = 'delivered';
      order.deliveredAt = date.toISOString();
      if (delivery.type === 'item' || delivery.type === 'code') takeStock(order.sku, oQty);
      if (delivery.type === 'item') {
        var invKey = walletKey(order.accountKey || order.email);
        var isVeh = !!(delivery.vehicle || order.vehicle || (product && product.vehicle));
        var vehInfo = null;
        if (isVeh) {
          if (!order.gameName) throw shopError('GAME_NAME_REQUIRED', '车辆发货需要先绑定游戏角色名。');
          vehInfo = registerPurchasedVehicle(order, product, date);
          delivery.vehicle = true;
          delivery.vehicleInfo = vehInfo;
          delivery.title = '已登记到角色名下车辆';
          order.vehicle = true;
          order.plate = vehInfo.plate;
          order.color = vehInfo.color;
          order.gameId = vehInfo.gameId || (product && product.gameId) || order.gameId || '';
          order.vehicleInfo = vehInfo;
          delivery.gameId = order.gameId;
          delivery.vehicleType = vehInfo.vehicleType || '';
          delivery.seats = vehInfo.seats;
        } else if (invKey) {
          addInventoryTo(invKey, order.server, order.sku, delivery.name, delivery.emoji, oQty);
        }
        pushDelivery({
          id: 'DL' + dateStamp(date) + '-' + randomToken(4, state.random),
          orderId: order.id,
          email: invKey,
          gameName: order.gameName || '',
          server: order.server || '',
          serverName: serverInfo(order.server).name,
          serverEn: serverInfo(order.server).en,
          itemSku: order.sku,
          item: delivery.name,
          emoji: delivery.emoji,
          qty: isVeh ? 1 : oQty,
          time: date.toISOString(),
          status: '待发放',
          note: isVeh ? '等待服务器同步后登记到角色名下车辆' : '等待服务器同步后出现在角色背包旁',
          kind: 'shop',
          vehicle: isVeh,
          plate: isVeh && vehInfo ? vehInfo.plate : undefined,
          color: isVeh && vehInfo ? vehInfo.color : undefined,
          demo: true
        });
      }
      syncDeliveryFields(order);
      return order;
    }

    // ---------------- 对外方法 ----------------

    /**
     * 创建待支付订单（只校验并落库，不涉及支付）。
     * @param {{ sku: string, email: string, hint?: object }} input
     */
    function createOrder(input) {
      input = input || {};
      var skuInput = trimStr(input.sku);
      if (!skuInput) throw shopError('MISSING_SKU', '缺少商品信息，请重新选择商品。');
      if (isCatalogSkuBlocked(skuInput)) {
        var blockedItem = catalogFindAdmin(skuInput);
        throw shopError('OFF_SHELF', '「' + ((blockedItem && blockedItem.name) || skuInput) + '」已下架，暂时不能购买。');
      }
      var server = normalizeServer(input.server);
      if (!server) throw shopError('SERVER_REQUIRED', '请先选择要购买的服务器。');
      var srvInfo = serverInfo(server);
      var email = trimStr(input.email);
      if (!email) throw shopError('INVALID_EMAIL', '请填写接收邮箱。');
      if (!isValidEmail(email)) throw shopError('INVALID_EMAIL', '邮箱格式好像不对，请检查后再试。');

      var product = resolveProduct(skuInput, input.hint || {});
      var inGameName = trimStr(input.gameName).slice(0, 40);
      if (product.vehicle && !inGameName) throw shopError('GAME_NAME_REQUIRED', '购买车辆前请先绑定游戏角色名，车辆会登记到该角色名下。');
      var singleOnly = !!(product.vehicle || normalizeType(product.type) === 'code');
      var oQtyRaw = input.quantity != null ? input.quantity : input.qty;
      var oQty = Math.floor(Number(oQtyRaw));
      if (!isFinite(oQty) || oQty < 1) oQty = 1;
      if (oQty > 999) oQty = 999;
      if (singleOnly) oQty = 1;
      var leftStock = stockOf(product.sku);
      if (leftStock != null && leftStock <= 0) throw shopError('SOLD_OUT', '「' + product.name + '」已售罄，补货后再来看看。');
      if (leftStock != null && leftStock < oQty) throw shopError('INSUFFICIENT_STOCK', '「' + product.name + '」库存仅剩 ' + leftStock + ' 件，请减少购买数量。');
      var orders = readAll();
      var created = nowDate();
      var order = {
        id: issueOrderId(orders, created),
        kind: 'shop',
        sku: product.sku,
        name: product.name,
        price: product.price,
        amount: roundCoin(product.price * oQty),
        qty: oQty,
        quantity: oQty,
        currency: 'COIN',
        type: product.type || 'item',
        icon: product.icon || iconForType(product.type),
        emoji: product.emoji || '📦',
        accountKey: walletKey(input.accountKey || email),
        gameName: inGameName,
        server: server,
        serverName: srvInfo.name,
        serverEn: srvInfo.en,
        vehicle: !!product.vehicle,
        plate: product.vehicle ? (product.plate || '') : '',
        color: product.vehicle ? (product.color || '') : '',
        desc: product.desc || '',
        virtual: !!product.virtual,
        email: email,
        status: 'pending',
        demo: true,
        createdAt: created.toISOString(),
        paidAt: null,
        deliveredAt: null,
        payment: null,
        delivery: null,
        code: '',
        ticket: '',
        message: ''
      };
      orders.unshift(order);
      writeAll(orders);
      return cloneData(order);
    }

    /**
     * 模拟支付成功：pending → paid。重复调用幂等；已发货订单原样返回。
     * @param {string} orderId
     * @param {'wechat'|'alipay'} method
     */
    function markPaid(orderId, method) {
      var orders = readAll();
      var i = findOrderIndex(orders, orderId);
      if (i < 0) throw shopError('ORDER_NOT_FOUND', '没有找到这笔订单，可能已被取消或清理。');
      var order = orders[i];
      if (order.status === 'paid' || order.status === 'delivered') return cloneData(order);
      if (order.status !== 'pending') throw shopError('INVALID_STATE', '当前订单状态无法支付。');
      var acct = walletKey(order.accountKey || order.email);
      if (!acct) throw shopError('AUTH_REQUIRED', '请先登录后再支付。');
      var paySrv = normalizeServer(order.server);
      if (!paySrv) throw shopError('SERVER_REQUIRED', '请先选择要购买的服务器。');
      var payInfo = serverInfo(paySrv);
      var cost = roundCoin(order.amount);
      var wallets = readWallets();
      var rec = ensureWalletRecord(wallets, scopedKey(acct, paySrv), acct, paySrv);
      if (rec.balance + 1e-9 < cost) {
        throw shopError('INSUFFICIENT_COINS', '鼠币不足，还差 ' + roundCoin(cost - rec.balance) + ' 鼠币。可在商店顶部领取鼠币后再试。');
      }
      var paid = nowDate();
      rec.balance = roundCoin(rec.balance - cost);
      rec.updatedAt = paid.toISOString();
      writeJSONKey(WALLET_KEY, wallets);
      order.status = 'paid';
      order.paidAt = paid.toISOString();
      order.walletEmail = acct;
      order.walletKey = scopedKey(acct, paySrv);
      order.payment = { method: 'coins', label: '鼠币（游戏货币）', simulated: true, paidAt: order.paidAt, server: paySrv, serverName: payInfo.name };
      pushWalletLog([{ id: 'WL' + dateStamp(paid) + '-' + randomToken(4, state.random), email: acct, server: paySrv, serverName: payInfo.name, delta: roundCoin(-cost), balance: rec.balance, reason: '购买 ' + order.name + ((Number(order.qty || order.quantity) || 1) > 1 ? ' ×' + (Number(order.qty || order.quantity) || 1) : ''), orderId: order.id, createdAt: paid.toISOString(), demo: true }]);
      writeAll(orders);
      return cloneData(order);
    }

    /**
     * 自动发货：paid → delivered。重复调用幂等；未支付会抛错。
     */
    function fulfill(orderId) {
      var orders = readAll();
      var i = findOrderIndex(orders, orderId);
      if (i < 0) throw shopError('ORDER_NOT_FOUND', '没有找到这笔订单，可能已被取消或清理。');
      if (orders[i].status === 'delivered') return cloneData(orders[i]);
      if (orders[i].status !== 'paid') throw shopError('NOT_PAID', '订单尚未完成支付，暂时不能发货。');
      applyFulfill(orders, i, nowDate());
      writeAll(orders);
      return cloneData(orders[i]);
    }

    /** 收尾：把因刷新 / 关页而停在 paid 的订单自动发货。返回最新订单列表。 */
    function reconcile() {
      var orders = readAll();
      var changed = false;
      for (var i = 0; i < orders.length; i++) {
        if (orders[i].status === 'paid') {
          try {
            applyFulfill(orders, i, nowDate());
            changed = true;
          } catch (e) {
            // 生成失败时保留 paid 状态，下次打开再重试，避免丢单
          }
        }
      }
      if (changed) writeAll(orders);
      return readAll().map(function (o) { return hydrateOrder(cloneData(o)); });
    }

    /** 取消待支付订单（从记录中移除）。已支付 / 已发货订单不可取消。 */
    function cancelOrder(orderId) {
      var orders = readAll();
      var i = findOrderIndex(orders, orderId);
      if (i < 0) throw shopError('ORDER_NOT_FOUND', '没有找到这笔订单。');
      if (orders[i].status !== 'pending') throw shopError('CANCEL_NOT_ALLOWED', '只有待支付的订单可以取消。');
      orders.splice(i, 1);
      writeAll(orders);
      return true;
    }

    function getOrder(orderId) {
      var orders = readAll();
      var i = findOrderIndex(orders, orderId);
      return i < 0 ? null : hydrateOrder(cloneData(orders[i]));
    }

    function listOrders() {
      return readPublic();
    }

    /**
     * 订单查询：订单号 / 下单邮箱（均不区分大小写、支持片段）；也支持按兑换码或受理编号查。
     * 空查询返回全部本机订单。
     */
    function findOrders(query) {
      var q = trimStr(query).toLowerCase();
      var orders = readAll();
      if (!q) return readPublic();
      var tokens = q.split(/\s+/).filter(Boolean);
      return orders.filter(function (o) {
        var hay = [o.id, o.email, o.server || '', o.serverName || '', serverNameOf(o.server), o.buyerEmail || '', o.sellerEmail || '', o.buyerName || '', o.sellerName || '', o.buyerGameName || '', o.sellerGameName || ''];
        if (o.delivery) {
          hay.push(o.delivery.code || '');
          hay.push(o.delivery.ticket || '');
        }
        var text = hay.join(' ').toLowerCase();
        for (var t = 0; t < tokens.length; t++) {
          if (text.indexOf(tokens[t]) < 0) return false;
        }
        return true;
      }).map(function (o) { return hydrateOrder(cloneData(o)); });
    }

    function counts() {
      var orders = readAll();
      var c = { total: orders.length, pending: 0, paid: 0, delivered: 0 };
      for (var i = 0; i < orders.length; i++) {
        var st = orders[i].status;
        if (st === 'pending') c.pending++;
        else if (st === 'paid') c.paid++;
        else if (st === 'delivered') c.delivered++;
      }
      return c;
    }

    function setCodeGenerator(fn) {
      if (fn == null) {
        state.codeGenerator = defaultCodeGenerator;
        return true;
      }
      if (typeof fn !== 'function') throw shopError('INVALID_GENERATOR', '兑换码算法必须是一个函数。');
      state.codeGenerator = fn;
      return true;
    }

    function isPersistent() {
      return !!(state.canPersist && !state.persistFailed);
    }

    return {
      version: VERSION,
      storageKey: STORAGE_KEY,
      createOrder: createOrder,
      markPaid: markPaid,
      fulfill: fulfill,
      reconcile: reconcile,
      cancelOrder: cancelOrder,
      getOrder: getOrder,
      listOrders: listOrders,
      findOrders: findOrders,
      counts: counts,
      resolveProduct: resolveProduct,
      getCatalog: function () { return CATALOG.map(cloneProduct); },
      setCodeGenerator: setCodeGenerator,
      isPersistent: isPersistent,
      getWallet: getWallet,
      getStock: getStock,
      topUp: topUp,
      tip: tip,
      listTips: listTips,
      getTip: getTip,
      isWalletClaimed: walletClaimed,
      migrateWallets: migrateWalletsV2,
      getInventory: getInventory,
      listTrades: listTrades,
      getTrade: getTrade,
      createTrade: createTrade,
      settleTrade: settleTrade,
      deleteTrade: deleteTrade,
      myTrades: myTrades,
      listDeliveries: listDeliveries
    };
  }

  /* ======================================================================
   * 7. UI 层：图标、模板与文案
   * ==================================================================== */

  function esc(value) { return escapeHtml(value); }

  var ICONS = {
    map: '<path d="M9 4 3 6.5v13L9 17l6 2.5 6-2.5v-13L15 6.5 9 4Z"/><path d="M9 4v13M15 6.5v13"/>',
    book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15.5H6.5A2.5 2.5 0 0 0 4 21V5.5Z"/><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20"/>',
    server: '<rect x="3.5" y="4" width="17" height="7" rx="2.2"/><rect x="3.5" y="13" width="17" height="7" rx="2.2"/><path d="M7.5 7.5h.01M7.5 16.5h.01M11.5 7.5h4.5M11.5 16.5h4.5"/>',
    rescue: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.8"/><path d="m6.2 6.2 3.2 3.2M17.8 6.2l-3.2 3.2M6.2 17.8l3.2-3.2M17.8 17.8l-3.2-3.2"/>',
    tee: '<path d="m8.5 4-4.2 3 2.1 3.6 2.1-1.1V20h7V9.5l2.1 1.1 2.1-3.6-4.2-3a4 4 0 0 1-7 0Z"/>',
    code: '<path d="M4 8.2A2.2 2.2 0 0 1 6.2 6h11.6A2.2 2.2 0 0 1 20 8.2v1.6a2.2 2.2 0 0 0 0 4.4v1.6a2.2 2.2 0 0 1-2.2 2.2H6.2A2.2 2.2 0 0 1 4 15.8v-1.6a2.2 2.2 0 0 0 0-4.4V8.2Z"/><path d="M10 6v12" stroke-dasharray="2 2.4"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
    copy: '<rect x="9" y="9" width="10.5" height="10.5" rx="2.5"/><path d="M6.5 15h-1A1.5 1.5 0 0 1 4 13.5v-8A1.5 1.5 0 0 1 5.5 4h8A1.5 1.5 0 0 1 15 5.5v1"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    download: '<path d="M12 4v11m0 0 4-4m-4 4-4-4M5 20h14"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7.5 8 6 8-6"/>',
    receipt: '<path d="M6 3h12a1 1 0 0 1 1 1v17l-3-2-2 2-2-2-2 2-2-2-3 2V4a1 1 0 0 1 1-1Z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
    arrowRight: '<path d="M5 12h14m0 0-5.5-5.5M19 12l-5.5 5.5"/>',
    arrowLeft: '<path d="M19 12H5m0 0 5.5-5.5M5 12l5.5 5.5"/>',
    pdf: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
    lock: '<rect x="5" y="10" width="14" height="10" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'
  };

  function iconSvg(name, size) {
    var body = ICONS[name] || ICONS.info;
    var s = size || 18;
    return '<svg class="pzdl-ic" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + body + '</svg>';
  }

  var BRAND_WECHAT = '<svg class="pzdl-brand" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><rect width="32" height="32" rx="9" fill="#07c160"/><path fill="#fff" d="M13.1 7.6C8.3 7.6 4.5 10.7 4.5 14.5c0 2.1 1.2 4 3.1 5.2l-.8 2.6 2.9-1.5c.9.3 1.9.4 2.9.4h.5c-.2-.5-.3-1.1-.3-1.7 0-3.4 3.2-6.1 7.2-6.1h.7c-.8-3.2-4.2-5.8-7.6-5.8Z"/><path fill="#fff" d="M27.5 19.1c0-2.9-2.9-5.2-6.4-5.2s-6.4 2.3-6.4 5.2 2.9 5.2 6.4 5.2c.7 0 1.5-.1 2.2-.3l2.5 1.3-.7-2.2c1.5-1 2.4-2.4 2.4-4Z"/><circle cx="10.6" cy="12.6" r="1.05" fill="#07c160"/><circle cx="15.5" cy="12.6" r="1.05" fill="#07c160"/><circle cx="18.9" cy="18.1" r=".9" fill="#07c160"/><circle cx="23.4" cy="18.1" r=".9" fill="#07c160"/></svg>';
  var BRAND_ALIPAY = '<svg class="pzdl-brand" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><rect width="32" height="32" rx="9" fill="#1677ff"/><text x="16" y="22.6" text-anchor="middle" font-size="18" font-weight="700" fill="#fff" font-family="-apple-system, BlinkMacSystemFont, \'PingFang SC\', \'Microsoft YaHei\', sans-serif">支</text></svg>';

  function pIcon(product, size) {
    var emoji = product && product.emoji;
    var cls = 'pzdl-picon';
    if (size === 'lg') cls += ' pzdl-picon--lg';
    else if (size === 'sm') cls += ' pzdl-picon--sm';
    if (emoji) {
      return '<span class="' + cls + ' pzdl-picon--emoji" aria-hidden="true">' + esc(emoji) + '</span>';
    }
    var icon = (product && product.icon) || iconForType(product && product.type);
    if (!ICONS[icon]) icon = iconForType(product && product.type);
    cls += ' pzdl-picon--' + icon;
    var px = size === 'lg' ? 25 : size === 'sm' ? 18 : 22;
    return '<span class="' + cls + '" aria-hidden="true">' + iconSvg(icon, px) + '</span>';
  }

  function deliveryModeLabel(type, product) {
    if (type === 'code') return '支付后自动发码（PZ-XXXX-XXXX）';
    if (product && product.vehicle) return '支付后自动登记到角色名下车辆（pz_vehicles）';
    return '支付后自动发放到「我的背包」';
  }

  function formatBytes(bytes) {
    var n = Number(bytes);
    if (!isFinite(n) || n <= 0) return '—';
    if (n < 1024) return n + ' B';
    var kb = n / 1024;
    return (kb >= 100 ? Math.round(kb) : Math.round(kb * 10) / 10) + ' KB';
  }

  function productHint(product) {
    return {
      name: product.name,
      price: product.price,
      type: product.type,
      emoji: product.emoji || '📦',
      desc: product.desc || '',
      vehicle: !!product.vehicle,
      plate: product.plate || '',
      color: product.color || ''
    };
  }

  /** 从已保存订单还原商品信息（虚拟 / 自定义 SKU 以订单快照为准）。 */
  function productFromSavedOrder(order) {
    var p = getCore().resolveProduct(order.sku);
    if (!p || p.virtual) {
      var t = order.type || (p && p.type) || 'item';
      p = p || {};
      p.sku = order.sku;
      p.name = order.name || p.name || '游戏物品';
      p.price = Number(order.price) || 0;
      p.type = t === 'code' ? 'code' : 'item';
      p.desc = order.desc || p.desc || '';
      p.icon = order.icon || p.icon || iconForType(t);
      p.emoji = order.emoji || p.emoji || '📦';
      p.tag = p.tag || typeFallbackTag(t);
      p.virtual = true;
    } else if (p.name !== order.name || Number(p.price) !== Number(order.price)) {
      p.name = order.name || p.name;
      p.price = Number(order.price) || 0;
      if (order.emoji) p.emoji = order.emoji;
    }
    return p;
  }

  /* ---------------- 确认订单 ---------------- */

  /** 购买数量相关：单车/兑换码固定 1；普通道具 1–999；总价 = 单价 × 数量。 */
  function qtyRound(n) { var x = Number(n); return isFinite(x) ? Math.round(x * 100) / 100 : 0; }
  function confirmProductQty(p) {
    p = p || {};
    var singleOnly = !!(p.vehicle || normalizeType(p.type) === 'code');
    var stock = null;
    try { stock = getCore().getStock(p.sku); } catch (eS) { stock = (typeof p.stock === 'number' ? p.stock : null); }
    var maxQty = singleOnly ? 1 : Math.min(999, stock == null ? 999 : Math.max(0, Math.floor(stock)));
    var q = Math.floor(Number(ui.qty) || 1);
    if (!isFinite(q) || q < 1) q = 1;
    if (q > 999) q = 999;
    if (singleOnly) q = 1;
    var price = qtyRound(Number(p.price) || 0);
    return { qty: q, singleOnly: singleOnly, stock: stock, maxQty: maxQty, price: price, total: qtyRound(price * q) };
  }
  function confirmQtyState() {
    var p = ui.product || {};
    var st = confirmProductQty(p);
    var wallet = 0;
    try { var acct = getAccount(); wallet = getCore().getWallet(acct.key || '', storeServer).balance; } catch (eW) { wallet = 0; }
    var sold = st.stock != null && st.stock <= 0;
    var stockShort = st.stock != null && st.qty > st.stock;
    var shortfall = wallet + 1e-9 < st.total ? qtyRound(st.total - wallet) : 0;
    return { p: p, st: st, wallet: wallet, sold: sold, stockShort: stockShort, shortfall: shortfall, disabled: sold || stockShort || shortfall > 0 };
  }
  function confirmQtyAlertsHTML(qs) {
    var out = '';
    if (qs.sold) out += '<div class="pzdl-alert" role="alert">' + iconSvg('info', 14) + '<span>该商品已售罄，补货后再来看看。</span></div>';
    else if (qs.stockShort) out += '<div class="pzdl-alert" role="alert">' + iconSvg('info', 14) + '<span>库存仅剩 ' + qs.st.stock + ' 件，请减少购买数量。</span></div>';
    if (qs.shortfall > 0) out += '<div class="pzdl-alert" role="alert">' + iconSvg('info', 14) + '<span>鼠币不足，还差 ' + qs.shortfall + ' 鼠币。可关闭本弹层后在商店顶部点「每日领取 50 鼠币」。</span></div>';
    return out;
  }
  function confirmQtyBtnLabel(st) {
    if (st.singleOnly && ui.product && ui.product.vehicle) return '购买 1 辆 · ' + formatPrice(st.total);
    return '购买 ' + st.qty + ' 件 · ' + formatPrice(st.total);
  }
  function updateConfirmQtyDom(normalizeInput) {
    if (ui.view !== 'confirm' || !view || !ui.product) return;
    var qs = confirmQtyState(); var st = qs.st;
    var input = view.querySelector('#pzdl-qty');
    if (input && normalizeInput && input.type !== 'hidden') input.value = st.qty;
    var sub = view.querySelector('#pzdl-qty-subtotal'); if (sub) sub.textContent = formatPrice(st.total);
    var tot = view.querySelector('#pzdl-qty-total'); if (tot) tot.textContent = formatPrice(st.total);
    var sum = view.querySelector('#pzdl-qty-summary'); if (sum) sum.textContent = '× ' + st.qty;
    var al = view.querySelector('#pzdl-qty-alert'); if (al) al.innerHTML = confirmQtyAlertsHTML(qs);
    var btn = view.querySelector('#pzdl-confirm-submit'); if (btn) { btn.disabled = qs.disabled; btn.textContent = confirmQtyBtnLabel(st); }
    var demo = view.querySelector('#pzdl-qty-demo'); if (demo) demo.textContent = '将扣除 ' + formatPrice(st.total) + '（游戏货币，无真实价值），不会真实扣款。';
    var qsum = view.querySelector('#pzdl-qty-hero'); if (qsum) qsum.textContent = st.singleOnly && ui.product.vehicle ? '车辆每单限 1 辆' : (st.singleOnly ? '兑换码每单限 1 件' : '数量 ' + st.qty + ' 件');
  }

  function confirmHTML() {
    var p = ui.product || {};
    var qs = confirmQtyState();
    var st = qs.st;
    var qty = st.qty;
    var total = st.total;
    var price = formatPrice(st.price);
    var totalStr = formatPrice(total);
    var email = ui.email || '';
    var auth = getAuthState();
    var bound = !!(auth.enabled && auth.email);
    var acct = getAccount();
    var srvC = serverInfo(storeServer);
    var wallet = getCore().getWallet(acct.key || '', storeServer);
    var stockLabel = st.stock == null ? '库存充足' : (st.stock <= 0 ? '已售罄' : (st.stock >= 100 ? '库存充足' : '库存仅剩 ' + st.stock + ' 件'));
    var emailField = bound
      ? '<div class="pzdl-field">' +
          '<div class="pzdl-label"><span>接收邮箱</span><span class="pzdl-label-note">已绑定当前账号</span></div>' +
          '<div class="pzdl-bound">' + iconSvg('lock', 16) +
            '<div class="pzdl-bound-body"><b>' + esc(auth.email) + '</b><small>订单会绑定到当前登录邮箱，可在「我的订单」中查询。</small></div>' +
          '</div>' +
          '<div class="pzdl-bound pzdl-bound--role">' + '<span class="pzdl-bound-roleic" aria-hidden="true">🎮</span>' +
            '<div class="pzdl-bound-body"><b>收货角色：' + esc(auth.gameName || '未绑定') + '</b><small>付款后物品自动发放到该角色旁边（服务器同步后可见）。</small></div>' +
          '</div>' +
        '</div>'
      : '<div class="pzdl-field">' +
          '<label class="pzdl-label" for="pzdl-email">接收邮箱</label>' +
          '<input class="pzdl-input" id="pzdl-email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" maxlength="120" placeholder="you@example.com" value="' + esc(email) + '" aria-describedby="pzdl-email-help pzdl-email-error" aria-required="true">' +
          '<p class="pzdl-error" id="pzdl-email-error" role="alert" hidden></p>' +
          '<p class="pzdl-help" id="pzdl-email-help">用于接收交付内容与查询订单；只保存在本机浏览器，不会上传。</p>' +
        '</div>';
    var qtyBox;
    if (st.singleOnly) {
      qtyBox = '<div class="pzdl-qtybox"><div class="pzdl-qtyhead"><span class="pzdl-qtylabel">购买数量</span><span>单价 ' + price + ' · ' + stockLabel + '</span></div>' +
        '<div class="pzdl-qty-single" id="pzdl-qty-hero">' + (p.vehicle ? '车辆每单限 1 辆 · 登记到角色名下' : '兑换码每单限 1 件') + '</div>' +
        '<input type="hidden" id="pzdl-qty" value="1"><p class="pzdl-qtyhelp">' + (p.vehicle ? '车辆为单车登记，每单数量固定为 1；如需多辆请分开购买。' : '兑换码每单限 1 件。') + '</p></div>';
    } else {
      qtyBox = '<div class="pzdl-qtybox"><div class="pzdl-qtyhead"><label class="pzdl-qtylabel" for="pzdl-qty">购买数量</label><span>单价 ' + price + ' · ' + stockLabel + '</span></div>' +
        '<div class="pzdl-qtyrow"><div class="pzdl-qtycontrol">' +
          '<button type="button" class="pzdl-qtybtn" data-pzdl-qty-step="-1" aria-label="减少数量" title="减少数量">−</button>' +
          '<input id="pzdl-qty" class="pzdl-qtyinput" name="quantity" type="number" inputmode="numeric" pattern="[0-9]*" min="1" max="999" step="1" value="' + qty + '" aria-label="购买数量" autocomplete="off">' +
          '<button type="button" class="pzdl-qtybtn" data-pzdl-qty-step="1" aria-label="增加数量" title="增加数量">＋</button>' +
        '</div><div class="pzdl-qtyquick" role="group" aria-label="快速增加数量">' +
          '<button type="button" class="pzdl-qtychip" data-pzdl-qty-add="1">+1</button>' +
          '<button type="button" class="pzdl-qtychip" data-pzdl-qty-add="5">+5</button>' +
          '<button type="button" class="pzdl-qtychip" data-pzdl-qty-add="10">+10</button>' +
        '</div></div><p class="pzdl-qtyhelp">可输入 1–999 件；总价 = 单价 × 数量，实时更新。清空或输入无效时按 1 件计算。</p></div>';
    }
    return '' +
      '<div class="pzdl-head">' +
        '<span class="pzdl-kicker"><i class="pzdl-kdot"></i>PZ SUPPLY · 游戏商店</span>' +
        '<span class="pzdl-stepno">步骤 1 / 3</span>' +
      '</div>' +
      '<h2 class="pzdl-title" id="pzdl-title" tabindex="-1">确认订单</h2>' +
      '<p class="pzdl-sub">确认商品、数量、服务器与收货角色（' + esc(serverNameOf(storeServer)) + '），下一步进入模拟支付。</p>' +
      '<div class="pzdl-product">' +
        pIcon(p, 'lg') +
        '<div class="pzdl-pbody">' +
          '<div class="pzdl-pname">' + esc(p.name || '商品') + '</div>' +
          '<div class="pzdl-ptag">' + esc(p.tag || typeFallbackTag(p.type)) + '</div>' +
          '<p class="pzdl-pdesc">' + esc(p.desc || '') + '</p>' +
        '</div>' +
      '</div>' +
      qtyBox +
      '<div class="pzdl-summary">' +
        '<div class="pzdl-srow"><span>商品单价</span><span>' + price + '</span></div>' +
        '<div class="pzdl-srow"><span>购买数量</span><span id="pzdl-qty-summary">× ' + qty + '</span></div>' +
        '<div class="pzdl-srow"><span>商品小计</span><span id="pzdl-qty-subtotal">' + totalStr + '</span></div>' +
        '<div class="pzdl-srow"><span>交付方式</span><span>' + esc(deliveryModeLabel(p.type, p)) + '</span></div>' +
        '<div class="pzdl-srow"><span>服务器</span><span>' + esc(srvC.name) + ' <small>' + esc(srvC.en) + '</small></span></div>' +
        '<div class="pzdl-srow"><span>鼠币余额</span><span>' + wallet.balance + ' 鼠币</span></div>' +
        '<div class="pzdl-srow"><span>支付方式</span><span>鼠币（游戏货币）</span></div>' +
        '<div class="pzdl-srow pzdl-srow--total"><span>应付金额</span><span class="pzdl-total" id="pzdl-qty-total">' + totalStr + '</span></div>' +
      '</div>' +
      '<div id="pzdl-qty-alert" aria-live="polite">' + confirmQtyAlertsHTML(qs) + '</div>' +
      '<form id="pzdl-confirm-form" novalidate autocomplete="off">' +
        emailField +
        '<div class="pzdl-demo">' + iconSvg('info', 15) + '<span><strong>支付说明</strong> · 将扣除 <span id="pzdl-qty-demo">' + totalStr + '</span>（游戏货币，无真实价值），不会真实扣款。</span></div>' +
        '<div class="pzdl-actions">' +
          '<button type="submit" id="pzdl-confirm-submit" class="pzdl-btn pzdl-btn--primary pzdl-btn--block"' + (qs.disabled ? ' disabled' : '') + '>' + esc(confirmQtyBtnLabel(st)) + '</button>' +
        '</div>' +
      '</form>' +
      '<p class="pzdl-fine">提交后先生成待支付订单；完成模拟支付后自动发货。当前游戏货币为「鼠币（游戏货币）」，无真实价值。</p>';
  }

  /** 无法调起站点登录 UI 时的内置提示层（正常情况由 PZ_AUTH.open('login') 接管）。 */
  function authGateHTML(intent) {
    var isOrders = intent === 'orders';
    var p = ui.product;
    var productBlock = (!isOrders && p)
      ? '<div class="pzdl-product">' + pIcon(p, 'lg') +
          '<div class="pzdl-pbody"><div class="pzdl-pname">' + esc(p.name) + '</div>' +
          '<div class="pzdl-ptag">' + esc(p.tag || typeFallbackTag(p.type)) + '</div>' +
          '<p class="pzdl-pdesc">' + esc(p.desc || '') + '</p></div>' +
        '</div>'
      : '';
    return '' +
      '<div class="pzdl-head">' +
        '<span class="pzdl-kicker"><i class="pzdl-kdot"></i>PZ SUPPLY · 游戏商店</span>' +
        '<span class="pzdl-stepno">' + (isOrders ? '订单查询' : '步骤 1 / 3') + '</span>' +
      '</div>' +
      '<div class="pzdl-gate-ic" aria-hidden="true">' + iconSvg('lock', 26) + '</div>' +
      '<h2 class="pzdl-title pzdl-title--center" id="pzdl-title" tabindex="-1">' + (isOrders ? '登录后查看订单' : '登录后购买') + '</h2>' +
      '<p class="pzdl-sub pzdl-sub--center">' + (isOrders
        ? '「我的订单」只显示并查询当前登录邮箱的订单记录。请先登录或注册。'
        : '购买前请先登录或注册。订单会绑定当前登录邮箱，可在「我的订单」里查询。') + '</p>' +
      productBlock +
      '<div class="pzdl-demo">' + iconSvg('info', 15) + '<span><strong>支付说明</strong> · 账号与订单只保存在本机浏览器，不会上传服务器。</span></div>' +
      '<div class="pzdl-actions">' +
        '<button type="button" class="pzdl-btn pzdl-btn--primary pzdl-btn--block" data-pzdl-action="go-auth">去登录 / 注册</button>' +
        '<button type="button" class="pzdl-btn pzdl-btn--ghost pzdl-btn--block" data-pzdl-action="finish">稍后再说</button>' +
      '</div>' +
      '<p class="pzdl-fine">登录成功后会自动继续。</p>';
  }

  /* ---------------- 模拟支付 ---------------- */

  function payHTML(order) {
    var oqPay = Math.max(1, Math.floor(Number(order.qty || order.quantity) || 1));
    var alreadyPaid = order.status === 'paid';
    var acct = getAccount();
    var paySrv = serverInfo(order.server || storeServer);
    var wallet = getCore().getWallet(acct.key || order.accountKey || order.email, order.server || storeServer);
    var bal = wallet.balance;
    var cost = Number(order.amount) || 0;
    var after = Math.round((bal - cost) * 100) / 100;
    var shortfall = after < 0 ? Math.round((cost - bal) * 100) / 100 : 0;
    var payError = ui.payError
      ? '<div class="pzdl-alert" role="alert">' + iconSvg('info', 14) + '<span>' + esc(ui.payError) + '</span></div>'
      : '';
    return '' +
      '<div class="pzdl-head">' +
        '<span class="pzdl-kicker"><i class="pzdl-kdot"></i>PZ SUPPLY · 游戏商店</span>' +
        '<span class="pzdl-stepno">步骤 2 / 3</span>' +
      '</div>' +
      '<h2 class="pzdl-title" id="pzdl-title" tabindex="-1">模拟支付</h2>' +
      '<p class="pzdl-sub">用鼠币（游戏货币）支付，然后点击「我已支付」。当前服务器：' + esc(paySrv.name) + ' ' + esc(paySrv.en) + '</p>' +
      payError +
      storageAlertHTML() +
      '<div class="pzdl-paybox">' +
        '<div class="pzdl-payprod">' +
          pIcon({ icon: order.icon || iconForType(order.type), type: order.type, emoji: order.emoji }, 'sm') +
          '<div class="pzdl-payinfo">' +
            '<div class="pzdl-payname">' + esc(order.name) + (oqPay > 1 ? ' ×' + oqPay : '') + '</div>' +
            '<div class="pzdl-paymeta">订单号 <span class="pzdl-mono">' + esc(order.id) + '</span></div>' +
            '<div class="pzdl-paymeta">数量：' + (order.vehicle ? '1 辆' : oqPay + ' 件') + ' · 单价 ' + formatPrice(order.price) + (oqPay > 1 ? ' · 小计 ' + cost + ' 鼠币' : '') + '</div>' +
            '<div class="pzdl-paymeta">服务器：' + esc(paySrv.name) + ' · ' + esc(paySrv.en) + ' · ' + (order.type === 'code' ? '兑换码将发放至当前账号' : '物品将发放至角色 ' + esc(order.gameName || '未绑定') + ' 的背包') + '</div>' +
          '</div>' +
          '<div class="pzdl-payprice">' + formatPrice(order.amount) + '</div>' +
        '</div>' +
        '<div class="pzdl-paytotal"><span>应付鼠币</span><span class="pzdl-amount">' + cost + ' <small class="pzdl-cur">鼠币</small></span></div>' +
        '<div class="pzdl-walletline"><span>鼠币余额 <b>' + bal + '</b></span><span>支付后 <b class="' + (shortfall > 0 ? 'is-short' : '') + '">' + after + '</b> 鼠币</span></div>' +
      '</div>' +
      (shortfall > 0 ? '<div class="pzdl-alert" role="alert">' + iconSvg('info', 14) + '<span>鼠币不足，还差 ' + shortfall + ' 鼠币。可返回商店顶部领取「鼠币」后再支付。</span></div>' : '') +
      '<form id="pzdl-pay-form" novalidate>' +
        '<fieldset class="pzdl-fieldset">' +
          '<legend class="pzdl-label">支付方式 <span class="pzdl-label-note">游戏货币</span></legend>' +
          '<div class="pzdl-coinpay">' +
            '<span class="pzdl-coinpay-ic" aria-hidden="true">🪙</span>' +
            '<span class="pzdl-method-text"><b>鼠币支付</b><small>余额 ' + bal + ' 鼠币 · 无真实价值</small></span>' +
            '<span class="pzdl-radio pzdl-radio--on" aria-hidden="true"></span>' +
          '</div>' +
        '</fieldset>' +
        '<div class="pzdl-demo">' + iconSvg('info', 15) + '<span><strong>支付说明</strong> · 将扣除 ' + cost + ' 鼠币（游戏货币，无真实价值），不会真实扣款；点击「我已支付」后自动发货。</span></div>' +
        '<div class="pzdl-actions">' +
          '<button type="submit" class="pzdl-btn pzdl-btn--primary pzdl-btn--block"' + (shortfall > 0 ? ' disabled' : '') + '>' + (alreadyPaid ? '继续自动发货' : '我已支付') + '</button>' +
          '<button type="button" class="pzdl-btn pzdl-btn--ghost pzdl-btn--block" data-pzdl-action="back-confirm">返回修改</button>' +
        '</div>' +
      '</form>' +
      '<p class="pzdl-fine">纯前端说明：鼠币为游戏货币，无真实价值；不会调用任何真实支付接口。</p>';
  }

  function processingHTML(stage) {
    var paying = stage === 'paying';
    return '' +
      '<div class="pzdl-head">' +
        '<span class="pzdl-kicker"><i class="pzdl-kdot"></i>PZ SUPPLY · 游戏商店</span>' +
        '<span class="pzdl-stepno">步骤 2 / 3</span>' +
      '</div>' +
      '<div class="pzdl-processing" role="status" aria-live="polite">' +
        '<div class="pzdl-ring" aria-hidden="true"></div>' +
        '<h2 class="pzdl-title pzdl-title--center" id="pzdl-title" tabindex="-1">' + (paying ? '正在确认支付…' : '支付成功，正在自动发货…') + '</h2>' +
        '<p class="pzdl-sub pzdl-sub--center">' + (paying ? '正在确认支付 · 不会产生真实扣款' : '正在生成交付内容，马上就好') + '</p>' +
        '<div class="pzdl-progress" aria-hidden="true"><i></i></div>' +
        '<p class="pzdl-fine pzdl-fine--center">请稍候，不要关闭窗口。</p>' +
      '</div>';
  }

  /* ---------------- 发货成功与交付内容 ---------------- */

  function deliveryNote(text) {
    if (!text) return '';
    return '<p class="pzdl-note">' + iconSvg('info', 14) + '<span>' + esc(text) + '</span></p>';
  }

  function codeDeliveryHTML(dv) {
    return '' +
      '<div class="pzdl-delivery">' +
        '<div class="pzdl-dlabel"><span>你的兑换码</span><span class="pzdl-dchip pzdl-dchip--blue">自动发码</span></div>' +
        '<div class="pzdl-codebox" aria-label="兑换码">' + esc(dv.code) + '</div>' +
        '<button type="button" class="pzdl-btn pzdl-btn--tint pzdl-btn--block" data-pzdl-action="copy" data-pzdl-copy="' + esc(dv.code) + '" data-pzdl-ok="兑换码已复制">' +
          iconSvg('copy', 17) + '<span class="pzdl-btn-label">复制兑换码</span>' +
        '</button>' +
        deliveryNote(dv.note) +
      '</div>';
  }

  function fileDeliveryHTML(dv, order) {
    var kindLabel = dv.fileKind === 'pdf' ? 'PDF' : 'TXT';
    var fileName = dv.fileName || ('PZ-' + order.id + '.pdf');
    var downloadLabel = '下载 ' + (dv.fileKind === 'pdf' ? 'PDF' : '文件');
    if (!dv.dataUrl) {
      return '<div class="pzdl-delivery"><div class="pzdl-dlabel"><span>' + esc(dv.title || '电子文件已生成') + '</span><span class="pzdl-dchip pzdl-dchip--green">' + kindLabel + '</span></div>' +
        '<p class="pzdl-summary-text">下载链接生成失败，请到「我的订单」重新打开本订单，或联系客服并提供订单号。</p>' + deliveryNote(dv.note) + '</div>';
    }
    return '' +
      '<div class="pzdl-delivery">' +
        '<div class="pzdl-dlabel"><span>' + esc(dv.title || '电子文件已生成') + '</span><span class="pzdl-dchip pzdl-dchip--green">' + kindLabel + ' · dataURL</span></div>' +
        '<div class="pzdl-file">' +
          '<span class="pzdl-fileicon" aria-hidden="true">' + iconSvg('pdf', 22) + '</span>' +
          '<div class="pzdl-filemeta"><b>' + esc(fileName) + '</b><small>' + formatBytes(dv.bytes) + ' · 本机生成 · 可直接保存</small></div>' +
        '</div>' +
        '<a class="pzdl-btn pzdl-btn--primary pzdl-btn--block" href="' + esc(dv.dataUrl) + '" download="' + esc(fileName) + '" rel="noopener">' +
          iconSvg('download', 18) + '<span class="pzdl-btn-label">' + downloadLabel + '</span>' +
        '</a>' +
        '<button type="button" class="pzdl-btn pzdl-btn--quiet pzdl-btn--block pzdl-btn--sm" data-pzdl-action="copy" data-pzdl-copy="' + esc(dv.dataUrl) + '" data-pzdl-ok="下载链接（dataURL）已复制">' +
          iconSvg('copy', 15) + '<span class="pzdl-btn-label">复制 dataURL</span>' +
        '</button>' +
        deliveryNote(dv.note) +
      '</div>';
  }

  function serviceDeliveryHTML(dv, order) {
    var contact = dv.contactEmail || DEFAULT_CONTACT_EMAIL;
    var subject = encodeURIComponent('订单 ' + order.id + ' · ' + (order.name || '服务咨询'));
    var mailto = 'mailto:' + contact + '?subject=' + subject;
    var steps = dv.steps && dv.steps.length ? dv.steps : [];
    var stepsHtml = steps.length
      ? '<ol class="pzdl-steps">' + steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>'
      : '';
    var ticket = dv.ticket || order.id;
    return '' +
      '<div class="pzdl-delivery">' +
        '<div class="pzdl-dlabel"><span>' + esc(dv.title || '服务已受理') + '</span><span class="pzdl-dchip pzdl-dchip--amber">客服跟进</span></div>' +
        '<div class="pzdl-ticket">' +
          '<div class="pzdl-ticket-info"><small>受理编号</small><b class="pzdl-mono">' + esc(ticket) + '</b></div>' +
          '<button type="button" class="pzdl-minibtn" data-pzdl-action="copy" data-pzdl-copy="' + esc(ticket) + '" data-pzdl-ok="受理编号已复制">' +
            iconSvg('copy', 14) + '<span class="pzdl-btn-label">复制</span>' +
          '</button>' +
        '</div>' +
        (dv.summary ? '<p class="pzdl-summary-text">' + esc(dv.summary) + '</p>' : '') +
        stepsHtml +
        '<p class="pzdl-contact">' + iconSvg('mail', 15) + '<span>客服邮箱：<a href="' + esc(mailto) + '">' + esc(contact) + '</a>（回复时请附上订单号）</span></p>' +
        deliveryNote(dv.note) +
      '</div>';
  }

  function itemDeliveryHTML(dv, order) {
    var isVeh = !!(dv.vehicle || order.vehicle);
    var vinfo = dv.vehicleInfo || order.vehicleInfo || {};
    var role = dv.gameName || order.gameName || '未绑定角色';
    var plate = vinfo.plate || order.plate || '—';
    var color = vinfo.color || order.color || '—';
    if (isVeh) {
      return '' +
        '<div class="pzdl-delivery">' +
          '<div class="pzdl-dlabel"><span>' + esc(dv.title || '已登记到角色名下车辆') + '</span><span class="pzdl-dchip pzdl-dchip--green">车辆 · 站内登记</span></div>' +
          '<div class="pzdl-itemgot">' +
            '<span class="pzdl-itemgot-emoji" aria-hidden="true">' + esc(dv.emoji || '🚗') + '</span>' +
            '<div class="pzdl-itemgot-body"><b>' + esc(dv.name || order.name || '车辆') + ' × ' + (dv.qty || 1) + '</b><small>已登记到角色 <b>' + esc(role) + '</b> 名下车辆（等待服务器同步）</small></div>' +
          '</div>' +
          '<p class="pzdl-roleline">已发放到角色 <b>' + esc(role) + '</b> 名下车辆：车牌 <b>' + esc(plate) + '</b> · 颜色 <b>' + esc(color) + '</b> · 状态：已登记（待服务器同步）</p>' +
          '<button type="button" class="pzdl-btn pzdl-btn--tint pzdl-btn--block" data-pzdl-action="open-bag">' + iconSvg('arrowRight', 16) + '<span class="pzdl-btn-label">查看我的背包与车辆</span></button>' +
          deliveryNote(dv.note || '车辆已登记到角色名下（pz_vehicles），等待服务器同步后可在车管所查询。') +
        '</div>';
    }
    return '' +
      '<div class="pzdl-delivery">' +
        '<div class="pzdl-dlabel"><span>' + esc(dv.title || '已发放到角色') + '</span><span class="pzdl-dchip pzdl-dchip--green">游戏物品</span></div>' +
        '<div class="pzdl-itemgot">' +
          '<span class="pzdl-itemgot-emoji" aria-hidden="true">' + esc(dv.emoji || '📦') + '</span>' +
          '<div class="pzdl-itemgot-body"><b>' + esc(dv.name || order.name || '游戏物品') + ' × ' + (dv.qty || 1) + '</b><small>已发放到角色 <b>' + esc(role) + '</b>（服务器同步后出现在背包旁）</small></div>' +
        '</div>' +
        '<p class="pzdl-roleline">已发放到角色 <b>' + esc(role) + '</b>（服务器同步后出现在背包旁）</p>' +
        '<button type="button" class="pzdl-btn pzdl-btn--tint pzdl-btn--block" data-pzdl-action="open-bag">' + iconSvg('arrowRight', 16) + '<span class="pzdl-btn-label">查看我的背包</span></button>' +
        deliveryNote(dv.note) +
      '</div>';
  }

  function successHTML(order) {
    var dv = order.delivery || {};
    var body;
    if (dv.type === 'item') body = itemDeliveryHTML(dv, order);
    else if (dv.type === 'code') body = codeDeliveryHTML(dv);
    else body = '<div class="pzdl-delivery">' + deliveryNote('订单已标记为已发货，但交付内容缺失；请到「我的订单」重新打开。') + '</div>';

    return '' +
      '<div class="pzdl-success">' +
        '<div class="pzdl-check" aria-hidden="true"><svg viewBox="0 0 72 72" focusable="false"><circle cx="36" cy="36" r="32"/><path d="M22 37.5 32 47l19-22"/></svg></div>' +
        '<div class="pzdl-head pzdl-head--center"><span class="pzdl-kicker"><i class="pzdl-kdot pzdl-kdot--ok"></i>步骤 3 / 3 · 自动发货完成</span></div>' +
        '<h2 class="pzdl-title pzdl-title--center" id="pzdl-title" tabindex="-1">发货成功</h2>' +
        '<p class="pzdl-sub pzdl-sub--center">订单 <span class="pzdl-mono">' + esc(order.id) + '</span> · ' + formatPrice(order.amount) + ((Number(order.qty || order.quantity) || 1) > 1 ? '（' + (Number(order.qty || order.quantity) || 1) + ' 件）' : '') + ' · ' + esc(order.email) + (order.gameName ? ' · 收货角色：' + esc(order.gameName) : '') + ' · 服务器：' + esc(serverNameOf(order.server)) + '</p>' +
        storageAlertHTML() +
        body +
        '<div class="pzdl-actions pzdl-actions--row">' +
          '<button type="button" class="pzdl-btn pzdl-btn--soft" data-pzdl-action="open-orders">查看我的订单</button>' +
          '<button type="button" class="pzdl-btn pzdl-btn--primary" data-pzdl-action="finish">完成</button>' +
        '</div>' +
        '<p class="pzdl-fine pzdl-fine--center">说明：支付与发货均在本机浏览器完成，不涉及真实货币交易。</p>' +
      '</div>';
  }

  /* ---------------- 我的订单 ---------------- */

  function orderCardHTML(order) {
    var st = order.status;
    var dv = order.delivery || {};
    var badge;
    if (st === 'delivered') badge = '<span class="pzdl-badge pzdl-badge--ok">已发货</span>';
    else if (st === 'pending') badge = '<span class="pzdl-badge pzdl-badge--wait">待支付</span>';
    else badge = '<span class="pzdl-badge pzdl-badge--wait">发货中</span>';

    var inner = '';
    if (st === 'pending') {
      inner = '<div class="pzdl-order-pending"><p>订单已保留，完成模拟支付后自动发货。</p>' +
        '<div class="pzdl-order-actions">' +
          '<button type="button" class="pzdl-minibtn pzdl-minibtn--primary" data-pzdl-action="resume-pay" data-pzdl-order-id="' + esc(order.id) + '">继续支付 ' + formatPrice(order.amount) + '</button>' +
          '<button type="button" class="pzdl-minibtn pzdl-minibtn--danger" data-pzdl-action="cancel-order" data-pzdl-order-id="' + esc(order.id) + '">取消订单</button>' +
        '</div></div>';
    } else if (st === 'paid') {
      inner = '<div class="pzdl-order-pending"><p>支付已确认，自动发货尚未完成。</p>' +
        '<div class="pzdl-order-actions"><button type="button" class="pzdl-minibtn pzdl-minibtn--primary" data-pzdl-action="retry-fulfill" data-pzdl-order-id="' + esc(order.id) + '">继续自动发货</button></div></div>';
    } else if (dv.type === 'item') {
      var oVeh = !!(dv.vehicle || order.vehicle);
      var oVinfo = dv.vehicleInfo || order.vehicleInfo || {};
      inner = '<div class="pzdl-order-gift"><span class="pzdl-order-ticket"><span style="font-size:18px">' + esc(dv.emoji || '📦') + '</span> ' + esc(dv.name || order.name || '游戏物品') + ' ×' + (dv.qty || 1) + (oVeh ? ' → 名下车辆' : ' → 我的背包') + '</span></div>' +
        '<p class="pzdl-order-note">' + (oVeh ? '已登记到角色名下车辆（等待服务器同步）· 车牌 ' + esc(oVinfo.plate || order.plate || '—') + ' · ' + esc(oVinfo.color || order.color || '—') + ' · 车辆' : '已自动发放到「我的背包」 · 游戏物品') + '</p>';
    } else if (dv.type === 'trade') {
      inner = '<div class="pzdl-order-gift"><span class="pzdl-order-ticket"><span style="font-size:18px">' + esc(dv.emoji || '📦') + '</span> ' + esc(dv.itemName || '') + ' ×' + (dv.qty || 1) + ' · 买家 ' + esc(dv.buyerName || dv.buyerEmail || '') + ' / 卖家 ' + esc(dv.sellerName || dv.sellerEmail || '') + '</span></div>' +
        '<p class="pzdl-order-note">' + esc(dv.message || order.message || '玩家交易成交') + '</p>';
    } else if (dv.type === 'code' && dv.code) {
      inner = '<div class="pzdl-order-gift">' +
          '<span class="pzdl-order-code pzdl-mono">' + esc(dv.code) + '</span>' +
          '<button type="button" class="pzdl-minibtn pzdl-minibtn--primary" data-pzdl-action="copy" data-pzdl-copy="' + esc(dv.code) + '" data-pzdl-ok="兑换码已复制">' + iconSvg('copy', 14) + '<span class="pzdl-btn-label">复制兑换码</span></button>' +
        '</div>' +
        '<p class="pzdl-order-note">已自动发码 · 站内兑换码，无真实兑换后端。</p>';
    } else {
      inner = '<p class="pzdl-order-note">订单已发货；交付内容暂时缺失，请刷新页面后重新查看。</p>';
    }

    var authNowO = getAuthState();
    var tradeRole = '';
    if (order.kind === 'trade' && authNowO.enabled && authNowO.email) {
      var meO = authNowO.email.toLowerCase();
      if (String(order.sellerEmail || '').toLowerCase() === meO) tradeRole = '<span class="pzdl-badge pzdl-badge--seller">我卖出的</span>';
      else if (String(order.buyerEmail || '').toLowerCase() === meO) tradeRole = '<span class="pzdl-badge pzdl-badge--buyer">我买到的</span>';
    }
    return '' +
      '<article class="pzdl-order" data-pzdl-order-id="' + esc(order.id) + '">' +
        '<div class="pzdl-order-top">' +
          '<div class="pzdl-order-meta"><span class="pzdl-mono pzdl-order-id">' + esc(order.id) + '</span><span class="pzdl-order-date">' + esc(formatDateTime(order.createdAt)) + '</span></div>' +
          '<span style="display:inline-flex;gap:5px;flex-wrap:wrap;justify-content:flex-end">' + tradeRole + badge + '</span>' +
        '</div>' +
        '<div class="pzdl-order-main"><div class="pzdl-order-name">' + esc(order.name || '商品') + ((Number(order.qty || order.quantity) || 1) > 1 ? ' ×' + (Number(order.qty || order.quantity) || 1) : '') + '</div><div class="pzdl-order-price">' + formatPrice(order.amount) + '</div></div>' +
        '<div class="pzdl-order-server">🖥️ 服务器：<b>' + esc(serverNameOf(order.server)) + '</b>' + (order.server ? ' <small>' + esc(serverInfo(order.server).en) + '</small>' : ' <small>NO SERVER</small>') + '</div>' +
        (order.kind === 'trade'
          ? '<div class="pzdl-order-mail">买家：' + esc(order.buyerEmail || order.email || '—') + '（' + esc(order.buyerGameName || order.buyerName || '—') + '）· 卖家：' + esc(order.sellerEmail || '—') + '（' + esc(order.sellerGameName || order.sellerName || '—') + '）</div>'
          : '<div class="pzdl-order-mail">下单邮箱：' + esc(order.email || '—') + (order.gameName ? ' · 收货角色：' + esc(order.gameName) : '') + '</div>') +
        '<div class="pzdl-order-delivery">' + inner + '</div>' +
      '</article>';
  }

  function emptyOrdersHTML(q) {
    var auth = getAuthState();
    var scopeText = auth.enabled
      ? '请检查订单号或邮箱是否正确；仅能查询当前登录邮箱参与（买入 / 卖出）的订单。'
      : '请检查订单号或邮箱是否正确。仅能查询保存在本机浏览器里的订单。';
    if (q) {
      return '<div class="pzdl-empty">' + iconSvg('search', 30) +
        '<h3>没有找到匹配的订单</h3>' +
        '<p>' + scopeText + (auth.enabled ? '（当前账号：' + esc(auth.email || '未登录') + '）' : '') + '</p>' +
        '<button type="button" class="pzdl-btn pzdl-btn--soft" data-pzdl-action="view-all">查看全部订单</button></div>';
    }
    return '<div class="pzdl-empty">' + iconSvg('receipt', 30) +
      '<h3>还没有订单</h3>' +
      '<p>挑一件补给并完成模拟支付后，订单与交付内容会自动保存在' + (auth.enabled ? '当前登录邮箱' : '这里') + '名下。</p>' +
      '<button type="button" class="pzdl-btn pzdl-btn--primary" data-pzdl-action="browse">去逛逛商店</button></div>';
  }

  function ordersShellHTML() {
    var auth = getAuthState();
    var persistentNote = getCore().isPersistent()
      ? ''
      : '<div class="pzdl-alert" role="alert">当前浏览器禁用了本地存储，或写入失败；订单只在本次打开期间保留，刷新后可能丢失。</div>';
    var accountHtml = (auth.enabled && auth.email)
      ? '<div class="pzdl-account">' +
          '<span class="pzdl-account-ic" aria-hidden="true">' + iconSvg('lock', 14) + '</span>' +
          '<div class="pzdl-account-body"><small>当前登录邮箱 · 仅显示并查询该邮箱的订单</small><b>' + esc(auth.email) + '</b></div>' +
        '</div>'
      : '';
    var subText = auth.enabled
      ? '输入订单号或下单邮箱，查询订单记录与交付内容；也可以把订单号和邮箱一起输入。当前登录邮箱作为买家或卖家的订单都会显示；每笔订单会标注所属服务器。'
      : '输入订单号或下单邮箱，查询订单记录与交付内容；也可以把订单号和邮箱一起输入。记录只保存在这台设备的浏览器里；每笔订单会标注所属服务器。';
    var placeholder = auth.enabled ? '订单号 / 当前账号邮箱' : '订单号 / 下单邮箱';
    return '' +
      '<div class="pzdl-head">' +
        '<span class="pzdl-kicker"><i class="pzdl-kdot"></i>PZ SUPPLY · 本机订单</span>' +
        '<span class="pzdl-stepno">订单查询</span>' +
      '</div>' +
      '<h2 class="pzdl-title" id="pzdl-title" tabindex="-1">我的订单</h2>' +
      '<p class="pzdl-sub">' + subText + '</p>' +
      accountHtml +
      '<form class="pzdl-search" id="pzdl-search-form" role="search" novalidate autocomplete="off">' +
        '<div class="pzdl-searchbox">' + iconSvg('search', 18) +
          '<input id="pzdl-query" name="q" type="search" placeholder="' + placeholder + '" value="' + esc(ui.query || '') + '" aria-label="输入订单号或邮箱查询订单" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" maxlength="120">' +
        '</div>' +
        '<button type="submit" class="pzdl-btn pzdl-btn--primary pzdl-btn--search">查询</button>' +
      '</form>' +
      '<div class="pzdl-ordersbar"><span id="pzdl-orders-summary" aria-live="polite"></span><button type="button" class="pzdl-linkbtn" id="pzdl-view-all" data-pzdl-action="view-all" hidden>查看全部</button></div>' +
      '<div id="pzdl-orders-list" class="pzdl-orders"></div>' +
      persistentNote +
      '<p class="pzdl-fine">订单仅保存在此浏览器（localStorage：pz_orders）。更换设备、清除浏览数据或使用无痕窗口后将无法查询。本站为玩家自建站，不涉及真实货币交易。</p>';
  }

  /* ---------------- 自建商店挂载区（兜底） ---------------- */

  function fallbackShopHtml(full) {
    var cards = CATALOG.map(function (p) {
      return '' +
        '<article class="pzdl-fb-card">' +
          '<div class="pzdl-fb-cardtop">' + pIcon(p) + '<span class="pzdl-fb-tag">' + esc(p.tag) + '</span></div>' +
          '<h3 class="pzdl-fb-name">' + esc(p.name) + '</h3>' +
          '<p class="pzdl-fb-desc">' + esc(p.desc) + '</p>' +
          '<div class="pzdl-fb-foot">' +
            '<span class="pzdl-fb-price">' + formatPrice(p.price) + '</span>' +
            '<button type="button" class="pzdl-fb-buy" data-sku="' + esc(p.sku) + '" data-item="' + esc(p.name) + '">立即购买 ' + iconSvg('arrowRight', 15) + '</button>' +
          '</div>' +
        '</article>';
    }).join('');
    var head = full
      ? '<header class="pzdl-fb-head"><p class="pzdl-fb-kicker">PZ SUPPLY STORE · 补给商店</p><h2 class="pzdl-fb-title">补给商店。</h2><p class="pzdl-fb-sub">游戏本体请到 Steam 官方购买；这里的攻略与玩家服务，是本站玩家自制。</p></header>'
      : '';
    return '' +
      head +
      '<div class="pzdl-fb-bar">' +
        '<span class="pzdl-fb-bar-text">补给商店 · 支付为站内记录 · 自动发货在本机完成</span>' +
        '<button type="button" class="pzdl-fb-orders" data-orders-trigger>我的订单</button>' +
      '</div>' +
      '<div class="pzdl-fb-grid">' + cards + '</div>' +
      '<p class="pzdl-fb-note">说明：下单、支付、发货与订单查询均在你的浏览器本地保存，不涉及真实货币交易；不会真实开服、远程救援或寄送。兑换码为站内码，暂不支持真实兑换。</p>';
  }

  /* ======================================================================
   * 8. 样式（全部 pzdl- 前缀，注入 <style id="pz-delivery-css">；不依赖外链）
   * ==================================================================== */

  var CSS_TEXT = `
/* pz-delivery.css · 由 pz-delivery.js 注入 · 所有类名 pzdl- 前缀，避免与站点样式冲突 */
.pzdl-overlay, .pzdl-overlay *, .pzdl-overlay *::before, .pzdl-overlay *::after,
.pzdl-dock, .pzdl-dock *,
.pzdl-toasts, .pzdl-toasts *,
.pzdl-fb, .pzdl-fb *, .pzdl-fb *::before, .pzdl-fb *::after { box-sizing: border-box; }

/* ---------- 遮罩与弹层 ---------- */
.pzdl-overlay {
  position: fixed; inset: 0; z-index: 2147483000;
  display: flex; align-items: center; justify-content: center;
  padding: 24px;
  background: rgba(16, 18, 20, .44);
  -webkit-backdrop-filter: blur(14px) saturate(150%);
  backdrop-filter: blur(14px) saturate(150%);
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  color: #1d1d1f; font-size: 15px; line-height: 1.5; text-align: left;
  -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;
  opacity: 0; visibility: hidden; pointer-events: none;
  transition: opacity .24s ease, visibility 0s linear .26s;
}
.pzdl-overlay.is-open {
  opacity: 1; visibility: visible; pointer-events: auto;
  transition: opacity .24s ease, visibility 0s linear 0s;
}
.pzdl-overlay [hidden] { display: none !important; }
.pzdl-overlay svg { display: block; flex: none; }
.pzdl-overlay a.pzdl-btn, .pzdl-overlay a.pzdl-minibtn { text-decoration: none; }
.pzdl-overlay a.pzdl-btn--primary, .pzdl-overlay a.pzdl-btn--primary:visited { color: #fff; }
.pzdl-overlay a.pzdl-minibtn--primary, .pzdl-overlay a.pzdl-minibtn--primary:visited { color: #fff; }

.pzdl-sheet {
  position: relative; display: flex; flex-direction: column;
  width: min(480px, 100%);
  max-height: min(790px, calc(100vh - 48px));
  max-height: min(790px, calc(100dvh - 48px));
  border-radius: 28px;
  border: 1px solid rgba(255, 255, 255, .7);
  background: rgba(251, 251, 253, .95);
  box-shadow: 0 36px 90px rgba(0, 0, 0, .34), 0 2px 10px rgba(0, 0, 0, .08), inset 0 1px 0 rgba(255, 255, 255, .9);
  -webkit-backdrop-filter: blur(42px) saturate(180%);
  backdrop-filter: blur(42px) saturate(180%);
  overflow: hidden; outline: none;
  opacity: 0; transform: translateY(18px) scale(.965);
  transition: transform .42s cubic-bezier(.2, .8, .2, 1), opacity .26s ease;
}
.pzdl-overlay.is-open .pzdl-sheet { opacity: 1; transform: translateY(0) scale(1); }
.pzdl-sheet--wide { width: min(560px, 100%); }
@supports not ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px))) {
  .pzdl-sheet { background: #fbfbfd; }
  .pzdl-overlay { background: rgba(16, 18, 20, .58); }
}
.pzdl-grab { display: none; flex: none; width: 38px; height: 5px; border-radius: 999px; background: rgba(60, 60, 67, .22); margin: 9px auto 0; }
.pzdl-close {
  position: absolute; top: 16px; right: 16px; z-index: 6;
  width: 38px; height: 38px; padding: 0; border: 0; border-radius: 50%;
  display: inline-flex; align-items: center; justify-content: center;
  background: rgba(118, 118, 128, .11); color: #1d1d1f; cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: background .16s ease, transform .14s ease, opacity .16s ease;
}
.pzdl-close:hover { background: rgba(118, 118, 128, .19); }
.pzdl-close:active { transform: scale(.93); }
.pzdl-close:focus-visible { outline: 3px solid rgba(0, 113, 227, .5); outline-offset: 2px; }
.pzdl-close[disabled], .pzdl-close[aria-disabled="true"] { opacity: .32; cursor: default; pointer-events: none; }
.pzdl-view {
  overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
  padding: 34px 28px 28px; scrollbar-width: thin; scrollbar-color: rgba(0, 0, 0, .16) transparent;
}
.pzdl-view::-webkit-scrollbar { width: 8px; }
.pzdl-view::-webkit-scrollbar-thumb { background: rgba(0, 0, 0, .14); border-radius: 999px; border: 2px solid transparent; background-clip: padding-box; }
.pzdl-view.is-enter > * { animation: pzdl-rise .4s cubic-bezier(.2, .8, .2, 1) both; }
@keyframes pzdl-rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }

/* ---------- 通用排版 ---------- */
.pzdl-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-right: 42px; min-height: 24px; }
.pzdl-head--center { justify-content: center; padding-right: 0; gap: 8px; }
.pzdl-kicker { display: inline-flex; align-items: center; gap: 7px; font-size: 11.5px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #6e6e73; line-height: 1.35; }
.pzdl-kdot { width: 6px; height: 6px; border-radius: 50%; background: #0071e3; display: inline-block; flex: none; }
.pzdl-kdot--ok { background: #1e9e58; }
.pzdl-stepno { font-size: 12px; font-weight: 600; color: #86868b; white-space: nowrap; flex: none; }
.pzdl-title { margin: 10px 0 0; font-size: 29px; line-height: 1.12; letter-spacing: -.03em; font-weight: 700; color: #1d1d1f; scroll-margin-top: 12px; }
.pzdl-title:focus, .pzdl-title:focus-visible { outline: none; }
.pzdl-title--center { text-align: center; }
.pzdl-sub { margin: 8px 0 0; font-size: 14px; line-height: 1.56; color: #6e6e73; overflow-wrap: anywhere; }
.pzdl-sub--center { text-align: center; }
.pzdl-mono { font-family: ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace; letter-spacing: .01em; font-variant-numeric: tabular-nums; }
.pzdl-fine { margin: 14px 0 0; font-size: 11.5px; line-height: 1.58; color: #86868b; text-align: center; overflow-wrap: anywhere; }
.pzdl-fine--center { text-align: center; }
.pzdl-alert { display: flex; gap: 7px; align-items: flex-start; margin-top: 14px; padding: 10px 12px; border-radius: 12px; background: #fdecec; border: 1px solid rgba(215, 0, 21, .16); color: #a3121d; font-size: 12.5px; line-height: 1.5; text-align: left; }
.pzdl-alert svg { margin-top: 2px; }

/* ---------- 图标底色 ---------- */
.pzdl-picon { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 46px; height: 46px; border-radius: 14px; background: #e8f1fd; color: #0071e3; }
.pzdl-picon--lg { width: 52px; height: 52px; border-radius: 16px; }
.pzdl-picon--sm { width: 38px; height: 38px; border-radius: 11px; }
.pzdl-picon--map { background: #e5f4eb; color: #1b7a4c; }
.pzdl-picon--book { background: #fff0de; color: #ad5807; }
.pzdl-picon--code { background: #e7f0fe; color: #0071e3; }
.pzdl-picon--server { background: #ecebfd; color: #4a44c6; }
.pzdl-picon--rescue { background: #fdeaea; color: #bf3a2b; }
.pzdl-picon--tee { background: #fde9f0; color: #bb2a61; }

/* ---------- 确认订单 ---------- */
.pzdl-product { display: flex; align-items: flex-start; gap: 14px; margin-top: 20px; padding: 16px; border-radius: 20px; background: #f5f5f7; border: 1px solid rgba(0, 0, 0, .04); }
.pzdl-pbody { flex: 1 1 auto; min-width: 0; }
.pzdl-pname { font-size: 16.5px; font-weight: 650; line-height: 1.32; letter-spacing: -.015em; color: #1d1d1f; overflow-wrap: anywhere; }
.pzdl-ptag { margin-top: 4px; font-size: 11.5px; font-weight: 600; color: #6e6e73; line-height: 1.4; }
.pzdl-pdesc { margin: 7px 0 0; font-size: 13px; line-height: 1.58; color: #6e6e73; overflow-wrap: anywhere; }
.pzdl-summary { margin-top: 14px; padding: 3px 16px; border-radius: 18px; background: #fff; border: 1px solid rgba(0, 0, 0, .06); }
.pzdl-srow { display: flex; align-items: baseline; justify-content: space-between; gap: 14px; padding: 11px 0; font-size: 13px; line-height: 1.45; color: #6e6e73; border-bottom: 1px solid rgba(0, 0, 0, .05); }
.pzdl-srow > span:last-child { color: #1d1d1f; font-weight: 550; text-align: right; }
.pzdl-srow:last-child { border-bottom: 0; }
.pzdl-srow--total { padding: 12px 0 13px; font-size: 13.5px; font-weight: 600; color: #1d1d1f; }
.pzdl-total { font-size: 24px; line-height: 1; font-weight: 700; letter-spacing: -.03em; font-variant-numeric: tabular-nums; }

.pzdl-field { margin-top: 18px; }
.pzdl-label { display: flex; align-items: center; gap: 8px; margin: 0 0 8px; padding: 0; font-size: 13px; font-weight: 600; color: #1d1d1f; line-height: 1.35; }
.pzdl-label-note { display: inline-flex; align-items: center; height: 19px; padding: 0 8px; border-radius: 999px; background: #f0f0f3; color: #86868b; font-size: 10.5px; font-weight: 650; }
.pzdl-input {
  display: block; width: 100%; height: 50px; padding: 0 15px; margin: 0;
  border: 1px solid rgba(0, 0, 0, .13); border-radius: 14px;
  background: #fff; color: #1d1d1f;
  font: inherit; font-size: 16px; line-height: 1.2;
  -webkit-appearance: none; appearance: none; outline: none;
  transition: border-color .16s ease, box-shadow .16s ease, background .16s ease;
}
.pzdl-input::placeholder { color: #a1a1a6; opacity: 1; }
.pzdl-input:focus { border-color: #0071e3; box-shadow: 0 0 0 4px rgba(0, 113, 227, .14); }
.pzdl-input.is-invalid { border-color: #d70015; box-shadow: 0 0 0 4px rgba(215, 0, 21, .1); }
.pzdl-error { margin: 7px 2px 0; font-size: 12.5px; font-weight: 550; line-height: 1.5; color: #d70015; }
.pzdl-help { margin: 7px 2px 0; font-size: 12px; line-height: 1.55; color: #86868b; }
.pzdl-demo { display: flex; align-items: flex-start; gap: 8px; margin-top: 16px; padding: 10px 12px; border-radius: 12px; background: #fff6e5; border: 1px solid rgba(180, 110, 0, .16); color: #7a4a00; font-size: 12.5px; line-height: 1.55; text-align: left; }
.pzdl-demo svg { margin-top: 2px; }
.pzdl-demo strong { font-weight: 700; color: #6b3f00; }
.pzdl-bound { display: flex; align-items: center; gap: 10px; padding: 12px 13px; border-radius: 14px; background: #fff; border: 1px solid rgba(0, 0, 0, .08); }
.pzdl-bound > svg { flex: none; color: #0071e3; }
.pzdl-bound-body { min-width: 0; display: flex; flex-direction: column; text-align: left; }
.pzdl-bound-body b { font-size: 14.5px; font-weight: 650; line-height: 1.35; color: #1d1d1f; overflow-wrap: anywhere; }
.pzdl-bound-body small { margin-top: 2px; font-size: 11.5px; line-height: 1.45; color: #86868b; }
.pzdl-gate-ic { display: flex; align-items: center; justify-content: center; width: 60px; height: 60px; margin: 8px auto 12px; border-radius: 50%; background: #e7f0fe; color: #0071e3; }
.pzdl-account { display: flex; align-items: center; gap: 9px; margin-top: 14px; padding: 10px 12px; border-radius: 14px; background: #f5f5f7; border: 1px solid rgba(0, 0, 0, .05); }
.pzdl-account-ic { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 50%; background: #e7f0fe; color: #0071e3; }
.pzdl-account-body { min-width: 0; line-height: 1.35; text-align: left; }
.pzdl-account-body small { display: block; font-size: 10.5px; font-weight: 600; letter-spacing: .02em; color: #86868b; }
.pzdl-account-body b { display: block; margin-top: 2px; font-size: 13px; font-weight: 650; color: #1d1d1f; overflow-wrap: anywhere; }

/* ---------- 按钮 ---------- */
.pzdl-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  min-height: 50px; margin: 0; padding: 0 22px;
  border: 0; border-radius: 999px;
  font-family: inherit; font-size: 15.5px; font-weight: 600; line-height: 1.2; letter-spacing: -.005em;
  text-align: center; text-decoration: none; cursor: pointer; user-select: none; -webkit-user-select: none;
  -webkit-appearance: none; appearance: none; -webkit-tap-highlight-color: transparent;
  transition: background .18s ease, color .18s ease, transform .12s ease, opacity .18s ease, box-shadow .18s ease;
}
.pzdl-btn:active { transform: scale(.985); }
.pzdl-btn:focus-visible { outline: none; box-shadow: 0 0 0 3px #fff, 0 0 0 6px rgba(0, 113, 227, .55); }
.pzdl-btn[disabled], .pzdl-btn.is-loading { opacity: .58; cursor: default; pointer-events: none; }
.pzdl-btn--primary { background: #0071e3; color: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, .08), inset 0 1px 0 rgba(255, 255, 255, .16); }
.pzdl-btn--tint { background: #e7f0fe; color: #0062c4; }
.pzdl-btn--soft { background: #e9e9ed; color: #1d1d1f; }
.pzdl-btn--ghost { background: transparent; color: #0071e3; min-height: 44px; }
.pzdl-btn--quiet { background: transparent; color: #0062c4; min-height: 42px; padding: 0 12px; font-size: 13px; }
.pzdl-btn--block { display: flex; width: 100%; }
.pzdl-btn--sm { min-height: 40px; font-size: 13px; }
.pzdl-btn--search { flex: none; min-height: 48px; padding: 0 18px; border-radius: 14px; font-size: 14.5px; }
.pzdl-btn-price { font-variant-numeric: tabular-nums; opacity: .92; }
.pzdl-actions { display: flex; flex-direction: column; gap: 8px; margin-top: 18px; }
.pzdl-actions--row { flex-direction: row; gap: 10px; }
.pzdl-actions--row .pzdl-btn { flex: 1 1 0; min-width: 0; padding: 0 12px; }
@media (hover: hover) {
  .pzdl-btn--primary:hover { background: #0077ed; }
  .pzdl-btn--tint:hover { background: #dbe9fe; }
  .pzdl-btn--soft:hover { background: #e0e0e6; }
  .pzdl-btn--ghost:hover { background: rgba(0, 113, 227, .06); }
  .pzdl-btn--quiet:hover { background: rgba(0, 113, 227, .06); }
}

/* ---------- 模拟支付 ---------- */
.pzdl-paybox { margin-top: 20px; padding: 15px 16px 14px; border-radius: 20px; background: #f5f5f7; border: 1px solid rgba(0, 0, 0, .04); }
.pzdl-payprod { display: flex; align-items: flex-start; gap: 12px; }
.pzdl-payinfo { flex: 1 1 auto; min-width: 0; }
.pzdl-payname { font-size: 15.5px; font-weight: 650; line-height: 1.35; letter-spacing: -.01em; color: #1d1d1f; overflow-wrap: anywhere; }
.pzdl-paymeta { margin-top: 2px; font-size: 12px; line-height: 1.45; color: #6e6e73; overflow-wrap: anywhere; }
.pzdl-payprice { flex: none; font-size: 16px; font-weight: 650; font-variant-numeric: tabular-nums; white-space: nowrap; color: #1d1d1f; }
.pzdl-paytotal { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-top: 13px; padding-top: 12px; border-top: 1px dashed rgba(0, 0, 0, .14); font-size: 13px; color: #6e6e73; }
.pzdl-amount { font-size: 32px; line-height: 1; font-weight: 700; letter-spacing: -.035em; color: #1d1d1f; font-variant-numeric: tabular-nums; }
.pzdl-fieldset { min-width: 0; margin: 18px 0 0; padding: 0; border: 0; }
.pzdl-fieldset > .pzdl-label { margin-bottom: 8px; }
.pzdl-methods { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.pzdl-method {
  position: relative; display: flex; align-items: center; gap: 9px;
  min-height: 58px; padding: 10px 11px; margin: 0;
  border: 1.5px solid rgba(0, 0, 0, .1); border-radius: 16px; background: #fff;
  cursor: pointer; -webkit-tap-highlight-color: transparent;
  transition: border-color .16s ease, background .16s ease, box-shadow .16s ease;
}
.pzdl-method input { position: absolute; width: 1px; height: 1px; margin: 0; padding: 0; opacity: 0; pointer-events: none; }
.pzdl-method.is-checked { border-color: #0071e3; background: #f4f9ff; box-shadow: 0 0 0 3px rgba(0, 113, 227, .11); }
.pzdl-method:focus-within { border-color: #0071e3; box-shadow: 0 0 0 3px rgba(0, 113, 227, .25); }
.pzdl-brand { width: 28px; height: 28px; flex: none; display: block; }
.pzdl-method-text { min-width: 0; display: flex; flex-direction: column; line-height: 1.25; text-align: left; }
.pzdl-method-text b { font-size: 13.5px; font-weight: 650; color: #1d1d1f; white-space: nowrap; }
.pzdl-method-text small { margin-top: 2px; font-size: 10.5px; color: #86868b; white-space: nowrap; }
.pzdl-radio { position: relative; flex: none; width: 19px; height: 19px; margin-left: auto; border-radius: 50%; border: 1.5px solid rgba(0, 0, 0, .2); background: #fff; transition: border-color .16s ease, background .16s ease; }
.pzdl-method.is-checked .pzdl-radio { border-color: #0071e3; background: #0071e3; }
.pzdl-method.is-checked .pzdl-radio::after { content: ""; position: absolute; left: 50%; top: 50%; width: 7px; height: 7px; margin: -3.5px 0 0 -3.5px; border-radius: 50%; background: #fff; }

/* ---------- 处理中 ---------- */
.pzdl-processing { display: flex; flex-direction: column; align-items: center; padding: 26px 0 14px; text-align: center; }
.pzdl-ring { position: relative; width: 64px; height: 64px; margin-bottom: 22px; border-radius: 50%; }
.pzdl-ring::before { content: ""; position: absolute; inset: 0; border-radius: 50%; border: 3px solid rgba(0, 113, 227, .13); }
.pzdl-ring::after { content: ""; position: absolute; inset: 0; border-radius: 50%; border: 3px solid transparent; border-top-color: #0071e3; border-right-color: #0071e3; animation: pzdl-spin .8s linear infinite; }
@keyframes pzdl-spin { to { transform: rotate(360deg); } }
.pzdl-progress { width: 190px; height: 4px; margin-top: 22px; border-radius: 999px; background: rgba(0, 113, 227, .12); overflow: hidden; }
.pzdl-progress i { display: block; width: 100%; height: 100%; border-radius: inherit; background: #0071e3; transform-origin: left center; animation: pzdl-progress .78s cubic-bezier(.3, .6, .3, 1) both; }
@keyframes pzdl-progress { from { transform: scaleX(.06); } to { transform: scaleX(1); } }

/* ---------- 发货成功 ---------- */
.pzdl-success .pzdl-head { justify-content: center; padding-right: 0; }
.pzdl-success .pzdl-title, .pzdl-success .pzdl-sub { text-align: center; }
.pzdl-check { width: 72px; height: 72px; margin: 2px auto 14px; }
.pzdl-check svg { display: block; width: 100%; height: 100%; overflow: visible; }
.pzdl-check circle { fill: #e7f6ee; stroke: #1e9e58; stroke-width: 3; stroke-dasharray: 202; stroke-dashoffset: 202; animation: pzdl-draw .55s cubic-bezier(.4, 0, .2, 1) .05s forwards; }
.pzdl-check path { fill: none; stroke: #1e9e58; stroke-width: 4.6; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 56; stroke-dashoffset: 56; animation: pzdl-draw .34s ease-out .42s forwards; }
@keyframes pzdl-draw { to { stroke-dashoffset: 0; } }
.pzdl-delivery { margin-top: 20px; padding: 17px 16px 15px; border-radius: 22px; background: #f5f5f7; border: 1px solid rgba(0, 0, 0, .05); text-align: left; }
.pzdl-dlabel { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; font-size: 12px; font-weight: 650; letter-spacing: .02em; color: #6e6e73; line-height: 1.4; }
.pzdl-dchip { flex: none; display: inline-flex; align-items: center; height: 21px; padding: 0 8px; border-radius: 999px; font-size: 10.5px; font-weight: 650; letter-spacing: .01em; white-space: nowrap; }
.pzdl-dchip--blue { background: #e2eeff; color: #0062c4; }
.pzdl-dchip--green { background: #e2f4ea; color: #167a45; }
.pzdl-dchip--amber { background: #ffefd6; color: #8a5300; }
.pzdl-codebox {
  margin-bottom: 10px; padding: 14px 10px 14px 14px;
  border-radius: 14px; border: 1px dashed rgba(0, 0, 0, .18); background: #fff;
  font-family: ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  font-size: clamp(21px, 6.5vw, 25px); font-weight: 700; line-height: 1.25; letter-spacing: .055em;
  text-align: center; color: #1d1d1f; user-select: all; -webkit-user-select: all; overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
.pzdl-file { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; padding: 11px 12px; border-radius: 14px; background: #fff; border: 1px solid rgba(0, 0, 0, .06); }
.pzdl-fileicon { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; border-radius: 11px; background: #e5f5ec; color: #1c844f; }
.pzdl-filemeta { min-width: 0; text-align: left; }
.pzdl-filemeta b { display: block; font-size: 13.5px; font-weight: 650; line-height: 1.35; color: #1d1d1f; overflow-wrap: anywhere; }
.pzdl-filemeta small { display: block; margin-top: 3px; font-size: 11.5px; color: #86868b; line-height: 1.4; }
.pzdl-delivery .pzdl-btn + .pzdl-btn { margin-top: 8px; }
.pzdl-note { display: flex; align-items: flex-start; gap: 7px; margin: 12px 2px 0; font-size: 11.8px; line-height: 1.58; color: #6e6e73; text-align: left; overflow-wrap: anywhere; }
.pzdl-note svg { margin-top: 2px; }
.pzdl-ticket { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 11px 11px 11px 13px; border-radius: 14px; background: #fff; border: 1px solid rgba(0, 0, 0, .06); }
.pzdl-ticket-info { min-width: 0; text-align: left; }
.pzdl-ticket-info small { display: block; font-size: 10.5px; font-weight: 600; letter-spacing: .03em; color: #86868b; line-height: 1.3; }
.pzdl-ticket-info b { display: block; margin-top: 3px; font-size: 17px; font-weight: 700; letter-spacing: .02em; line-height: 1.25; color: #1d1d1f; overflow-wrap: anywhere; }
.pzdl-summary-text { margin: 13px 2px 0; font-size: 13.5px; font-weight: 550; line-height: 1.56; color: #1d1d1f; text-align: left; }
.pzdl-steps { margin: 11px 0 0; padding: 0; list-style: none; counter-reset: pzdl-step; text-align: left; }
.pzdl-steps li { position: relative; margin-top: 8px; padding-left: 26px; font-size: 12.8px; line-height: 1.62; color: #4a4a4f; counter-increment: pzdl-step; }
.pzdl-steps li::before { content: counter(pzdl-step); position: absolute; left: 0; top: 2px; display: flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 50%; border: 1px solid rgba(0, 0, 0, .1); background: #fff; color: #6e6e73; font-size: 10px; font-weight: 700; line-height: 1; }
.pzdl-contact { display: flex; align-items: flex-start; gap: 7px; margin: 12px 2px 0; font-size: 12.3px; line-height: 1.55; color: #6e6e73; text-align: left; overflow-wrap: anywhere; }
.pzdl-contact svg { margin-top: 2px; }
.pzdl-contact a { color: #0062c4; font-weight: 650; text-decoration: none; overflow-wrap: anywhere; }
.pzdl-contact a:hover { text-decoration: underline; }

/* ---------- 小按钮 / 链接 ---------- */
.pzdl-minibtn {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px; flex: none;
  min-height: 34px; margin: 0; padding: 0 12px; border: 0; border-radius: 999px;
  background: #fff; color: #1d1d1f; box-shadow: inset 0 0 0 1px rgba(0, 0, 0, .09);
  font-family: inherit; font-size: 12px; font-weight: 650; line-height: 1.2; white-space: nowrap;
  text-decoration: none; cursor: pointer; -webkit-tap-highlight-color: transparent;
  transition: background .15s ease, transform .12s ease, box-shadow .15s ease;
}
.pzdl-minibtn:active { transform: scale(.97); }
.pzdl-minibtn:focus-visible { outline: 3px solid rgba(0, 113, 227, .5); outline-offset: 2px; }
.pzdl-minibtn--primary { background: #0071e3; color: #fff; box-shadow: none; }
.pzdl-minibtn--danger { background: #fff; color: #c4001a; box-shadow: inset 0 0 0 1px rgba(196, 0, 26, .22); }
@media (hover: hover) {
  .pzdl-minibtn:hover { background: #f2f2f5; }
  .pzdl-minibtn--primary:hover { background: #0077ed; }
  .pzdl-minibtn--danger:hover { background: #fff2f3; }
}
.pzdl-linkbtn { display: inline-flex; align-items: center; min-height: 28px; margin: 0; padding: 4px 2px; border: 0; border-radius: 6px; background: transparent; color: #0062c4; font-family: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
.pzdl-linkbtn:hover { text-decoration: underline; }
.pzdl-linkbtn:focus-visible { outline: 3px solid rgba(0, 113, 227, .5); outline-offset: 2px; }

/* ---------- 我的订单 ---------- */
.pzdl-search { display: flex; align-items: stretch; gap: 8px; margin-top: 20px; }
.pzdl-searchbox { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: 8px; height: 48px; padding: 0 12px 0 13px; border-radius: 14px; border: 1px solid rgba(0, 0, 0, .13); background: #fff; color: #86868b; transition: border-color .16s ease, box-shadow .16s ease; }
.pzdl-searchbox:focus-within { border-color: #0071e3; box-shadow: 0 0 0 4px rgba(0, 113, 227, .14); }
.pzdl-searchbox svg { flex: none; }
.pzdl-searchbox input { flex: 1 1 auto; min-width: 0; height: 100%; margin: 0; padding: 0; border: 0; outline: none; background: transparent; color: #1d1d1f; font: inherit; font-size: 16px; line-height: 1.2; -webkit-appearance: none; appearance: none; }
.pzdl-searchbox input::placeholder { color: #a1a1a6; opacity: 1; }
.pzdl-searchbox input:focus-visible { outline: none; }
.pzdl-searchbox input::-webkit-search-cancel-button, .pzdl-searchbox input::-webkit-search-decoration { -webkit-appearance: none; appearance: none; display: none; }
.pzdl-ordersbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 10px; min-height: 26px; margin: 14px 2px 10px; font-size: 12px; color: #6e6e73; line-height: 1.4; }
.pzdl-ordersbar b { color: #1d1d1f; font-weight: 650; }
.pzdl-orders { display: flex; flex-direction: column; gap: 10px; }
.pzdl-order { padding: 14px 14px 13px; border-radius: 18px; background: #fff; border: 1px solid rgba(0, 0, 0, .07); box-shadow: 0 1px 2px rgba(0, 0, 0, .02); text-align: left; }
.pzdl-order-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.pzdl-order-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 9px; min-width: 0; }
.pzdl-order-id { font-size: 11.5px; font-weight: 650; color: #6e6e73; overflow-wrap: anywhere; }
.pzdl-order-date { font-size: 11.5px; color: #86868b; white-space: nowrap; }
.pzdl-badge { flex: none; display: inline-flex; align-items: center; gap: 4px; height: 23px; padding: 0 9px; border-radius: 999px; font-size: 11px; font-weight: 700; letter-spacing: .02em; white-space: nowrap; }
.pzdl-badge--ok { background: #e3f5ea; color: #167a45; }
.pzdl-badge--wait { background: #fff0d8; color: #8a5300; }
.pzdl-order-main { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-top: 9px; }
.pzdl-order-name { flex: 1 1 auto; min-width: 0; font-size: 15px; font-weight: 650; line-height: 1.38; letter-spacing: -.01em; color: #1d1d1f; overflow-wrap: anywhere; }
.pzdl-order-price { flex: none; font-size: 15px; font-weight: 650; font-variant-numeric: tabular-nums; white-space: nowrap; color: #1d1d1f; }
.pzdl-order-mail { margin-top: 4px; font-size: 11.5px; line-height: 1.45; color: #86868b; overflow-wrap: anywhere; }
.pzdl-order-delivery { margin-top: 11px; }
.pzdl-order-gift { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 7px 8px; padding: 8px 9px 8px 12px; border-radius: 13px; background: #f5f5f7; }
.pzdl-order-code { min-width: 0; font-size: 17px; font-weight: 700; letter-spacing: .05em; color: #1d1d1f; user-select: all; -webkit-user-select: all; overflow-wrap: anywhere; }
.pzdl-order-ticket { min-width: 0; font-size: 11.5px; color: #6e6e73; line-height: 1.4; overflow-wrap: anywhere; }
.pzdl-order-ticket b { margin-left: 3px; font-size: 13px; font-weight: 700; color: #1d1d1f; }
.pzdl-order-note { margin: 8px 2px 0; font-size: 11.5px; line-height: 1.58; color: #86868b; overflow-wrap: anywhere; }
.pzdl-order-pending { padding: 10px 11px; border-radius: 13px; background: #fff8eb; border: 1px solid rgba(180, 110, 0, .14); }
.pzdl-order-pending p { margin: 0; font-size: 12px; line-height: 1.5; color: #7a4a00; }
.pzdl-order-actions { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 9px; }
.pzdl-empty { display: flex; flex-direction: column; align-items: center; padding: 28px 12px 24px; text-align: center; color: #6e6e73; }
.pzdl-empty > svg { margin-bottom: 10px; color: #a1a1a6; }
.pzdl-empty h3 { margin: 0; font-size: 16.5px; font-weight: 650; letter-spacing: -.015em; line-height: 1.35; color: #1d1d1f; }
.pzdl-empty p { max-width: 280px; margin: 6px 0 14px; font-size: 12.5px; line-height: 1.62; color: #6e6e73; }
.pzdl-empty .pzdl-btn { min-height: 42px; padding: 0 18px; font-size: 13.5px; }

/* ---------- 悬浮「我的订单」（左下角，避让右下角安装 App 按钮） ---------- */
.pzdl-dock {
  position: fixed; z-index: 2147482000;
  left: max(16px, env(safe-area-inset-left));
  bottom: calc(18px + env(safe-area-inset-bottom));
  display: inline-flex; align-items: center; gap: 7px;
  height: 44px; margin: 0; padding: 0 14px 0 13px;
  border: 1px solid rgba(0, 0, 0, .08); border-radius: 999px;
  background: rgba(255, 255, 255, .88); color: #1d1d1f;
  -webkit-backdrop-filter: blur(24px) saturate(180%); backdrop-filter: blur(24px) saturate(180%);
  box-shadow: 0 8px 28px rgba(0, 0, 0, .16), 0 1px 2px rgba(0, 0, 0, .06);
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif;
  font-size: 13px; font-weight: 650; line-height: 1; white-space: nowrap; cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: transform .18s ease, box-shadow .18s ease, opacity .2s ease, visibility .2s ease;
  animation: pzdl-dock-in .32s cubic-bezier(.2, .8, .2, 1) both;
}
.pzdl-dock[hidden] { display: none !important; }
.pzdl-dock:hover { transform: translateY(-1px); box-shadow: 0 12px 32px rgba(0, 0, 0, .2); }
.pzdl-dock:active { transform: scale(.97); }
.pzdl-dock:focus-visible { outline: 3px solid rgba(0, 113, 227, .55); outline-offset: 3px; }
.pzdl-dock svg { display: block; flex: none; }
.pzdl-dock-count { display: inline-flex; align-items: center; justify-content: center; min-width: 19px; height: 19px; padding: 0 5px; margin-left: 1px; border-radius: 999px; background: #0071e3; color: #fff; font-size: 10.5px; font-weight: 700; line-height: 1; font-variant-numeric: tabular-nums; }
.pzdl-dock-count[hidden] { display: none !important; }
html.pzdl-modal-open .pzdl-dock { opacity: 0; visibility: hidden; pointer-events: none; }
@keyframes pzdl-dock-in { from { opacity: 0; transform: translateY(10px) scale(.94); } to { opacity: 1; transform: translateY(0) scale(1); } }

/* ---------- 独立 toast（与页面 #toast 无冲突） ---------- */
.pzdl-toasts {
  position: fixed; z-index: 2147483600;
  top: calc(16px + env(safe-area-inset-top)); left: 50%; transform: translateX(-50%);
  display: flex; flex-direction: column; align-items: center; gap: 8px;
  width: min(92vw, 440px); pointer-events: none;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif;
}
.pzdl-toast { pointer-events: auto; display: flex; align-items: flex-start; gap: 8px; max-width: 100%; padding: 10px 16px; border-radius: 18px; background: rgba(29, 29, 31, .94); color: #fff; box-shadow: 0 14px 40px rgba(0, 0, 0, .28), inset 0 1px 0 rgba(255, 255, 255, .08); -webkit-backdrop-filter: blur(24px) saturate(160%); backdrop-filter: blur(24px) saturate(160%); font-size: 13px; font-weight: 550; line-height: 1.45; text-align: left; animation: pzdl-toast-in .3s cubic-bezier(.2, .8, .2, 1) both; }
.pzdl-toast.is-leaving { animation: pzdl-toast-out .22s ease both; }
.pzdl-toast-dot { flex: none; width: 6px; height: 6px; margin-top: 5px; border-radius: 50%; background: #30d158; }
.pzdl-toast--error .pzdl-toast-dot { background: #ff6b5e; }
.pzdl-toast-text { min-width: 0; overflow-wrap: anywhere; }
@keyframes pzdl-toast-in { from { opacity: 0; transform: translateY(-10px) scale(.96); } to { opacity: 1; transform: translateY(0) scale(1); } }
@keyframes pzdl-toast-out { from { opacity: 1; transform: translateY(0) scale(1); } to { opacity: 0; transform: translateY(-8px) scale(.97); } }

/* ---------- 自建兜底商店挂载区 ---------- */
.pzdl-fb-section { margin: 0; padding: 0; background: #f5f5f7; color: #1d1d1f; scroll-margin-top: 84px; }
.pzdl-fb-section > .pzdl-fb { max-width: 1120px; margin: 0 auto; padding: clamp(56px, 8vw, 96px) 22px; }
.pzdl-fb { color: #1d1d1f; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-size: 15px; line-height: 1.5; text-align: left; -webkit-font-smoothing: antialiased; }
.pzdl-fb h2, .pzdl-fb h3, .pzdl-fb p { font-family: inherit; }
.pzdl-fb-head { margin-bottom: 24px; }
.pzdl-fb-kicker { margin: 0; font-size: 12px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: #0071e3; }
.pzdl-fb-title { margin: 10px 0 0; font-size: clamp(34px, 5vw, 52px); line-height: 1.06; letter-spacing: -.035em; font-weight: 700; color: #1d1d1f; }
.pzdl-fb-sub { max-width: 620px; margin: 12px 0 0; font-size: 15px; line-height: 1.62; color: #6e6e73; }
.pzdl-fb-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 16px; }
.pzdl-fb-bar-text { font-size: 12.5px; line-height: 1.5; color: #6e6e73; }
.pzdl-fb-orders { display: inline-flex; align-items: center; height: 38px; margin: 0; padding: 0 14px; border: 1px solid rgba(0, 0, 0, .1); border-radius: 999px; background: #fff; color: #1d1d1f; font-family: inherit; font-size: 12.5px; font-weight: 650; cursor: pointer; -webkit-tap-highlight-color: transparent; transition: border-color .15s ease, background .15s ease; }
.pzdl-fb-orders:hover { border-color: rgba(0, 0, 0, .2); background: #fbfbfd; }
.pzdl-fb-orders:focus-visible { outline: 3px solid rgba(0, 113, 227, .5); outline-offset: 2px; }
.pzdl-fb-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.pzdl-fb-card { display: flex; flex-direction: column; min-width: 0; padding: 22px 22px 20px; border-radius: 24px; border: 1px solid rgba(0, 0, 0, .06); background: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, .03), 0 12px 30px rgba(0, 0, 0, .045); }
.pzdl-fb-cardtop { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 14px; }
.pzdl-fb-tag { font-size: 11px; font-weight: 650; line-height: 1.35; color: #6e6e73; text-align: right; }
.pzdl-fb-name { margin: 0; font-size: 18px; font-weight: 700; line-height: 1.32; letter-spacing: -.02em; color: #1d1d1f; }
.pzdl-fb-desc { flex: 1 1 auto; margin: 7px 0 0; font-size: 13px; line-height: 1.62; color: #6e6e73; overflow-wrap: anywhere; }
.pzdl-fb-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 16px; }
.pzdl-fb-price { font-size: 23px; font-weight: 700; letter-spacing: -.03em; font-variant-numeric: tabular-nums; white-space: nowrap; color: #1d1d1f; }
.pzdl-fb-buy { display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-height: 40px; margin: 0; padding: 0 15px; border: 0; border-radius: 999px; background: #0071e3; color: #fff; font-family: inherit; font-size: 13px; font-weight: 650; white-space: nowrap; cursor: pointer; -webkit-tap-highlight-color: transparent; transition: background .15s ease, transform .12s ease; }
.pzdl-fb-buy:hover { background: #0077ed; }
.pzdl-fb-buy:active { transform: scale(.97); }
.pzdl-fb-buy:focus-visible { outline: 3px solid rgba(0, 113, 227, .45); outline-offset: 2px; }
.pzdl-fb-buy svg { display: block; flex: none; }
.pzdl-fb-note { margin: 16px 2px 0; font-size: 11.5px; line-height: 1.65; color: #86868b; }
@media (max-width: 940px) { .pzdl-fb-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 620px) {
  .pzdl-fb-grid { grid-template-columns: 1fr; }
  .pzdl-fb-card { padding: 20px 18px 18px; }
  .pzdl-fb-section > .pzdl-fb { padding-left: 16px; padding-right: 16px; }
}

/* ---------- 响应式：手机底部抽屉 ---------- */
@media (max-width: 640px) {
  .pzdl-overlay { align-items: flex-end; padding: 0; }
  .pzdl-sheet { width: 100%; max-width: 100%; max-height: calc(100vh - 12px); max-height: calc(100dvh - 12px); border-radius: 28px 28px 0 0; border-left: 0; border-right: 0; border-bottom: 0; box-shadow: 0 -18px 60px rgba(0, 0, 0, .26); transform: translateY(48px); }
  .pzdl-overlay.is-open .pzdl-sheet { transform: translateY(0); }
  .pzdl-sheet--wide { width: 100%; }
  .pzdl-grab { display: block; }
  .pzdl-close { top: 15px; right: 12px; width: 40px; height: 40px; }
  .pzdl-view { padding: 24px 20px calc(24px + env(safe-area-inset-bottom)); }
  .pzdl-title { font-size: 27px; }
  .pzdl-head { padding-right: 46px; }
  .pzdl-head--center, .pzdl-success .pzdl-head { padding-right: 0; }
  .pzdl-amount { font-size: 30px; }
  .pzdl-toasts { top: calc(12px + env(safe-area-inset-top)); width: min(94vw, 420px); }
  .pzdl-dock { bottom: calc(16px + env(safe-area-inset-bottom)); height: 42px; }
}
@media (max-width: 359px) {
  .pzdl-methods { grid-template-columns: 1fr; }
  .pzdl-view { padding-left: 16px; padding-right: 16px; }
  .pzdl-product { padding: 13px; gap: 11px; }
  .pzdl-delivery { padding: 14px 12px 12px; }
}
@media (max-height: 560px) and (min-width: 641px) {
  .pzdl-overlay { padding: 10px; }
  .pzdl-sheet { max-height: calc(100dvh - 20px); }
  .pzdl-view { padding-top: 26px; }
}

/* ---------- 减少动态效果 ---------- */
@media (prefers-reduced-motion: reduce) {
  .pzdl-overlay, .pzdl-sheet, .pzdl-view > *, .pzdl-toast, .pzdl-dock, .pzdl-btn, .pzdl-minibtn, .pzdl-fb-buy, .pzdl-close {
    animation-duration: .01ms !important; animation-delay: 0s !important; transition-duration: .01ms !important;
  }
  .pzdl-ring::after { animation: none !important; border-top-color: #0071e3; border-right-color: rgba(0, 113, 227, .14); border-bottom-color: rgba(0, 113, 227, .14); border-left-color: rgba(0, 113, 227, .14); }
  .pzdl-progress i { animation: none !important; transform: none !important; }
  .pzdl-check circle, .pzdl-check path { animation: none !important; stroke-dashoffset: 0 !important; }
}
`;

  CSS_TEXT += `
.pzdl-roleline { margin: 10px 2px 0; font-size: 12.3px; line-height: 1.6; color: #4a4a4f; text-align: left; }
.pzdl-roleline b { color: #1d1d1f; font-weight: 700; }
.pzdl-bound--role { margin-top: 8px; }
.pzdl-bound-roleic { flex: none; width: 20px; text-align: center; font-size: 16px; line-height: 1.2; }
.pzdl-gs-baghead b { color: #1d1d1f; }
`;
  CSS_TEXT += `
/* ============ 游戏商店 · 玩家交易（接管 #shop） ============ */
.pzdl-legacy-hidden { display: none !important; }
.pzdl-gs-host { background: #f5f5f7 !important; padding: 0 !important; scroll-margin-top: 84px; }
.pzdl-gs-host > .pzdl-gs, .pzdl-gs-section > .pzdl-gs { max-width: 1120px; margin: 0 auto; padding: clamp(44px, 6vw, 80px) 22px; }
.pzdl-gs { color: #1d1d1f; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-size: 15px; line-height: 1.5; text-align: left; -webkit-font-smoothing: antialiased; }
.pzdl-gs *, .pzdl-gs *::before, .pzdl-gs *::after { box-sizing: border-box; }
.pzdl-gs h2, .pzdl-gs h3, .pzdl-gs h4, .pzdl-gs p { margin: 0; font-family: inherit; }
.pzdl-gs button, .pzdl-gs input, .pzdl-gs select { font-family: inherit; }
.pzdl-gs :focus-visible { outline: 3px solid rgba(0, 113, 227, .5); outline-offset: 2px; }
.pzdl-gs-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 22px; align-items: flex-end; margin-bottom: 22px; }
.pzdl-gs-headcopy { flex: 1 1 420px; min-width: 0; }
.pzdl-gs-kicker { font-size: 12px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: #0071e3; }
.pzdl-gs-title { margin-top: 10px !important; font-size: clamp(32px, 4.6vw, 50px); line-height: 1.06; letter-spacing: -.035em; font-weight: 700; color: #1d1d1f; }
.pzdl-gs-title .pzdl-gs-dot { color: #0071e3; padding: 0 .08em; }
.pzdl-gs-lead { margin-top: 12px !important; max-width: 600px; font-size: 14.5px; line-height: 1.65; color: #6e6e73; }
.pzdl-gs-accountbox { flex: 0 1 360px; min-width: 260px; display: flex; flex-direction: column; gap: 8px; align-items: stretch; }
.pzdl-gs-user { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 16px; background: #fff; border: 1px solid rgba(0, 0, 0, .06); }
.pzdl-gs-avatar { flex: none; width: 36px; height: 36px; border-radius: 50%; background: #1d1d1f; color: #fff; font-size: 14px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; }
.pzdl-gs-user > div { min-width: 0; flex: 1; display: flex; flex-direction: column; line-height: 1.3; }
.pzdl-gs-user small { font-size: 10.5px; color: #86868b; font-weight: 600; }
.pzdl-gs-user b { font-size: 13.5px; font-weight: 650; overflow-wrap: anywhere; }
.pzdl-gs-user em { font-size: 11px; color: #86868b; font-style: normal; overflow-wrap: anywhere; }
.pzdl-gs-login { flex: none; border: 0; height: 34px; padding: 0 12px; border-radius: 999px; background: #0071e3; color: #fff; font-size: 12px; font-weight: 650; cursor: pointer; }
.pzdl-gs-wallet { display: flex; align-items: center; gap: 9px; padding: 10px 12px; border-radius: 16px; background: #1d1d1f; color: #fff; flex-wrap: wrap; }
.pzdl-gs-coin { font-size: 22px; line-height: 1; }
.pzdl-gs-wallet > div { display: flex; flex-direction: column; flex: 1; min-width: 100px; line-height: 1.3; }
.pzdl-gs-wallet small { color: #a1a1a6; font-size: 10.5px; }
.pzdl-gs-wallet b { font-size: 16px; font-weight: 700; letter-spacing: -.01em; }
.pzdl-gs-topup { flex: none; border: 0; height: 32px; padding: 0 11px; border-radius: 999px; background: rgba(255, 255, 255, .14); color: #fff; font-size: 11.5px; font-weight: 650; cursor: pointer; white-space: nowrap; }
.pzdl-gs-topup:hover { background: rgba(255, 255, 255, .24); }
.pzdl-gs-topup.is-claimed, .pzdl-gs-topup.is-claimed:hover { background: rgba(255, 255, 255, .08); color: rgba(255, 255, 255, .72); cursor: default; }
.pzdl-btn.is-claimed { opacity: .6; }
.pzdl-gs-ordersbtn { border: 1px solid rgba(0, 0, 0, .1); height: 36px; border-radius: 999px; background: #fff; color: #1d1d1f; font-size: 12.5px; font-weight: 650; cursor: pointer; }
.pzdl-gs-tabs { display: flex; gap: 4px; padding: 4px; margin: 4px 0 22px; border-radius: 999px; background: #e9e9ed; width: fit-content; max-width: 100%; overflow-x: auto; scrollbar-width: none; }
.pzdl-gs-tabs::-webkit-scrollbar { display: none; }
.pzdl-gs-tab { flex: none; display: inline-flex; align-items: center; gap: 6px; height: 38px; padding: 0 15px; border: 0; border-radius: 999px; background: transparent; color: #4a4a4f; font-size: 13px; font-weight: 650; cursor: pointer; white-space: nowrap; transition: background .16s, color .16s; }
.pzdl-gs-tab.is-active { background: #fff; color: #1d1d1f; box-shadow: 0 1px 4px rgba(0, 0, 0, .12); }
.pzdl-gs-tabcnt { font-size: 10.5px; font-weight: 700; color: #86868b; }
.pzdl-gs-tab.is-active .pzdl-gs-tabcnt { color: #0071e3; }
.pzdl-gs-shophead { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 6px 16px; margin-bottom: 12px; }
.pzdl-gs-shophead h3, .pzdl-gs-listhead h3 { font-size: 18px; font-weight: 700; letter-spacing: -.02em; }
.pzdl-gs-shopcount { color: #0071e3; font-size: 13px; margin-left: 4px; }
.pzdl-gs-shophead p, .pzdl-gs-listhead p { font-size: 12.5px; color: #86868b; line-height: 1.55; }
.pzdl-gs-tools { margin-bottom: 10px; }
.pzdl-gs-search { display: flex; align-items: center; gap: 8px; height: 46px; max-width: 440px; padding: 0 13px; border-radius: 14px; background: #fff; border: 1px solid rgba(0, 0, 0, .1); transition: border-color .16s, box-shadow .16s; }
.pzdl-gs-search:focus-within { border-color: #0071e3; box-shadow: 0 0 0 4px rgba(0, 113, 227, .13); }
.pzdl-gs-search span { flex: none; font-size: 15px; line-height: 1; }
.pzdl-gs-search input { flex: 1; min-width: 0; height: 100%; border: 0; outline: none; background: transparent; color: #1d1d1f; font-size: 16px; }
.pzdl-gs-search input::placeholder { color: #a1a1a6; }
.pzdl-gs-search input::-webkit-search-cancel-button { -webkit-appearance: none; display: none; }
.pzdl-gs-chips { display: flex; flex-wrap: wrap; gap: 7px; margin-bottom: 16px; }
.pzdl-gs-chip { flex: none; height: 34px; padding: 0 12px; border: 1px solid rgba(0, 0, 0, .08); border-radius: 999px; background: #fff; color: #4a4a4f; font-size: 12px; font-weight: 650; cursor: pointer; white-space: nowrap; transition: background .15s, border-color .15s, color .15s; }
.pzdl-gs-chip:hover { border-color: rgba(0, 0, 0, .2); }
.pzdl-gs-chip.is-active { background: #1d1d1f; border-color: #1d1d1f; color: #fff; }
.pzdl-gs-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
.pzdl-gs-card { display: flex; flex-direction: column; min-width: 0; padding: 16px 16px 14px; border-radius: 22px; background: #fff; border: 1px solid rgba(0, 0, 0, .06); box-shadow: 0 1px 2px rgba(0, 0, 0, .03), 0 10px 24px rgba(0, 0, 0, .04); }
.pzdl-gs-cardtop { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
.pzdl-gs-emoji { display: inline-flex; align-items: center; justify-content: center; width: 46px; height: 46px; border-radius: 14px; background: #f5f5f7; font-size: 25px; line-height: 1; }
.pzdl-gs-cat { font-size: 10.5px; font-weight: 650; color: #86868b; line-height: 1.4; text-align: right; padding-top: 4px; }
.pzdl-gs-name { font-size: 15.5px; font-weight: 700; line-height: 1.32; letter-spacing: -.015em; color: #1d1d1f; overflow-wrap: anywhere; }
.pzdl-gs-desc { flex: 1 1 auto; margin-top: 6px !important; font-size: 12px; line-height: 1.58; color: #6e6e73; overflow-wrap: anywhere; }
.pzdl-gs-cardfoot { display: flex; align-items: flex-end; justify-content: space-between; gap: 8px; margin-top: 12px; }
.pzdl-gs-price { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 4px; min-width: 0; line-height: 1.2; }
.pzdl-gs-price b { font-size: 21px; font-weight: 700; letter-spacing: -.03em; font-variant-numeric: tabular-nums; }
.pzdl-gs-price span { font-size: 11px; font-weight: 650; color: #1d1d1f; }
.pzdl-gs-price small { flex-basis: 100%; font-size: 10px; color: #86868b; }
.pzdl-gs-buy { flex: none; display: inline-flex; align-items: center; justify-content: center; min-height: 38px; padding: 0 13px; border: 0; border-radius: 999px; background: #0071e3; color: #fff !important; font-size: 12.5px; font-weight: 650; cursor: pointer; white-space: nowrap; text-decoration: none; -webkit-tap-highlight-color: transparent; transition: background .15s, transform .12s; }
.pzdl-gs-buy:hover { background: #0077ed; }
.pzdl-gs-buy:active { transform: scale(.97); }
.pzdl-gs-buy--off, .pzdl-gs-buy[disabled] { background: #d2d2d7; color: #6e6e73 !important; cursor: default; pointer-events: none; }
.pzdl-gs-morewrap { display: flex; justify-content: center; margin-top: 16px; }
.pzdl-gs-more { display: inline-flex; align-items: center; height: 42px; padding: 0 20px; border: 1px solid rgba(0, 0, 0, .1); border-radius: 999px; background: #fff; color: #1d1d1f; font-size: 13px; font-weight: 650; cursor: pointer; }
.pzdl-gs-more:hover { border-color: rgba(0, 0, 0, .22); }
.pzdl-gs-count { margin-top: 12px !important; font-size: 11.5px; color: #86868b; text-align: center; }
.pzdl-gs-market { display: grid; grid-template-columns: minmax(0, 330px) minmax(0, 1fr); gap: 22px; align-items: start; }
.pzdl-gs-compose { position: sticky; top: 86px; padding: 18px; border-radius: 22px; background: #fff; border: 1px solid rgba(0, 0, 0, .06); box-shadow: 0 10px 24px rgba(0, 0, 0, .04); }
.pzdl-gs-compose > h3 { font-size: 17px; font-weight: 700; letter-spacing: -.02em; margin-bottom: 12px !important; }
.pzdl-gs-form { display: flex; flex-direction: column; gap: 11px; }
.pzdl-gs-segwrap { display: flex; gap: 4px; padding: 3px; border-radius: 12px; background: #f0f0f3; }
.pzdl-gs-seg { flex: 1; height: 36px; border: 0; border-radius: 9px; background: transparent; color: #6e6e73; font-size: 12.5px; font-weight: 650; cursor: pointer; }
.pzdl-gs-seg.is-active { background: #fff; color: #1d1d1f; box-shadow: 0 1px 3px rgba(0, 0, 0, .12); }
.pzdl-gs-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.pzdl-gs-field label { font-size: 11.5px; font-weight: 650; color: #4a4a4f; }
.pzdl-gs-field input, .pzdl-gs-field select { width: 100%; height: 42px; padding: 0 11px; border: 1px solid rgba(0, 0, 0, .12); border-radius: 11px; background-color: #fff; color: #1d1d1f; font-size: 16px; outline: none; -webkit-appearance: none; appearance: none; }
.pzdl-gs-field select { font-size: 14px; padding-right: 24px; background-image: linear-gradient(45deg, transparent 50%, #86868b 50%), linear-gradient(135deg, #86868b 50%, transparent 50%); background-position: calc(100% - 15px) 18px, calc(100% - 10px) 18px; background-size: 5px 5px, 5px 5px; background-repeat: no-repeat; }
.pzdl-gs-field input:focus, .pzdl-gs-field select:focus { border-color: #0071e3; box-shadow: 0 0 0 3px rgba(0, 113, 227, .14); }
.pzdl-gs-row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 9px; }
.pzdl-gs-apply { width: 100%; min-height: 44px; margin-top: 3px; border: 0; border-radius: 999px; background: #0071e3; color: #fff; font-size: 13.5px; font-weight: 650; cursor: pointer; }
.pzdl-gs-apply:hover { background: #0077ed; }
.pzdl-gs-formnote { font-size: 10.5px; line-height: 1.55; color: #86868b; }
.pzdl-gs-loginbox { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 6px 0 2px; }
.pzdl-gs-bigemoji { font-size: 28px; line-height: 1; }
.pzdl-gs-loginbox h3 { font-size: 16px; font-weight: 700; }
.pzdl-gs-loginbox p { font-size: 12.5px; line-height: 1.6; color: #6e6e73; margin-bottom: 4px !important; }
.pzdl-gs-listings { min-width: 0; }
.pzdl-gs-listhead { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 14px; margin-bottom: 12px; }
.pzdl-gs-listhead h3 span { color: #0071e3; }
.pzdl-gs-list { display: flex; flex-direction: column; gap: 10px; }
.pzdl-gs-listing { padding: 15px 15px 14px; border-radius: 18px; background: #fff; border: 1px solid rgba(0, 0, 0, .07); text-align: left; }
.pzdl-gs-ltop { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.pzdl-gs-type { display: inline-flex; align-items: center; height: 22px; padding: 0 8px; border-radius: 999px; font-size: 10.5px; font-weight: 700; letter-spacing: .02em; }
.pzdl-gs-type--sell { background: #fff0e2; color: #9a4a00; }
.pzdl-gs-type--buy { background: #e4f1ff; color: #0062c4; }
.pzdl-gs-lid { font-size: 10.5px; color: #86868b; font-family: ui-monospace, Consolas, monospace; }
.pzdl-gs-ltime { margin-left: auto; font-size: 10.5px; color: #86868b; white-space: nowrap; }
.pzdl-gs-lmain { display: flex; align-items: center; gap: 10px; margin-top: 10px; }
.pzdl-gs-lemoji { flex: none; width: 42px; height: 42px; border-radius: 13px; background: #f5f5f7; display: inline-flex; align-items: center; justify-content: center; font-size: 23px; line-height: 1; }
.pzdl-gs-lname { min-width: 0; flex: 1; font-size: 15.5px; font-weight: 700; letter-spacing: -.01em; line-height: 1.35; overflow-wrap: anywhere; }
.pzdl-gs-lqty { flex: none; font-size: 12px; font-weight: 650; color: #6e6e73; }
.pzdl-gs-lprice { margin-top: 9px; display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; font-size: 12px; color: #6e6e73; }
.pzdl-gs-lprice b { font-size: 15px; color: #1d1d1f; font-weight: 700; }
.pzdl-gs-lprice small { font-size: 10px; color: #86868b; }
.pzdl-gs-lmeta { margin-top: 6px; display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 11.5px; color: #86868b; line-height: 1.5; overflow-wrap: anywhere; }
.pzdl-gs-lmeta b { color: #4a4a4f; font-weight: 650; }
.pzdl-gs-lnote { margin-top: 7px !important; padding: 7px 9px; border-radius: 9px; background: #f7f7f9; font-size: 12px; line-height: 1.55; color: #4a4a4f; overflow-wrap: anywhere; }
.pzdl-gs-lfoot { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-top: 11px; }
.pzdl-gs-owner { font-size: 11.5px; color: #6e6e73; line-height: 1.5; overflow-wrap: anywhere; }
.pzdl-gs-owner b { color: #1d1d1f; font-weight: 650; }
.pzdl-gs-tradebtn { flex: none; display: inline-flex; align-items: center; justify-content: center; height: 36px; padding: 0 15px; border: 0; border-radius: 999px; background: #0071e3; color: #fff; font-size: 12.5px; font-weight: 650; cursor: pointer; white-space: nowrap; }
.pzdl-gs-tradebtn:hover { background: #0077ed; }
.pzdl-gs-ownchip { flex: none; display: inline-flex; align-items: center; height: 28px; padding: 0 10px; border-radius: 999px; background: #f0f0f3; color: #6e6e73; font-size: 11px; font-weight: 650; }
.pzdl-gs-empty { padding: 28px 16px; border-radius: 18px; background: #fff; border: 1px dashed rgba(0, 0, 0, .14); text-align: center; color: #6e6e73; }
.pzdl-gs-empty .pzdl-gs-bigemoji { display: block; margin-bottom: 8px; }
.pzdl-gs-empty h3 { font-size: 15px; font-weight: 700; color: #1d1d1f; }
.pzdl-gs-empty p { margin: 5px auto 12px !important; font-size: 12.5px; line-height: 1.6; max-width: 320px; }
.pzdl-gs-done { margin-top: 22px; }
.pzdl-gs-done h4 { font-size: 13px; font-weight: 700; color: #6e6e73; margin-bottom: 9px !important; }
.pzdl-gs-done .pzdl-gs-listing { background: rgba(255, 255, 255, .66); }
.pzdl-gs-done .pzdl-gs-tradebtn, .pzdl-gs-done .pzdl-gs-del { display: none; }
.pzdl-gs-baghead { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 6px 14px; margin-bottom: 12px; }
.pzdl-gs-baghead h3 { font-size: 18px; font-weight: 700; letter-spacing: -.02em; }
.pzdl-gs-baghead p { font-size: 12.5px; color: #86868b; }
.pzdl-gs-baggrid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.pzdl-gs-bagitem { display: flex; align-items: center; gap: 11px; padding: 13px 14px; border-radius: 18px; background: #fff; border: 1px solid rgba(0, 0, 0, .06); min-width: 0; }
.pzdl-gs-bagitem .pzdl-gs-lemoji { width: 44px; height: 44px; }
.pzdl-gs-bagitem b { display: block; font-size: 14px; font-weight: 700; line-height: 1.35; overflow-wrap: anywhere; }
.pzdl-gs-bagitem small { display: block; margin-top: 2px; font-size: 11.5px; color: #86868b; }
.pzdl-gs-bagqty { margin-left: auto; flex: none; font-size: 16px; font-weight: 700; font-variant-numeric: tabular-nums; color: #1d1d1f; }
.pzdl-gs-mine .pzdl-gs-listing + .pzdl-gs-listing { margin-top: 0; }
.pzdl-gs-del { flex: none; display: inline-flex; align-items: center; height: 32px; padding: 0 11px; border: 0; border-radius: 999px; background: #fff; color: #c4001a; box-shadow: inset 0 0 0 1px rgba(196, 0, 26, .22); font-size: 11.5px; font-weight: 650; cursor: pointer; }
.pzdl-gs-del:hover { background: #fff2f3; }
.pzdl-gs-minebar { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 6px 14px; margin-bottom: 12px; }
.pzdl-gs-minebar h3 { font-size: 18px; font-weight: 700; letter-spacing: -.02em; }
.pzdl-gs-minebar p { font-size: 12.5px; color: #86868b; }
.pzdl-gs-note { margin-top: 20px !important; font-size: 11.5px; line-height: 1.65; color: #86868b; }
@media (max-width: 1020px) { .pzdl-gs-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 880px) {
  .pzdl-gs-market { grid-template-columns: 1fr; }
  .pzdl-gs-compose { position: static; }
  .pzdl-gs-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .pzdl-gs-baggrid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 600px) {
  .pzdl-gs-host > .pzdl-gs, .pzdl-gs-section > .pzdl-gs { padding: 38px 16px 48px; }
  .pzdl-gs-head { gap: 14px; }
  .pzdl-gs-accountbox { flex-basis: 100%; min-width: 0; }
  .pzdl-gs-tabs { width: 100%; }
  .pzdl-gs-tab { flex: 1 0 auto; justify-content: center; padding: 0 11px; }
  .pzdl-gs-grid { gap: 10px; }
  .pzdl-gs-card { padding: 14px 13px 13px; border-radius: 18px; }
  .pzdl-gs-emoji { width: 42px; height: 42px; font-size: 23px; border-radius: 13px; }
  .pzdl-gs-name { font-size: 14.5px; }
  .pzdl-gs-desc { font-size: 12px; }
  .pzdl-gs-price b { font-size: 19px; }
  .pzdl-gs-buy { min-height: 36px; padding: 0 11px; font-size: 12px; }
  .pzdl-gs-compose { padding: 15px; }
  .pzdl-gs-baggrid { grid-template-columns: 1fr; }
  .pzdl-gs-search { max-width: none; }
}
@media (max-width: 380px) { .pzdl-gs-grid { grid-template-columns: 1fr; } .pzdl-gs-cardfoot { align-items: center; } }

/* ---------- 游戏商店弹层补充 ---------- */
.pzdl-picon--emoji { background: #f5f5f7; font-size: 26px; line-height: 1; }
.pzdl-picon--lg.pzdl-picon--emoji { font-size: 30px; }
.pzdl-picon--sm.pzdl-picon--emoji { font-size: 21px; }
.pzdl-walletline { display: flex; justify-content: space-between; gap: 10px; margin-top: 10px; padding-top: 10px; border-top: 1px solid rgba(0, 0, 0, .06); font-size: 12px; color: #6e6e73; }
.pzdl-walletline b { color: #1d1d1f; font-variant-numeric: tabular-nums; }
.pzdl-walletline b.is-short, .pzdl-walletbox b.is-short { color: #c4001a; }
.pzdl-cur { font-size: 14px; font-weight: 650; letter-spacing: 0; }
.pzdl-coinpay { display: flex; align-items: center; gap: 10px; padding: 12px 13px; border: 1.5px solid #0071e3; border-radius: 16px; background: #f4f9ff; box-shadow: 0 0 0 3px rgba(0, 113, 227, .11); }
.pzdl-coinpay-ic { flex: none; width: 38px; height: 38px; border-radius: 11px; background: #fff3d6; display: inline-flex; align-items: center; justify-content: center; font-size: 21px; line-height: 1; }
.pzdl-radio--on { border-color: #0071e3; background: #0071e3; }
.pzdl-radio--on::after { content: ""; position: absolute; left: 50%; top: 50%; width: 7px; height: 7px; margin: -3.5px 0 0 -3.5px; border-radius: 50%; background: #fff; }
.pzdl-itemgot { display: flex; align-items: center; gap: 13px; padding: 13px 14px; margin-bottom: 10px; border-radius: 16px; background: #fff; border: 1px solid rgba(0, 0, 0, .06); text-align: left; }
.pzdl-itemgot-emoji { flex: none; width: 52px; height: 52px; border-radius: 15px; background: #f5f5f7; display: inline-flex; align-items: center; justify-content: center; font-size: 29px; line-height: 1; }
.pzdl-itemgot-body { min-width: 0; text-align: left; }
.pzdl-itemgot-body b { display: block; font-size: 15.5px; font-weight: 700; line-height: 1.35; color: #1d1d1f; overflow-wrap: anywhere; }
.pzdl-itemgot-body small { display: block; margin-top: 3px; font-size: 11.5px; line-height: 1.45; color: #86868b; overflow-wrap: anywhere; }
.pzdl-trade-card .pzdl-srow { border-bottom: 1px solid rgba(0, 0, 0, .05); }
.pzdl-trade-card .pzdl-srow:last-of-type { border-bottom: 0; }
.pzdl-walletbox { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 8px; margin-top: 12px; padding: 10px 12px; border-radius: 13px; background: #f5f5f7; font-size: 12px; color: #6e6e73; line-height: 1.5; }
.pzdl-walletbox b { color: #1d1d1f; font-size: 13.5px; font-variant-numeric: tabular-nums; }
.pzdl-walletbox-arrow { color: #a1a1a6; }
`;
  CSS_TEXT += `
/* ============ 服务器切换（宝贝一服 / 血十字二服） ============ */
.pzdl-gs-serverbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; margin: 0 0 16px; padding: 11px 13px; border-radius: 18px; background: #fff; border: 1px solid rgba(0, 0, 0, .06); box-shadow: 0 6px 18px rgba(0, 0, 0, .035); transition: box-shadow .2s ease, border-color .2s ease; }
.pzdl-gs-serverbar.is-unset { border-color: rgba(180, 110, 0, .3); background: #fffaf0; }
.pzdl-gs-serverbar.is-attention { border-color: #0071e3; box-shadow: 0 0 0 4px rgba(0, 113, 227, .16); animation: pzdl-sv-pulse .7s ease 2; }
@keyframes pzdl-sv-pulse { 50% { box-shadow: 0 0 0 7px rgba(0, 113, 227, .22); } }
.pzdl-gs-serverlabel { flex: none; display: flex; align-items: baseline; gap: 6px; font-size: 12.5px; font-weight: 700; color: #1d1d1f; }
.pzdl-gs-serverlabel small { font-size: 9.5px; font-weight: 700; letter-spacing: .08em; color: #86868b; }
.pzdl-gs-servers { display: flex; gap: 6px; padding: 4px; border-radius: 999px; background: #e9e9ed; flex-wrap: wrap; }
.pzdl-gs-server { display: inline-flex; flex-direction: column; align-items: flex-start; gap: 1px; padding: 7px 14px; border: 0; border-radius: 999px; background: transparent; color: #4a4a4f; cursor: pointer; line-height: 1.2; text-align: left; transition: background .16s ease, color .16s ease, box-shadow .16s ease; }
.pzdl-gs-server b { font-size: 13px; font-weight: 700; }
.pzdl-gs-server small { font-size: 8.5px; font-weight: 700; letter-spacing: .07em; color: #86868b; }
.pzdl-gs-server:hover { background: rgba(255, 255, 255, .55); }
.pzdl-gs-server.is-active { background: #1d1d1f; color: #fff; box-shadow: 0 2px 8px rgba(0, 0, 0, .18); }
.pzdl-gs-server.is-active small { color: #c7c7cc; }
.pzdl-gs-svstatus { flex: 1 1 160px; min-width: 0; font-size: 11.5px; color: #6e6e73; line-height: 1.5; text-align: right; }
.pzdl-gs-svstatus b { color: #1d1d1f; font-weight: 700; }
.pzdl-gs-svstatus small { font-size: 9px; font-weight: 700; letter-spacing: .06em; color: #86868b; }
.pzdl-gs-svstatus.is-warn { color: #9a4a00; font-weight: 700; font-size: 12px; }
.pzdl-gs-svnotice { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; margin: 0 0 14px; padding: 10px 13px; border-radius: 14px; background: #fff6e5; border: 1px solid rgba(180, 110, 0, .18); color: #7a4a00; font-size: 12px; line-height: 1.55; }
.pzdl-gs-svnotice b { font-weight: 700; }
.pzdl-gs-srvpill { display: inline-flex; align-items: center; height: 22px; padding: 0 9px; border-radius: 999px; background: #e8f1fd; color: #0062c4; font-size: 10px; font-weight: 700; font-style: normal; letter-spacing: .02em; vertical-align: middle; white-space: nowrap; }
.pzdl-gs-gateen { display: block; font-size: 9.5px; font-weight: 700; letter-spacing: .1em; color: #a1a1a6; margin-top: 2px; }
.pzdl-order-server { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-top: 7px; font-size: 11.5px; line-height: 1.5; color: #4a4a4f; }
.pzdl-order-server b { font-weight: 700; color: #1d1d1f; }
.pzdl-order-server small { font-size: 9px; font-weight: 700; letter-spacing: .06em; color: #86868b; }
@media (max-width: 600px) {
  .pzdl-gs-serverbar { gap: 8px; padding: 10px; }
  .pzdl-gs-svstatus { flex-basis: 100%; text-align: left; }
  .pzdl-gs-server { padding: 7px 11px; }
}
`;

;

  CSS_TEXT += `
/* ============ 管理员 · 商品管理（目录 CMS） ============ */
.pzdl-admin-cat-tab { color: #0062c4 !important; font-weight: 700 !important; white-space: nowrap; }
.pzdl-cat-stats { display: flex; flex-wrap: wrap; gap: 7px 9px; margin: 12px 0 10px; }
.pzdl-cat-stats span { display: inline-flex; align-items: baseline; gap: 4px; padding: 6px 10px; border-radius: 999px; background: #f1f4f8; color: #4a4a4f; font-size: 11px; font-weight: 600; }
.pzdl-cat-stats b { color: #1d1d1f; font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; }
.pzdl-cat-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; margin: 0 0 12px; padding: 10px 12px; border-radius: 16px; background: #f7f8fa; border: 1px solid rgba(0, 0, 0, .05); }
.pzdl-cat-toolbar .pzdl-btn { min-height: 36px; padding: 0 14px; font-size: 12.5px; }
.pzdl-cat-tip { flex: 1 1 220px; min-width: 0; font-size: 11px; line-height: 1.55; color: #86868b; }
.pzdl-cat-confirm { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; margin: 0 0 12px; padding: 11px 13px; border-radius: 14px; background: #fff2f3; border: 1px solid rgba(196, 0, 26, .18); color: #7a1020; font-size: 12.5px; line-height: 1.55; }
.pzdl-cat-confirm > span { flex: 1 1 280px; min-width: 0; }
.pzdl-cat-confirmbtns { display: flex; gap: 6px; flex-wrap: wrap; }
.pzdl-cat-btn { flex: none; display: inline-flex; align-items: center; justify-content: center; min-height: 30px; padding: 0 10px; border: 1px solid rgba(0, 0, 0, .1); border-radius: 999px; background: #fff; color: #1d1d1f; font-size: 11.5px; font-weight: 650; cursor: pointer; white-space: nowrap; white-space: nowrap; }
.pzdl-cat-btn:hover { border-color: rgba(0, 0, 0, .24); }
.pzdl-cat-btn.is-dark { background: #1d1d1f; border-color: #1d1d1f; color: #fff; }
.pzdl-cat-btn.is-danger { color: #c4001a; border-color: rgba(196, 0, 26, .22); }
.pzdl-cat-btn.is-danger:hover { background: #fff2f3; }
.pzdl-cat-btn.is-danger-solid { background: #c4001a; border-color: #c4001a; color: #fff; }
.pzdl-cat-editor { margin: 0 0 14px; padding: 14px; border-radius: 18px; background: #fff; border: 1px solid rgba(0, 113, 227, .22); box-shadow: 0 10px 26px rgba(0, 70, 140, .08); }
.pzdl-cat-editorhead { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; }
.pzdl-cat-editorhead h4 { margin: 0; font-size: 14px; font-weight: 700; color: #1d1d1f; letter-spacing: -.01em; }
.pzdl-cat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 9px 10px; margin-bottom: 9px; }
.pzdl-cat-grid .pzdl-gs-field label { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; }
.pzdl-cat-grid .pzdl-gs-field label small, .pzdl-cat-editor > .pzdl-gs-field label small { font-size: 8px; font-weight: 700; letter-spacing: .07em; color: #a1a1a6; }
.pzdl-cat-grid .pzdl-gs-field input, .pzdl-cat-grid .pzdl-gs-field select { height: 38px; font-size: 14px; }
.pzdl-cat-editor .pzdl-gs-field textarea { width: 100%; min-height: 58px; resize: vertical; padding: 9px 11px; border: 1px solid rgba(0, 0, 0, .12); border-radius: 11px; background: #fff; color: #1d1d1f; font: inherit; font-size: 14px; line-height: 1.55; outline: none; }
.pzdl-cat-editor .pzdl-gs-field textarea:focus { border-color: #0071e3; box-shadow: 0 0 0 3px rgba(0, 113, 227, .14); }
.pzdl-cat-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 7px 9px; margin-top: 10px; }
.pzdl-cat-actions .pzdl-btn { min-height: 38px; padding: 0 15px; font-size: 12.5px; }
.pzdl-cat-hint { flex: 1 1 200px; font-size: 10.5px; line-height: 1.55; color: #86868b; }
.pzdl-cat-list { display: flex; flex-direction: column; gap: 7px; }
.pzdl-cat-row { display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; border-radius: 14px; background: #fff; border: 1px solid rgba(0, 0, 0, .07); }
.pzdl-cat-row.is-off { background: #fffbf2; border-color: rgba(180, 110, 0, .2); }
.pzdl-cat-row.is-deleted { background: #f8f8f9; opacity: .82; }
.pzdl-cat-row.is-deleted .pzdl-cat-rowemoji, .pzdl-cat-row.is-off .pzdl-cat-rowemoji { filter: grayscale(.6); }
.pzdl-cat-rowemoji { flex: none; width: 38px; height: 38px; border-radius: 11px; background: #f5f5f7; display: inline-flex; align-items: center; justify-content: center; font-size: 21px; line-height: 1; }
.pzdl-cat-body { flex: 1 1 auto; min-width: 0; }
.pzdl-cat-title { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; }
.pzdl-cat-title b { font-size: 13.5px; font-weight: 700; color: #1d1d1f; overflow-wrap: anywhere; }
.pzdl-cat-badge { display: inline-flex; align-items: center; height: 19px; padding: 0 7px; border-radius: 999px; font-size: 9px; font-weight: 700; font-style: normal; letter-spacing: .02em; }
.pzdl-cat-badge.is-on { background: #e6f6ec; color: #146c36; }
.pzdl-cat-badge.is-off { background: #fff0d8; color: #8a4a00; }
.pzdl-cat-badge.is-del { background: #ececef; color: #6e6e73; }
.pzdl-cat-badge.is-custom { background: #e8f1fd; color: #0062c4; }
.pzdl-cat-meta { display: flex; flex-wrap: wrap; gap: 2px 9px; margin-top: 4px; font-size: 10.5px; line-height: 1.5; color: #6e6e73; }
.pzdl-cat-meta .pzdl-cat-sku { color: #86868b; }
.pzdl-cat-meta .is-zero { color: #c4001a; font-weight: 700; }
.pzdl-cat-desc { margin: 4px 0 0 !important; font-size: 11.5px; line-height: 1.55; color: #6e6e73; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.pzdl-cat-rowactions { flex: none; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px; max-width: 190px; }
@media (max-width: 720px) {
  .pzdl-cat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .pzdl-cat-row { flex-wrap: wrap; }
  .pzdl-cat-rowactions { max-width: none; width: 100%; justify-content: flex-start; padding-left: 48px; }
}
@media (max-width: 420px) { .pzdl-cat-grid { grid-template-columns: 1fr; } }

/* ============ 我的背包 · 名下车辆 ============ */
.pzdl-gs-bagempty { padding: 14px 14px; border-radius: 14px; background: #fff; border: 1px dashed rgba(0, 0, 0, .12); font-size: 12.5px; color: #6e6e73; line-height: 1.6; }
.pzdl-gs-vehhead { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 3px 12px; margin: 20px 0 9px; }
.pzdl-gs-vehhead h4 { margin: 0; font-size: 15px; font-weight: 700; letter-spacing: -.01em; color: #1d1d1f; }
.pzdl-gs-vehhead h4 span { margin-left: 4px; font-size: 11.5px; font-weight: 650; color: #0071e3; }
.pzdl-gs-vehhead p { margin: 0 !important; font-size: 11px; line-height: 1.55; color: #86868b; }
.pzdl-gs-vehgrid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; }
.pzdl-gs-vehitem { display: flex; align-items: center; gap: 10px; padding: 11px 12px; border-radius: 16px; background: #fff; border: 1px solid rgba(0, 0, 0, .06); min-width: 0; }
.pzdl-gs-vehitem .pzdl-gs-lemoji { width: 40px; height: 40px; font-size: 22px; border-radius: 12px; }
.pzdl-gs-vehinfo { min-width: 0; line-height: 1.4; }
.pzdl-gs-vehinfo b { display: block; font-size: 13.5px; font-weight: 700; color: #1d1d1f; overflow-wrap: anywhere; }
.pzdl-gs-vehinfo small { display: block; margin-top: 2px; font-size: 10.8px; color: #6e6e73; overflow-wrap: anywhere; }
.pzdl-gs-vehinfo small b { display: inline; font-size: inherit; }
.pzdl-gs-vehtag { font-style: normal; font-weight: 700; font-size: 9px; background: #f0f0f3; color: #6e6e73; padding: 1px 5px; border-radius: 999px; letter-spacing: .02em; }
.pzdl-gs-vehtag.is-buy { background: #e6f6ec; color: #146c36; }
@media (max-width: 600px) { .pzdl-gs-vehgrid { grid-template-columns: 1fr; } }

`;

  CSS_TEXT += `
/* ============ 维护中 / 暂停交易 ============ */
.pzdl-gs-maint { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; margin: 0 0 14px; padding: 13px 16px; border-radius: 18px; background: linear-gradient(100deg, #7a4200 0%, #b5651d 58%, #d98b2b 100%); color: #fff; box-shadow: 0 10px 26px rgba(150, 90, 10, .22); border: 1px solid rgba(255, 255, 255, .18); }
.pzdl-gs-maintmain { flex: 1 1 320px; min-width: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 0; font-size: 14.5px; line-height: 1.5; }
.pzdl-gs-maintmain b { font-weight: 700; letter-spacing: .01em; }
.pzdl-gs-maintmain span { font-weight: 500; opacity: .96; }
.pzdl-gs-maint > small { flex: 1 1 100%; font-size: 9.5px; font-weight: 700; letter-spacing: .08em; color: rgba(255, 255, 255, .76); text-transform: uppercase; }
.pzdl-gs-maintcard { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 16px 14px; border-radius: 18px; background: #fffaf0; border: 1px solid rgba(180, 110, 0, .22); }
.pzdl-gs-maintcard .pzdl-gs-bigemoji { font-size: 26px; line-height: 1; }
.pzdl-gs-maintcard h3 { font-size: 15.5px; font-weight: 700; color: #1d1d1f; letter-spacing: -.01em; }
.pzdl-gs-maintcard p { margin: 0 !important; font-size: 12px; line-height: 1.65; color: #6e6e73; }
.pzdl-gs-maintcard small { font-size: 9px; font-weight: 700; letter-spacing: .07em; color: #a07a3a; text-transform: uppercase; }
.pzdl-gs-maintnote { margin: 0 0 10px; padding: 9px 12px; border-radius: 12px; background: #fff6e5; border: 1px solid rgba(180, 110, 0, .18); color: #7a4a00; font-size: 11.5px; line-height: 1.6; }
.pzdl-gs-buy.is-maint, .pzdl-gs-tradebtn.is-maint, .pzdl-gs-topup.is-maint, .pzdl-gs-apply.is-maint { background: #d2d2d7 !important; color: #5f5f66 !important; cursor: not-allowed !important; box-shadow: none !important; }
.pzdl-gs-buy.is-maint:hover, .pzdl-gs-tradebtn.is-maint:hover, .pzdl-gs-topup.is-maint:hover, .pzdl-gs-apply.is-maint:hover { background: #d2d2d7 !important; transform: none !important; }
@media (max-width: 600px) {
  .pzdl-gs-maint { padding: 11px 12px; border-radius: 16px; }
  .pzdl-gs-maintmain { font-size: 13px; flex-basis: 100%; }
}
`;

  CSS_TEXT += `
/* ============ 全量物品（3673 件）搜索 / 分类计数 / 管理分页 ============ */
.pzdl-gs-search { max-width: 560px; }
.pzdl-gs-searchclear { flex: none; width: 26px; height: 26px; border: 0; border-radius: 50%; background: #f0f0f3; color: #6e6e73; cursor: pointer; font-size: 12px; line-height: 1; display: inline-flex; align-items: center; justify-content: center; }
.pzdl-gs-searchclear:hover { background: #e2e2e7; color: #1d1d1f; }
.pzdl-gs-search input:placeholder-shown + .pzdl-gs-searchclear { display: none; }
.pzdl-gs-chipcnt { margin-left: 2px; font-size: 10px; font-weight: 700; opacity: .6; font-variant-numeric: tabular-nums; }
.pzdl-gs-chip.is-active .pzdl-gs-chipcnt { opacity: .88; }
.pzdl-gs-allnote { font-weight: 500; color: #86868b; }
.pzdl-gs-adultnote { margin: 6px 0 0 !important; font-size: 11px !important; color: #86868b !important; line-height: 1.5 !important; }
.pzdl-qtybox { margin: 12px 0 0; padding: 12px 14px; border-radius: 14px; background: #f7f8fa; border: 1px solid rgba(0, 0, 0, .06); }
.pzdl-qtyhead { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: #6e6e73; }
.pzdl-qtylabel { font-weight: 700; color: #1d1d1f; font-size: 12.5px; }
.pzdl-qtyrow { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 8px; }
.pzdl-qtycontrol { display: inline-flex; align-items: center; border: 1px solid rgba(0, 0, 0, .14); border-radius: 11px; overflow: hidden; background: #fff; }
.pzdl-qtybtn { width: 38px; height: 38px; border: 0; background: #fff; font-size: 20px; line-height: 1; color: #1d1d1f; cursor: pointer; }
.pzdl-qtybtn:hover { background: #f2f2f5; }
.pzdl-qtybtn:active { background: #e8e8ed; }
.pzdl-qtyinput { width: 66px; height: 38px; border: 0; border-left: 1px solid rgba(0, 0, 0, .08); border-right: 1px solid rgba(0, 0, 0, .08); text-align: center; font-size: 16px; font-weight: 700; color: #1d1d1f; background: #fff; outline: none; -moz-appearance: textfield; }
.pzdl-qtyinput::-webkit-outer-spin-button, .pzdl-qtyinput::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
.pzdl-qtyinput:focus { background: #f5f9ff; box-shadow: inset 0 0 0 2px rgba(0, 113, 227, .35); }
.pzdl-qtyquick { display: inline-flex; gap: 6px; flex-wrap: wrap; }
.pzdl-qtychip { height: 30px; padding: 0 10px; border-radius: 999px; border: 1px solid rgba(0, 0, 0, .1); background: #fff; color: #1d1d1f; font-size: 11.5px; font-weight: 650; cursor: pointer; }
.pzdl-qtychip:hover { background: #f2f2f5; }
.pzdl-qtyhelp { margin: 7px 0 0; font-size: 11px; color: #86868b; line-height: 1.45; }
.pzdl-qty-single { margin-top: 8px; display: inline-flex; align-items: center; height: 34px; padding: 0 12px; border-radius: 10px; background: #fff; border: 1px solid rgba(0, 0, 0, .1); font-size: 12.5px; font-weight: 650; color: #1d1d1f; }
@media (max-width: 600px) { .pzdl-qtyrow { gap: 8px; } .pzdl-qtyinput { width: 58px; } .pzdl-qtybtn { width: 36px; } }
.pzdl-gs-entbanner { margin: 10px 0 0; padding: 11px 14px; border-radius: 14px; background: linear-gradient(135deg, #fff6e8, #ffeef2); border: 1px solid rgba(190, 120, 40, .16); color: #7a4a1f; font-size: 12.5px; font-weight: 650; line-height: 1.55; }
.pzdl-gs-entbanner + .pzdl-gs-svnotice { margin-top: 8px; }
.pzdl-cat-searchrow { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin: 0 0 9px; padding: 8px 10px; border-radius: 13px; background: #f7f8fa; border: 1px solid rgba(0, 0, 0, .05); }
.pzdl-cat-searchrow input { flex: 1 1 260px; min-width: 0; height: 36px; padding: 0 11px; border: 1px solid rgba(0, 0, 0, .12); border-radius: 10px; background: #fff; font-size: 14px; outline: none; }
.pzdl-cat-searchrow input:focus { border-color: #0071e3; box-shadow: 0 0 0 3px rgba(0, 113, 227, .13); }
.pzdl-cat-searchrow > span { font-size: 11px; color: #6e6e73; white-space: nowrap; }
.pzdl-cat-morewrap { display: flex; justify-content: center; margin-top: 10px; }
.pzdl-cat-empty { padding: 16px; border-radius: 14px; background: #fff; border: 1px dashed rgba(0, 0, 0, .14); color: #6e6e73; font-size: 12.5px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; justify-content: center; }
@media (max-width: 600px) {
  .pzdl-gs-chips { flex-wrap: nowrap; overflow-x: auto; -webkit-overflow-scrolling: touch; padding-bottom: 4px; scrollbar-width: none; margin-left: -2px; margin-right: -2px; }
  .pzdl-gs-chips::-webkit-scrollbar { display: none; }
  .pzdl-gs-chip { flex: 0 0 auto; }
  .pzdl-gs-search { max-width: none; }
  .pzdl-cat-searchrow input { flex-basis: 100%; }
}
`;

  /* ======================================================================
   * 9. UI 状态、DOM 生命周期与交互
   * ==================================================================== */

  var ui = {
    open: false,
    view: 'idle',
    trigger: null,
    product: null,
    qty: 1,
    orderId: null,
    email: '',
    paymentMethod: 'wechat',
    busy: false,
    payError: '',
    query: '',
    processingStage: '',
    successOrder: null,
    afterAuth: null,
    authIntent: 'buy',
    tradeId: '',
    tradeResult: null,
    closeTimer: null,
    payTimer: null,
    fulfillTimer: null,
    scrollLocked: false,
    prevHtmlOverflow: '',
    prevBodyOverflow: '',
    prevBodyPaddingRight: ''
  };

  var initialized = false;
  var bound = false;
  var defaultCore = null;
  var overlay = null;
  var sheet = null;
  var view = null;
  var closeBtn = null;
  var dock = null;
  var toastHost = null;
  var hookedAuthRef = null;
  var authSig = null;
  var authPollTimer = null;
  var lastEnterView = '';
  var viewEnterTimer = null;
  var lastStoreHTML = '';
  var storeRefreshTimer = null;

  /* ---------------- PZ_AUTH（站点邮箱登录）适配 ----------------
   * 约定（由 index.html 的 inline 脚本同步提供，早于本脚本执行）：
   *   window.PZ_AUTH = { current(): {email,...}|null, onChange(fn), open(mode?), logout(), requireLogin(), isAdmin?() }
   * 若 window.PZ_AUTH 不存在（或 current() 抛错），自动退回「输入邮箱」的游客流程。
   * 有 PZ_AUTH 时：必须登录；订单邮箱锁定为当前登录邮箱；我的订单只显示该邮箱的订单。
   */

  function getAuthState() {
    hookAuth();
    var a = root.PZ_AUTH;
    if (!a || typeof a.current !== 'function') return { enabled: false, email: '', nickname: '', gameName: '', user: null };
    var cur;
    try {
      cur = a.current();
    } catch (e) {
      return { enabled: false, email: '', nickname: '', gameName: '', user: null };
    }
    var email = '';
    var nickname = '';
    var gameName = '';
    if (typeof cur === 'string') {
      email = trimStr(cur);
    } else if (cur && typeof cur === 'object') {
      email = trimStr(cur.email || cur.mail || '');
      nickname = trimStr(cur.nickname || cur.name || '');
      gameName = trimStr(cur.gameName || cur.game_name || cur.characterName || cur.gameId || '');
    }
    if (!isValidEmail(email)) email = '';
    return { enabled: true, email: email, nickname: nickname, gameName: gameName, user: cur || null };
  }

  function authSigOf(a) {
    var g = a.gameName || '';
    if (!g && a.enabled && a.email) { try { g = localGameName(a.email); } catch (e) { /* noop */ } }
    return (a.enabled ? '1' : '0') + '|' + String(a.email || '').toLowerCase() + '|' + String(g);
  }

  /** 绑定 PZ_AUTH.onChange（只绑一次）；PZ_AUTH 晚到 / 被替换时会重新绑定。 */
  function hookAuth() {
    var a = root.PZ_AUTH;
    if (!a || typeof a.onChange !== 'function' || hookedAuthRef === a) return;
    hookedAuthRef = a;
    try {
      a.onChange(function () { onAuthChange(); });
    } catch (e) {
      hookedAuthRef = null;
    }
  }

  function pollAuth() {
    if (!initialized) return;
    hookAuth();
    var sig = authSigOf(getAuthState());
    if (authSig === null) { authSig = sig; return; }
    if (sig !== authSig) {
      authSig = sig;
      onAuthChange();
    }
  }

  /** 调起站点的登录 / 注册弹层（优先 PZ_AUTH.open；其次 requireLogin；最后点页面登录按钮）。 */
  function openAuthUi(mode) {
    var a = root.PZ_AUTH;
    if (a && typeof a.open === 'function') {
      try { a.open(mode || 'login'); return true; } catch (e) { /* try next */ }
    }
    if (a && typeof a.requireLogin === 'function') {
      try { a.requireLogin(); return true; } catch (e2) { /* try next */ }
    }
    var sels = ['[data-auth-open]', '[data-auth-trigger]', '[data-auth-login]', '[data-auth="login"]', '#authOpen', '#loginBtn', '#authBtn', '#auth-open'];
    for (var i = 0; i < sels.length; i++) {
      var el = document.querySelector(sels[i]);
      if (el && isFocusableVisible(el)) {
        try { el.click(); return true; } catch (e3) { /* continue */ }
      }
    }
    return false;
  }

  /**
   * 要求登录：记录意图（afterAuth，登录成功后自动继续）并调起站点登录弹层。
   * 若正打开着本店弹层，会先静默关闭，避免盖住站点登录弹层。
   * 若无法调起登录 UI，则退回本店内置的「登录后购买 / 登录后查看订单」提示层。
   */
  function requestLogin(intent) {
    hookAuth();
    intent = intent || {};
    intent.expiresAt = Date.now() + 3 * 60 * 1000;
    ui.afterAuth = intent;
    if (ui.open && !ui.busy) {
      var keep = ui.afterAuth;
      closeModal({ silent: true });
      ui.afterAuth = keep;
    }
    var opened = openAuthUi('login');
    if (!opened) {
      ui.afterAuth = null;
      if (intent.type === 'orders') showAuthGate('orders', null, intent.trigger || null);
      else showAuthGate('buy', intent.product || ui.product, intent.trigger || null);
      toast('请先登录或注册后再继续');
    }
    return false;
  }

  /** 订单是否属于当前登录邮箱（无 PZ_AUTH 时一律允许）。 */
  function orderBelongs(order) {
    var a = getAuthState();
    if (!a.enabled) return true;
    if (!a.email || !order) return false;
    var em = a.email.toLowerCase();
    return String(order.email || '').toLowerCase() === em ||
      String(order.buyerEmail || '').toLowerCase() === em ||
      String(order.sellerEmail || '').toLowerCase() === em;
  }

  /** 当前可见 / 可查的订单：有 PZ_AUTH 时限定为当前登录邮箱；无 PZ_AUTH 时返回全部本机订单。 */
  function scopedOrders(query) {
    var list = getCore().findOrders(query);
    var a = getAuthState();
    if (!a.enabled) return list;
    if (!a.email) return [];
    var em = a.email.toLowerCase();
    return list.filter(function (o) {
      return String(o.email || '').toLowerCase() === em ||
        String(o.buyerEmail || '').toLowerCase() === em ||
        String(o.sellerEmail || '').toLowerCase() === em;
    });
  }

  function getCore() {
    if (!defaultCore) {
      var email = DEFAULT_CONTACT_EMAIL;
      try {
        var mailLink = document.querySelector('a[href^="mailto:"]');
        if (mailLink) {
          var raw = mailLink.getAttribute('href').slice(7).split('?')[0];
          try { raw = decodeURIComponent(raw); } catch (e) { /* keep raw */ }
          raw = trimStr(raw);
          if (isValidEmail(raw)) email = raw;
        }
      } catch (e) { /* fall back */ }
      defaultCore = createCore({ contactEmail: email });
    }
    return defaultCore;
  }

  function storageAlertHTML() {
    if (getCore().isPersistent()) return '';
    return '<div class="pzdl-alert" role="alert">' + iconSvg('info', 14) + '<span>本机存储不可用（可能处于无痕模式或空间已满）：订单只在本次打开期间保留，刷新后可能丢失。</span></div>';
  }

  function injectStyles() {
    if (document.getElementById('pz-delivery-css')) return;
    var style = document.createElement('style');
    style.id = 'pz-delivery-css';
    style.textContent = CSS_TEXT;
    (document.head || document.documentElement).appendChild(style);
  }

  function ensureUiNodes() {
    injectStyles();
    if (!toastHost) {
      toastHost = document.getElementById('pzdl-toasts');
      if (!toastHost) {
        toastHost = document.createElement('div');
        toastHost.id = 'pzdl-toasts';
        toastHost.className = 'pzdl-toasts';
        toastHost.setAttribute('role', 'status');
        toastHost.setAttribute('aria-live', 'polite');
        toastHost.setAttribute('aria-atomic', 'false');
        document.body.appendChild(toastHost);
      }
    }
    if (!overlay) {
      overlay = document.getElementById('pzdl-overlay');
      if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'pzdl-overlay';
        overlay.className = 'pzdl-overlay';
        overlay.setAttribute('aria-hidden', 'true');
        overlay.setAttribute('inert', '');
        overlay.innerHTML =
          '<div class="pzdl-sheet" role="dialog" aria-modal="true" aria-labelledby="pzdl-title" tabindex="-1">' +
            '<div class="pzdl-grab" aria-hidden="true"></div>' +
            '<button type="button" class="pzdl-close" data-pzdl-action="close" aria-label="关闭弹层">' + iconSvg('close', 18) + '</button>' +
            '<div class="pzdl-view" id="pzdl-view"></div>' +
          '</div>';
        document.body.appendChild(overlay);
      }
      sheet = overlay.querySelector('.pzdl-sheet');
      view = overlay.querySelector('#pzdl-view');
      closeBtn = overlay.querySelector('.pzdl-close');
    }
    if (!dock) {
      dock = document.getElementById('pzdl-dock');
      if (!dock) {
        dock = document.createElement('button');
        dock.type = 'button';
        dock.id = 'pzdl-dock';
        dock.className = 'pzdl-dock';
        dock.setAttribute('data-pzdl-open-orders', '');
        dock.setAttribute('aria-haspopup', 'dialog');
        dock.setAttribute('aria-controls', 'pzdl-overlay');
        dock.setAttribute('aria-label', '我的订单');
        dock.innerHTML = iconSvg('receipt', 17) + '<span>我的订单</span><span class="pzdl-dock-count" hidden>0</span>';
        document.body.appendChild(dock);
      }
    }
    if (!bound) {
      bound = true;
      overlay.addEventListener('click', onOverlayClick);
    try { overlay.addEventListener('input', onOverlayInput); } catch (eOI) { /* noop */ }
      overlay.addEventListener('submit', onOverlaySubmit);
      overlay.addEventListener('change', onOverlayChange);
      overlay.addEventListener('input', onOverlayInput);
      document.addEventListener('click', onDocumentClickCapture, true);
      document.addEventListener('keydown', onDocumentKeydown, true);
      window.addEventListener('storage', onStorage);
    }
  }

  /* ---------------- 滚动锁 / 焦点 ---------------- */

  function lockScroll() {
    if (ui.scrollLocked) return;
    var html = document.documentElement;
    var body = document.body;
    ui.prevHtmlOverflow = html.style.overflow;
    ui.prevBodyOverflow = body.style.overflow;
    ui.prevBodyPaddingRight = body.style.paddingRight;
    var sbw = window.innerWidth - html.clientWidth;
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    if (sbw > 0) {
      var cur = parseFloat(window.getComputedStyle(body).paddingRight) || 0;
      body.style.paddingRight = (cur + sbw) + 'px';
    }
    ui.scrollLocked = true;
  }

  function unlockScroll() {
    if (!ui.scrollLocked) return;
    var html = document.documentElement;
    var body = document.body;
    html.style.overflow = ui.prevHtmlOverflow || '';
    body.style.overflow = ui.prevBodyOverflow || '';
    body.style.paddingRight = ui.prevBodyPaddingRight || '';
    ui.scrollLocked = false;
  }

  function isFocusableVisible(el) {
    if (!el || !el.isConnected || el.disabled) return false;
    if (el.getAttribute && el.getAttribute('aria-hidden') === 'true') return false;
    if (!el.getClientRects || el.getClientRects().length === 0) return false;
    var cs = window.getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  }

  function focusSoon(selector, delay) {
    function go() {
      if (!ui.open || !view) return;
      var el = typeof selector === 'string' ? view.querySelector(selector) : selector;
      if (el && isFocusableVisible(el)) {
        try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) { /* noop */ } }
      }
    }
    if (delay) {
      setTimeout(go, delay);
    } else if (window.requestAnimationFrame) {
      window.requestAnimationFrame(function () { window.requestAnimationFrame(go); });
    } else {
      setTimeout(go, 0);
    }
  }

  function restoreFocusAfterClose() {
    var target = ui.trigger;
    ui.trigger = null;
    if (isFocusableVisible(target)) {
      try { target.focus({ preventScroll: true }); return; } catch (e) { /* fall through */ }
    }
    var cands = document.querySelectorAll('[data-orders-trigger], [data-pzdl-open-orders]');
    for (var i = 0; i < cands.length; i++) {
      if (isFocusableVisible(cands[i])) {
        try { cands[i].focus({ preventScroll: true }); return; } catch (e2) { /* continue */ }
      }
    }
  }

  function getSheetFocusable() {
    if (!sheet) return [];
    var nodes = sheet.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.getAttribute('aria-hidden') === 'true') continue;
      if (el.type === 'hidden') continue;
      if (el.getClientRects().length === 0) continue;
      var cs = window.getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      out.push(el);
    }
    return out;
  }

  function scrollToShop() {
    var shop = document.getElementById('shop');
    if (!shop) return;
    var reduce = false;
    try { reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { /* noop */ }
    try {
      shop.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    } catch (e2) {
      try { shop.scrollIntoView(); } catch (e3) { /* noop */ }
    }
  }

  /* ---------------- Toast / 复制 ---------------- */

  function toast(message, tone) {
    var text = trimStr(message);
    if (!text) return;
    if (!toastHost) ensureUiNodes();
    if (!toastHost) return;
    var ttl = tone === 'error' ? 3400 : 2500;
    var existing = toastHost.querySelectorAll('.pzdl-toast');
    for (var i = 0; i < existing.length; i++) {
      var node = existing[i];
      if (!node.classList.contains('is-leaving') && node.getAttribute('data-pzdl-text') === text) {
        clearTimeout(node.__pzdlTimer);
        node.__pzdlTimer = setTimeout(node.__pzdlDismiss, ttl);
        return;
      }
    }
    while (toastHost.children.length >= 3) {
      var first = toastHost.firstElementChild;
      if (!first) break;
      clearTimeout(first.__pzdlTimer);
      toastHost.removeChild(first);
    }
    var el = document.createElement('div');
    el.className = 'pzdl-toast' + (tone === 'error' ? ' pzdl-toast--error' : (tone === 'ok' ? ' pzdl-toast--ok' : ''));
    el.setAttribute('data-pzdl-text', text);
    var dot = document.createElement('span');
    dot.className = 'pzdl-toast-dot';
    dot.setAttribute('aria-hidden', 'true');
    var span = document.createElement('span');
    span.className = 'pzdl-toast-text';
    span.textContent = text;
    el.appendChild(dot);
    el.appendChild(span);
    el.__pzdlDismiss = function () {
      if (!el.parentNode || el.classList.contains('is-leaving')) return;
      el.classList.add('is-leaving');
      el.__pzdlTimer = setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 250);
    };
    el.__pzdlTimer = setTimeout(el.__pzdlDismiss, ttl);
    toastHost.appendChild(el);
  }

  function flashCopy(btn) {
    if (!btn || btn.getAttribute('data-pzdl-flashing') === '1') return;
    var label = btn.querySelector('.pzdl-btn-label');
    if (!label) return;
    var orig = label.textContent;
    btn.setAttribute('data-pzdl-flashing', '1');
    btn.classList.add('is-copied');
    label.textContent = '已复制';
    setTimeout(function () {
      if (!btn.isConnected) return;
      label.textContent = orig;
      btn.classList.remove('is-copied');
      btn.removeAttribute('data-pzdl-flashing');
    }, 1600);
  }

  function legacyCopy(text) {
    var ta = null;
    try {
      ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.setAttribute('aria-hidden', 'true');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.left = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      try { ta.setSelectionRange(0, text.length); } catch (e) { /* noop */ }
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
      return ok;
    } catch (e3) {
      return false;
    } finally {
      if (ta && ta.parentNode) ta.parentNode.removeChild(ta);
    }
  }

  function copyText(text, btn, okMessage) {
    text = String(text == null ? '' : text);
    if (!text) { toast('没有可复制的内容', 'error'); return; }
    function finish(ok) {
      if (btn && btn.isConnected) {
        try { btn.focus({ preventScroll: true }); } catch (e) { /* noop */ }
      }
      if (ok) {
        toast(okMessage || '已复制');
        if (btn) flashCopy(btn);
      } else {
        toast('复制失败，请长按或手动选择文本复制', 'error');
      }
    }
    function fallback() { finish(legacyCopy(text)); }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        var p = navigator.clipboard.writeText(text);
        if (p && typeof p.then === 'function') { p.then(function () { finish(true); }, fallback); return; }
        finish(true);
        return;
      }
    } catch (e) { /* fall through */ }
    fallback();
  }

  /* ---------------- 弹层开关 ---------------- */

  function showOverlay() {
    if (ui.closeTimer) { clearTimeout(ui.closeTimer); ui.closeTimer = null; }
    ui.open = true;
    if (overlay) {
      overlay.classList.add('is-open');
      overlay.removeAttribute('inert');
      overlay.setAttribute('aria-hidden', 'false');
    }
    document.documentElement.classList.add('pzdl-modal-open');
    lockScroll();
    updateDock();
  }

  /** 视图入场动画只在切换 view 时播放一次；同 view 重绘先移除 is-enter，不重播。 */
  function markViewEnter(name) {
    if (!view) return;
    var changed = name !== lastEnterView;
    lastEnterView = name;
    if (viewEnterTimer) { clearTimeout(viewEnterTimer); viewEnterTimer = null; }
    if (changed) {
      view.classList.remove('is-enter');
      try { void view.offsetWidth; } catch (eR) { /* noop */ }
      view.classList.add('is-enter');
      viewEnterTimer = setTimeout(function () {
        viewEnterTimer = null;
        try { view.classList.remove('is-enter'); } catch (eT) { /* noop */ }
      }, 520);
    } else {
      view.classList.remove('is-enter');
    }
  }

  function closeModal(opts) {
    if (!ui.open || ui.busy) return;
    lastEnterView = '';
    if (viewEnterTimer) { clearTimeout(viewEnterTimer); viewEnterTimer = null; }
    if (view) { try { view.classList.remove('is-enter'); } catch (eVE) { /* noop */ } }
    var wasPay = ui.view === 'pay' && !!ui.orderId;
    ui.open = false;
    ui.view = 'idle';
    ui.orderId = null;
    ui.payError = '';
    ui.processingStage = '';
    ui.successOrder = null;
    if (overlay) {
      overlay.classList.remove('is-open');
      overlay.setAttribute('aria-hidden', 'true');
      overlay.setAttribute('inert', '');
    }
    document.documentElement.classList.remove('pzdl-modal-open');
    unlockScroll();
    restoreFocusAfterClose();
    updateDock();
    if (ui.closeTimer) clearTimeout(ui.closeTimer);
    ui.closeTimer = setTimeout(function () { ui.closeTimer = null; }, 320);
    if (wasPay && !(opts && opts.silent)) toast('订单已保留，可在「我的订单」中继续支付');
  }

  /* ---------------- 视图渲染 ---------------- */

  function renderConfirm() {
    ui.view = 'confirm';
    sheet.classList.remove('pzdl-sheet--wide');
    sheet.setAttribute('aria-busy', 'false');
    closeBtn.disabled = false;
    closeBtn.removeAttribute('aria-disabled');
    view.innerHTML = confirmHTML();
    markViewEnter(ui.view);
    view.scrollTop = 0;
  }

  function renderPay() {
    var order = ui.orderId ? getCore().getOrder(ui.orderId) : null;
    if (!order) {
      renderOrdersView();
      return;
    }
    ui.email = order.email || ui.email;
    ui.view = 'pay';
    ui.processingStage = '';
    sheet.classList.remove('pzdl-sheet--wide');
    sheet.setAttribute('aria-busy', 'false');
    closeBtn.disabled = false;
    closeBtn.removeAttribute('aria-disabled');
    view.innerHTML = payHTML(order);
    markViewEnter(ui.view);
    view.scrollTop = 0;
    focusSoon('#pzdl-title');
  }

  function renderProcessing(stage) {
    ui.view = 'processing';
    ui.processingStage = stage;
    sheet.classList.remove('pzdl-sheet--wide');
    sheet.setAttribute('aria-busy', 'true');
    closeBtn.disabled = true;
    closeBtn.setAttribute('aria-disabled', 'true');
    view.innerHTML = processingHTML(stage);
    markViewEnter(ui.view);
    view.scrollTop = 0;
    focusSoon('#pzdl-title');
  }

  function renderSuccess(order) {
    ui.view = 'success';
    ui.successOrder = order;
    ui.orderId = order.id;
    ui.processingStage = '';
    ui.payError = '';
    sheet.classList.remove('pzdl-sheet--wide');
    sheet.setAttribute('aria-busy', 'false');
    closeBtn.disabled = false;
    closeBtn.removeAttribute('aria-disabled');
    view.innerHTML = successHTML(order);
    markViewEnter(ui.view);
    view.scrollTop = 0;
    focusSoon('#pzdl-title');
  }

  function renderOrdersView() {
    ui.view = 'orders';
    ui.processingStage = '';
    ui.payError = '';
    sheet.classList.add('pzdl-sheet--wide');
    sheet.setAttribute('aria-busy', 'false');
    closeBtn.disabled = false;
    closeBtn.removeAttribute('aria-disabled');
    view.innerHTML = ordersShellHTML();
    markViewEnter(ui.view);
    updateOrdersResults();
    view.scrollTop = 0;
    focusSoon('#pzdl-query', 50);
  }

  function renderAuthGate() {
    sheet.classList.remove('pzdl-sheet--wide');
    sheet.setAttribute('aria-busy', 'false');
    closeBtn.disabled = false;
    closeBtn.removeAttribute('aria-disabled');
    view.innerHTML = authGateHTML(ui.authIntent === 'orders' ? 'orders' : 'buy');
    markViewEnter(ui.view);
    view.scrollTop = 0;
  }

  /** 显示内置的「请先登录」提示层（仅在无法调起站点登录 UI 时使用）。 */
  function showAuthGate(intentType, product, trigger) {
    ensureUiNodes();
    if (!ui.open) ui.trigger = trigger || document.activeElement;
    ui.authIntent = intentType === 'orders' ? 'orders' : 'buy';
    if (product) ui.product = product;
    ui.orderId = null;
    ui.payError = '';
    ui.processingStage = '';
    ui.successOrder = null;
    ui.view = 'auth';
    renderAuthGate();
    showOverlay();
    focusSoon('#pzdl-title');
  }

  function updateOrdersResults() {
    if (ui.view !== 'orders' || !view) return;
    var q = trimStr(ui.query);
    var core = getCore();
    var auth = getAuthState();
    var results = scopedOrders(q);
    var total = scopedOrders('').length;
    var summary = view.querySelector('#pzdl-orders-summary');
    var list = view.querySelector('#pzdl-orders-list');
    var viewAll = view.querySelector('#pzdl-view-all');
    if (summary) {
      var sumHtml;
      if (q) {
        sumHtml = '找到 <b>' + results.length + '</b> 笔匹配「' + esc(q) + '」的订单' +
          (auth.enabled && auth.email ? ' · 账号 ' + esc(auth.email) : '');
      } else if (auth.enabled) {
        sumHtml = '当前账号 <b>' + esc(auth.email || '未登录') + '</b> · 共 <b>' + total + '</b> 笔订单';
      } else {
        sumHtml = '共 <b>' + total + '</b> 笔订单 · 本机记录';
      }
      if (summary.innerHTML !== sumHtml) summary.innerHTML = sumHtml;
    }
    if (viewAll) viewAll.hidden = !q;
    if (list) {
      var listHtml = results.length ? results.map(orderCardHTML).join('') : emptyOrdersHTML(q);
      if (list.innerHTML !== listHtml) list.innerHTML = listHtml;
    }
  }

  /* ---------------- 打开弹层入口 ---------------- */

  function openConfirm(product, opts) {
    if (!product || ui.busy) return;
    ensureUiNodes();
    if (maintenanceOn()) { toast(MAINT_TOAST, 'error'); return; }
    if (!normalizeServer(storeServer)) {
      requireServer('请先选择要购买的服务器');
      return;
    }
    if (product && product.sku && isCatalogSkuBlocked(product.sku)) {
      var blockedNow = catalogFindAdmin(product.sku);
      toast('「' + ((blockedNow && blockedNow.name) || product.name || '该商品') + '」已下架，暂时不能购买。', 'error');
      try { refreshStore(); } catch (e) {}
      return;
    }
    var auth = getAuthState();
    if (auth.enabled && !auth.email) {
      requestLogin({ type: 'buy', product: product, trigger: (opts && opts.trigger) || document.activeElement });
      return;
    }
    var acctGate0 = getAccount();
    if (acctGate0.enabled && !acctGate0.gameName) {
      requireGameName(acctGate0, (opts && opts.trigger) || document.activeElement, { type: 'buy', product: product });
      return;
    }
    var wasOpen = ui.open;
    if (!wasOpen) ui.trigger = (opts && opts.trigger) || document.activeElement;
    ui.afterAuth = null;
    ui.product = product;
    ui.qty = 1;
    ui.orderId = null;
    ui.payError = '';
    ui.processingStage = '';
    ui.successOrder = null;
    if (auth.enabled && auth.email) {
      ui.email = auth.email;
    } else if (!ui.email) {
      try {
        var orders = getCore().listOrders();
        for (var i = 0; i < orders.length; i++) {
          if (orders[i].email) { ui.email = orders[i].email; break; }
        }
      } catch (e) { /* noop */ }
    }
    renderConfirm();
    showOverlay();
    focusSoon(auth.enabled ? '#pzdl-title' : '#pzdl-email', 80);
  }

  function openOrdersPanel(triggerOrOpts) {
    if (ui.busy) return;
    ensureUiNodes();
    var trigger = null;
    var query = null;
    if (typeof triggerOrOpts === 'string') {
      query = triggerOrOpts;
    } else if (triggerOrOpts && triggerOrOpts.nodeType === 1) {
      trigger = triggerOrOpts;
    } else if (triggerOrOpts && typeof triggerOrOpts === 'object') {
      trigger = triggerOrOpts.trigger || null;
      if (typeof triggerOrOpts.query === 'string') query = triggerOrOpts.query;
    }
    var auth0 = getAuthState();
    if (auth0.enabled && !auth0.email) {
      requestLogin({ type: 'orders', query: query || '', trigger: trigger || document.activeElement });
      return;
    }
    var wasOpen = ui.open;
    var prevView = ui.view;
    if (!wasOpen) ui.trigger = trigger || document.activeElement;
    ui.afterAuth = null;
    if (!wasOpen || prevView === 'success') ui.query = '';
    if (query != null) ui.query = query;
    try { getCore().reconcile(); } catch (e) { /* noop */ }
    var auth = getAuthState();
    if (auth.enabled && auth.email) ui.email = auth.email;
    ui.orderId = null;
    ui.payError = '';
    ui.processingStage = '';
    ui.successOrder = null;
    renderOrdersView();
    showOverlay();
    updateDock();
    focusSoon('#pzdl-query', 70);
  }

  /* ---------------- 购买 / 确认 ---------------- */

  function collectHint(btn) {
    var card = btn.closest('.product, .item, [data-product], article, li, .card');
    var priceAttr = trimStr(btn.getAttribute('data-price'));
    var nearbyPrice = '';
    if (card) {
      var pe = card.querySelector('.price, [data-price]');
      if (pe) nearbyPrice = trimStr(pe.getAttribute('data-price')) || trimStr(pe.textContent);
    }
    var name = trimStr(btn.getAttribute('data-name')) || trimStr(btn.getAttribute('data-item'));
    if (!name && card) {
      var ne = card.querySelector('h2, h3, h4, .name, .title');
      if (ne) name = trimStr(ne.textContent);
    }
    return {
      name: name,
      price: priceAttr,
      nearbyPrice: nearbyPrice,
      desc: trimStr(btn.getAttribute('data-desc')),
      type: trimStr(btn.getAttribute('data-type'))
    };
  }

  function handleBuyClick(btn) {
    if (ui.open || ui.busy) return;
    if (maintenanceOn()) { toast(MAINT_TOAST, 'error'); return; }
    var skuAttr = trimStr(btn.getAttribute('data-sku'));
    var itemAttr = trimStr(btn.getAttribute('data-item'));
    var key = skuAttr || itemAttr;
    if (!key) return;
    var product = getCore().resolveProduct(key, collectHint(btn));
    openConfirm(product, { trigger: btn });
  }

  function showEmailError(message) {
    var input = view && view.querySelector('#pzdl-email');
    var err = view && view.querySelector('#pzdl-email-error');
    if (input) {
      input.classList.add('is-invalid');
      input.setAttribute('aria-invalid', 'true');
      try { input.focus({ preventScroll: true }); } catch (e) { /* noop */ }
    }
    if (err) {
      err.textContent = message;
      err.hidden = false;
    }
  }

  function clearEmailError() {
    var input = view && view.querySelector('#pzdl-email');
    var err = view && view.querySelector('#pzdl-email-error');
    if (input) {
      input.classList.remove('is-invalid');
      input.removeAttribute('aria-invalid');
    }
    if (err) {
      err.hidden = true;
      err.textContent = '';
    }
  }

  function submitConfirm() {
    if (ui.busy || ui.view !== 'confirm' || !ui.product) return;
    if (maintenanceOn()) { toast(MAINT_TOAST, 'error'); return; }
    if (!normalizeServer(storeServer)) { requireServer('请先选择要购买的服务器'); return; }
    var auth = getAuthState();
    var value;
    if (auth.enabled) {
      if (!auth.email) {
        requestLogin({ type: 'buy', product: ui.product, trigger: ui.trigger });
        return;
      }
      value = auth.email;
      ui.email = value;
    } else {
      var input = view.querySelector('#pzdl-email');
      value = trimStr(input ? input.value : '');
      if (!value) {
        showEmailError('请填写接收邮箱，交付内容与订单查询都要用到它。');
        return;
      }
      if (!isValidEmail(value)) {
        showEmailError('邮箱格式好像不对，请检查后再试（例如 name@example.com）。');
        return;
      }
    }
    var acctNow = getAccount();
    if (auth.enabled && !acctNow.gameName) { requireGameName(acctNow, ui.trigger, { type: 'buy', product: ui.product }); return; }
    var qsNow = confirmQtyState();
    if (qsNow.sold) { toast('该商品已售罄，补货后再来看看。', 'error'); return; }
    if (qsNow.stockShort) { toast('库存仅剩 ' + qsNow.st.stock + ' 件，请减少购买数量。', 'error'); return; }
    if (qsNow.shortfall > 0) {
      toast('鼠币不足，还差 ' + qsNow.shortfall + ' 鼠币。可先关闭弹层，在商店顶部点「每日领取 50 鼠币」。', 'error');
      return;
    }
    ui.qty = qsNow.st.qty;
    var submitBtn = view.querySelector('#pzdl-confirm-form button[type="submit"]');
    if (submitBtn) { submitBtn.disabled = true; submitBtn.classList.add('is-loading'); }
    var order;
    try {
      order = getCore().createOrder({
        sku: ui.product.sku,
        email: value,
        hint: productHint(ui.product),
        accountKey: acctNow.key,
        gameName: acctNow.gameName || '',
        server: storeServer,
        quantity: qsNow.st.qty
      });
    } catch (err) {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.classList.remove('is-loading'); }
      if (err && err.code === 'INVALID_EMAIL') {
        if (auth.enabled) toast(err.message || '当前账号邮箱格式异常，请重新登录。', 'error');
        else showEmailError(err.message || '邮箱格式好像不对，请检查后再试。');
        return;
      }
      if (err && (err.code === 'INSUFFICIENT_STOCK' || err.code === 'SOLD_OUT')) { try { updateConfirmQtyDom(true); } catch (eQ) { /* noop */ } }
      toast((err && err.message) || '创建订单失败，请稍后重试。', 'error');
      return;
    }
    ui.email = value;
    ui.orderId = order.id;
    ui.paymentMethod = 'coins';
    ui.payError = '';
    ui.view = 'pay';
    updateDock();
    renderPay();
  }

  /* ---------------- 模拟支付 / 自动发货 ---------------- */

  function startSimulatedPayment() {
    if (ui.busy || ui.view !== 'pay' || !ui.orderId) return;
    if (maintenanceOn()) { toast(MAINT_TOAST, 'error'); return; }
    var core = getCore();
    var order = core.getOrder(ui.orderId);
    if (!order) {
      toast('订单已不存在，请重新下单。', 'error');
      ui.orderId = null;
      renderOrdersView();
      updateDock();
      return;
    }
    if (order.status === 'delivered') { renderSuccess(order); return; }
    var auth = getAuthState();
    if (auth.enabled && (!auth.email || String(order.email || '').toLowerCase() !== auth.email.toLowerCase())) {
      // 登录状态 / 账号在支付前发生变化：作废这笔待支付订单，重新走确认流程
      try { core.cancelOrder(order.id); } catch (e) { /* 可能已不是 pending */ }
      ui.orderId = null;
      var savedProduct = productFromSavedOrder(order);
      if (auth.email) {
        ui.email = auth.email;
        ui.product = savedProduct;
        ui.paymentMethod = 'wechat';
        ui.payError = '';
        renderConfirm();
        updateDock();
        focusSoon('#pzdl-title');
        toast('登录状态有变化，请重新确认订单。', 'error');
      } else {
        requestLogin({ type: 'buy', product: savedProduct, trigger: ui.trigger });
      }
      return;
    }
    if (!normalizeServer(storeServer)) { toast('请先选择要购买的服务器', 'error'); return; }
    if (normalizeServer(order.server) && normalizeServer(order.server) !== normalizeServer(storeServer)) {
      toast('这笔订单属于「' + serverNameOf(order.server) + '」，请先切换到对应服务器后再支付。', 'error');
      return;
    }
    var orderId = order.id;
    var method = 'coins';
    var alreadyPaid = order.status === 'paid';
    ui.busy = true;
    ui.payError = '';
    ui.processingStage = alreadyPaid ? 'fulfilling' : 'paying';
    if (ui.payTimer) { clearTimeout(ui.payTimer); ui.payTimer = null; }
    if (ui.fulfillTimer) { clearTimeout(ui.fulfillTimer); ui.fulfillTimer = null; }
    renderProcessing(ui.processingStage);

    if (alreadyPaid) {
      ui.fulfillTimer = setTimeout(function () {
        ui.fulfillTimer = null;
        finishFulfill(orderId);
      }, FULFILL_DELAY_MS);
      return;
    }

    ui.payTimer = setTimeout(function () {
      ui.payTimer = null;
      try {
        core.markPaid(orderId, method);
      } catch (err) {
        failPayment(err);
        return;
      }
      if (!ui.open || ui.orderId !== orderId || ui.view !== 'processing') {
        // 极端情况：弹层被意外关闭 → 后台继续发货，避免订单卡在 paid
        try { core.fulfill(orderId); } catch (e) { /* noop */ }
        ui.busy = false;
        updateDock();
        return;
      }
      ui.processingStage = 'fulfilling';
      renderProcessing('fulfilling');
      ui.fulfillTimer = setTimeout(function () {
        ui.fulfillTimer = null;
        finishFulfill(orderId);
      }, FULFILL_DELAY_MS);
    }, PAY_DELAY_MS);
  }

  function finishFulfill(orderId) {
    var core = getCore();
    var done;
    try {
      done = core.fulfill(orderId);
    } catch (err) {
      failPayment(err);
      return;
    }
    ui.busy = false;
    ui.processingStage = '';
    ui.payError = '';
    if (ui.open && ui.orderId === orderId) {
      renderSuccess(done);
    } else {
      toast('订单 ' + done.id + ' 已自动发货，可在「我的订单」查看');
    }
    updateDock();
    try { refreshStore(); } catch (eRF) { /* noop */ }
  }

  function failPayment(err) {
    ui.busy = false;
    ui.processingStage = '';
    ui.payError = (err && err.message) || '支付或自动发货没有完成，请重试。';
    if (ui.open) renderPay();
    updateDock();
    try { refreshStore(); } catch (eRF2) { /* noop */ }
    toast('未完成：' + ui.payError, 'error');
  }

  function backToConfirm() {
    if (ui.busy) return;
    if (ui.orderId) {
      try { var ob = getCore().getOrder(ui.orderId); if (ob && (ob.qty || ob.quantity)) ui.qty = Math.max(1, Math.floor(Number(ob.qty || ob.quantity) || 1)); } catch (eOB) { /* noop */ }
    }
    var auth = getAuthState();
    if (auth.enabled && !auth.email) {
      if (ui.orderId) { try { getCore().cancelOrder(ui.orderId); } catch (e) { /* noop */ } }
      ui.orderId = null;
      requestLogin({ type: 'buy', product: ui.product, trigger: ui.trigger });
      return;
    }
    if (ui.orderId) {
      var core = getCore();
      try {
        core.cancelOrder(ui.orderId);
      } catch (err) {
        var o = core.getOrder(ui.orderId);
        if (o && o.status === 'delivered') { renderSuccess(o); return; }
        if (o && o.status === 'paid') { toast('支付已确认，正在等待自动发货，不能返回修改。', 'error'); return; }
      }
    }
    ui.orderId = null;
    ui.payError = '';
    ui.paymentMethod = 'wechat';
    renderConfirm();
    updateDock();
    focusSoon(auth.enabled ? '#pzdl-title' : '#pzdl-email', 50);
  }

  /* ---------------- 我的订单交互 ---------------- */

  function submitSearch() {
    if (ui.view !== 'orders') return;
    var input = view.querySelector('#pzdl-query');
    ui.query = input ? trimStr(input.value) : '';
    updateOrdersResults();
  }

  function showAllOrdersAction() {
    ui.query = '';
    var input = view && view.querySelector('#pzdl-query');
    if (input) input.value = '';
    updateOrdersResults();
    if (input && isFocusableVisible(input)) {
      try { input.focus({ preventScroll: true }); } catch (e) { /* noop */ }
    }
  }

  function resumePay(orderId) {
    if (ui.busy) return;
    if (maintenanceOn()) { toast(MAINT_TOAST, 'error'); return; }
    var core = getCore();
    try { core.reconcile(); } catch (e) { /* noop */ }
    var order = core.getOrder(orderId);
    if (!order) {
      toast('该订单已不存在，可能已被取消。', 'error');
      updateOrdersResults();
      updateDock();
      return;
    }
    if (!orderBelongs(order)) {
      toast('这笔订单不属于当前登录邮箱，无法操作。', 'error');
      updateOrdersResults();
      updateDock();
      return;
    }
    if (order.status === 'delivered') {
      toast('这笔订单已发货，交付内容就在订单卡片里。');
      updateOrdersResults();
      updateDock();
      return;
    }
    if (order.status !== 'pending') {
      updateOrdersResults();
      updateDock();
      return;
    }
    if (!normalizeServer(storeServer)) {
      toast('请先选择要购买的服务器', 'error');
      return;
    }
    if (normalizeServer(order.server) && normalizeServer(order.server) !== normalizeServer(storeServer)) {
      toast('这笔订单属于「' + serverNameOf(order.server) + '」，请先关闭弹层并在商店顶部切换到对应服务器后再继续支付。', 'error');
      return;
    }
    ui.orderId = order.id;
    ui.product = productFromSavedOrder(order);
    ui.email = order.email || ui.email;
    ui.paymentMethod = 'coins';
    ui.payError = '';
    ui.view = 'pay';
    renderPay();
  }

  function cancelPending(orderId) {
    if (ui.busy) return;
    var core = getCore();
    var target = core.getOrder(orderId);
    if (target && !orderBelongs(target)) {
      toast('这笔订单不属于当前登录邮箱，无法操作。', 'error');
      updateOrdersResults();
      updateDock();
      return;
    }
    try {
      core.cancelOrder(orderId);
      toast('已取消待支付订单');
    } catch (err) {
      toast((err && err.message) || '取消失败，请稍后重试。', 'error');
    }
    updateOrdersResults();
    updateDock();
    var input = view && view.querySelector('#pzdl-query');
    if (input && isFocusableVisible(input)) {
      try { input.focus({ preventScroll: true }); } catch (e) { /* noop */ }
    }
  }

  function retryFulfill(orderId) {
    if (ui.busy) return;
    var core = getCore();
    var before = core.getOrder(orderId);
    if (before && !orderBelongs(before)) {
      toast('这笔订单不属于当前登录邮箱，无法操作。', 'error');
      updateOrdersResults();
      updateDock();
      return;
    }
    try { core.reconcile(); } catch (e) { /* noop */ }
    var o = core.getOrder(orderId);
    updateOrdersResults();
    updateDock();
    if (o && o.status === 'delivered') toast('已自动发货，交付内容已显示。');
    else if (o && o.status === 'paid') toast('自动发货还没有完成，请稍后再试。', 'error');
    else toast('订单状态已变化，请查看列表。');
  }

  /* ---------------- 登录状态变化 ---------------- */

  /**
   * PZ_AUTH.onChange / 轮询 / storage 事件统一入口：
   *  - 未打开弹层且有待办 afterAuth：登录成功后自动继续「确认订单」或「我的订单」；
   *  - 打开着登录提示层：已登录则自动进入目标流程；
   *  - 确认订单页：同步绑定邮箱；退出则切回登录提示；
   *  - 我的订单：重新按当前账号过滤；退出则切回登录提示；
   *  - 支付页：账号不匹配则作废这笔待支付订单并回到确认 / 登录提示；
   *  - 处理中 / 发货成功：不打断（订单已落库），只刷新悬浮入口。
   */
  function onAuthChange() {
    var a = getAuthState();
    var nextAuthSig = authSigOf(a);
    var authChanged = (authSig !== nextAuthSig);
    authSig = nextAuthSig;
    if (!authChanged && !(ui.afterAuth && ui.afterAuth.expiresAt && Date.now() <= ui.afterAuth.expiresAt)) return;
    try { updateDock(); } catch (e) { /* noop */ }
    try { refreshStore(); } catch (e) { /* noop */ }

    if (ui.afterAuth && ui.afterAuth.expiresAt && Date.now() > ui.afterAuth.expiresAt) ui.afterAuth = null;
    if (!ui.open && ui.afterAuth && a.enabled && a.email) {
      var intent = ui.afterAuth;
      var accGate = getAccount();
      if ((intent.type === 'buy' || intent.type === 'trade') && !accGate.gameName) return;
      ui.afterAuth = null;
      if (intent.type === 'orders') openOrdersPanel({ trigger: intent.trigger || null, query: intent.query || '' });
      else if (intent.type === 'trade' && intent.listingId) openTradeConfirm(intent.listingId, intent.trigger || null);
      else if (intent.type === 'store') { /* 仅登录后刷新商店 */ }
      else if (intent.product) openConfirm(intent.product, { trigger: intent.trigger || null });
      return;
    }
    if (!ui.open || ui.busy) return;

    if (ui.view === 'trade') {
      if (a.enabled && !a.email) { closeModal(); }
      else if (ui.tradeId) renderTradeConfirm();
      return;
    }
    if (ui.view === 'trade-success') return;
    if (ui.view === 'game') {
      if (a.enabled && a.email && getAccount().gameName) {
        var intentG = ui.afterAuth;
        ui.afterAuth = null;
        if (intentG && intentG.type === 'trade' && intentG.listingId) openTradeConfirm(intentG.listingId, intentG.trigger || null);
        else if (intentG && intentG.product) openConfirm(intentG.product, { trigger: intentG.trigger || null });
        else { refreshStore(); closeModal(); }
      }
      return;
    }

    if (ui.view === 'auth') {
      if (!a.enabled || !a.email) return;
      ui.afterAuth = null;
      if (ui.authIntent === 'orders') {
        ui.query = '';
        renderOrdersView();
        updateDock();
        focusSoon('#pzdl-query', 60);
      } else if (ui.product) {
        ui.email = a.email;
        renderConfirm();
        updateDock();
        focusSoon('#pzdl-title');
      }
      return;
    }

    if (ui.view === 'orders') {
      if (a.enabled && !a.email) {
        showAuthGate('orders', null, ui.trigger);
        return;
      }
      if (a.enabled) ui.email = a.email;
      ui.query = '';
      var input = view.querySelector('#pzdl-query');
      if (input) input.value = '';
      updateOrdersResults();
      return;
    }

    if (ui.view === 'confirm') {
      if (!a.enabled) return;
      if (a.email) {
        if (ui.email !== a.email) {
          ui.email = a.email;
          renderConfirm();
          focusSoon('#pzdl-title');
        }
      } else {
        showAuthGate('buy', ui.product, ui.trigger);
      }
      return;
    }

    if (ui.view === 'pay') {
      if (!a.enabled) return;
      var order = ui.orderId ? getCore().getOrder(ui.orderId) : null;
      if (a.email && order && String(order.email || '').toLowerCase() === a.email.toLowerCase()) return;
      if (ui.orderId) { try { getCore().cancelOrder(ui.orderId); } catch (e) { /* noop */ } }
      ui.orderId = null;
      if (a.email) {
        ui.email = a.email;
        renderConfirm();
        updateDock();
        focusSoon('#pzdl-title');
      } else {
        requestLogin({ type: 'buy', product: ui.product || (order ? productFromSavedOrder(order) : null), trigger: ui.trigger });
      }
      return;
    }
  }

  /* ---------------- 事件处理 ---------------- */

  function onOverlayClick(e) {
    if (!ui.open) return;
    if (e.target === overlay) {
      if (!ui.busy) closeModal();
      return;
    }
    var t = e.target;
    var qEl = t && t.closest ? t.closest('[data-pzdl-qty-step], [data-pzdl-qty-add]') : null;
    if (qEl && overlay.contains(qEl) && ui.view === 'confirm' && ui.product) {
      var stQ = confirmProductQty(ui.product);
      if (stQ.singleOnly) return;
      var curQ = Math.floor(Number(ui.qty) || 1); if (!isFinite(curQ) || curQ < 1) curQ = 1; if (curQ > 999) curQ = 999;
      var dQ = qEl.hasAttribute('data-pzdl-qty-step') ? Number(qEl.getAttribute('data-pzdl-qty-step')) : Number(qEl.getAttribute('data-pzdl-qty-add'));
      var nextQ = curQ + (isFinite(dQ) ? dQ : 0);
      var limitQ = stQ.maxQty; if (limitQ > 999) limitQ = 999;
      if (nextQ < 1) nextQ = 1;
      if (nextQ > limitQ) nextQ = Math.max(1, limitQ);
      ui.qty = nextQ;
      updateConfirmQtyDom(true);
      var qInp = view.querySelector('#pzdl-qty'); if (qInp) { try { qInp.focus(); qInp.setSelectionRange(String(nextQ).length, String(nextQ).length); } catch (eQ) { /* noop */ } }
      return;
    }
    var el = t && t.closest ? t.closest('[data-pzdl-action]') : null;
    if (!el || !overlay.contains(el)) return;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    var action = el.getAttribute('data-pzdl-action');
    switch (action) {
      case 'close':
        if (!ui.busy) closeModal();
        break;
      case 'back-confirm':
        backToConfirm();
        break;
      case 'open-bag':
        closeModal();
        setTimeout(function () { storeTab = 'bag'; refreshStore(); scrollToShop(); }, 90);
        break;
      case 'open-mine':
        closeModal();
        setTimeout(function () { storeTab = 'mine'; refreshStore(); scrollToShop(); }, 90);
        break;
      case 'confirm-trade':
        settleCurrentTrade(el);
        break;
      case 'save-game-name':
        saveGameNameFromGate();
        break;
      case 'maint-toggle': {
        var nextM = !maintenanceOn();
        try { root.PZShop.setMaintenance(nextM); } catch (eMT) { /* noop */ }
        try { refreshStore(); } catch (eMT2) { /* noop */ }
        renderCatalogAdmin();
        toast(nextM ? '已开启维护模式：暂停购买、交易与领取鼠币' : '已关闭维护模式：恢复正常买卖');
        break;
      }
      case 'cat-new':
        catalogEditing = '__new__'; catalogConfirm = null; catalogAdminQuery = ''; catalogAdminVisible = 60; renderCatalogAdmin('#pzdl-cat-name');
        break;
      case 'cat-more':
        catalogAdminVisible += 60; renderCatalogAdmin();
        break;
      case 'cat-clear-search':
        catalogAdminQuery = ''; catalogAdminVisible = 60; renderCatalogAdmin();
        break;
      case 'cat-edit': {
        catalogEditing = el.getAttribute('data-pzdl-cat-sku') || ''; catalogConfirm = null; renderCatalogAdmin('#pzdl-cat-name');
        break;
      }
      case 'cat-cancel':
        catalogEditing = null; catalogConfirm = null; renderCatalogAdmin();
        break;
      case 'cat-save':
        saveCatalogAdminFromForm();
        break;
      case 'cat-hide': {
        var skuHide = el.getAttribute('data-pzdl-cat-sku') || '';
        var itHide = catalogFindAdmin(skuHide);
        catalogEditing = null;
        catalogConfirm = { action: 'hide', sku: skuHide, name: itHide ? itHide.name : skuHide };
        renderCatalogAdmin();
        break;
      }
      case 'cat-show': {
        var skuShow = el.getAttribute('data-pzdl-cat-sku') || '';
        var itShow = catalogFindAdmin(skuShow);
        if (catalogAdminSetHidden(skuShow, false)) {
          catalogEditing = null;
          try { refreshStore(); } catch (eS) { /* noop */ }
          renderCatalogAdmin();
          toast('已上架「' + (itShow ? itShow.name : skuShow) + '」，商店立即可购买');
        }
        break;
      }
      case 'cat-del-ask': {
        var skuDel = el.getAttribute('data-pzdl-cat-sku') || '';
        var itDel = catalogFindAdmin(skuDel);
        catalogEditing = null;
        catalogConfirm = { action: 'delete', sku: skuDel, name: itDel ? itDel.name : skuDel, base: !!(itDel && itDel._base) };
        renderCatalogAdmin();
        break;
      }
      case 'cat-restore': {
        var skuRes = el.getAttribute('data-pzdl-cat-sku') || '';
        var itRes = catalogFindAdmin(skuRes);
        if (catalogAdminRestore(skuRes)) {
          catalogEditing = null;
          try { refreshStore(); } catch (eR) { /* noop */ }
          renderCatalogAdmin();
          toast('已恢复「' + (itRes ? itRes.name : skuRes) + '」并重新上架');
        }
        break;
      }
      case 'cat-reset-ask':
        catalogEditing = null; catalogConfirm = { action: 'reset' }; renderCatalogAdmin();
        break;
      case 'cat-confirm-no':
        catalogConfirm = null; renderCatalogAdmin();
        break;
      case 'cat-confirm-yes':
        catalogAdminExecuteConfirm();
        break;
      case 'cat-finish':
        try { refreshStore(); } catch (eF) { /* noop */ }
        closeModal();
        break;
      case 'trade-topup':
        doTopUp();
        if (ui.view === 'trade') renderTradeConfirm();
        break;
      case 'go-auth':
        requestLogin({
          type: ui.authIntent === 'orders' ? 'orders' : 'buy',
          product: ui.product,
          trigger: ui.trigger
        });
        break;
      case 'open-orders':
        openOrdersPanel({ trigger: ui.trigger });
        break;
      case 'finish':
        closeModal();
        break;
      case 'copy':
        copyText(el.getAttribute('data-pzdl-copy'), el, el.getAttribute('data-pzdl-ok') || '已复制');
        break;
      case 'resume-pay':
        resumePay(el.getAttribute('data-pzdl-order-id'));
        break;
      case 'cancel-order':
        cancelPending(el.getAttribute('data-pzdl-order-id'));
        break;
      case 'retry-fulfill':
        retryFulfill(el.getAttribute('data-pzdl-order-id'));
        break;
      case 'view-all':
        showAllOrdersAction();
        break;
      case 'browse':
        closeModal();
        setTimeout(scrollToShop, 90);
        break;
      default:
        break;
    }
  }

  function onOverlaySubmit(e) {
    var form = e.target;
    if (!form || !form.id) return;
    if (form.id === 'pzdl-confirm-form') {
      e.preventDefault();
      submitConfirm();
    } else if (form.id === 'pzdl-pay-form') {
      e.preventDefault();
      startSimulatedPayment();
    } else if (form.id === 'pzdl-search-form') {
      e.preventDefault();
      submitSearch();
    }
  }

  function onOverlayChange(e) {
    var t = e.target;
    if (ui.open && ui.view === 'confirm' && t && t.id === 'pzdl-qty') {
      var rawQ = String(t.value == null ? '' : t.value).trim();
      var qq = rawQ === '' ? 1 : Math.floor(Number(rawQ));
      if (!isFinite(qq) || qq < 1) qq = 1;
      if (qq > 999) qq = 999;
      ui.qty = qq;
      updateConfirmQtyDom(true);
      return;
    }
    if (!t || t.name !== 'pzdl-method') return;
    var v = normalizePaymentMethod(t.value);
    if (!v) return;
    ui.paymentMethod = v;
    var labels = view.querySelectorAll('.pzdl-method');
    for (var i = 0; i < labels.length; i++) {
      var input = labels[i].querySelector('input[name="pzdl-method"]');
      labels[i].classList.toggle('is-checked', !!input && input.value === v);
    }
  }

  function onOverlayInput(e) {
    var t = e.target;
    if (t && t.id === 'pzdl-email' && t.classList.contains('is-invalid') && isValidEmail(t.value)) {
      clearEmailError();
    }
  }

  function onDocumentClickCapture(e) {
    if (e.defaultPrevented) return;
    if (typeof e.button === 'number' && e.button !== 0) return;
    var target = e.target;
    if (!target || target.nodeType !== 1) {
      target = target && target.parentElement ? target.parentElement : null;
    }
    if (!target || !target.closest) return;
    if (target.closest('.pzdl-overlay')) return;

    // 1) 「我的订单」入口
    var ordersEl = target.closest('[data-orders-trigger], [data-open-orders], #cartBtn, [data-pzdl-open-orders]');
    if (ordersEl) {
      if (ordersEl.disabled || ordersEl.getAttribute('aria-disabled') === 'true') return;
      var isPageTrigger = ordersEl.matches('[data-orders-trigger], [data-open-orders]') &&
        !ordersEl.hasAttribute('data-pzdl-open-orders') && ordersEl.id !== 'cartBtn';
      e.preventDefault();
      if (!isPageTrigger) e.stopPropagation();
      if (!ui.open && !ui.busy) openOrdersPanel(ordersEl);
      return;
    }

    // 2) 购买按钮：[data-sku] 任意元素，或旧版 .buy[data-item]
    var buy = target.closest('[data-sku], .buy[data-item]');
    if (!buy) return;
    if (maintenanceOn()) {
      e.preventDefault();
      e.stopPropagation();
      toast(MAINT_TOAST, 'error');
      return;
    }
    if (buy.disabled || buy.getAttribute('aria-disabled') === 'true') return;
    if (buy.tagName === 'A') {
      var href = buy.getAttribute('href') || '';
      if (/^(?:https?:)?\/\//i.test(href)) return; // Steam 官方外链不拦截
    }
    if (buy.hasAttribute('data-sku') && !trimStr(buy.getAttribute('data-sku')) && !trimStr(buy.getAttribute('data-item'))) return;
    e.preventDefault();
    e.stopPropagation();
    handleBuyClick(buy);
  }

  function onDocumentKeydown(e) {
    if (!ui.open) return;
    var key = e.key;
    if (key === 'Escape' || key === 'Esc') {
      e.preventDefault();
      e.stopPropagation();
      if (!ui.busy) closeModal();
      return;
    }
    if (key === 'Tab') {
      var list = getSheetFocusable();
      if (!list.length) {
        e.preventDefault();
        try { sheet.focus(); } catch (err) { /* noop */ }
        return;
      }
      var first = list[0];
      var last = list[list.length - 1];
      var active = document.activeElement;
      if (!sheet.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  function onStorage(e) {
    var key = e && e.key;
    if (key === 'pz_session' || key === 'pz_users') { pollAuth(); return; }
    if (key === MAINTENANCE_KEY) {
      try {
        var trViews = ['confirm', 'pay', 'success', 'trade', 'trade-success', 'game', 'auth'];
        if (maintenanceOn() && ui.open && !ui.busy && trViews.indexOf(ui.view) >= 0) closeModal();
        refreshStore();
        if (ui.open && ui.view === 'catalog-admin') renderCatalogAdmin();
      } catch (eMT) { /* noop */ }
      return;
    }
    if (key === CATALOG_CUSTOM_KEY || key === 'pz_stock') {
      try { rebuildCatalog(); } catch (eC) { /* noop */ }
      try { refreshStore(); } catch (eC2) { /* noop */ }
      try { if (ui.open && ui.view === 'catalog-admin') renderCatalogAdmin(); } catch (eC3) { /* noop */ }
      return;
    }
    if (key === VEHICLES_KEY || key === DELIVERIES_KEY) {
      scheduleStoreRefresh();
      return;
    }
    if (key === TRADES_KEY || key === WALLET_KEY || key === INVENTORY_KEY || key === WALLET_LOG_KEY) {
      scheduleStoreRefresh();
      return;
    }
    if (key && key !== STORAGE_KEY) return;
    if (ui.busy) return;
    scheduleStoreRefresh();
  }

  /* ======================================================================
   * 8.5 游戏商店 · 玩家交易市场（接管 #shop）
   * ==================================================================== */

  var storeRoot = null;
  var storeTab = 'shop';
  var storeQuery = '';
  var storeCat = '全部';
  var storeVisible = 24;
  var tradeComposerType = 'sell';
  var storeBound = false;
  var storeSearchTimer = null;

  var GAME_NAME_KEY = 'pz_game_names';

  function readGameNamesMap() {
    try {
      var raw = root.localStorage.getItem(GAME_NAME_KEY);
      var v = raw ? JSON.parse(raw) : {};
      return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch (e) { return {}; }
  }
  function localGameName(email) {
    var k = trimStr(email).toLowerCase();
    if (!k) return '';
    var m = readGameNamesMap();
    return trimStr(m[k] || '').slice(0, 24);
  }
  function saveLocalGameName(email, name) {
    var k = trimStr(email).toLowerCase();
    if (!k) return;
    var m = readGameNamesMap();
    m[k] = trimStr(name).slice(0, 24);
    try { root.localStorage.setItem(GAME_NAME_KEY, JSON.stringify(m)); } catch (e) { /* noop */ }
  }

  /** 调起站点「绑定游戏角色」入口（若站点提供）；否则返回 false，由内置绑定层兜底。 */
  function openGameBindUi() {
    var a = root.PZ_AUTH;
    if (a) {
      var fns = ['openGameBind', 'openBindGame', 'bindGame', 'openCharacter', 'openGame'];
      for (var i = 0; i < fns.length; i++) {
        if (typeof a[fns[i]] === 'function') {
          try { a[fns[i]](); return true; } catch (e) { /* next */ }
        }
      }
    }
    var sels = ['[data-game-bind]', '[data-bind-game]', '#gameBindBtn', '#bindGameBtn', '#bindGame', '[data-gamebind]'];
    for (var j = 0; j < sels.length; j++) {
      var el = document.querySelector(sels[j]);
      if (el && isFocusableVisible(el)) { try { el.click(); return true; } catch (e2) { /* next */ } }
    }
    return false;
  }

  /** 要求先绑定游戏角色名；记录 afterAuth，绑定完成后自动继续购买 / 交易。 */
  function requireGameName(acct, trigger, intent) {
    hookAuth();
    intent = intent || { type: 'buy', product: ui.product || null };
    intent.trigger = trigger || ui.trigger || document.activeElement;
    intent.expiresAt = Date.now() + 5 * 60 * 1000;
    ui.afterAuth = intent;
    if (ui.open && !ui.busy) {
      var keep = ui.afterAuth;
      closeModal({ silent: true });
      ui.afterAuth = keep;
    }
    var opened = openGameBindUi();
    if (!opened) showGameGate(intent);
    toast(opened ? '请先绑定游戏角色名，绑定后会自动继续' : '请先绑定游戏角色名，绑定后继续购买');
    return false;
  }

  function gameGateHTML(intent) {
    var acct = getAccount();
    var p = intent && intent.product;
    return '' +
      '<div class="pzdl-head"><span class="pzdl-kicker"><i class="pzdl-kdot"></i>PZ SUPPLY · 收货角色</span><span class="pzdl-stepno">步骤 1 / 3</span></div>' +
      '<div class="pzdl-gate-ic" aria-hidden="true">🎮</div>' +
      '<h2 class="pzdl-title pzdl-title--center" id="pzdl-title" tabindex="-1">绑定游戏角色</h2>' +
      '<p class="pzdl-sub pzdl-sub--center">购买前需要先绑定你的 PZ 游戏角色名。付款后物品会发放到该角色旁边，并写入发货记录等待服务器同步。</p>' +
      (p ? '<div class="pzdl-product">' + pIcon(p, 'lg') + '<div class="pzdl-pbody"><div class="pzdl-pname">' + esc(p.name) + '</div><div class="pzdl-ptag">' + esc(p.tag || '') + '</div><p class="pzdl-pdesc">' + formatPrice(p.price) + ' · 游戏货币</p></div></div>' : '') +
      '<div class="pzdl-field"><label class="pzdl-label" for="pzdl-game-name">游戏角色名（游戏内名字）</label>' +
        '<input class="pzdl-input" id="pzdl-game-name" name="gameName" type="text" maxlength="24" autocomplete="off" spellcheck="false" placeholder="例如：养老鼠的小皮" value="' + esc(acct.gameName || '') + '" aria-describedby="pzdl-game-help">' +
        '<p class="pzdl-help" id="pzdl-game-help">角色名会绑定到当前账号（' + esc(acct.email || '本机玩家') + '）；订单、发货记录、玩家交易与「我的背包」都会显示该角色。绑定后可在账号菜单修改。</p>' +
      '</div>' +
      '<div class="pzdl-demo">' + iconSvg('info', 15) + '<span><strong>发货说明</strong> · 不会真的连接游戏服务器；保存后显示「待发放 / 等待服务器同步」。</span></div>' +
      '<div class="pzdl-actions">' +
        '<button type="button" class="pzdl-btn pzdl-btn--primary pzdl-btn--block" data-pzdl-action="save-game-name">保存并继续</button>' +
        '<button type="button" class="pzdl-btn pzdl-btn--ghost pzdl-btn--block" data-pzdl-action="finish">稍后再说</button>' +
      '</div>' +
      '<p class="pzdl-fine">一个账号对应一个收货角色；绑定后可在页面账号菜单中修改。</p>';
  }

  function showGameGate(intent) {
    ensureUiNodes();
    if (!ui.open) ui.trigger = (intent && intent.trigger) || document.activeElement;
    if (intent) ui.afterAuth = intent;
    ui.view = 'game';
    sheet.classList.remove('pzdl-sheet--wide');
    sheet.setAttribute('aria-busy', 'false');
    closeBtn.disabled = false;
    closeBtn.removeAttribute('aria-disabled');
    view.innerHTML = gameGateHTML(intent || {});
    markViewEnter(ui.view);
    view.scrollTop = 0;
    showOverlay();
    focusSoon('#pzdl-game-name', 70);
  }

  function saveGameNameFromGate() {
    if (ui.busy || ui.view !== 'game') return;
    var input = view.querySelector('#pzdl-game-name');
    var name = trimStr(input ? input.value : '').slice(0, 24);
    if (!name) {
      toast('请输入游戏角色名（1–24 个字符）。', 'error');
      if (input) { try { input.focus(); } catch (e) { /* noop */ } }
      return;
    }
    var acct = getAccount();
    saveLocalGameName(acct.email || acct.key, name);
    var intent = ui.afterAuth;
    ui.afterAuth = null;
    try { authSig = authSigOf(getAuthState()); } catch (e) { /* noop */ }
    toast('已绑定游戏角色：' + name);
    refreshStore();
    if (intent && intent.type === 'trade' && intent.listingId) openTradeConfirm(intent.listingId, intent.trigger || null);
    else if (intent && intent.type === 'buy' && intent.product) openConfirm(intent.product, { trigger: intent.trigger || null });
    else { refreshStore(); closeModal(); }
  }

  var storeServer = '';

  function loadStoredServer() {
    try { return normalizeServer(root.localStorage.getItem(SERVER_STORAGE_KEY) || ''); } catch (e) { return ''; }
  }
  function saveStoredServer(v) {
    try {
      var sv = normalizeServer(v);
      if (sv) root.localStorage.setItem(SERVER_STORAGE_KEY, sv);
      else root.localStorage.removeItem(SERVER_STORAGE_KEY);
    } catch (e) { /* noop */ }
  }
  function setStoreServer(v) {
    var sv = normalizeServer(v);
    if (!sv) return;
    storeServer = sv;
    saveStoredServer(sv);
    refreshStore();
    var info = serverInfo(sv);
    toast('已切换到 ' + info.name + '（' + info.en + '）');
  }

  /** 未选择服务器时的提示：toast 文案「请先选择要购买的服务器」+ 滚动/高亮服务器切换控件。 */
  function requireServer(message) {
    if (normalizeServer(storeServer)) return true;
    toast(message || '请先选择要购买的服务器', 'error');
    try {
      var bar = storeRoot && storeRoot.querySelector('.pzdl-gs-serverbar');
      if (bar) {
        bar.classList.add('is-attention');
        setTimeout(function () { if (bar.isConnected) bar.classList.remove('is-attention'); }, 1800);
        var y = bar.getBoundingClientRect().top + window.scrollY - 90;
        window.scrollTo(0, Math.max(0, y));
        var first = bar.querySelector('[data-pzdl-server]');
        if (first) first.focus({ preventScroll: true });
      }
    } catch (e) { /* noop */ }
    return false;
  }

  function serverGateHTML(where) {
    return '<div class="pzdl-gs-empty pzdl-gs-servergate"><span class="pzdl-gs-bigemoji" aria-hidden="true">🖥️</span><h3>请先选择服务器</h3><p>「' + esc(where) + '」按服务器分开显示。请先在商店顶部选择「宝贝一服」或「血十字二服」，再查看与交易。</p><small class="pzdl-gs-gateen">SELECT A SERVER FIRST</small></div>';
  }

  function serverSwitchHTML() {
    var cur = normalizeServer(storeServer);
    var btns = SERVERS.map(function (sv) {
      return '<button type="button" role="radio" aria-checked="' + (cur === sv.id ? 'true' : 'false') + '" class="pzdl-gs-server' + (cur === sv.id ? ' is-active' : '') + '" data-pzdl-server="' + sv.id + '"><b>' + esc(sv.name) + '</b><small>' + esc(sv.en) + '</small></button>';
    }).join('');
    var info = serverInfo(cur);
    return '<div class="pzdl-gs-serverbar' + (cur ? '' : ' is-unset') + '" data-pzdl-serverbar>' +
      '<span class="pzdl-gs-serverlabel">游戏服务器 <small>选择服务器</small></span>' +
      '<div class="pzdl-gs-servers" role="radiogroup" aria-label="选择要购买的游戏服务器">' + btns + '</div>' +
      '<span class="pzdl-gs-svstatus' + (cur ? '' : ' is-warn') + '">' + (cur
        ? '当前服务器：<b>' + esc(info.name) + '</b> <small>' + esc(info.en) + '</small>'
        : '请先选择服务器') + '</span>' +
    '</div>';
  }

  function getAccount() {
    var a = getAuthState();
    if (a.enabled) {
      if (!a.email) return { enabled: true, loggedIn: false, email: '', name: '', key: '', guest: false, gameName: '' };
      return { enabled: true, loggedIn: true, email: a.email, name: a.nickname || a.email.split('@')[0], key: a.email.toLowerCase(), guest: false, gameName: a.gameName || localGameName(a.email) || '' };
    }
    return { enabled: false, loggedIn: true, email: '', name: '本机玩家', key: 'guest@local', guest: true, gameName: '' };
  }

  function coinBalance(acct) {
    if (!acct || !acct.loggedIn || !acct.key || !normalizeServer(storeServer)) return 0;
    try { return getCore().getWallet(acct.key, storeServer).balance; } catch (e) { return 0; }
  }

  function isApiOnlyPage() {
    try {
      if (root.PZ_SHOP_API_ONLY === true) return true;
      if (typeof location !== 'undefined' && /terminal/i.test(location.pathname || '')) return true;
      if (typeof document !== 'undefined') {
        var de = document.documentElement, bd = document.body;
        if ((de && de.hasAttribute('data-pz-api-only')) || (bd && bd.hasAttribute('data-pz-api-only'))) return true;
      }
    } catch (eAO) { /* noop */ }
    return false;
  }

  function ensureStore() {
    if (isApiOnlyPage()) return null;
    if (storeRoot && document.documentElement.contains(storeRoot)) return storeRoot;
    var mount = document.querySelector('[data-shop]') || document.getElementById('shop');
    if (!mount) {
      mount = document.createElement('section');
      mount.id = 'shop';
      mount.className = 'pzdl-gs-host pzdl-gs-section';
      mount.setAttribute('data-shop', '');
      mount.setAttribute('data-pzdl-store-mount', '1');
      var footer = document.querySelector('footer, [role="contentinfo"]');
      if (footer && footer.parentNode) footer.parentNode.insertBefore(mount, footer);
      else (document.querySelector('main') || document.body).appendChild(mount);
    } else {
      Array.prototype.slice.call(mount.children).forEach(function (el) {
        if (el !== storeRoot) {
          el.classList.add('pzdl-legacy-hidden');
        try { el.innerHTML = ''; } catch (eClear) { /* noop */ }
          el.setAttribute('aria-hidden', 'true');
        }
      });
      mount.classList.add('pzdl-gs-host');
    }
    mount.setAttribute('aria-labelledby', 'pzdl-gs-title');
    var root = document.createElement('div');
    root.id = 'pzdl-store-root';
    root.className = 'pzdl-gs';
    root.setAttribute('data-pzdl-store', '1');
    root.setAttribute('data-pzdl', 'store');
    mount.appendChild(root);
    storeRoot = root;
    if (!storeBound) {
      storeBound = true;
      root.addEventListener('click', onStoreClick);
      root.addEventListener('submit', onStoreSubmit);
      root.addEventListener('input', onStoreInput);
    }
    renderStore();
    return root;
  }

  function refreshStore() {
    if (!storeRoot) return;
    if (ui.busy) return;
    if (!document.documentElement.contains(storeRoot)) { storeRoot = null; lastStoreHTML = ''; ensureStore(); return; }
    renderStore();
    try { injectAdminCatalogButton(); } catch (eIC) { /* noop */ }
  }

  /** storage 事件 / 批量写入合并：短时间多次通知只刷新一次，内容没变时 renderStore 会直接跳过。 */
  function scheduleStoreRefresh(delay) {
    if (ui.busy) return;
    if (storeRefreshTimer) return;
    storeRefreshTimer = setTimeout(function () {
      storeRefreshTimer = null;
      try { refreshStore(); } catch (eR) { /* noop */ }
      try { if (ui.open && ui.view === 'orders') updateOrdersResults(); } catch (eO) { /* noop */ }
      try { updateDock(); } catch (eD) { /* noop */ }
    }, delay == null ? 90 : delay);
  }

  function renderStore() {
    if (!storeRoot) return;
    var acct = getAccount();
    var core = getCore();
    var srv = normalizeServer(storeServer);
    var trades = [];
    if (srv) { try { trades = core.listTrades(srv); } catch (e) { /* noop */ } }
    var bag = (acct.loggedIn && srv) ? core.getInventory(acct.key, srv) : [];
    var mine = (acct.loggedIn && srv) ? core.myTrades(acct.key, srv) : [];
    var wallet = { balance: (acct.loggedIn && srv) ? coinBalance(acct) : 0, server: srv };
    var openCount = trades.filter(function (t) { return t.status === 'open'; }).length;
    var ordersCount = scopedOrders('').length;
    var html = storeShellHTML({ acct: acct, wallet: wallet, trades: trades, bag: bag, mine: mine, openCount: openCount, ordersCount: ordersCount, server: srv });
    if (html === lastStoreHTML && storeRoot.firstChild) return;
    lastStoreHTML = html;
    storeRoot.innerHTML = html;
  }

  function storeTabButton(id, label, count, active) {
    return '<button type="button" role="tab" id="pzdl-gs-tab-' + id + '" aria-selected="' + (active ? 'true' : 'false') + '" aria-controls="pzdl-gs-panel" class="pzdl-gs-tab' + (active ? ' is-active' : '') + '" data-pzdl-tab="' + id + '">' + label +
      (count != null ? '<span class="pzdl-gs-tabcnt">' + count + '</span>' : '') + '</button>';
  }

  function maintenanceBannerHTML() {
    if (!maintenanceOn()) return '';
    return '<div class="pzdl-gs-maint" role="status" aria-live="polite" data-pzdl-maint><div class="pzdl-gs-maintmain"><b>🛠 游戏商店维护中</b><span> · 货币体系升级中，暂不开放买卖，敬请期待</span></div><small>商城维护 · 货币体系升级中，暂停买卖与交易。</small></div>';
  }

  function storeShellHTML(v) {
    var acct = v.acct;
    var avatar = acct.loggedIn ? esc((acct.name || acct.email || '玩').slice(0, 1).toUpperCase()) : '?';
    var userHtml = '<div class="pzdl-gs-user"><span class="pzdl-gs-avatar" aria-hidden="true">' + avatar + '</span><div>' +
      '<small>' + (acct.loggedIn ? '当前玩家' : '尚未登录') + '</small><b>' + (acct.loggedIn ? esc(acct.name || '玩家') : '登录后交易') + '</b>' +
      (acct.loggedIn && acct.email ? '<em>' + esc(acct.email) + '</em>' : '') + '</div>' +
      (!acct.loggedIn ? '<button type="button" class="pzdl-gs-login" data-pzdl-store-action="login">登录 / 注册</button>' : '') + '</div>';
    var claimedNow = false;
    if (acct.loggedIn && acct.key) { try { claimedNow = getCore().isWalletClaimed(acct.key); } catch (eClaim) { claimedNow = false; } }
    var walletHtml = '<div class="pzdl-gs-wallet" aria-label="鼠币余额"><span class="pzdl-gs-coin" aria-hidden="true">🪙</span><div><small>鼠币余额 · 游戏货币' + (v.server ? ' · ' + esc(serverNameOf(v.server)) : '') + '</small><b>' + (acct.loggedIn ? (v.server ? v.wallet.balance + ' 鼠币' : '请先选择服务器') : '登录后查看') + '</b></div>' +
      (acct.loggedIn && v.server ? (claimedNow
        ? '<button type="button" class="pzdl-gs-topup is-claimed" data-pzdl-store-action="topup" aria-disabled="true" title="今日已领（50/50），明天再来">今日已领</button>'
        : '<button type="button" class="pzdl-gs-topup' + (maintenanceOn() ? ' is-maint' : '') + '" data-pzdl-store-action="topup"' + (maintenanceOn() ? ' aria-disabled="true" title="维护期间暂停领取鼠币"' : '') + '>每日领取 50 鼠币</button>') : '') + '</div>';
    var tab = storeTab;
    if (tab === 'mine' && acct.loggedIn && !v.mine.length) tab = 'mine';
    var body;
    if (tab === 'market') body = storeMarketHTML(acct, v);
    else if (tab === 'bag') body = storeBagHTML(acct, v);
    else if (tab === 'mine') body = storeMineHTML(acct, v);
    else body = storeShopHTML();
    return '' +
      '<div class="pzdl-gs-head">' +
        '<div class="pzdl-gs-headcopy">' +
          '<p class="pzdl-gs-kicker">补给站 · 玩家自营</p>' +
          '<h2 class="pzdl-gs-title" id="pzdl-gs-title">游戏商店 <span class="pzdl-gs-dot">·</span> 玩家交易</h2>' +
          '<p class="pzdl-gs-lead">用鼠币（游戏货币）补给游戏内物资，也能和其他玩家挂单买卖。</p>' +
        '</div>' +
        '<div class="pzdl-gs-accountbox">' + userHtml + walletHtml +
          '<button type="button" class="pzdl-gs-ordersbtn" data-orders-trigger>我的订单' + (v.ordersCount ? ' · ' + v.ordersCount : '') + '</button>' +
        '</div>' +
      '</div>' +
      maintenanceBannerHTML() +
      serverSwitchHTML() +
      '<nav class="pzdl-gs-tabs" role="tablist" aria-label="游戏商店与玩家交易">' +
        storeTabButton('shop', '游戏商店', CATALOG.length, tab === 'shop') +
        storeTabButton('market', '玩家交易', v.openCount, tab === 'market') +
        storeTabButton('bag', '我的背包', acct.loggedIn ? v.bag.reduce(function (n, it) { return n + it.qty; }, 0) : null, tab === 'bag') +
        storeTabButton('mine', '我的挂单', acct.loggedIn ? v.mine.length : null, tab === 'mine') +
      '</nav>' +
      '<div class="pzdl-gs-panel" id="pzdl-gs-panel" role="tabpanel" aria-labelledby="pzdl-gs-tab-' + tab + '">' + body + '</div>' +
      '<p class="pzdl-gs-note">说明：鼠币为游戏货币，仅在本站内使用；购买、发码、交易与发货记录保存在本机浏览器，游戏内到账以服务器同步为准，不涉及真实货币交易。玩家交易订单与购买订单都写入 pz_orders，管理员可在管理面板查看全部订单。</p>';
  }

  function shopFiltered() {
    var q = trimStr(storeQuery).toLowerCase();
    var tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    return CATALOG.filter(function (p) {
      if (storeCat !== '全部' && p.cat !== storeCat) return false;
      if (!tokens.length) return true;
      var hay = p._search || '';
      for (var i = 0; i < tokens.length; i++) if (hay.indexOf(tokens[i]) < 0) return false;
      return true;
    });
  }

  /** 结果计数行：中文 / 英文按当前语言直接生成。 */
  function shopCountLine(total, shown, cat, query) {
    if (pzIsEn()) {
      var en = [];
      if (cat && cat !== '全部') en.push('Category “' + (PZ_EN_TEXT[cat] || cat) + '”');
      if (query) en.push('search “' + query + '”');
      return 'Found ' + total + ' items' + (en.length ? ' · ' + en.join(' + ') : '') + ' · showing ' + shown + (total > shown ? ' — click “Load more” to continue' : '');
    }
    var bits = [];
    if (cat && cat !== '全部') bits.push('分类「' + cat + '」');
    if (query) bits.push('搜索「' + query + '」');
    return '找到 ' + total + ' 件' + (bits.length ? ' · ' + bits.join(' + ') : '') + ' · 已显示 ' + shown + ' 件' + (total > shown ? '，点「加载更多」继续' : '');
  }

  function shopResultsHTML() {
    var list = shopFiltered();
    var shown = list.slice(0, storeVisible);
    if (!list.length) {
      return '<div class="pzdl-gs-empty"><span class="pzdl-gs-bigemoji" aria-hidden="true">🔎</span><h3>' + (pzIsEn() ? 'No matching items' : '没有找到匹配的物品') + '</h3><p>' + (pzIsEn() ? 'Try another keyword, or clear the search / category filter (currently ' + CATALOG.length + ' items in the store).' : '换个关键词，或清空搜索 / 分类筛选（当前共 ' + CATALOG.length + ' 件）。') + '</p><button type="button" class="pzdl-gs-buy" data-pzdl-store-action="clear-filter">' + (pzIsEn() ? 'Clear search & filter' : '清空搜索与筛选') + '</button></div>';
    }
    var cards = shown.map(function (p) {
      var left = null;
      try { left = getCore().getStock(p.sku); } catch (e) { left = p.stock; }
      var sold = left != null && left <= 0;
      var stockLabel = left == null ? '库存充足' : (sold ? '已售罄' : (left >= 100 ? '库存充足' : '仅剩 ' + left + ' 件'));
      return '<article class="pzdl-gs-card" data-pzdl-card="' + esc(p.sku) + '">' +
        '<div class="pzdl-gs-cardtop"><span class="pzdl-gs-emoji" aria-hidden="true">' + esc(p.emoji || '📦') + '</span><span class="pzdl-gs-cat">' + esc(p.cat || '') + '</span></div>' +
        '<h3 class="pzdl-gs-name">' + esc(p.name) + '</h3>' +
        '<p class="pzdl-gs-desc">' + esc(p.desc || '') + '</p>' +
        '<div class="pzdl-gs-cardfoot">' +
          '<div class="pzdl-gs-price"><b>' + p.price + '</b><span>鼠币</span><small>游戏货币 · ' + stockLabel + '</small></div>' +
          (sold
            ? '<button type="button" class="pzdl-gs-buy pzdl-gs-buy--off" disabled>已售罄</button>'
            : '<button type="button" class="pzdl-gs-buy buy' + (maintenanceOn() ? ' is-maint' : '') + '" data-sku="' + esc(p.sku) + '" data-item="' + esc(p.name) + '"' + (maintenanceOn() ? ' aria-disabled="true" title="游戏商店维护中，暂不开放购买"' : '') + '>立即购买</button>') +
        '</div>' +
      '</article>';
    }).join('');
    var more = list.length > shown.length
      ? '<div class="pzdl-gs-morewrap"><button type="button" class="pzdl-gs-more" data-pzdl-store-action="more">加载更多（还有 ' + (list.length - shown.length) + ' 件）</button></div>'
      : '';
    return '<div class="pzdl-gs-grid">' + cards + '</div>' + more + '<p class="pzdl-gs-count" aria-live="polite">' + esc(shopCountLine(list.length, shown.length, storeCat, storeQuery)) + '</p>';
  }

  function renderShopResultsOnly() {
    if (!storeRoot) return;
    var el = storeRoot.querySelector('#pzdl-gs-results');
    if (el) el.innerHTML = shopResultsHTML();
    lastStoreHTML = '';
  }

  function storeShopHTML() {
    var cats = ['全部'];
    var counts = { '全部': CATALOG.length };
    CATALOG.forEach(function (p) {
      var c = p.cat || '其他';
      if (cats.indexOf(c) < 0) cats.push(c);
      counts[c] = (counts[c] || 0) + 1;
    });
    var total = CATALOG.length;
    var allCount = 0;
    try { allCount = Array.isArray(root.PZ_ITEMS_ALL) ? root.PZ_ITEMS_ALL.length : 0; } catch (e) { allCount = 0; }
    var note = allCount ? (pzIsEn()
      ? 'Full library: ' + allCount + ' game items + ' + (total - allCount) + ' featured in-store items (' + total + ' total). '
      : '已收录全量 ' + allCount + ' 件游戏物品 + 本站精选 ' + (total - allCount) + ' 件，共 ' + total + ' 件。') : '';
    note += pzIsEn()
      ? 'All wallets hold 3,000 Ratcoins; claim 50 coins once per day. '
      : '所有钱包统一为 3000 鼠币，每日可领一次 50 鼠币。';
    var ph = pzIsEn() ? ('Search ' + total + ' items: name / category / game ID…') : ('搜索 ' + total + ' 件物品：名称 / 分类 / 游戏ID…');
    return '<div class="pzdl-gs-shophead"><h3>游戏物资与车辆 <span class="pzdl-gs-shopcount">' + total + ' 件</span></h3><p>' + esc(note) + (pzIsEn() ? 'Purchases are delivered to your Backpack or registered vehicles; codes are issued as PZ-XXXX-XXXX. Default stock is plentiful (999) and editable by admins.' : '购买后自动发放到角色「我的背包」或名下车辆；兑换码商品自动发 PZ-XXXX-XXXX。库存默认充足（999），管理员可改。') + '</p><p class="pzdl-gs-adultnote">' + (pzIsEn() ? '18+ virtual items — for entertainment only.' : '18+ 虚拟道具，仅供娱乐') + '</p></div>' +
      '<div class="pzdl-gs-tools"><div class="pzdl-gs-search"><span aria-hidden="true">🔎</span><input id="pzdl-gs-search" type="search" placeholder="' + esc(ph) + '" value="' + esc(storeQuery) + '" aria-label="' + (pzIsEn() ? 'Search game items' : '搜索游戏物品') + '" autocomplete="off" maxlength="80" enterkeyhint="search"><button type="button" class="pzdl-gs-searchclear" data-pzdl-store-action="clear-search" aria-label="' + (pzIsEn() ? 'Clear search' : '清空搜索') + '" title="' + (pzIsEn() ? 'Clear search' : '清空搜索') + '">✕</button></div></div>' +
      '<div class="pzdl-gs-chips" role="group" aria-label="按分类筛选">' + cats.map(function (c) {
        return '<button type="button" class="pzdl-gs-chip' + (storeCat === c ? ' is-active' : '') + '" data-pzdl-cat="' + esc(c) + '" aria-pressed="' + (storeCat === c ? 'true' : 'false') + '">' + esc(c) + ' <span class="pzdl-gs-chipcnt">' + (counts[c] || 0) + '</span></button>';
      }).join('') + '</div>' +
      (storeCat === '娱乐' ? '<div class="pzdl-gs-entbanner" role="note">' + (pzIsEn() ? '🎸 Apocalypse or not — bring your banjo, guitar, comics and board games, and have some fun in the shelter!' : '🎸 末日也要娱乐：带上你的班卓琴、吉他、漫画和桌游，在避难所里也能找点乐子！') + '</div>' : '') +
      (normalizeServer(storeServer) ? '' : '<div class="pzdl-gs-svnotice" role="status"><b>请先选择服务器</b><span>购买前请先在顶部选择「宝贝一服」或「血十字二服」；未选择时无法购买。</span></div>') +
      '<div id="pzdl-gs-results">' + shopResultsHTML() + '</div>';
  }

  function tradeTypeBadge(type) {
    return type === 'buy'
      ? '<span class="pzdl-gs-type pzdl-gs-type--buy">求购</span>'
      : '<span class="pzdl-gs-type pzdl-gs-type--sell">出售</span>';
  }

  function listingCardHTML(t, acct, opts) {
    opts = opts || {};
    var own = acct.loggedIn && String(t.ownerEmail || '').toLowerCase() === acct.key;
    var ownerName = t.ownerName || String(t.ownerEmail || '').split('@')[0] || '玩家';
    var ownerShort = String(t.ownerEmail || '').split('@')[0];
    var foot = '';
    if (t.status === 'open') {
      if (own) foot = '<span class="pzdl-gs-ownchip">我的挂单</span>';
      else foot = '<button type="button" class="pzdl-gs-tradebtn' + (maintenanceOn() ? ' is-maint' : '') + '" data-pzdl-store-action="trade" data-pzdl-trade-id="' + esc(t.id) + '"' + (maintenanceOn() ? ' aria-disabled="true" title="游戏商店维护中，暂不开放买卖"' : '') + '>' + (t.type === 'sell' ? '购买' : '接单') + '</button>';
    } else if (t.status === 'completed') {
      foot = '<span class="pzdl-gs-ownchip">已成交 · ' + esc(t.buyerGameName || t.buyerName || t.buyerEmail || '买家') + ' → ' + esc(t.sellerGameName || t.sellerName || t.sellerEmail || '卖家') + '</span>';
    }
    var extra = '';
    if (opts.allowDelete && own) extra = '<button type="button" class="pzdl-gs-del" data-pzdl-store-action="delete-trade" data-pzdl-trade-id="' + esc(t.id) + '">删除</button>';
    var noteHtml = t.note ? '<p class="pzdl-gs-lnote">' + esc(t.note) + '</p>' : '';
    var gid = (t.server ? '<span>服务器：<b>' + esc(serverNameOf(t.server)) + '</b></span>' : '') + (t.gameId ? '<span>游戏 ID：' + esc(t.gameId) + '</span>' : '') + (t.ownerGameName ? '<span>角色：<b>' + esc(t.ownerGameName) + '</b></span>' : '');
    return '<article class="pzdl-gs-listing" data-pzdl-trade-card="' + esc(t.id) + '">' +
      '<div class="pzdl-gs-ltop">' + tradeTypeBadge(t.type) + '<span class="pzdl-gs-lid">' + esc(t.id) + '</span>' +
        (t.status === 'completed' ? '<span class="pzdl-gs-ownchip">已成交</span>' : '') +
        '<span class="pzdl-gs-ltime">' + esc(formatDateTime(t.createdAt)) + '</span></div>' +
      '<div class="pzdl-gs-lmain"><span class="pzdl-gs-lemoji" aria-hidden="true">' + esc(t.emoji || '📦') + '</span>' +
        '<h4 class="pzdl-gs-lname">' + esc(t.itemName) + '</h4><span class="pzdl-gs-lqty">× ' + t.qty + '</span></div>' +
      '<div class="pzdl-gs-lprice"><span>单价 <b>' + t.unitPrice + '</b> 鼠币</span><span>合计 <b>' + t.total + '</b> 鼠币 <small>游戏货币</small></span></div>' +
      '<div class="pzdl-gs-lmeta"><span>' + (t.type === 'sell' ? '卖家' : '求购者') + '：<b>' + esc(ownerName) + '</b>' + (own ? '（我）' : '') + (ownerShort && ownerShort !== ownerName ? ' · ' + esc(ownerShort) : '') + '</span>' + gid + '</div>' +
      noteHtml +
      '<div class="pzdl-gs-lfoot"><span class="pzdl-gs-owner">' + (t.type === 'sell' ? '卖家' : '求购者') + '：<b>' + esc(ownerName) + '</b>' + (own ? '（我）' : '') + '</span><span style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">' + extra + foot + '</span></div>' +
    '</article>';
  }

  function storeMarketHTML(acct, v) {
    if (!normalizeServer(storeServer)) return serverGateHTML('玩家交易');
    var srvInfo = serverInfo(storeServer);
    var formHtml;
    var mt = maintenanceOn();
    if (mt) {
      formHtml = '<div class="pzdl-gs-maintcard" role="status"><span class="pzdl-gs-bigemoji" aria-hidden="true">🛠</span><h3>玩家交易维护中</h3><p>货币体系升级中，暂不开放发布挂单、购买与接单；已有挂单可继续查看，维护结束后恢复。</p><small>PLAYER MARKET PAUSED · Currency system upgrade in progress.</small></div>';
    } else if (!acct.loggedIn) {
      formHtml = '<div class="pzdl-gs-loginbox"><span class="pzdl-gs-bigemoji" aria-hidden="true">🔐</span><h3>登录后发布挂单</h3><p>用邮箱登录后，就能出售或求购 PZ 游戏物品；成交时鼠币自动结算。</p><button type="button" class="pzdl-gs-buy" data-pzdl-store-action="login">登录 / 注册</button></div>';
    } else {
      var options = CATALOG.map(function (p) {
        return '<option value="' + esc(p.sku) + '">' + esc((p.emoji || '📦') + ' ' + p.name) + '</option>';
      }).join('');
      var seg = '<div class="pzdl-gs-segwrap" role="group" aria-label="挂单类型">' +
        '<button type="button" class="pzdl-gs-seg' + (tradeComposerType !== 'buy' ? ' is-active' : '') + '" data-pzdl-trade-type="sell" aria-pressed="' + (tradeComposerType !== 'buy' ? 'true' : 'false') + '">出售</button>' +
        '<button type="button" class="pzdl-gs-seg' + (tradeComposerType === 'buy' ? ' is-active' : '') + '" data-pzdl-trade-type="buy" aria-pressed="' + (tradeComposerType === 'buy' ? 'true' : 'false') + '">求购</button>' +
      '</div>';
      formHtml = '<form class="pzdl-gs-form" id="pzdl-trade-form" novalidate>' + seg +
        '<div class="pzdl-gs-field"><label for="pzdl-tr-item">物品</label><select id="pzdl-tr-item" name="item">' + options + '</select></div>' +
        '<div class="pzdl-gs-row2"><div class="pzdl-gs-field"><label for="pzdl-tr-qty">数量</label><input id="pzdl-tr-qty" name="qty" type="number" inputmode="numeric" min="1" max="99" step="1" value="1" required></div>' +
        '<div class="pzdl-gs-field"><label for="pzdl-tr-price">单价（鼠币）</label><input id="pzdl-tr-price" name="price" type="number" inputmode="numeric" min="1" max="99999" step="1" value="20" required></div></div>' +
        '<div class="pzdl-gs-field"><label for="pzdl-tr-gameid">游戏 ID / 昵称（选填）</label><input id="pzdl-tr-gameid" name="gameId" type="text" maxlength="40" placeholder="方便对方在游戏里找到你" value="' + esc(acct.name || '') + '"></div>' +
        '<div class="pzdl-gs-field"><label for="pzdl-tr-note">备注（选填）</label><input id="pzdl-tr-note" name="note" type="text" maxlength="100" placeholder="交易时间、地点或方式…"></div>' +
        '<button type="submit" class="pzdl-gs-apply">发布' + (tradeComposerType === 'buy' ? '求购' : '出售') + '挂单</button>' +
        '<p class="pzdl-gs-formnote">发布到：<b>' + esc(srvInfo.name) + '</b> <small>' + esc(srvInfo.en) + '</small> · 出售单发布时从背包预占数量，删除未成交挂单会返还；求购单接单时校验并扣减接单者背包。成交后自动扣/加鼠币并写入订单。</p>' +
      '</form>';
    }
    var open = v.trades.filter(function (t) { return t.status === 'open'; });
    var done = v.trades.filter(function (t) { return t.status === 'completed'; }).slice(0, 6);
    var list = open.length ? open.map(function (t) { return listingCardHTML(t, acct); }).join('') : '<div class="pzdl-gs-empty"><span class="pzdl-gs-bigemoji" aria-hidden="true">🏷️</span><h3>还没有玩家挂单</h3><p>来发布第一笔出售或求购吧，其他玩家就能看到并购买 / 接单。</p></div>';
    var doneHtml = done.length ? '<div class="pzdl-gs-done"><h4>最近成交</h4><div class="pzdl-gs-list">' + done.map(function (t) { return listingCardHTML(t, acct); }).join('') + '</div></div>' : '';
    return '<div class="pzdl-gs-market">' +
      '<aside class="pzdl-gs-compose"><h3>' + (mt ? '玩家交易维护中' : '发布出售 / 求购') + '</h3>' + formHtml + '</aside>' +
      '<div class="pzdl-gs-listings"><div class="pzdl-gs-listhead"><h3>全部玩家挂单 <span>' + open.length + '</span> <em class="pzdl-gs-srvpill">' + esc(srvInfo.name) + ' · ' + esc(srvInfo.en) + '</em></h3><p>' + (mt ? '维护期间仅可浏览挂单；购买、接单与发布挂单暂停开放。' : '仅显示「' + esc(srvInfo.name) + '」的挂单；出售单点「购买」，求购单点「接单」，成交后鼠币自动结算并记录。') + '</p></div>' +
        (mt ? '<div class="pzdl-gs-maintnote">🛠 维护期间只能浏览挂单，暂不能购买或接单。</div>' : '') +
        '<div class="pzdl-gs-list">' + list + '</div>' + doneHtml + '</div>' +
    '</div>';
  }

  function storeBagHTML(acct, v) {
    if (!normalizeServer(storeServer)) return serverGateHTML('我的背包');
    var srvInfo = serverInfo(storeServer);
    if (!acct.loggedIn) {
      return '<div class="pzdl-gs-empty"><span class="pzdl-gs-bigemoji" aria-hidden="true">🔐</span><h3>登录后查看「我的背包」</h3><p>用邮箱登录后，这里会显示你购买与交易得到的 PZ 游戏物品，以及角色名下车辆。</p><button type="button" class="pzdl-gs-buy" data-pzdl-store-action="login">登录 / 注册</button></div>';
    }
    var items = v.bag || [];
    var vehs = [];
    try {
      if (acct.gameName && root.PZVehicles) {
        vehs = root.PZVehicles.forPlayer(acct.gameName).filter(function (x) { return !x.server || normalizeServer(x.server) === normalizeServer(storeServer); });
      }
    } catch (e) { vehs = []; }
    var totalQty = items.reduce(function (n, it) { return n + it.qty; }, 0);
    if (!items.length && !vehs.length) {
      return '<div class="pzdl-gs-empty"><span class="pzdl-gs-bigemoji" aria-hidden="true">🎒</span><h3>' + esc(srvInfo.name) + ' 的背包还是空的</h3><p>去游戏商店补给几件物资，付款后会自动发放到「' + esc(srvInfo.name) + '」的角色背包或名下车辆。</p><button type="button" class="pzdl-gs-buy" data-pzdl-tab="shop">去游戏商店</button></div>';
    }
    var head = '<div class="pzdl-gs-baghead"><h3>我的背包 <em class="pzdl-gs-srvpill">' + esc(srvInfo.name) + ' · ' + esc(srvInfo.en) + '</em></h3><p>' + esc(acct.name) + '（' + esc(acct.email || '本机玩家') + '）· 服务器 <b>' + esc(srvInfo.name) + '</b> · 收货角色 <b>' + esc(acct.gameName || '未绑定') + '</b> · 共 ' + totalQty + ' 件物资 · 名下车辆 ' + vehs.length + ' 辆 · 鼠币余额 ' + v.wallet.balance + '</p></div>';
    var bagHtml = items.length
      ? '<div class="pzdl-gs-baggrid">' + items.map(function (it) {
          return '<div class="pzdl-gs-bagitem"><span class="pzdl-gs-lemoji" aria-hidden="true">' + esc(it.emoji || '📦') + '</span><div><b>' + esc(it.name) + '</b><small>游戏物品 · ' + esc(srvInfo.name) + '</small></div><span class="pzdl-gs-bagqty">×' + it.qty + '</span></div>';
        }).join('') + '</div>'
      : '<div class="pzdl-gs-bagempty">该服务器的背包里还没有游戏物品；车辆记录在下方「名下车辆」。</div>';
    var vehHtml = vehs.length
      ? '<div class="pzdl-gs-vehhead"><h4>名下车辆 <span>' + vehs.length + ' 辆</span></h4><p>包含商店购买与按角色名生成的登记车辆（车管所按玩家游戏名查询 pz_vehicles）。</p></div>' +
        '<div class="pzdl-gs-vehgrid">' + vehs.map(function (x) {
          return '<article class="pzdl-gs-vehitem" data-pzdl-vehicle="' + esc(x.plate || '') + '"><span class="pzdl-gs-lemoji" aria-hidden="true">' + esc(x.emoji || '🚗') + '</span><div class="pzdl-gs-vehinfo"><b>' + esc(x.model || '车辆') + '</b><small>车牌 <b>' + esc(x.plate || '—') + '</b> · ' + esc(x.color || '未指定') + ' · ' + esc(x.serverName || serverNameOf(x.server)) + '</small><small>状态：' + esc(x.statusLabel || '—') + ' · ' + (x.source === 'purchase' ? '<em class="pzdl-gs-vehtag is-buy">购买所得</em>' : '<em class="pzdl-gs-vehtag">登记车辆</em>') + '</small></div></article>';
        }).join('') + '</div>'
      : '';
    return head + bagHtml + vehHtml;
  }

  function storeMineHTML(acct, v) {
    if (!normalizeServer(storeServer)) return serverGateHTML('我的挂单');
    var srvInfo = serverInfo(storeServer);
    if (!acct.loggedIn) {
      return '<div class="pzdl-gs-empty"><span class="pzdl-gs-bigemoji" aria-hidden="true">🔐</span><h3>登录后查看「我的挂单」</h3><p>发布出售或求购挂单后，可以在这里查看状态并删除自己的挂单。</p><button type="button" class="pzdl-gs-buy" data-pzdl-store-action="login">登录 / 注册</button></div>';
    }
    var mine = v.mine || [];
    var mt = maintenanceOn();
    var maintNote = mt ? '<div class="pzdl-gs-maintnote">🛠 维护期间暂不能发布新挂单；已有挂单可以删除，维护结束后恢复发布。</div>' : '';
    if (!mine.length) {
      return maintNote + '<div class="pzdl-gs-empty"><span class="pzdl-gs-bigemoji" aria-hidden="true">📋</span><h3>' + esc(srvInfo.name) + ' 还没有你的挂单</h3><p>' + (mt ? '维护期间暂不能发布新挂单；维护结束后可发布出售或求购。' : '去玩家交易市场发布「' + esc(srvInfo.name) + '」的出售或求购，其他玩家就能看到并成交。') + '</p><button type="button" class="pzdl-gs-buy" data-pzdl-tab="market">去玩家交易</button></div>';
    }
    return maintNote + '<div class="pzdl-gs-minebar"><h3>我的挂单 <em class="pzdl-gs-srvpill">' + esc(srvInfo.name) + ' · ' + esc(srvInfo.en) + '</em></h3><p>当前账号 ' + esc(acct.email) + ' · 服务器 <b>' + esc(srvInfo.name) + '</b> · 共 ' + mine.length + ' 条 · 可删除自己的挂单（已成交订单仍保留在「我的订单」）</p></div>' +
      '<div class="pzdl-gs-list pzdl-gs-mine">' + mine.map(function (t) { return listingCardHTML(t, acct, { allowDelete: true }); }).join('') + '</div>';
  }

  /* ---------------- 商店交互 ---------------- */

  function onStoreClick(e) {
    var t = e.target;
    var el = t && t.closest ? t.closest('[data-pzdl-tab], [data-pzdl-store-action], [data-pzdl-trade-type], [data-pzdl-cat], [data-pzdl-server]') : null;
    if (!el || !storeRoot || !storeRoot.contains(el)) return;
    if (el.hasAttribute('data-pzdl-server')) {
      setStoreServer(el.getAttribute('data-pzdl-server'));
      return;
    }
    if (el.hasAttribute('data-pzdl-cat')) {
      storeCat = el.getAttribute('data-pzdl-cat') || '全部';
      storeVisible = 24;
      renderStore();
      return;
    }
    if (el.getAttribute('data-pzdl-tab')) {
      storeTab = el.getAttribute('data-pzdl-tab');
      renderStore();
      return;
    }
    if (el.getAttribute('data-pzdl-trade-type')) {
      tradeComposerType = el.getAttribute('data-pzdl-trade-type') === 'buy' ? 'buy' : 'sell';
      renderStore();
      return;
    }
    var action = el.getAttribute('data-pzdl-store-action');
    if (action === 'more') {
      storeVisible += 24;
      renderShopResultsOnly();
    } else if (action === 'clear-filter' || action === 'clear-search') {
      if (storeSearchTimer) { clearTimeout(storeSearchTimer); storeSearchTimer = null; }
      storeQuery = '';
      if (action === 'clear-filter') storeCat = '全部';
      storeVisible = 24;
      renderStore();
      try { var siEl = document.getElementById('pzdl-gs-search'); if (siEl) siEl.focus(); } catch (eSF) { /* noop */ }
    } else if (action === 'login') {
      requestLogin({ type: 'store', trigger: el });
    } else if (action === 'topup') {
      doTopUp();
    } else if (action === 'trade') {
      openTradeConfirm(el.getAttribute('data-pzdl-trade-id'), el);
    } else if (action === 'delete-trade') {
      doDeleteTrade(el.getAttribute('data-pzdl-trade-id'));
    }
  }

  function onStoreInput(e) {
    if (e.target && e.target.id === 'pzdl-gs-search') {
      storeQuery = e.target.value || '';
      storeVisible = 24;
      if (storeSearchTimer) clearTimeout(storeSearchTimer);
      storeSearchTimer = setTimeout(function () {
        storeSearchTimer = null;
        try { renderShopResultsOnly(); } catch (e2) { /* noop */ }
      }, 110);
    }
  }

  function onStoreSubmit(e) {
    if (!e.target || e.target.id !== 'pzdl-trade-form') return;
    e.preventDefault();
    publishTrade();
  }

  function publishTrade() {
    if (maintenanceOn()) { toast(MAINT_TOAST, 'error'); return; }
    var acct = getAccount();
    if (!requireServer('请先选择要购买的服务器')) return;
    if (acct.enabled && !acct.loggedIn) { requestLogin({ type: 'store' }); return; }
    if (acct.enabled && !acct.gameName) { requireGameName(acct, null, { type: 'store' }); return; }
    var itemEl = document.getElementById('pzdl-tr-item');
    var qtyEl = document.getElementById('pzdl-tr-qty');
    var priceEl = document.getElementById('pzdl-tr-price');
    var gidEl = document.getElementById('pzdl-tr-gameid');
    var noteEl = document.getElementById('pzdl-tr-note');
    try {
      getCore().createTrade({
        email: acct.key,
        ownerName: acct.name,
        type: tradeComposerType,
        itemSku: itemEl ? itemEl.value : '',
        qty: qtyEl ? qtyEl.value : '',
        unitPrice: priceEl ? priceEl.value : '',
        gameId: gidEl ? gidEl.value : '',
        gameName: acct.gameName || '',
        server: storeServer,
        note: noteEl ? noteEl.value : ''
      });
      renderStore();
      toast(tradeComposerType === 'sell' ? ('出售挂单已发布到 ' + serverNameOf(storeServer) + ' · 已从背包预占 ' + qty + ' 件，等待其他玩家购买') : ('求购单已发布到 ' + serverNameOf(storeServer) + ' · 等待其他玩家接单（接单时校验其背包并扣减）'));
    } catch (err) {
      toast((err && err.message) || '发布失败，请检查填写内容。', 'error');
    }
  }

  function doTopUp() {
    var acct = getAccount();
    if (acct.enabled && acct.loggedIn) {
      var already = false;
      try { already = getCore().isWalletClaimed(acct.key); } catch (eClaim) { already = false; }
      if (already) { toast('今日已领（50/50），明天再来', 'error'); return; }
    }
    if (maintenanceOn()) { toast(MAINT_TOAST, 'error'); return; }
    if (!requireServer('请先选择服务器后再领取鼠币')) return;
    if (acct.enabled && !acct.loggedIn) { requestLogin({ type: 'store' }); return; }
    try {
      var r = getCore().topUp(acct.key, TOPUP_COINS, storeServer);
      refreshStore();
      toast('已为 ' + serverNameOf(storeServer) + ' 领取 ' + r.added + ' 鼠币（每日一次，游戏货币，无真实价值）');
    } catch (err) {
      try { refreshStore(); } catch (eR) { /* noop */ }
      toast((err && err.message) || '领取失败，请稍后重试。', 'error');
    }
  }

  function doDeleteTrade(listingId) {
    var acct = getAccount();
    if (acct.enabled && !acct.loggedIn) { requestLogin({ type: 'store' }); return; }
    try {
      var beforeDel = getCore().getTrade(listingId);
      getCore().deleteTrade(listingId, acct.key);
      renderStore();
      var refundQty = beforeDel && beforeDel.status === 'open' && beforeDel.type === 'sell' && beforeDel.reserved ? (Number(beforeDel.qty) || 0) : 0;
      toast(refundQty ? ('已删除挂单，已返还预占的「' + beforeDel.itemName + '」×' + refundQty + ' 到背包') : '已删除挂单');
    } catch (err) {
      toast((err && err.message) || '删除失败，请稍后重试。', 'error');
    }
  }

  function openTradeConfirm(listingId, trigger) {
    if (!listingId || ui.busy) return;
    ensureUiNodes();
    if (maintenanceOn()) { toast(MAINT_TOAST, 'error'); return; }
    if (!requireServer('请先选择要购买的服务器')) return;
    var acct = getAccount();
    if (acct.enabled && !acct.loggedIn) {
      requestLogin({ type: 'trade', listingId: listingId, trigger: trigger || document.activeElement });
      return;
    }
    if (acct.enabled && !acct.gameName) {
      requireGameName(acct, trigger || document.activeElement, { type: 'trade', listingId: listingId });
      return;
    }
    var t = getCore().getTrade(listingId);
    if (!t) { toast('这笔挂单已不存在，可能已被删除。', 'error'); refreshStore(); return; }
    if (t.status !== 'open') { toast('手慢了，这笔挂单已经成交或被删除。', 'error'); refreshStore(); return; }
    if (normalizeServer(t.server) !== normalizeServer(storeServer)) { toast('这笔挂单属于「' + serverNameOf(t.server) + '」，请先切换到对应服务器后再交易。', 'error'); refreshStore(); return; }
    if (String(t.ownerEmail || '').toLowerCase() === acct.key) { toast('不能购买或接取自己发布的挂单。', 'error'); return; }
    var wasOpen = ui.open;
    if (!wasOpen) ui.trigger = trigger || document.activeElement;
    ui.afterAuth = null;
    ui.tradeId = t.id;
    ui.orderId = null;
    ui.payError = '';
    ui.processingStage = '';
    ui.successOrder = null;
    ui.view = 'trade';
    renderTradeConfirm();
    showOverlay();
    focusSoon('#pzdl-title');
  }

  function tradeConfirmHTML() {
    var acct = getAccount();
    var t = ui.tradeId ? getCore().getTrade(ui.tradeId) : null;
    if (!t || t.status !== 'open') {
      return '<div class="pzdl-head"><span class="pzdl-kicker"><i class="pzdl-kdot"></i>PZ SUPPLY · 玩家交易</span><span class="pzdl-stepno">玩家交易</span></div>' +
        '<h2 class="pzdl-title" id="pzdl-title" tabindex="-1">挂单已失效</h2><p class="pzdl-sub">这笔挂单刚刚被其他玩家成交或删除了。回到玩家交易看看别的挂单吧。</p>' +
        '<div class="pzdl-actions"><button type="button" class="pzdl-btn pzdl-btn--primary pzdl-btn--block" data-pzdl-action="finish">知道了</button></div>';
    }
    var isSell = t.type === 'sell';
    var ownerKey = String(t.ownerEmail || '').toLowerCase();
    var ownerName = t.ownerName || ownerKey.split('@')[0];
    var wallet = getCore().getWallet(acct.key, t.server);
    var tSrv = serverInfo(t.server);
    var cost = Number(t.total) || 0;
    var iAmBuyer = isSell;
    var shortfall = iAmBuyer && wallet.balance + 1e-9 < cost ? Math.round((cost - wallet.balance) * 100) / 100 : 0;
    var after = iAmBuyer ? Math.round((wallet.balance - cost) * 100) / 100 : Math.round((wallet.balance + cost) * 100) / 100;
    var myName = acct.name || acct.key.split('@')[0];
    return '' +
      '<div class="pzdl-head"><span class="pzdl-kicker"><i class="pzdl-kdot"></i>PZ SUPPLY · 玩家交易</span><span class="pzdl-stepno">确认成交</span></div>' +
      '<h2 class="pzdl-title" id="pzdl-title" tabindex="-1">' + (isSell ? '确认购买' : '确认接单') + '</h2>' +
      '<p class="pzdl-sub">' + (isSell
        ? '你将从「' + esc(ownerName) + '」手中买下这件物品，确认后立即扣鼠币、成交并写入订单。'
        : '你将为「' + esc(ownerName) + '」的求购单供货，确认后立即收鼠币、成交并写入订单。') + '</p>' +
      (ui.payError ? '<div class="pzdl-alert" role="alert">' + iconSvg('info', 14) + '<span>' + esc(ui.payError) + '</span></div>' : '') +
      '<div class="pzdl-delivery pzdl-trade-card">' +
        '<div class="pzdl-dlabel"><span>' + (isSell ? '出售挂单' : '求购挂单') + ' · ' + esc(t.id) + '</span><span class="pzdl-dchip ' + (isSell ? 'pzdl-dchip--amber' : 'pzdl-dchip--blue') + '">' + (isSell ? '我要买' : '我要卖') + '</span></div>' +
        '<div class="pzdl-itemgot"><span class="pzdl-itemgot-emoji" aria-hidden="true">' + esc(t.emoji || '📦') + '</span><div class="pzdl-itemgot-body"><b>' + esc(t.itemName) + ' × ' + t.qty + '</b><small>发布者：' + esc(ownerName) + '（' + esc(ownerKey) + '）' + (t.gameId ? ' · 游戏 ID：' + esc(t.gameId) : '') + '</small></div></div>' +
        '<div class="pzdl-srow"><span>服务器</span><span>' + esc(tSrv.name) + ' · ' + esc(tSrv.en) + '</span></div>' +
        '<div class="pzdl-srow"><span>单价</span><span>' + t.unitPrice + ' 鼠币</span></div>' +
        '<div class="pzdl-srow"><span>数量</span><span>× ' + t.qty + '</span></div>' +
        '<div class="pzdl-srow pzdl-srow--total"><span>' + (iAmBuyer ? '我将支付' : '我将收取') + '</span><span class="pzdl-total">' + cost + ' 鼠币</span></div>' +
        (t.note ? '<p class="pzdl-note">' + iconSvg('info', 14) + '<span>备注：' + esc(t.note) + '</span></p>' : '') +
      '</div>' +
      '<div class="pzdl-walletbox"><span>我的鼠币余额</span><b>' + wallet.balance + ' 鼠币</b><span class="pzdl-walletbox-arrow">→</span><span>成交后</span><b class="' + (shortfall > 0 ? 'is-short' : '') + '">' + after + ' 鼠币</b></div>' +
      (shortfall > 0 ? '<div class="pzdl-alert" role="alert">' + iconSvg('info', 14) + '<span>你的鼠币不足，还差 ' + shortfall + ' 鼠币，无法成交。' + (walletClaimed(acct.key) ? '本账号今日已领 50 鼠币（50/50），明天再来。' : '可以先领取 50 鼠币。') + '</span></div>' : '') +
      '<p class="pzdl-roleline">服务器：<b>' + esc(tSrv.name) + '</b>（' + esc(tSrv.en) + '）· 我的收货角色：<b>' + esc(acct.gameName || '未绑定角色') + '</b>' + (t.ownerGameName ? ' · 对方角色：<b>' + esc(t.ownerGameName) + '</b>' : '') + '</p>' +
      '<div class="pzdl-demo">' + iconSvg('info', 15) + '<span><strong>成交说明</strong> · 确认后立即扣/加鼠币、把挂单标记为已成交，并生成交易订单；不会真实交付游戏物品或产生真实交易。</span></div>' +
      '<div class="pzdl-actions">' +
        (shortfall > 0
          ? (walletClaimed(acct.key)
            ? '<button type="button" class="pzdl-btn pzdl-btn--primary pzdl-btn--block is-claimed" data-pzdl-action="trade-topup" aria-disabled="true">今日已领 50 鼠币</button>'
            : '<button type="button" class="pzdl-btn pzdl-btn--primary pzdl-btn--block" data-pzdl-action="trade-topup">先领 50 鼠币</button>')
          : '<button type="button" class="pzdl-btn pzdl-btn--primary pzdl-btn--block" data-pzdl-action="confirm-trade">' + (isSell ? '确认购买' : '确认接单') + '</button>') +
        '<button type="button" class="pzdl-btn pzdl-btn--ghost pzdl-btn--block" data-pzdl-action="finish">再想想</button>' +
      '</div>' +
      '<p class="pzdl-fine">当前玩家：' + esc(myName) + '（' + esc(acct.key) + '）· 鼠币为游戏货币，无真实价值。</p>';
  }

  function renderTradeConfirm() {
    ui.view = 'trade';
    sheet.classList.remove('pzdl-sheet--wide');
    sheet.setAttribute('aria-busy', 'false');
    closeBtn.disabled = false;
    closeBtn.removeAttribute('aria-disabled');
    view.innerHTML = tradeConfirmHTML();
    markViewEnter(ui.view);
    view.scrollTop = 0;
  }

  function settleCurrentTrade(btn) {
    if (ui.busy || ui.view !== 'trade' || !ui.tradeId) return;
    if (maintenanceOn()) { toast(MAINT_TOAST, 'error'); return; }
    var acct = getAccount();
    if (acct.enabled && !acct.loggedIn) { requestLogin({ type: 'trade', listingId: ui.tradeId }); return; }
    if (!requireServer('请先选择要购买的服务器')) return;
    ui.busy = true;
    if (btn) btn.disabled = true;
    var res;
    try {
      res = getCore().settleTrade(ui.tradeId, acct.key, acct.name, acct.gameName || '', storeServer);
    } catch (err) {
      ui.busy = false;
      ui.payError = (err && err.message) || '交易没有完成，请刷新后重试。';
      if (ui.open) { renderTradeConfirm(); }
      toast('未成交：' + ui.payError, 'error');
      refreshStore();
      return;
    }
    ui.busy = false;
    ui.payError = '';
    ui.tradeResult = res;
    ui.orderId = res.order.id;
    ui.view = 'trade-success';
    renderTradeSuccess(res);
    refreshStore();
    updateDock();
    toast('交易成交 · ' + res.total + ' 鼠币已结算（' + serverNameOf(storeServer) + ' · 游戏货币）');
  }

  function tradeSuccessHTML(res) {
    var o = res.order, dv = o.delivery || {};
    var acct = getAccount();
    var isBuyer = String(res.buyer.email) === acct.key;
    var myBalance = isBuyer ? res.buyer.balance : res.seller.balance;
    return '' +
      '<div class="pzdl-success">' +
        '<div class="pzdl-check" aria-hidden="true"><svg viewBox="0 0 72 72" focusable="false"><circle cx="36" cy="36" r="32"/><path d="M22 37.5 32 47l19-22"/></svg></div>' +
        '<div class="pzdl-head pzdl-head--center"><span class="pzdl-kicker"><i class="pzdl-kdot pzdl-kdot--ok"></i>玩家交易 · 已成交</span></div>' +
        '<h2 class="pzdl-title pzdl-title--center" id="pzdl-title" tabindex="-1">交易成功</h2>' +
        '<p class="pzdl-sub pzdl-sub--center">订单 <span class="pzdl-mono">' + esc(o.id) + '</span> · ' + esc(o.createdAt ? formatDateTime(o.createdAt) : '') + ' · 服务器：' + esc(serverNameOf(o.server)) + '</p>' +
        '<div class="pzdl-delivery">' +
          '<div class="pzdl-dlabel"><span>成交回执</span><span class="pzdl-dchip pzdl-dchip--green">鼠币已结算</span></div>' +
          '<div class="pzdl-itemgot"><span class="pzdl-itemgot-emoji" aria-hidden="true">' + esc(dv.emoji || '📦') + '</span><div class="pzdl-itemgot-body"><b>' + esc(dv.itemName || '') + ' × ' + (dv.qty || 1) + '</b><small>' + (isBuyer ? '已加入你的「我的背包」' : '已从你的挂单售出') + ' · 单价 ' + (dv.unitPrice || 0) + ' / 合计 ' + res.total + ' 鼠币</small></div></div>' +
          '<div class="pzdl-srow"><span>服务器</span><span>' + esc(serverNameOf(o.server)) + ' · ' + esc(serverInfo(o.server).en) + '</span></div>' +
          '<div class="pzdl-srow"><span>买家</span><span>' + esc(res.buyer.name) + '（' + esc(res.buyer.email) + '）' + (res.buyer.gameName ? ' · 角色 ' + esc(res.buyer.gameName) : '') + '</span></div>' +
          '<div class="pzdl-srow"><span>卖家</span><span>' + esc(res.seller.name) + '（' + esc(res.seller.email) + '）' + (res.seller.gameName ? ' · 角色 ' + esc(res.seller.gameName) : '') + '</span></div>' +
          '<div class="pzdl-srow"><span>挂单</span><span>' + esc(res.listing.id) + ' · 已成交</span></div>' +
          '<div class="pzdl-srow pzdl-srow--total"><span>我的鼠币余额</span><span class="pzdl-total">' + myBalance + ' 鼠币</span></div>' +
          deliveryNote('说明：鼠币为游戏货币，仅在本站内使用；交易订单已写入 pz_orders，可在「我的订单」和管理面板查看。') +
        '</div>' +
        '<div class="pzdl-actions pzdl-actions--row">' +
          '<button type="button" class="pzdl-btn pzdl-btn--soft" data-pzdl-action="open-mine">查看我的挂单</button>' +
          '<button type="button" class="pzdl-btn pzdl-btn--primary" data-pzdl-action="finish">完成</button>' +
        '</div>' +
        '<button type="button" class="pzdl-linkbtn" style="margin:10px auto 0;display:flex" data-pzdl-action="open-orders">查看订单记录 →</button>' +
      '</div>';
  }

  function renderTradeSuccess(res) {
    ui.view = 'trade-success';
    sheet.classList.remove('pzdl-sheet--wide');
    sheet.setAttribute('aria-busy', 'false');
    closeBtn.disabled = false;
    closeBtn.removeAttribute('aria-disabled');
    view.innerHTML = tradeSuccessHTML(res);
    markViewEnter(ui.view);
    view.scrollTop = 0;
    focusSoon('#pzdl-title');
  }


  /* ---------------- 兜底商店 / 悬浮入口 / 初始化 ---------------- */

  function ensureFallbackShop() {
    if (document.querySelector('[data-pz-fallback]')) return;
    var existing = document.querySelectorAll('[data-sku], .buy[data-item]');
    var hasBuy = false;
    for (var i = 0; i < existing.length; i++) {
      if (!existing[i].closest('.pzdl-overlay, .pzdl-fb, .pzdl-dock')) { hasBuy = true; break; }
    }
    if (hasBuy) return;
    var mount = document.querySelector('[data-shop]') || document.getElementById('shop');
    if (mount) {
      if (mount.querySelector('[data-sku], .buy[data-item]')) return;
      var full = !mount.querySelector('h1, h2, h3');
      var wrap = document.createElement('div');
      wrap.className = 'pzdl-fb';
      wrap.setAttribute('data-pz-fallback', '1');
      wrap.innerHTML = fallbackShopHtml(full);
      mount.appendChild(wrap);
      return;
    }
    var section = document.createElement('section');
    section.id = 'shop';
    section.className = 'pzdl-fb-section';
    section.setAttribute('data-shop', '');
    section.setAttribute('data-pz-fallback', '1');
    section.setAttribute('aria-labelledby', 'pzdl-fb-title');
    section.innerHTML = '<div class="pzdl-fb">' + fallbackShopHtml(true).replace('<h2 class="pzdl-fb-title">', '<h2 class="pzdl-fb-title" id="pzdl-fb-title">') + '</div>';
    var footer = document.querySelector('footer, [role="contentinfo"]');
    if (footer && footer.parentNode) footer.parentNode.insertBefore(section, footer);
    else (document.querySelector('main') || document.body).appendChild(section);
  }

  function updateDock() {
    if (isApiOnlyPage()) return;
    if (!dock) return;
    var total = 0;
    try {
      var auth = getAuthState();
      if (auth.enabled) total = scopedOrders('').length;
      else total = getCore().counts().total || 0;
    } catch (e) { /* noop */ }
    var hasTrigger = !!document.querySelector('[data-orders-trigger], [data-open-orders], #cartBtn');
    var show = hasTrigger ? total > 0 : true;
    dock.hidden = !show;
    var badge = dock.querySelector('.pzdl-dock-count');
    if (badge) {
      badge.hidden = total === 0;
      badge.textContent = total > 99 ? '99+' : String(total);
    }
    dock.setAttribute('aria-label', total > 0 ? ('我的订单，共 ' + total + ' 笔') : '我的订单');

    // 旧版 index.html 兼容：#cartBtn → 我的订单；#cartN 显示本机订单数
    var cartN = document.getElementById('cartN');
    if (cartN) cartN.textContent = String(total);
    var cartBtn = document.getElementById('cartBtn');
    if (cartBtn && !cartBtn.getAttribute('data-pzdl-patched')) {
      try {
        var walker = document.createTreeWalker(cartBtn, NodeFilter.SHOW_TEXT, null);
        var node;
        while ((node = walker.nextNode())) {
          if (node.nodeValue && node.nodeValue.indexOf('购物车') >= 0) node.nodeValue = node.nodeValue.replace(/购物车/g, '我的订单');
        }
      } catch (e) { /* noop */ }
      cartBtn.setAttribute('data-pzdl-patched', '1');
      cartBtn.setAttribute('aria-haspopup', 'dialog');
      cartBtn.setAttribute('aria-controls', 'pzdl-overlay');
    }
  }

  /* ---------------- 管理员 · 商品管理（目录 CMS） ---------------- */
  var catalogEditing = null;
  var catalogConfirm = null;
  var catalogAdminQuery = '';
  var catalogAdminVisible = 60;

  function isAdminNow() {
    try { var a = root.PZ_AUTH; return !!(a && typeof a.isAdmin === 'function' && a.isAdmin()); } catch (e) { return false; }
  }

  function injectAdminCatalogButton() {
    try {
      var tabs = document.querySelector('#adminModal .admin-tabs');
      var count = CATALOG.length;
      var existing = document.getElementById('pzdlAdminCatalogTab');
      if (existing) { var cEl = document.getElementById('pzdlAdminCatalogCount'); if (cEl) cEl.textContent = count; return; }
      if (!tabs) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'pzdlAdminCatalogTab';
      btn.className = 'admin-tab pzdl-admin-cat-tab';
      btn.setAttribute('data-pzdl-catalog-admin', '1');
      btn.setAttribute('title', '管理商品目录：新增 / 编辑 / 上下架 / 删除');
      btn.innerHTML = '商品管理 <span class="tab-count" id="pzdlAdminCatalogCount">' + count + '</span>';
      tabs.appendChild(btn);
    } catch (e) { /* noop */ }
  }

  function catalogAdminConfirmText() {
    var cf = catalogConfirm;
    if (!cf) return '';
    if (cf.action === 'hide') return '确认下架「' + cf.name + '」？下架后商店不再显示，且无法购买（可随时重新上架）。';
    if (cf.action === 'delete') return '确认删除「' + cf.name + '」？' + (cf.base ? '默认商品删除后可在「已删除」中恢复。' : '自定义商品删除后不可恢复。');
    if (cf.action === 'reset') return '确认恢复默认目录？将清空自定义新增 / 编辑 / 上下架 / 删除记录以及库存调整（pz_catalog_custom、pz_stock）。';
    return '';
  }
  function catalogAdminConfirmLabel() {
    if (!catalogConfirm) return '确认';
    if (catalogConfirm.action === 'hide') return '确认下架';
    if (catalogConfirm.action === 'delete') return '确认删除';
    return '确认恢复默认';
  }

  function catalogAdminEditorHTML() {
    var editing = catalogEditing;
    var isNew = editing === '__new__';
    var it = isNew ? null : catalogFindAdmin(editing);
    if (!isNew && !it) { catalogEditing = null; return ''; }
    var cur = it || {};
    var curStock = isNew ? 999 : (typeof cur._stock === 'number' ? cur._stock : (cur.stock == null ? 999 : cur.stock));
    var cats = CATALOG_CATS.slice();
    if (cur.cat && cats.indexOf(cur.cat) < 0) cats.push(cur.cat);
    if (cats.indexOf('其他') < 0) cats.push('其他');
    var selectedCat = cur.cat || '食物饮料';
    var catOpts = cats.map(function (c) { return '<option value="' + esc(c) + '"' + (c === selectedCat ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
    return '' +
      '<div class="pzdl-cat-editor" id="pzdl-cat-editor">' +
        '<div class="pzdl-cat-editorhead"><h4>' + (isNew ? '＋ 新增商品' : '编辑商品 · <span class="pzdl-mono">' + esc(cur.sku) + '</span>') + '</h4><button type="button" class="pzdl-cat-btn" data-pzdl-action="cat-cancel">取消</button></div>' +
        '<div class="pzdl-cat-grid">' +
          '<div class="pzdl-gs-field"><label for="pzdl-cat-name">商品名称 <small>NAME</small></label><input id="pzdl-cat-name" type="text" maxlength="30" autocomplete="off" value="' + esc(cur.name || '') + '" placeholder="例如：手工木矛"></div>' +
          '<div class="pzdl-gs-field"><label for="pzdl-cat-emoji">Emoji 图标 <small>ICON</small></label><input id="pzdl-cat-emoji" type="text" maxlength="8" autocomplete="off" value="' + esc(cur.emoji || '📦') + '" placeholder="📦"></div>' +
          '<div class="pzdl-gs-field"><label for="pzdl-cat-cat">分类 <small>CATEGORY</small></label><select id="pzdl-cat-cat">' + catOpts + '</select></div>' +
          '<div class="pzdl-gs-field"><label for="pzdl-cat-price">鼠币价格 <small>PRICE · COINS</small></label><input id="pzdl-cat-price" type="number" min="0" max="99999" step="0.01" inputmode="decimal" value="' + esc(cur.price == null ? 99 : cur.price) + '"></div>' +
          '<div class="pzdl-gs-field"><label for="pzdl-cat-stock">库存 <small>STOCK · 0 = 售罄</small></label><input id="pzdl-cat-stock" type="number" min="0" max="99999" step="1" inputmode="numeric" value="' + esc(curStock) + '"></div>' +
          '<div class="pzdl-gs-field"><label for="pzdl-cat-plate">车牌 <small>PLATE · 车辆可选</small></label><input id="pzdl-cat-plate" type="text" maxlength="20" autocomplete="off" value="' + esc(cur.plate || '') + '" placeholder="鼠A·12345"></div>' +
          '<div class="pzdl-gs-field"><label for="pzdl-cat-color">颜色 <small>COLOR · 车辆可选</small></label><input id="pzdl-cat-color" type="text" maxlength="20" autocomplete="off" value="' + esc(cur.color || '') + '" placeholder="军绿色"></div>' +
        '</div>' +
        '<div class="pzdl-gs-field"><label for="pzdl-cat-desc">商品描述 <small>DESCRIPTION</small></label><textarea id="pzdl-cat-desc" rows="2" maxlength="300" placeholder="这件物品在游戏里的用途、口味或产地…">' + esc(cur.desc || '') + '</textarea></div>' +
        '<div class="pzdl-cat-actions"><button type="button" class="pzdl-btn pzdl-btn--primary" data-pzdl-action="cat-save">保存并立即生效</button><button type="button" class="pzdl-btn pzdl-btn--ghost" data-pzdl-action="cat-cancel">取消</button><span class="pzdl-cat-hint">保存后写入 localStorage（pz_catalog_custom / pz_stock），商店立即更新；新分类车辆会自动登记到 pz_vehicles。</span></div>' +
      '</div>';
  }

  function catalogAdminRowHTML(it) {
    var hidden = !!it._hidden, del = !!it._deleted;
    var stock = typeof it._stock === 'number' ? it._stock : it.stock;
    var stockCls = (typeof stock === 'number' && stock <= 0) ? ' is-zero' : '';
    var badge = del ? '<em class="pzdl-cat-badge is-del">已删除</em>' : (hidden ? '<em class="pzdl-cat-badge is-off">已下架</em>' : '<em class="pzdl-cat-badge is-on">上架中</em>');
    var actions = del
      ? '<button type="button" class="pzdl-cat-btn is-dark" data-pzdl-action="cat-restore" data-pzdl-cat-sku="' + esc(it.sku) + '">恢复上架</button>'
      : '<button type="button" class="pzdl-cat-btn" data-pzdl-action="cat-edit" data-pzdl-cat-sku="' + esc(it.sku) + '">编辑</button>' +
        (hidden
          ? '<button type="button" class="pzdl-cat-btn is-dark" data-pzdl-action="cat-show" data-pzdl-cat-sku="' + esc(it.sku) + '">上架</button>'
          : '<button type="button" class="pzdl-cat-btn" data-pzdl-action="cat-hide" data-pzdl-cat-sku="' + esc(it.sku) + '">下架</button>') +
        '<button type="button" class="pzdl-cat-btn is-danger" data-pzdl-action="cat-del-ask" data-pzdl-cat-sku="' + esc(it.sku) + '">删除</button>';
    return '<article class="pzdl-cat-row' + (del ? ' is-deleted' : '') + (hidden ? ' is-off' : '') + '" data-pzdl-cat-row="' + esc(it.sku) + '">' +
      '<span class="pzdl-cat-rowemoji" aria-hidden="true">' + esc(it.emoji || '📦') + '</span>' +
      '<div class="pzdl-cat-body">' +
        '<div class="pzdl-cat-title"><b>' + esc(it.name) + '</b>' + (it._custom ? '<em class="pzdl-cat-badge is-custom">自定义</em>' : '') + badge + '</div>' +
        '<div class="pzdl-cat-meta"><span>' + esc(it.cat || '未分类') + '</span><span class="pzdl-mono pzdl-cat-sku">' + esc(it.sku) + '</span><span>' + it.price + ' 鼠币</span><span class="' + stockCls + '">库存 ' + stock + (stock <= 0 ? ' · 售罄' : '') + '</span>' + (it.vehicle ? '<span>🚗 ' + esc(it.plate || '未填车牌') + ' · ' + esc(it.color || '未填颜色') + '</span>' : '') + '</div>' +
        '<p class="pzdl-cat-desc">' + esc(it.desc || '（无描述）') + '</p>' +
      '</div>' +
      '<div class="pzdl-cat-rowactions">' + actions + '</div>' +
    '</article>';
  }

  function catalogAdminViewHTML() {
    var data = catalogAdminList();
    var allItems = data.items;
    var q = trimStr(catalogAdminQuery).toLowerCase();
    var items = allItems;
    if (q) {
      var tokens = q.split(/\s+/).filter(Boolean);
      items = allItems.filter(function (it) {
        var hay = ((it.name || '') + ' ' + (it.sku || '') + ' ' + (it.cat || '') + ' ' + (it.origCat || '') + ' ' + (it.gameId || '') + ' ' + (it.desc || '')).toLowerCase();
        for (var t = 0; t < tokens.length; t++) if (hay.indexOf(tokens[t]) < 0) return false;
        return true;
      });
    }
    var shown = items.slice(0, catalogAdminVisible);
    var onCount = 0, hiddenCount = 0, delCount = 0, customCount = 0;
    var mtNow = maintenanceOn();
    for (var i = 0; i < allItems.length; i++) {
      if (allItems[i]._deleted) delCount++;
      else if (allItems[i]._hidden) hiddenCount++;
      else onCount++;
      if (allItems[i]._custom) customCount++;
    }
    var cf = catalogConfirm;
    var cfHtml = cf ? '<div class="pzdl-cat-confirm" role="alert"><span>' + esc(catalogAdminConfirmText()) + '</span><div class="pzdl-cat-confirmbtns"><button type="button" class="pzdl-cat-btn is-danger-solid" data-pzdl-action="cat-confirm-yes">' + esc(catalogAdminConfirmLabel()) + '</button><button type="button" class="pzdl-cat-btn" data-pzdl-action="cat-confirm-no">取消</button></div></div>' : '';
    var searchRow = '<div class="pzdl-cat-searchrow"><input id="pzdl-cat-admin-search" type="search" autocomplete="off" spellcheck="false" placeholder="' + (pzIsEn() ? ('Search all ' + allItems.length + ' products: name / SKU / category / gameId…') : ('搜索全部 ' + allItems.length + ' 件商品：名称 / SKU / 分类 / gameId…')) + '" value="' + esc(catalogAdminQuery) + '" aria-label="' + (pzIsEn() ? 'Search catalog' : '搜索商品目录') + '"><span>' + (pzIsEn() ? ('Showing ' + shown.length + ' / ' + allItems.length + ' items' + (q ? ' (matched ' + items.length + ')' : '')) : ('显示 ' + shown.length + ' / ' + allItems.length + ' 件' + (q ? '（匹配 ' + items.length + ' 件）' : ''))) + '</span>' + (catalogAdminQuery ? '<button type="button" class="pzdl-cat-btn" data-pzdl-action="cat-clear-search">' + (pzIsEn() ? 'Clear search' : '清空搜索') + '</button>' : '') + '</div>';
    var listHtml = items.length
      ? shown.map(catalogAdminRowHTML).join('')
      : '<div class="pzdl-cat-empty">' + (pzIsEn() ? ('No products match “' + esc(catalogAdminQuery) + '”. ') : ('没有匹配「' + esc(catalogAdminQuery) + '」的商品。')) + '<button type="button" class="pzdl-cat-btn" data-pzdl-action="cat-clear-search">' + (pzIsEn() ? 'Clear search' : '清空搜索') + '</button></div>';
    var moreHtml = items.length > shown.length
      ? '<div class="pzdl-cat-morewrap"><button type="button" class="pzdl-cat-btn" data-pzdl-action="cat-more">' + (pzIsEn() ? ('Load more (' + (items.length - shown.length) + ' left)') : ('加载更多（还有 ' + (items.length - shown.length) + ' 件）')) + '</button></div>'
      : '';
    return '' +
      '<div class="pzdl-head"><span class="pzdl-kicker"><i class="pzdl-kdot"></i>PZ SUPPLY · ADMIN CATALOG</span><span class="pzdl-stepno">管理员 · 商品管理</span></div>' +
      '<h2 class="pzdl-title" id="pzdl-title" tabindex="-1">商品管理</h2>' +
      '<p class="pzdl-sub">新增 / 编辑 / 上下架 / 删除商品。改动保存在 localStorage（pz_catalog_custom、pz_stock），保存后商店立即生效；上架 = 可购买，下架 = 不显示 / 不可买，库存 0 = 售罄。</p>' +
      '<div class="pzdl-cat-stats"><span>上架中 <b>' + onCount + '</b> 件</span><span>默认目录 <b>' + BASE_CATALOG.length + '</b> 件</span><span>自定义新增 <b>' + customCount + '</b></span><span>已下架 <b>' + hiddenCount + '</b></span><span>已删除 <b>' + delCount + '</b></span></div>' +
      '<div class="pzdl-cat-toolbar"><button type="button" class="pzdl-btn pzdl-btn--primary" data-pzdl-action="cat-new">＋ 新增商品</button><button type="button" class="pzdl-btn pzdl-btn--ghost" data-pzdl-action="cat-reset-ask">恢复默认目录</button><button type="button" class="pzdl-cat-btn' + (mtNow ? ' is-dark' : '') + '" data-pzdl-action="maint-toggle">' + (mtNow ? '维护模式：开（暂停买卖）' : '维护模式：关（正常营业）') + '</button><span class="pzdl-cat-tip">默认库存 999（显示「库存充足」）；全量目录含 3673 件游戏物品 + 本站精选 74 件；列表分页显示，可用上方搜索定位。</span></div>' +
      cfHtml + catalogAdminEditorHTML() +
      searchRow +
      '<div class="pzdl-cat-list">' + listHtml + '</div>' + moreHtml +
      '<div class="pzdl-actions pzdl-actions--row" style="margin-top:16px"><button type="button" class="pzdl-btn pzdl-btn--soft" data-pzdl-action="cat-finish">返回商店</button><button type="button" class="pzdl-btn pzdl-btn--primary" data-pzdl-action="close">完成</button></div>' +
      '<p class="pzdl-fine">仅管理员可进入（PZ_AUTH.isAdmin()）。管理数据保存在本机浏览器；管理权限仅作本站内分工使用。</p>';
  }

  function onOverlayInput(e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'pzdl-email' && t.classList && t.classList.contains('is-invalid') && isValidEmail(t.value)) { clearEmailError(); }
    if (ui.open && ui.view === 'confirm' && t.id === 'pzdl-qty') {
      var raw = String(t.value == null ? '' : t.value).trim();
      var n = raw === '' ? 1 : Math.floor(Number(raw));
      if (!isFinite(n) || n < 1) n = 1;
      if (n > 999) n = 999;
      ui.qty = n;
      updateConfirmQtyDom(false);
      return;
    }
    if (!ui.open || ui.view !== 'catalog-admin') return;
    if (t.id !== 'pzdl-cat-admin-search') return;
    catalogAdminQuery = t.value || '';
    catalogAdminVisible = 60;
    renderCatalogAdmin();
    var inp = document.getElementById('pzdl-cat-admin-search');
    if (inp) {
      try { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e2) { /* noop */ }
    }
  }

  function renderCatalogAdmin(focusSel) {
    ensureUiNodes();
    ui.view = 'catalog-admin';
    sheet.classList.add('pzdl-sheet--wide');
    sheet.setAttribute('aria-busy', 'false');
    closeBtn.disabled = false;
    closeBtn.removeAttribute('aria-disabled');
    view.innerHTML = catalogAdminViewHTML();
    markViewEnter(ui.view);
    view.scrollTop = 0;
    if (focusSel) focusSoon(focusSel, 70);
  }

  function openCatalogAdmin() {
    if (typeof document === 'undefined') return false;
    if (!isAdminNow()) {
      toast('仅管理员可进入商品管理；请先以管理员身份打开管理面板。', 'error');
      return false;
    }
    try {
      var am = document.getElementById('adminModal');
      if (am && !am.hidden) { var cb = am.querySelector('[data-admin-close]'); if (cb) cb.click(); }
    } catch (e) { /* noop */ }
    try { ensureUiNodes(); } catch (e2) { return false; }
    catalogEditing = null;
    catalogConfirm = null;
    catalogAdminQuery = '';
    catalogAdminVisible = 60;
    renderCatalogAdmin();
    showOverlay();
    return true;
  }

  function saveCatalogAdminFromForm() {
    var g = function (id) { var el = document.getElementById(id); return el ? el.value : ''; };
    var input = {
      sku: catalogEditing === '__new__' ? '' : (catalogEditing || ''),
      name: g('pzdl-cat-name'),
      emoji: g('pzdl-cat-emoji'),
      cat: g('pzdl-cat-cat'),
      price: g('pzdl-cat-price'),
      stock: g('pzdl-cat-stock'),
      desc: g('pzdl-cat-desc'),
      plate: g('pzdl-cat-plate'),
      color: g('pzdl-cat-color')
    };
    var res = catalogAdminSave(input);
    if (!res || !res.ok) {
      toast((res && res.error) || '保存失败，请检查填写内容。', 'error');
      return;
    }
    var saved = catalogFindAdmin(res.sku);
    catalogEditing = null;
    catalogConfirm = null;
    catalogAdminQuery = '';
    catalogAdminVisible = 60;
    storeVisible = 24;
    try { refreshStore(); } catch (e) { /* noop */ }
    renderCatalogAdmin();
    toast((res.added ? '已新增并上架商品「' : '已保存「') + ((saved && saved.name) || input.name) + '」，已立即生效');
  }

  function catalogAdminExecuteConfirm() {
    var cf = catalogConfirm;
    catalogConfirm = null;
    if (!cf) { renderCatalogAdmin(); return; }
    if (cf.action === 'hide') {
      if (catalogAdminSetHidden(cf.sku, true)) {
        catalogEditing = null;
        try { refreshStore(); } catch (e1) { /* noop */ }
        toast('已下架「' + cf.name + '」：商店不再显示，也无法购买');
      }
    } else if (cf.action === 'delete') {
      if (catalogAdminDelete(cf.sku)) {
        catalogEditing = null;
        storeVisible = 24;
        try { refreshStore(); } catch (e2) { /* noop */ }
        toast('已删除「' + cf.name + '」' + (cf.base ? '（可在已删除列表恢复）' : ''));
      }
    } else if (cf.action === 'reset') {
      if (catalogAdminReset()) {
        catalogEditing = null;
        storeVisible = 24;
        storeCat = '全部';
        storeQuery = '';
        try { refreshStore(); } catch (e3) { /* noop */ }
        toast('已恢复默认目录与默认库存（' + BASE_CATALOG.length + ' 件）');
      }
    }
    renderCatalogAdmin();
  }

  /* ======================================================================
   * 8.9 英文（EN）界面本地化 —— 仅翻译本模块动态渲染的商店 / 交易 / 背包 / 订单 / 商品管理
   * 站点语言切换会 location.reload()，因此 EN 模式加载时安装一次即可（无需运行时回切中文）。
   * 物品名/说明：默认物品提供英文名与按分类的英文说明；玩家填写的昵称、备注等保留原文。
   * ==================================================================== */
  var PZ_EN_CAT_DESC = {
    '食物饮料': 'Food and drink to keep your survivor going.',
    '医疗': 'Medical supplies for treating wounds and infections.',
    '武器': 'Melee and ranged weapons for the Knox County outbreak.',
    '弹药': 'Ammunition for your firearms and bows.',
    '工具': 'Tools for building, repairing and scavenging.',
    '生存': 'Survival gear for power, shelter and the long winter.',
    '建材': 'Building materials for barricading and fortifying.',
    '车辆零件': 'Replacement parts to keep your vehicle running.',
    '车辆': 'Vehicles registered to your character after purchase. Plate and color vary.',
    '衣物书籍': 'Clothing and reading material for the long haul.',
'娱乐': 'Entertainment: instruments, books, sports, mementos, radios and party supplies for the end of the world.',
'成人用品': 'Adult items (18+): virtual props for entertainment only.',
    '种子': 'Seeds for growing your own food.',
    '兑换码': 'In-site code: pay and receive a PZ-XXXX-XXXX code instantly. No real redemption backend yet.',
    '其他': 'Custom item managed by an admin.'
  };
  var PZ_EN_ITEMS = {
    '罐头': 'Canned Food', '瓶装水': 'Bottled Water', '饼干': 'Biscuits', '薯片': 'Chips', '罐装汤': 'Canned Soup', '咖啡': 'Coffee', '啤酒': 'Beer', '汽水': 'Soda', '能量棒': 'Energy Bar', '麦片': 'Cereal',
    '绷带': 'Bandage', '止痛药': 'Painkillers', '消毒水': 'Disinfectant', '抗生素': 'Antibiotics', '缝合针': 'Suture Needle', '急救包': 'First Aid Kit', '维生素': 'Vitamins',
    '棒球棒': 'Baseball Bat', '撬棍': 'Crowbar', '消防斧': 'Fire Axe', '猎刀': 'Hunting Knife', '双管霰弹枪': 'Double-barrel Shotgun', '手枪': 'Pistol', '砍刀': 'Machete',
    '9mm 子弹（30 发）': '9mm Rounds (30)', '霰弹（8 发）': 'Shotgun Shells (8)', '步枪子弹（20 发）': 'Rifle Rounds (20)', '箭矢（12 支）': 'Arrows (12)', '子弹盒': 'Ammo Box',
    '锤子': 'Hammer', '锯子': 'Saw', '螺丝刀': 'Screwdriver', '扳手': 'Wrench', '手电筒': 'Flashlight', '打火机': 'Lighter', '工具箱': 'Toolbox', '胶带': 'Duct Tape',
    '战术背包': 'Tactical Backpack', '水壶': 'Canteen', '发电机': 'Generator', '汽油桶': 'Gas Can', '睡袋': 'Sleeping Bag', '帐篷': 'Tent', '篝火套件': 'Campfire Kit', '绳子': 'Rope', '诺克斯县地图': 'Knox County Map',
    '木板 ×10': 'Planks ×10', '钉子 ×20': 'Nails ×20', '门锁': 'Door Lock', '水泥': 'Cement', '床单绳': 'Sheet Rope', '路障套件': 'Barricade Kit',
    '轮胎': 'Tire', '电瓶': 'Battery', '引擎零件': 'Engine Parts', '刹车片': 'Brake Pads', '车钥匙': 'Car Key',
    '皮夹克': 'Leather Jacket', '军靴': 'Combat Boots', '牛仔裤': 'Jeans', '生存手册': 'Survival Guide', '旧杂志': 'Old Magazine', '头套': 'Ski Mask',
    '卷心菜种子': 'Cabbage Seeds', '土豆种子': 'Potato Seeds', '草莓种子': 'Strawberry Seeds',
    '皮卡': 'Pickup', '厢式货车': 'Box Van', '警车': 'Police Car', '越野车': 'Off-road SUV', '房车': 'RV / Motorhome', '小轿车': 'Sedan', '摩托': 'Motorcycle',
    '神秘补给兑换码': 'Mystery Supply Code',
    '避孕套': 'Condoms', '假阳具': 'Dildo', '润滑液': 'Lube', '情趣内衣': 'Lingerie',
'军绿色': 'Olive green', '米白色': 'Cream', '警蓝白': 'Police blue/white', '沙黄色': 'Sand yellow', '奶白色': 'Milk white', '银灰色': 'Silver grey', '暗红色': 'Dark red', '棕褐色': 'Brown'
  };
  var PZ_EN_TEXT = {
    '游戏商店': 'Game Store', '玩家交易': 'Player Market', '我的背包': 'My Backpack', '我的挂单': 'My Listings',
    '游戏商店 · 玩家交易': 'Game Store · Player Market',
    '补给站 · 玩家自营': 'PZ SUPPLY · PLAYER-RUN',
    '用鼠币（游戏货币）补给游戏内物资，也能和其他玩家挂单买卖。': 'Top up on PZ supplies with game currency and trade with other players.',
    '尚未登录': 'Not signed in', '登录后交易': 'Sign in to trade', '登录 / 注册': 'Sign in / Register', '当前玩家': 'Signed in',
    '登录后查看': 'Sign in to view', '请先选择服务器': 'Select a server first', '每日领取 50 鼠币': 'Claim daily 50 coins', '我的订单': 'My orders',
    '游戏服务器': 'Game server', '当前服务器：': 'Current server: ', '宝贝一服': 'Baobei Server 1', '血十字二服': 'Blood Cross Server 2',
    '游戏物资与车辆': 'Supplies & Vehicles',
    '购买后自动发放到角色「我的背包」或名下车辆；兑换码商品自动发 PZ-XXXX-XXXX。库存默认充足（999），管理员可改。': 'Purchases are delivered to your Backpack or registered vehicles; codes are issued as PZ-XXXX-XXXX. Default stock is plentiful (999) and editable by admins.',
    '请先选择服务器后再购买 · 宝贝一服 / 血十字二服': 'Select a server before buying · Baobei Server 1 / Blood Cross Server 2',
    '购买前请先在顶部选择「宝贝一服」或「血十字二服」；未选择时无法购买。': 'Choose Baobei Server 1 or Blood Cross Server 2 above before buying.',
    '全部': 'All', '食物饮料': 'Food & Drink', '医疗': 'Medical', '武器': 'Weapons', '弹药': 'Ammo', '工具': 'Tools', '生存': 'Survival', '建材': 'Building', '车辆零件': 'Vehicle Parts', '车辆': 'Vehicles', '衣物书籍': 'Clothing & Books', '种子': 'Seeds', '兑换码': 'Codes', '娱乐': 'Entertainment', '成人用品': 'Adult Items', '今日已领': 'Claimed today', '今日已领 50 鼠币': 'Claimed today (50)', '先领 50 鼠币': 'Claim 50 coins first',
    '全部玩家挂单': 'All player listings',
    '出售': 'Sell', '求购': 'Buy', '出售单点「购买」，求购单点「接单」；成交后鼠币自动结算并记录。': 'Click Buy on a sell listing, or Accept on a buy request. Coins settle automatically and the trade is recorded.',
    '发布出售 / 求购': 'Post a listing', '发布出售挂单': 'Post sell listing', '发布求购挂单': 'Post buy request',
    '物品': 'Item', '数量': 'Quantity', '单价（鼠币）': 'Unit price (coins)', '游戏 ID / 昵称（选填）': 'Game ID / nickname (optional)', '备注（选填）': 'Note (optional)',
    '交易时间、地点或方式…': 'Trade time, place or method…', '例如：养老鼠_阿强': 'e.g. 养老鼠_阿强',
    '发布免费；成交后系统自动扣/加鼠币、改状态并写入订单记录。游戏内交付以服务器同步为准。': 'Free to post. On a match, coins move automatically, the listing is marked completed and recorded as an order; in-game delivery depends on server sync.',
    '游戏 ID：': 'Game ID: ', '角色：': 'Character: ', '服务器：': 'Server: ', '卖家：': 'Seller: ', '求购者：': 'Buyer: ', '卖家': 'Seller', '求购者': 'Buyer', '买家': 'Buyer',
    '（我）': '(me)', '我的挂单': 'My listing', '购买': 'Buy', '接单': 'Accept', '删除': 'Delete', '已成交': 'Completed',
    '单价': 'Unit price', '合计': 'Total', '鼠币': 'coins', '游戏货币': 'Game currency', '库存充足': 'In stock', '已售罄': 'Sold out', '立即购买': 'Buy now',
    '库存': 'Stock', '上架中': 'On shelf', '已下架': 'Off shelf', '已删除': 'Deleted', '自定义': 'Custom',
    '操作': 'Actions', '编辑': 'Edit', '下架': 'Unlist', '上架': 'List', '恢复上架': 'Restore', '恢复': 'Restore',
    '商品管理': 'Product Manager', '新增商品': 'Add product', '＋ 新增商品': '＋ Add product', '保存并立即生效': 'Save & apply', '取消': 'Cancel', '完成': 'Done', '返回商店': 'Back to store', '恢复默认目录': 'Reset catalog',
    '管理面板': 'Admin panel', '管理员': 'Admin', '管理员 · 商品管理': 'Admin · Product Manager', 'PZ SUPPLY · ADMIN CATALOG': 'PZ SUPPLY · ADMIN CATALOG',
    '上架中 件': 'Active', '默认目录 件': 'Default catalog', '自定义新增': 'Custom added', '已下架 件': 'Unlisted', '已删除 件': 'Deleted',
    '商品名称': 'Product name', 'Emoji 图标': 'Emoji icon', '分类': 'Category', '鼠币价格': 'Coin price', '库存（0 = 售罄）': 'Stock (0 = sold out)', '车牌（车辆可选）': 'Plate (vehicles, optional)', '颜色（车辆可选）': 'Color (vehicles, optional)', '商品描述': 'Description',
    'NAME': 'NAME', 'ICON': 'ICON', 'CATEGORY': 'CATEGORY', 'PRICE · COINS': 'PRICE · COINS', 'STOCK · 0 = 售罄': 'STOCK · 0 = Sold out', 'PLATE · 车辆可选': 'PLATE · vehicles', 'COLOR · 车辆可选': 'COLOR · vehicles', 'DESCRIPTION': 'DESCRIPTION',
    '确认下架': 'Confirm unlist', '确认删除': 'Confirm delete', '确认恢复默认': 'Reset to defaults', '取消': 'Cancel',
    '购买数量': 'Quantity', '商品数量': 'Quantity', '商品单价': 'Unit price', '商品小计': 'Subtotal', '总价': 'Total', '小计': 'Subtotal', '数量': 'Quantity', '交付方式': 'Delivery', '鼠币余额': 'Coin balance', '支付方式': 'Payment method', '应付金额': 'Total due', '去支付': 'Continue to pay',
    '确认订单': 'Confirm order', '模拟支付': 'Simulated payment', '发货成功': 'Delivery complete', '交易成功': 'Trade complete', '确认购买': 'Confirm purchase', '确认接单': 'Confirm acceptance', '确认成交': 'Confirm trade',
    '收货角色：': 'Receiving character: ', '接收邮箱': 'Receiving email', '已绑定当前账号': 'Bound to current account', '订单会绑定到当前登录邮箱，可在「我的订单」中查询。': 'This order is bound to your signed-in email and visible under My orders.',
    '付款后物品自动发放到该角色旁边（服务器同步后可见）。': 'Items are delivered next to this character after payment (visible once the server syncs).',
    '鼠币（游戏货币）': 'Coins (game currency)', '鼠币支付': 'Pay with coins', '我已支付': 'I have paid', '返回修改': 'Back to edit', '返回': 'Back', '关闭': 'Close',
    '查看我的订单': 'View my orders', '查看我的背包': 'View my backpack', '查看我的背包与车辆': 'View my backpack & vehicles', '查看我的挂单': 'View my listings',
    '支付说明': 'Payment note', '说明：鼠币为游戏货币，仅在本站内使用；交易订单已写入 pz_orders，可在「我的订单」和管理面板查看。': 'Note: coins are game currency for in-site use only. Trade orders are saved in pz_orders and visible under My orders and the admin panel.',
    '成交说明': 'Trade note', '说明：支付与发货均在本机浏览器完成，不涉及真实货币交易。': 'Payment and automatic delivery happen in this browser; no real-money transaction.',
    '说明：鼠币为游戏货币，仅在本站内使用；购买、发码、交易与发货记录保存在本机浏览器，游戏内到账以服务器同步为准，不涉及真实货币交易。玩家交易订单与购买订单都写入 pz_orders，管理员可在管理面板查看全部订单。': 'Note: coins are game currency for in-site use only. Purchase, code, trade and delivery records are kept in this browser; in-game arrival depends on server sync and nothing reaches the real game automatically. Orders are stored in pz_orders and visible to admins.',
    '支付后会自动发放到「我的背包」': 'Delivered to My Backpack after payment',
    '当前账号': 'Current account', '登录 / 注册': 'Sign in / Register', '登录后查看「我的背包」': 'Sign in to view My Backpack',
    '用邮箱登录后，这里会显示你购买与交易得到的 PZ 游戏物品，以及角色名下车辆。': 'Sign in to see the PZ items you bought or traded and the vehicles registered to your character.',
    '登录后查看「我的挂单」': 'Sign in to view My Listings', '去游戏商店': 'Go to store', '去玩家交易': 'Go to Market', '你还没有发布挂单': 'You have no listings yet',
    '发布出售或求购挂单后，可以在这里查看状态并删除自己的挂单。': 'Post a sell listing or buy request, then track and remove your listings here.',
    '已成交订单仍保留在「我的订单」': 'Completed orders stay under My orders', '待支付': 'Awaiting payment', '已发货': 'Delivered', '发货中': 'Delivering',
    '继续支付': 'Pay now', '取消订单': 'Cancel order', '继续自动发货': 'Resume delivery', '复制兑换码': 'Copy code', '查看全部': 'View all', '查询': 'Search',
    '已发放到角色': 'Delivered to character', '订单查询': 'Order lookup', 'PZ SUPPLY · 本机订单': 'PZ SUPPLY · LOCAL ORDERS',
    '说明：支付与发货均在本机浏览器完成，不涉及真实货币交易。': 'Payment and delivery happen in this browser; no real-money transaction.',
    '返回': 'Back', '稍后再说': 'Later', '保存并继续': 'Save & continue', '绑定游戏角色': 'Bind game character', '去绑定': 'Bind character',
    '名下车辆（按玩家游戏名生成）': 'Vehicle registered to your character (generated from character name)',
    '已登记 · 待服务器同步': 'Registered · awaiting server sync', '购买所得': 'Purchased', '登记车辆': 'Registered vehicle',
    '可驾驶': 'Driveable', '停放中': 'Parked', '需维修': 'Needs repair', '缺油': 'Low fuel', '已改装': 'Modified',
    '名下车辆': 'Vehicles', '车牌': 'Plate', '状态': 'Status', '颜色': 'Color',
    '登录后发布挂单': 'Sign in to post a listing',
    '用邮箱登录后，就能出售或求购 PZ 游戏物品；成交时鼠币自动结算。': 'Sign in with email to sell or request PZ items. Coins settle automatically when a trade matches.',
    '还没有玩家挂单': 'No player listings yet',
    '来发布第一笔出售或求购吧，其他玩家就能看到并购买 / 接单。': 'Be the first — post a sell listing or buy request and other players can buy or accept it.',
    '该服务器的背包里还没有游戏物品；车辆记录在下方「名下车辆」。': 'No items in this server’s backpack yet. Vehicles are listed below under Vehicles.',
    '包含商店购买与按角色名生成的登记车辆（车管所按玩家游戏名查询 pz_vehicles）。': 'Includes vehicles bought in the store and registered vehicles generated from your character name (the DMV queries pz_vehicles by character name).',
    '发布到：': 'Posting to: ',
    '· 出售单发布时从背包预占数量，删除未成交挂单会返还；求购单接单时校验并扣减接单者背包。成交后自动扣/加鼠币并写入订单。': ' · Sell listings reserve the quantity from your backpack (refunded when you delete an open listing); buy requests check and deduct the accepter’s backpack. Coins settle automatically and the trade is recorded.',
    '输入订单号或下单邮箱，查询订单记录与交付内容；也可以把订单号和邮箱一起输入。当前登录邮箱作为买家或卖家的订单都会显示；每笔订单会标注所属服务器。': 'Search by order ID or email to view orders and deliveries; you can also enter both. Orders where the signed-in email is the buyer or seller are shown, each labelled with its server.',
    '当前登录邮箱 · 仅显示并查询该邮箱的订单': 'Signed-in email · only orders involving this account are shown',
    '还没有订单': 'No orders yet',
    '挑一件补给并完成模拟支付后，订单与交付内容会自动保存在当前登录邮箱名下。': 'Buy a supply and complete the simulated payment — the order and delivery details are saved to this account.',
    '去逛逛商店': 'Browse the store',
    '订单仅保存在此浏览器（localStorage：pz_orders）。更换设备、清除浏览数据或使用无痕窗口后将无法查询。本站为玩家自建站，不涉及真实货币交易。': 'Orders live only in this browser (localStorage: pz_orders). They cannot be recovered on another device, after clearing site data, or in private windows. Fan-made site; no real-money transactions.',
    'PZ SUPPLY · 游戏商店': 'PZ SUPPLY · GAME STORE', 'PZ SUPPLY · 游戏商店': 'PZ SUPPLY · GAME STORE',
    '游戏物品': 'Game item', '车辆 · 站内登记': 'Vehicle · registered', '兑换码': 'Code',
    '支付后自动发放到「我的背包」': 'Delivered to My Backpack after payment',
    '支付后自动登记到角色名下车辆（pz_vehicles）': 'Registered to your character’s vehicles after payment (pz_vehicles)',
    '提交后先生成待支付订单；完成模拟支付后自动发货。当前游戏货币为「鼠币（游戏货币）」，无真实价值。': 'Submitting creates an unpaid order; delivery runs after the simulated payment. Coins are game currency for in-site use only.',
    '应付鼠币': 'Coins due', '支付后': 'After payment', '游戏货币': 'Game currency',
    '纯前端说明：鼠币为游戏货币，无真实价值；不会调用任何真实支付接口。': 'Note: coins are game currency for in-site use only; no real payment API is called.',
    '说明：游戏物品已自动发放到「我的背包」（本机存档），游戏内到账以服务器同步为准；「鼠币」为游戏货币。': 'Note: the item was delivered to My Backpack (local save); in-game arrival depends on server sync. Coins are game currency for in-site use only.',
    '（服务器同步后出现在背包旁）': '(appears next to your character after server sync)',
    '新增 / 编辑 / 上下架 / 删除商品。改动保存在 localStorage（pz_catalog_custom、pz_stock），保存后商店立即生效；上架 = 可购买，下架 = 不显示 / 不可买，库存 0 = 售罄。': 'Add, edit, list/unlist and delete products. Changes are saved to localStorage (pz_catalog_custom, pz_stock) and apply immediately. Listed = buyable; unlisted = hidden and not buyable; stock 0 = sold out.',
    '默认目录': 'Default catalog',
    '默认库存 999（显示「库存充足」）；可把某项库存改为 0 使其售罄，或下架 / 删除。': 'Default stock is 999 (“In stock”). Set an item’s stock to 0 to sell it out, or unlist / delete it.',
    '仅管理员可进入（PZ_AUTH.isAdmin()）。管理数据保存在本机浏览器；管理权限仅作本站内分工使用。': 'Admins only (PZ_AUTH.isAdmin()). Data is stored in this browser; admin permissions are for in-site coordination only.',
    '编辑商品 ·': 'Edit product ·',
    '保存后写入 localStorage（pz_catalog_custom / pz_stock），商店立即更新；新分类车辆会自动登记到 pz_vehicles。': 'Saving writes to localStorage (pz_catalog_custom / pz_stock) and updates the store immediately. New vehicles are registered to pz_vehicles.',
    '件': 'items',
    '可驾驶': 'Driveable', '停放中': 'Parked', '需维修': 'Needs repair', '缺油': 'Low fuel', '已改装': 'Modified',
    '已登记到角色名下车辆': 'Registered to your character’s vehicles',
    '已登记（待服务器同步）': 'Registered (awaiting server sync)',
    '已登记 · 待服务器同步': 'Registered · awaiting server sync',
    '待发放': 'Pending delivery', '正在确认支付…': 'Confirming payment…', '支付成功，正在自动发货…': 'Payment received — delivering…',
    '当前服务器：': 'Current server: ', '选择服务器': 'Select server',
    '我的角色': 'My character', '收货角色': 'Receiving character',
    '交易成功': 'Trade complete', '确认购买': 'Confirm purchase', '确认接单': 'Confirm acceptance',
    '确认购买': 'Confirm purchase', '确认接单': 'Confirm acceptance', '先领 50 鼠币': 'Claim 50 coins first',
    '我的收货角色：': 'My receiving character: ', '对方角色：': 'Their character: ',
    '发布者': 'Posted by', '商品': 'Item', '成交回执': 'Trade receipt', '鼠币已结算': 'Coins settled',
    '订单已发货；交付内容暂时缺失，请刷新页面后重新查看。': 'Order marked delivered, but delivery details are missing; refresh and check again.',
    '已自动发放到「我的背包」 · 游戏物品': 'Delivered to My Backpack · game item',
    '订单已保留，完成模拟支付后自动发货。': 'Order saved. Complete the simulated payment to receive delivery.',
    '支付已确认，自动发货尚未完成。': 'Payment confirmed; delivery has not completed yet.',
    '已自动发码 · 站内兑换码，无真实兑换后端。': 'Code issued automatically · in-site code; no real redemption backend yet.',
    '已成交订单仍保留在「我的订单」': 'Completed orders stay under My orders',
    '订单详情': 'Order details', '返回商店': 'Back to store', '返回': 'Back', '下一步': 'Next',
    '确认下架': 'Confirm unlist', '确认删除': 'Confirm delete', '确认恢复默认': 'Reset to defaults',
    '商品管理': 'Product Manager', '新增商品': 'Add product', '＋ 新增商品': '＋ Add product', '保存并立即生效': 'Save & apply',
    '上架中 件': 'On shelf', '默认目录 件': 'Default catalog', '自定义新增': 'Custom added', '已下架 件': 'Unlisted', '已删除 件': 'Deleted',
    '商品名称': 'Product name', 'Emoji 图标': 'Emoji icon', '鼠币价格': 'Coin price', '车牌（车辆可选）': 'Plate (vehicles, optional)', '颜色（车辆可选）': 'Color (vehicles, optional)', '商品描述': 'Description',
    '确定': 'Confirm', '提示': 'Notice',
    '🛠 游戏商店维护中': '🛠 Game store under maintenance',
    '· 货币体系升级中，暂不开放买卖，敬请期待': '· Currency system upgrade in progress. Buying and trading are temporarily unavailable. Stay tuned.',
    '货币体系升级中，暂不开放买卖，敬请期待': 'Currency system upgrade in progress. Buying and trading are temporarily unavailable. Stay tuned.',
    '🛠 游戏商店维护中 · 货币体系升级中，暂不开放买卖，敬请期待': '🛠 Game store under maintenance · Currency system upgrade in progress. Buying and trading are temporarily unavailable. Stay tuned.',
    '玩家交易维护中': 'Player market under maintenance',
    '货币体系升级中，暂不开放发布挂单、购买与接单；已有挂单可继续查看，维护结束后恢复。': 'Currency system upgrade in progress. Posting listings, buying and accepting are paused; existing listings remain visible and will reopen afterwards.',
    '发布出售 / 求购': 'Post a listing',
    '🛠 维护期间只能浏览挂单，暂不能购买或接单。': '🛠 During maintenance you can browse listings but cannot buy or accept.',
    '维护期间仅可浏览挂单；购买、接单与发布挂单暂停开放。': 'Listings are view-only during maintenance; buying, accepting and posting are paused.',
    '🛠 维护期间暂不能发布新挂单；已有挂单可以删除，维护结束后恢复发布。': '🛠 New listings are paused during maintenance; existing listings can still be deleted and posting resumes afterwards.',
    '维护期间暂不能发布新挂单；维护结束后可发布出售或求购。': 'New listings are paused during maintenance; selling and buy requests reopen afterwards.',
    '维护模式：开（暂停买卖）': 'Maintenance mode: ON (trading paused)',
    '维护模式：关（正常营业）': 'Maintenance mode: OFF (open for business)',
    '已开启维护模式：暂停购买、交易与领取鼠币': 'Maintenance mode enabled: buying, trading and coin claims are paused',
    '已关闭维护模式：恢复正常买卖': 'Maintenance mode disabled: buying and trading are available again'

  };
  var PZ_EN_ATTR = {
    '鼠币余额': 'Coin balance', '选择要购买的游戏服务器': 'Choose a game server to buy on', '游戏商店与玩家交易': 'Game store and player market',
    '搜索物品名称、分类、说明…': 'Search items, categories, descriptions…', '搜索游戏物品': 'Search items', '按分类筛选': 'Filter by category',
    '选择游戏服务器': 'Choose a game server', '关闭': 'Close', '关闭弹层': 'Close dialog', '关闭订单查询': 'Close order lookup',
    '输入订单号或邮箱查询订单': 'Search by order ID or email', '订单号 / 当前账号邮箱': 'Order ID / account email', '订单号 / 下单邮箱': 'Order ID / email',
    '搜索订单': 'Search orders', '上一个': 'Previous', '下一个': 'Next',
    '挂单类型': 'Listing type', '方便对方在游戏里找到你': 'Help the other player find you in game',
    '例如：手工木矛': 'e.g. Handmade Spear', '这件物品在游戏里的用途、口味或产地…': 'What it does in-game, taste or origin…',
    '订单号 / 当前账号邮箱': 'Order ID / account email', '输入订单号或邮箱查询订单': 'Search by order ID or email',
    '交易时间、地点或方式…': 'Time, place or method of the trade…', '例如：养老鼠_阿强': 'e.g. Retiree_Aqiang',
    '维护期间暂停领取鼠币': 'Coin claims are paused during maintenance', '游戏商店维护中，暂不开放购买': 'Game store under maintenance — purchases are paused', '游戏商店维护中，暂不开放买卖': 'Game store under maintenance — trading is paused'

  };
  var PZ_EN_RULES = [

    [/^鼠币余额 · 游戏货币(?: · (.+))?$/, function (m) { return 'Coin balance · game currency' + (m[1] ? ' · ' + (PZ_EN_TEXT[m[1]] || m[1]) : ''); }],
    [/^游戏货币 · 库存充足$/, 'Game currency · In stock'],
    [/^游戏货币 · 仅剩 (\d+) 件$/, 'Game currency · Only $1 left'],
    [/^游戏货币 · 已售罄$/, 'Game currency · Sold out'],
[/^确认商品、数量、服务器与收货角色（(.+)），下一步进入模拟支付。$/, function (m) { return 'Confirm the item, quantity, server and receiving character (' + (PZ_EN_TEXT[m[1]] || m[1]) + ') before simulated payment.'; }],
[/^单价 (.+?) · (库存充足|已售罄|库存仅剩 (\d+) 件)$/, function (m) { var stock = m[2] === '库存充足' ? 'In stock' : (m[2] === '已售罄' ? 'Sold out' : 'Only ' + m[3] + ' left'); return 'Unit price ' + m[1] + ' · ' + stock; }],
[/^购买 (\d+) 件 · (.+)$/, function (m) { return 'Buy ' + m[1] + ' item' + (m[1] === '1' ? '' : 's') + ' · ' + m[2].replace('鼠币', 'coins'); }],
[/^购买 1 辆 · (.+)$/, function (m) { return 'Buy 1 vehicle · ' + m[1].replace('鼠币', 'coins'); }],
[/^车辆每单限 1 辆 · 登记到角色名下$/, 'Vehicles: quantity fixed at 1 · registered to your character'],
[/^兑换码每单限 1 件$/, 'Codes: limited to 1 per order'],
[/^车辆为单车登记，每单数量固定为 1；如需多辆请分开购买。$/, 'Vehicles are registered one per order; quantity is fixed at 1. Buy again for more.'],
[/^兑换码每单限 1 件。$/, 'Codes are limited to 1 per order.'],
[/^可输入 1–999 件；总价 = 单价 × 数量，实时更新。清空或输入无效时按 1 件计算。$/, 'Enter 1–999 items; total = unit price × quantity, updated live. Empty or invalid input counts as 1.'],
[/^库存仅剩 (\d+) 件，请减少购买数量。$/, 'Only $1 left in stock — please reduce the quantity.'],
[/^该商品已售罄，补货后再来看看。$/, 'This item is sold out. Check back after restocking.'],
[/^鼠币不足，还差 (.+?) 鼠币。可关闭本弹层后在商店顶部点「每日领取 50 鼠币」。$/, 'Not enough coins — $1 short. Close this dialog and claim 50 coins at the top of the store.'],
[/^鼠币不足，还差 (.+?) 鼠币。可先关闭弹层，在商店顶部点「每日领取 50 鼠币」。$/, 'Not enough coins — $1 short. Close this dialog and claim 50 coins at the top of the store.'],
[/^数量：(\d+) 件 · 单价 (.+?) · 小计 (\d+) 鼠币$/, 'Quantity: $1 · Unit price $2 · Subtotal $3 coins'],
[/^数量：(\d+) 件 · 单价 (.+)$/, 'Quantity: $1 · Unit price $2'],
[/^数量：1 辆$/, 'Quantity: 1 vehicle'],
[/^将扣除 (.+?)（游戏货币，无真实价值），不会真实扣款。$/, 'Will deduct $1 (game currency, no real value) — no real charge.'],
    [/^(宝贝一服|血十字二服) · (.+)$/, function (m) { return (PZ_EN_TEXT[m[1]] || m[1]) + ' · ' + m[2]; }],
    [/^仅显示「(.+)」的挂单；出售单点「购买」，求购单点「接单」，成交后鼠币自动结算并记录。$/, function (m) { return 'Showing listings on ' + (PZ_EN_TEXT[m[1]] || m[1]) + ' only. Click Buy on a sell listing or Accept on a buy request; coins settle automatically and the trade is recorded.'; }],
    [/^去玩家交易市场发布「(.+)」的出售或求购，其他玩家就能看到并成交。$/, function (m) { return 'Post a sell listing or buy request for ' + (PZ_EN_TEXT[m[1]] || m[1]) + ' in the player market; other players will see it and can trade.'; }],
    [/^步骤 (\d) \/ 3$/, 'Step $1 / 3'],
    [/^步骤 3 \/ 3 · 自动发货完成$/, 'Step 3 / 3 · Delivery complete'],
    [/^确认商品、服务器与收货角色（(.+)），下一步进入模拟支付。$/, function (m) { return 'Confirm the item, server and receiving character (' + (PZ_EN_TEXT[m[1]] || m[1]) + ') before simulated payment.'; }],
    [/^收货角色：(.+)$/, 'Receiving character: $1'],
    [/^服务器：(.+?) · (.+?) · 物品将发放至角色 (.*) 的背包$/, function (m) { return 'Server: ' + (PZ_EN_TEXT[m[1]] || m[1]) + ' · ' + m[2] + ' · Item goes to character ' + m[3] + '’s backpack'; }],
    [/^服务器：(.+?) · (.+?) · 兑换码将发放至当前账号$/, function (m) { return 'Server: ' + (PZ_EN_TEXT[m[1]] || m[1]) + ' · ' + m[2] + ' · Code will be issued to this account'; }],
    [/^服务器：(.+)$/, function (m) { return 'Server: ' + (PZ_EN_ITEMS[m[1]] || PZ_EN_TEXT[m[1]] || m[1]); }],
    [/^· 将扣除 (.+?) 鼠币（游戏货币，无真实价值），不会真实扣款；点击「我已支付」后自动发货。$/, function (m) { return '· ' + m[1] + ' coins (game currency, no real value) will be deducted — no real charge. Delivery starts after you click “I have paid”.'; }],
    [/^· 将扣除 (.+?) 鼠币（游戏货币，无真实价值），不会真实扣款。$/, function (m) { return '· ' + m[1] + ' coins (game currency, no real value) will be deducted — no real charge.'; }],
    [/^用鼠币（游戏货币）支付，然后点击「我已支付」。当前服务器：(.*)$/, function (m) { return 'Pay with coins (game currency), then click “I have paid”. Current server: ' + String(m[1]).replace('宝贝一服', 'Baobei Server 1').replace('血十字二服', 'Blood Cross Server 2'); }],
    [/^余额 (\d+) 鼠币 · 无真实价值$/, 'Balance $1 coins · no real value'],
    [/^· (\d+(?:\.\d+)?) 鼠币 · (.+?) · 收货角色：(.+?) · 服务器：(.+)$/, function (m) { return '· ' + m[1] + ' coins · ' + m[2] + ' · Character: ' + m[3] + ' · Server: ' + (PZ_EN_TEXT[m[4]] || m[4]); }],
    [/^· 共 (\d+) 件物资 · 名下车辆 (\d+) 辆 · 鼠币余额 (\d+(?:\.\d+)?)$/, '· $1 items · $2 vehicles · Coin balance $3'],
    [/^(.+?)（(.+?)）· 服务器$/, '$1 ($2) · Server'],
    [/^· 收货角色$/, '· Character'],
    [/^· (.+?) · (宝贝一服|血十字二服)$/, function (m) { return ' · ' + (PZ_EN_ITEMS[m[1]] || m[1]) + ' · ' + (PZ_EN_TEXT[m[2]] || m[2]); }],
    [/^状态：(.+?) ·$/, function (m) { return 'Status: ' + (PZ_EN_TEXT[m[1]] || m[1]) + ' ·'; }],
    [/^🚗 (.+?) · (.+)$/, function (m) { return '🚗 ' + m[1] + ' · ' + (PZ_EN_ITEMS[m[2]] || m[2]); }],
    [/^(.+?) × (\d+)$/, function (m) { return (PZ_EN_ITEMS[m[1]] || m[1]) + ' × ' + m[2]; }],
    [/^游戏物品 · (.+)$/, function (m) { return 'Game item · ' + (PZ_EN_TEXT[m[1]] || m[1]); }],
    [/^(\d+(?:\.\d+)?) 鼠币$/, '$1 coins'],
    [/^鼠币余额 (\d+(?:\.\d+)?)$/, 'Coin balance $1'],
    [/^(\d+) 件$/, '$1 items'],
    [/^共 (\d+) 件$/, '$1 items'],
    [/^(\d+) 辆$/, '$1 vehicles'],
    [/^(\d+) 条$/, '$1 listings'],
    [/^显示 (\d+) \/ (\d+) 件游戏物品 · 分类「(.+)」$/, function (m) { return 'Showing ' + m[1] + ' / ' + m[2] + ' items · Category “' + (PZ_EN_TEXT[m[3]] || m[3]) + '”'; }],
    [/^加载更多（还有 (\d+) 件）$/, 'Load more ($1 left)'],
    [/^我的订单 · (\d+)$/, 'My orders · $1'],
    [/^找到 (\d+) 笔匹配「(.*)」的订单(?: · 账号 (.*))?$/, 'Found $1 orders matching “$2”$3'],
    [/^已成交 · (.+) → (.+)$/, function (m) { return 'Completed · ' + (PZ_EN_ITEMS[m[1]] || m[1]) + ' → ' + (PZ_EN_ITEMS[m[2]] || m[2]); }],
    [/^玩家交易 · (.+) × (\d+)$/, function (m) { return 'Player trade · ' + (PZ_EN_ITEMS[m[1]] || m[1]) + ' × ' + m[2]; }],
    [/^库存 (\d+)$/, 'Stock $1'],
    [/^库存 (\d+) · 售罄$/, 'Stock $1 · Sold out'],
    [/^仅剩 (\d+) 件$/, 'Only $1 left'],
    [/^(.+) 的背包还是空的$/, function (m) { return 'The ' + (PZ_EN_TEXT[m[1]] || m[1]) + ' backpack is empty'; }],
    [/^(.+) 还没有你的挂单$/, function (m) { return 'No listings from you on ' + (PZ_EN_TEXT[m[1]] || m[1]); }]
  ];
  function pzIsEn() {
    try { return !!(typeof document !== 'undefined' && document.documentElement && (document.documentElement.lang === 'en' || document.documentElement.classList.contains('lang-en'))); } catch (e) { return false; }
  }
  function pzEnPreserve(raw, out) {
    var lead = String(raw).match(/^\s*/)[0] || '';
    var trail = String(raw).match(/\s*$/)[0] || '';
    return lead + out + trail;
  }
  function pzEnTranslate(raw, node) {
    var t = trimStr(raw);
    if (!t) return null;
    var p = node && node.parentElement;
    var pc = p && p.classList ? p.classList : null;
    if (pc && pc.contains('pzdl-gs-desc')) {
      var card = p.closest ? p.closest('[data-pzdl-card]') : null;
      if (card) {
        var sku = card.getAttribute('data-pzdl-card');
        for (var ci = 0; ci < CATALOG.length; ci++) if (CATALOG[ci].sku === sku) return pzEnPreserve(raw, PZ_EN_CAT_DESC[CATALOG[ci].cat] || PZ_EN_CAT_DESC['其他']);
        return pzEnPreserve(raw, PZ_EN_CAT_DESC['其他']);
      }
    }
    if (pc && (pc.contains('pzdl-pdesc') || pc.contains('pzdl-cat-desc'))) return pzEnPreserve(raw, 'PZ survival supply · in-site item.');
    if (p && p.closest) {
      var bp = p.closest('.pzdl-gs-baghead p');
      if (bp) {
        var bfrag = { '（': ' (', '）· 服务器 ': ') · Server ', ' · 收货角色 ': ' · Character ', ' · 共 ': ' · ', ' 件 · 名下车辆 ': ' items · Vehicles ', ' 辆 · 鼠币余额 ': ' · Coin balance ' };
        if (bfrag[t] != null) return pzEnPreserve(raw, bfrag[t]);
      }
      if (p.closest('#pzdl-orders-summary')) {
        var sfrag = { '找到': 'Found', '笔匹配「': ' orders matching “', '」的订单': '”', '· 账号': '· Account', '当前账号': 'Signed in', '· 共': '·', '笔订单': 'orders', '共': 'Total', '笔订单 · 本机记录': 'orders · local records' };
        if (sfrag[t] != null) return pzEnPreserve(raw, sfrag[t]);
      }
      if (p.closest('.pzdl-gs-vehinfo')) {
        if (t === '车牌') return pzEnPreserve(raw, 'Plate');
        if (t === '状态：' || t === '状态') return pzEnPreserve(raw, 'Status: ');
      }
    }
    if (PZ_EN_TEXT[t] != null) return pzEnPreserve(raw, PZ_EN_TEXT[t]);
    if (PZ_EN_ITEMS[t] != null) return pzEnPreserve(raw, PZ_EN_ITEMS[t]);
    for (var name in PZ_EN_ITEMS) {
      if (Object.prototype.hasOwnProperty.call(PZ_EN_ITEMS, name) && t.length > name.length && t.slice(-name.length) === name && !/[\u3400-\u9fff]/.test(t.slice(0, t.length - name.length))) {
        return pzEnPreserve(raw, t.slice(0, t.length - name.length) + PZ_EN_ITEMS[name]);
      }
    }
    for (var ri = 0; ri < PZ_EN_RULES.length; ri++) {
      var m = t.match(PZ_EN_RULES[ri][0]);
      if (m) {
        var rep = typeof PZ_EN_RULES[ri][1] === 'function' ? PZ_EN_RULES[ri][1](m) : t.replace(PZ_EN_RULES[ri][0], PZ_EN_RULES[ri][1]);
        return pzEnPreserve(raw, rep);
      }
    }
    return null;
  }
  function pzEnApply(root) {
    if (!root || !pzIsEn()) return;
    try {
      var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode: function (node) {
          var pe = node.parentElement;
          if (!pe) return NodeFilter.FILTER_REJECT;
          var tag = pe.tagName;
          if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEXTAREA' || tag === 'CODE' || tag === 'PRE') return NodeFilter.FILTER_REJECT;
          if (pe.closest && pe.closest('svg, [data-i18n-skip]')) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      });
      var nodes = [], n;
      while ((n = walker.nextNode())) nodes.push(n);
      for (var i = 0; i < nodes.length; i++) {
        var out = pzEnTranslate(nodes[i].nodeValue, nodes[i]);
        if (out != null && out !== nodes[i].nodeValue) nodes[i].nodeValue = out;
      }
      var attrs = root.querySelectorAll ? root.querySelectorAll('[placeholder], [aria-label], [title]') : [];
      for (var a = 0; a < attrs.length; a++) {
        var el = attrs[a];
        ['placeholder', 'aria-label', 'title'].forEach(function (attr) {
          var v = el.getAttribute(attr);
          if (!v) return;
          var tv = trimStr(v);
          var en = PZ_EN_ATTR[tv] || PZ_EN_TEXT[tv] || PZ_EN_ITEMS[tv];
          if (en) el.setAttribute(attr, en);
        });
      }
    } catch (e) { /* noop */ }
  }
  function pzEnApplyAll() {
    if (!pzIsEn()) return;
    var roots = ['#shop', '#pzdl-overlay', '#pzdl-toasts', '#pzdl-root'];
    for (var i = 0; i < roots.length; i++) {
      var el = null;
      try { el = document.querySelector(roots[i]); } catch (e) { /* noop */ }
      if (el) pzEnApply(el);
    }
  }
  var pzEnTimer = null;
  function pzEnSchedule() {
    if (!pzIsEn() || pzEnTimer) return;
    pzEnTimer = setTimeout(function () { pzEnTimer = null; try { pzEnApplyAll(); } catch (e) { /* noop */ } }, 25);
  }
  var pzEnObserver = null;
  function installPzEn() {
    if (!pzIsEn() || typeof MutationObserver === 'undefined') return;
    try {
      if (pzEnObserver) { pzEnObserver.disconnect(); pzEnObserver = null; }
      pzEnObserver = new MutationObserver(function () { pzEnSchedule(); });
      pzEnObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
      pzEnSchedule();
    } catch (e) { /* noop */ }
  }

  function initBrowser() {
    if (initialized) return;
    if (!document.body) return;
    if (isApiOnlyPage()) {
      /* API-only 页面（如 terminal.html）：只暴露 window.PZShop，不注入商店 / 弹层 / 订单底栏 / 样式 */
      initialized = true;
      try { getCore().reconcile(); } catch (eAPI) { /* noop */ }
      try { authSig = authSigOf(getAuthState()); } catch (eAPI2) { /* noop */ }
      try { document.documentElement.setAttribute('data-pz-delivery', 'ready'); } catch (eAPI3) { /* noop */ }
      return;
    }
    initialized = true;
    try {
      ensureUiNodes();
      getCore();
      hookAuth();
      storeServer = loadStoredServer();
      ensureStore();
      try { injectAdminCatalogButton(); } catch (eAI) { /* noop */ }
      try {
        var adminModalEl = document.getElementById('adminModal');
        if (adminModalEl && typeof MutationObserver !== 'undefined') {
          var adminObs = new MutationObserver(function () {
            if (!document.getElementById('pzdlAdminCatalogTab')) { try { injectAdminCatalogButton(); } catch (eMO) { /* noop */ } }
          });
          adminObs.observe(adminModalEl, { childList: true, subtree: true });
        }
      } catch (eAO) { /* noop */ }
      document.addEventListener('click', function (ev) {
        var trig = ev.target && ev.target.closest ? ev.target.closest('[data-pzdl-catalog-admin]') : null;
        if (!trig) return;
        ev.preventDefault();
        ev.stopPropagation();
        openCatalogAdmin();
      }, true);
      try { installPzEn(); } catch (eEN) { /* noop */ }
      try { getCore().reconcile(); } catch (e) { /* noop */ }
      updateDock();
      refreshStore();
      authSig = authSigOf(getAuthState());
      if (!authPollTimer) authPollTimer = setInterval(pollAuth, 700);
      window.addEventListener('focus', pollAuth);
      window.addEventListener('pageshow', pollAuth);
      document.addEventListener('visibilitychange', function () { if (!document.hidden) pollAuth(); });
      document.documentElement.setAttribute('data-pz-delivery', 'ready');
    } catch (err) {
      root.__PZ_DELIVERY_INIT_ERROR__ = err;
      document.documentElement.setAttribute('data-pz-delivery', 'error');
    }
  }

  /* ======================================================================
   * 10. 公开 API 与自动初始化
   * ==================================================================== */

  var PZShop = {
    __pzDelivery: true,
    version: VERSION,
    storageKey: STORAGE_KEY,
    delays: { pay: PAY_DELAY_MS, fulfill: FULFILL_DELAY_MS },
    createCore: createCore
  };

  Object.defineProperty(PZShop, 'skus', {
    enumerable: true,
    get: function () { return CATALOG.map(cloneProduct); }
  });

  PZShop.servers = SERVERS.map(function (sv) { return { id: sv.id, name: sv.name, en: sv.en }; });
  PZShop.getServer = function () { return normalizeServer(storeServer); };
  PZShop.setServer = function (id) {
    var sv = normalizeServer(id);
    if (!sv) return normalizeServer(storeServer);
    if (typeof document === 'undefined') return sv;
    ensureStore();
    storeServer = sv;
    saveStoredServer(sv);
    refreshStore();
    return storeServer;
  };
  PZShop.serverStorageKey = SERVER_STORAGE_KEY;

  PZShop.maintenanceKey = MAINTENANCE_KEY;
  PZShop.isMaintenance = function () { return maintenanceOn(); };
  /** 维护开关：true=暂停买卖（默认），false=恢复正常营业；写入 localStorage['pz_shop_maintenance']。 */
  PZShop.setMaintenance = function (on) {
    var v = !!(on === true || on === 1 || on === '1' || on === 'true' || on === 'on');
    try { root.localStorage.setItem(MAINTENANCE_KEY, v ? '1' : '0'); } catch (e) { /* noop */ }
    if (typeof document !== 'undefined') {
      try {
        var trViews = ['confirm', 'pay', 'success', 'trade', 'trade-success', 'game', 'auth'];
        if (v && ui.open && !ui.busy && trViews.indexOf(ui.view) >= 0) closeModal();
        refreshStore();
        if (ui.open && ui.view === 'catalog-admin') renderCatalogAdmin();
      } catch (e2) { /* noop */ }
    }
    return v;
  };

  PZShop.openCatalogAdmin = function () {
    if (typeof document === 'undefined') return false;
    return openCatalogAdmin();
  };
  PZShop.catalog = {
    list: catalogAdminList,
    custom: readCatalogCustom,
    save: catalogAdminSave,
    setHidden: catalogAdminSetHidden,
    remove: catalogAdminDelete,
    restore: catalogAdminRestore,
    reset: catalogAdminReset,
    rebuild: rebuildCatalog,
    categories: CATALOG_CATS.slice()
  };
  PZShop.getVehicles = function (gameName) {
    try { return root.PZVehicles ? root.PZVehicles.forPlayer(gameName) : []; } catch (e) { return []; }
  };

  PZShop.open = function (sku, hint) {
    if (typeof document === 'undefined') return null;
    if (!trimStr(sku)) return null;
    if (maintenanceOn()) { toast(MAINT_TOAST, 'error'); return null; }
    if (isCatalogSkuBlocked(sku)) {
      var blockedP = catalogFindAdmin(trimStr(sku));
      toast('「' + ((blockedP && blockedP.name) || trimStr(sku)) + '」已下架，暂时不能购买。', 'error');
      return null;
    }
    ensureUiNodes();
    var product = getCore().resolveProduct(sku, hint || {});
    openConfirm(product, { trigger: document.activeElement });
    return product;
  };

  PZShop.openOrders = function (query) {
    if (typeof document === 'undefined') return;
    ensureUiNodes();
    openOrdersPanel({ query: typeof query === 'string' ? query : '', trigger: document.activeElement });
  };

  PZShop.orders = function (query) {
    if (typeof document === 'undefined') return [];
    return scopedOrders(query);
  };

  PZShop.close = function () {
    if (typeof document === 'undefined') return;
    closeModal();
  };

  PZShop.reconcile = function () {
    if (typeof document === 'undefined') return [];
    var list = getCore().reconcile();
    if (ui.open && ui.view === 'orders') updateOrdersResults();
    updateDock();
    return list;
  };

  PZShop.setCodeGenerator = function (fn) {
    if (typeof document === 'undefined') {
      throw shopError('NO_DOM', 'setCodeGenerator 只能在浏览器环境中对默认商店实例调用。');
    }
    return getCore().setCodeGenerator(fn);
  };

  /* ---------------- 打赏（游戏转账）公开 API ---------------- */
  PZShop.tipConfig = { maxSingle: TIP_MAX_SINGLE, dailyLimit: TIP_DAILY_LIMIT, defaultServer: 'bao', storageKey: TIPS_KEY };
  /**
   * 打赏：PZShop.tip(fromEmail, toEmail, amount, note, opts?)
   * - 同步返回结果对象（不抛业务异常；可 await）。成功：{ok:true, tipId, balance, fromBalance, toBalance, ...}
   * - 失败：{ok:false, code, message, shortfall?}
   * - 若页面存在 PZ_AUTH：必须已登录，且 fromEmail 必须等于当前登录邮箱（省略 fromEmail 时自动用当前登录邮箱）。
   * - opts: { server:'bao'|'ace', tipId, postId }；默认 server = 当前商店服务器 || 'bao'。
   */
  PZShop.tip = function (fromEmail, toEmail, amount, note, opts) {
    opts = opts || {};
    var auth = getAuthState();
    var from = trimStr(fromEmail);
    if (auth && auth.enabled) {
      if (!auth.email) return { ok: false, code: 'AUTH_REQUIRED', message: '请先登录后再打赏。' };
      if (!from) from = auth.email;
      if (from.toLowerCase() !== String(auth.email).toLowerCase()) return { ok: false, code: 'FROM_MISMATCH', message: '只能使用当前登录账号打赏，不能替其他账号付款。' };
    }
    var o = {
      server: opts.server || normalizeServer(storeServer) || 'bao',
      tipId: opts.tipId || opts.id || '',
      postId: opts.postId || opts.post || ''
    };
    var res;
    try {
      res = getCore().tip(from, toEmail, amount, note, o);
    } catch (e) {
      return { ok: false, code: (e && e.code) || 'TIP_ERROR', message: (e && e.message) || '打赏失败，请稍后重试。' };
    }
    if (res && res.ok) {
      try {
        if (typeof document !== 'undefined' && document.dispatchEvent) document.dispatchEvent(new CustomEvent('pz-tip-change', { detail: res }));
      } catch (eEv) { /* noop */ }
    }
    return res;
  };
  PZShop.tips = function (filter) {
    try { return getCore().listTips(filter || {}); } catch (e) { return []; }
  };
  PZShop.listTips = PZShop.tips;
  PZShop.getTip = function (tipId) {
    try { return getCore().getTip(tipId); } catch (e) { return null; }
  };

  root.PZShop = PZShop;

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initBrowser, { once: true });
    } else {
      initBrowser();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
