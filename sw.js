/* ==========================================================================
 * 僵尸毁灭工程养老鼠服官网 · Service Worker
 * --------------------------------------------------------------------------
 * 策略：所有同源 GET 请求一律 network-first（先走网络，成功则顺手写入缓存），
 *       网络失败时回退到 Cache Storage；非 GET 与外域请求完全不拦截。
 * 预缓存：站点外壳（index.html、manifest、图标、pz-app.js/css、安装落地页、二维码）；
 *         安装时还会扫描 index.html 里引用的同源 css/js/图片/字体，一并预缓存，
 *         这样后加的 pz-delivery.js、assets/* 等也能离线可用。
 * 更新：改动外壳文件后请递增 VERSION，避免旧缓存残留。
 * ========================================================================== */

'use strict';

/* v1.4.7：.22 多管理员（pz-main 212,555 / pz-admin-zones 138,258 / pz-apple.css 408,287；CORE 41 不变；强刷缓存） */
const VERSION = 'v1.4.11';
const CACHE_PREFIX = 'pz-shell-';
const CACHE_NAME = CACHE_PREFIX + VERSION;

const SCOPE_URL = new URL(self.registration.scope);
const INDEX_URL = new URL('index.html', SCOPE_URL).href;
const SW_URL = new URL('sw.js', SCOPE_URL).href;

/* 站点外壳：必须与 pz-site/ 下实际文件对应（安装时逐个抓取，单个失败不会拖垮整个安装） */
const CORE_ASSETS = [
  'manifest.json',
  'icon-192.png',
  'icon-512.png',
  'apple-touch-icon.png',
  'pz-app.js',
  'pz-app.css',
  'mobile-app.html',
  'qr-open.png',
  'avatar.jpg',
  'avatar-512.jpg',
  /* 新版首页的样式、商店、实时在线与库存脚本：首页会引用它们，这里显式列入以保离线首开即完整 */
  'pz-apple.css',
  'pz-delivery.js',
  'pz-status.js',
  'pz-stocks.js',
  'pz-chat.js',
  'pz-feedback.js',
  'pz-update.js',
  /* .19 实时使用人数（官方站 + App 共用同一 presence 逻辑；App 刷新栏读取） */
  'pz-presence.js',
  /* .20 1s 级实时状态推送（SSE pzsite_live_status；index/live/terminal 加载） */
  'pz-live-push.js',
  'version.json',
  /* 全量中文物品 / 娱乐分类 / 全车型数据（pz-main.js 动态加载，index 无直接引用；显式列入保离线可用） */
  'pz-items-all.js',
  /* 拆页重构（2026-12-23）：5 个独立子页 + 共享主脚本/i18n/首页服务器/地图脚本。
   * 它们只在各自页面或按需引用，index.html 不一定全部直接引用，因此显式列入 CORE。 */
  'live.html',
  'stocks.html',
  'shop.html',
  'feed.html',
  'guides.html',
  'pz-main.js',
  'pz-i18n.js',
  'pz-hero-servers.js',
  'pz-server-map.js',
  'pz-admin-zones.js',
  /* 鼠服终端（2026-12-23）：独立 QQ 壳（4 tab）+ 服务器组件（基础信息/在线名单/只读活点地图）。
   * 终端页由 pz-app.js 的 API-only 模式注册 SW/自动升级（不注入安装 UI）；显式列入 CORE 保离线。 */
  /* .21 鼠服 MIDI 库（试听 Web Audio 合成 / 曲库数据内嵌 notes；无音频文件；页面含 pz-app.js） */
  'music.html',
  'music-data.js',
  'terminal.html',
  'pz-terminal.css',
  'pz-terminal.js',
  'pz-terminal-servers.css',
  'pz-terminal-servers.js',
  /* .18 新地图资源（pz-design 重做 #server-map；base 1.36MB 暗色诺克斯县底图 + 47 条地名 + 说明）*/
  /* .19 压缩底图：WebP 294KB 替代原 1.36MB PNG（WebP q85，-78%）；PNG 已物理删除 */
  'assets/map/knox-base.webp',
  'assets/map/knox-labels.json',
  'assets/map/manifest.json'
].map((path) => new URL(path, SCOPE_URL).href);

/* 安装时扫描 index.html 中引用的同源静态资源（不包含体积较大的音视频） */
const LINKABLE_EXT = /\.(?:css|js|mjs|json|png|jpe?g|webp|avif|gif|svg|ico|woff2?|ttf|otf|html?)$/i;
const MAX_LINKED_ASSETS = 32;

/* --------------------------------------------------------------------------
 * 安装：预缓存壳体 + 自动发现 index.html 引用的静态资产
 * ------------------------------------------------------------------------ */
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);

    const coreTask = Promise.all(CORE_ASSETS.map(async (url) => {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res && res.ok) await putClean(cache, url, res);
      } catch (err) {
        /* 单个可选资源缺失不应导致整个 SW 安装失败 */
      }
    }));

    const indexTask = (async () => {
      let res = null;
      try {
        res = await fetch(new Request(INDEX_URL, { cache: 'reload' }));
      } catch (err) { /* 离线安装：跳过 */ }
      if (!res || !res.ok) {
        /* 某些托管会把 index.html 指到目录根，兜底再试一次根地址 */
        try {
          const alias = await fetch(new Request(new URL('./', SCOPE_URL).href, { cache: 'reload' }));
          if (alias && alias.ok) res = alias;
        } catch (err) { /* ignore */ }
      }
      if (!res || !res.ok) return;
      let html = '';
      try { html = await res.clone().text(); } catch (err) { /* ignore */ }
      await putClean(cache, INDEX_URL, res);
      if (html) await precacheLinkedAssets(cache, html);
    })();

    await Promise.all([indexTask, coreTask]);
    await self.skipWaiting();
  })());
});

/* 激活：清理旧版本缓存，立即接管已打开的页面 */
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
    } catch (err) { /* ignore */ }
    await self.clients.claim();
  })());
});

/* --------------------------------------------------------------------------
 * 抓取：仅拦截同源 GET；其余交给浏览器默认处理
 * ------------------------------------------------------------------------ */
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch (err) {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  /* 以下三类即使同源 GET 也不接管，交给浏览器原生处理：
   *  - SSE 实时流（Accept: text/event-stream）：缓存克隆会等不到流结束，绝不能拦；
   *  - Range 请求（音视频拖动/分片下载）：可能返回 206，不走缓存壳；
   *  - 页面显式声明 cache:'no-store' 的轮询（如 pz-status.js 的在线人数）：本就要求不缓存。 */
  if ((request.headers.get('accept') || '').indexOf('text/event-stream') !== -1) return;
  if (request.headers.has('range')) return;
  if (request.cache === 'no-store') return;

  event.respondWith(networkFirst(request, url));
});

/* --------------------------------------------------------------------------
 * network-first：网络 → 缓存 → 离线兜底
 * ------------------------------------------------------------------------ */
async function networkFirst(request, url) {
  const cache = await caches.open(CACHE_NAME);
  const navigation = request.mode === 'navigate';

  try {
    let fresh = await fetch(request);

    /* 导航请求若被 3xx 重定向且拿到的是 opaqueredirect，则手动跟随一次，拿到可缓存的 200 */
    if (navigation && fresh.type === 'opaqueredirect') {
      try {
        fresh = await fetch(new Request(request, { redirect: 'follow' }));
      } catch (err) {
        fresh = await fetch(request.url, { redirect: 'follow', credentials: 'same-origin' });
      }
      /* 跟随后得到的是 redirected 响应；直接把它交回导航会触发“重定向响应”限制，
       * 因此读成一份干净的 200 响应再返回（缓存里也存这一份）。 */
      if (fresh && fresh.redirected) fresh = await cleanResponse(fresh);
    }

    if (fresh && fresh.status === 200 && fresh.type === 'basic') {
      if (navigation) {
        /* 首页的任意入口（/?utm=…、/index.html?utm=…）都同步刷新外壳缓存 */
        if (isShellPath(url)) await putClean(cache, INDEX_URL, fresh);
        await putClean(cache, request.url, fresh);
      } else {
        await putClean(cache, request.url, fresh);
      }
    } else if (navigation && !fresh.ok) {
      /* 5xx 等异常时，有缓存就先用缓存把页面撑起来 */
      const fallback = await cachedNavigation(cache, url);
      if (fallback) return fallback;
    }
    return fresh;
  } catch (err) {
    /* 断网 / 请求失败：优先精确匹配缓存 */
    const exact = await cache.match(request, { ignoreVary: true });
    if (exact) return exact;

    if (navigation) {
      const fallback = await cachedNavigation(cache, url);
      if (fallback) return fallback;
      return offlinePage();
    }

    /* 同源静态资源：去掉查询串再找一次（如 ?v=20261222） */
    const loose = await cache.match(request, { ignoreSearch: true, ignoreVary: true });
    if (loose) return loose;

    return new Response('离线中：这个资源还没有被缓存。请联网后再试。', {
      status: 503,
      statusText: 'Service Unavailable',
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }
}

/* 导航回退：优先同路径缓存（含无扩展名的目录地址），最后统一回退首页外壳 */
async function cachedNavigation(cache, url) {
  const candidates = [];
  if (isShellPath(url)) candidates.push(INDEX_URL);

  const clean = url.origin + url.pathname;
  candidates.push(clean);
  if (url.pathname.endsWith('/')) candidates.push(url.origin + url.pathname + 'index.html');

  for (const candidate of candidates) {
    const hit = await cache.match(candidate, { ignoreVary: true });
    if (hit) return hit;
  }
  return cache.match(INDEX_URL, { ignoreVary: true });
}

function isShellPath(url) {
  const scopePath = SCOPE_URL.pathname;
  return url.pathname === scopePath || url.pathname === scopePath + 'index.html';
}

/* --------------------------------------------------------------------------
 * 缓存写入：只存同源 200 basic 响应；若是跟随重定向得到的响应，转成干净的 200 再存，
 * 避免离线回放时浏览器因“重定向响应”拒绝渲染。
 * ------------------------------------------------------------------------ */
async function putClean(cache, key, response) {
  if (!response || response.status !== 200 || response.type !== 'basic') return false;
  try {
    let store;
    if (response.redirected) {
      const headers = new Headers(response.headers);
      headers.delete('content-encoding');
      headers.delete('content-length');
      const body = await response.clone().arrayBuffer();
      store = new Response(body, { status: 200, statusText: 'OK', headers });
    } else {
      store = response.clone();
    }
    await cache.put(key, store);
    return true;
  } catch (err) {
    return false;
  }
}

/* 把跟随重定向得到的响应改写成 redirected=false 的普通 200 响应（正文已解码，去掉编码头） */
async function cleanResponse(response) {
  if (!response || !response.redirected) return response;
  const headers = new Headers(response.headers);
  headers.delete('content-encoding');
  headers.delete('content-length');
  let body;
  try {
    body = await response.clone().arrayBuffer();
  } catch (err) {
    body = await response.text();
  }
  return new Response(body, {
    status: response.status === 200 ? 200 : response.status,
    statusText: 'OK',
    headers
  });
}

/* 扫描 index.html 里引用的同源静态资源并预缓存（pz-delivery.js、额外 css、图片等） */
async function precacheLinkedAssets(cache, html) {
  try {
    const base = new URL('./', SCOPE_URL);
    const found = new Set();
    const attrRe = /\b(?:src|href|poster)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'<>`]+))/gi;
    let m;
    while ((m = attrRe.exec(html)) && found.size < MAX_LINKED_ASSETS) {
      const raw = (m[1] || m[2] || m[3] || '').trim();
      if (!raw || raw[0] === '#' || /^(?:data|blob|mailto|tel|javascript):/i.test(raw)) continue;
      let absolute;
      try {
        absolute = new URL(raw, INDEX_URL);
      } catch (err) { continue; }
      if (absolute.origin !== self.location.origin) continue;
      if (absolute.protocol !== 'http:' && absolute.protocol !== 'https:') continue;
      absolute.hash = '';
      if (!LINKABLE_EXT.test(absolute.pathname)) continue;
      if (absolute.href === SW_URL) continue;
      if (isShellPath(absolute) && absolute.pathname === SCOPE_URL.pathname + 'index.html') continue;
      if (CORE_ASSETS.indexOf(absolute.href) !== -1) continue;
      found.add(absolute.href);
    }

    await Promise.all(Array.from(found).map(async (assetUrl) => {
      try {
        const res = await fetch(new Request(assetUrl, { cache: 'reload' }));
        if (res && res.ok) await putClean(cache, assetUrl, res);
      } catch (err) { /* 单个资源失败忽略 */ }
    }));
  } catch (err) { /* 解析失败不影响安装 */ }
}

/* 离线兜底页：只有在连首页外壳缓存都没有时才会出现 */
function offlinePage() {
  const html = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="theme-color" content="#0a0a0a"><title>暂时离线 · 养老鼠服官网</title>' +
    '<style>html,body{height:100%;margin:0}body{display:flex;align-items:center;justify-content:center;' +
    'background:#0a0a0a;color:#eef5f2;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;' +
    'text-align:center;padding:24px;box-sizing:border-box}.box{max-width:360px}.dot{width:56px;height:56px;margin:0 auto 22px;' +
    'border-radius:16px;background:linear-gradient(135deg,#c8f54b,#ff5a45);display:flex;align-items:center;justify-content:center;' +
    'font-weight:900;font-size:22px;color:#08110a;letter-spacing:-1px}h1{font-size:24px;margin:0 0 10px;letter-spacing:-.5px}' +
    'p{color:#93a5a0;font-size:14px;line-height:1.8;margin:0 0 22px}a{display:inline-block;padding:11px 26px;border-radius:999px;' +
    'background:#c8f54b;color:#08110a;font-weight:800;text-decoration:none;font-size:14px}</style></head><body>' +
    '<div class="box"><div class="dot">PZ</div><h1>暂时离线</h1>' +
    '<p>页面还没缓存好，或者网络刚刚断开了。连上网络后重试一次即可。</p>' +
    '<a href="./">重新加载</a></div></body></html>';
  return new Response(html, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

/* 简单消息通道：支持手动 skipWaiting 与探活（供页面 / 自测使用） */
self.addEventListener('message', (event) => {
  const data = event.data;
  if (data === 'SKIP_WAITING' || (data && data.type === 'SKIP_WAITING')) {
    self.skipWaiting();
    return;
  }
  if (data && data.type === 'PZ_PING' && event.source && typeof event.source.postMessage === 'function') {
    event.source.postMessage({ type: 'PZ_PONG', version: VERSION, cache: CACHE_NAME });
  }
});
