/*!
 * PZ 自动升级控制器 — pz-update.js
 * ---------------------------------------------------------------------------
 * 作用：让所有页面（index / live / stocks / shop / feed / guides / mobile-app）
 * 在启动时、每 6 分钟、以及页面回到前台（visibilitychange）时检查新版本：
 *   1) navigator.serviceWorker.register + registration.update()（新 SW 安装/接管）；
 *   2) fetch('version.json', { cache: 'no-store' })（站点版本文件，每次改版更新）；
 *   3) 发现新版本 → toast「🔄 发现新版本，已自动更新」→ 自动 reload 一次；
 *   4) controllerchange（旧页面被新 SW 接管）→ 同样 toast + reload 一次；
 *   5) 防循环：sessionStorage 记录 reload guard，同一标签页不会连续刷新。
 * 离线：fetch/update 失败全部静默吞掉（state.error 留痕），不抛未捕获异常。
 * 依赖：同目录 sw.js / version.json（SW 已含 skipWaiting + clients.claim + SKIP_WAITING）。
 * 加载：index 与 5 个子页由 pz-app.js 自动注入；mobile-app.html 直接 defer 引入。
 * 公开：window.PZUpdate { version, checkNow(reason), checkForUpdate, getState() }
 * 事件：pz:update-ready / pz:update-checked / pz:update-found / pz:update-installed
 *       / pz:update-reload / pz:update-controllerchange
 * ---------------------------------------------------------------------------
 */
(function () {
  'use strict';
  if (window.PZUpdate) return;

  var scriptEl = document.currentScript || document.querySelector('script[src*="pz-update.js"]');
  var scriptSrc = (scriptEl && scriptEl.src) || location.href;
  var base = new URL('./', scriptSrc).href;
  var VERSION_URL = new URL('version.json', base).href;
  var SW_URL = new URL('sw.js', base).href;

  var CHECK_INTERVAL_MS = 6 * 60 * 1000; /* 6 分钟（要求 5–10 分钟） */
  var SEEN_KEY = 'pz_app_version_seen';   /* 已见版本（localStorage，跨标签/跨页面） */
  var BASE_KEY = 'pz_app_page_version';    /* 本标签页当前页面所加载的版本（sessionStorage，刷新后保留） */
  var RELOAD_KEY = 'pz_app_auto_reload';  /* reload guard（sessionStorage，仅本标签） */
  var TOAST_ID = 'pz-update-toast';
  var TOAST_TEXT = '🔄 发现新版本，已自动更新';
  var TOAST_TEXT_EN = '🔄 New version found — updated automatically';
  var RELOAD_DELAY_MS = 1400;
  var STARTUP_SETTLE_MS = 1400;

  var state = {
    ready: false,
    supported: !!(window.fetch && window.Promise && window.URL),
    swSupported: 'serviceWorker' in navigator,
    currentVersion: null,
    seenVersion: null,
    lastCheckAt: 0,
    lastCheckReason: '',
    lastError: null,
    updateFound: false,
    reloading: false,
    reloadCount: 0,
    toastShown: false,
    sw: null,
    controllerChangeCount: 0,
    intervalMs: CHECK_INTERVAL_MS
  };
  var reg = null;
  var hadController = !!(('serviceWorker' in navigator) && navigator.serviceWorker.controller);
  var timer = null;
  var checking = false;
  var booted = false;

  function now() { return Date.now(); }
  function isEN() {
    try {
      return localStorage.getItem('pz_lang') === 'en' ||
        document.documentElement.lang === 'en' ||
        document.documentElement.classList.contains('lang-en');
    } catch (e) { return false; }
  }
  function toastText() { return isEN() ? TOAST_TEXT_EN : TOAST_TEXT; }

  function safeRead(key, storage) {
    try { return (storage || window.localStorage).getItem(key); } catch (e) { return null; }
  }
  function safeWrite(key, val, storage) {
    try { (storage || window.localStorage).setItem(key, val); return true; } catch (e) { return false; }
  }
  function emit(name, detail) {
    try {
      window.dispatchEvent(new CustomEvent(name, { detail: detail || {} }));
    } catch (e) {}
  }

  /* ------------------------------ toast ------------------------------ */
  function ensureToast() {
    var t = document.getElementById(TOAST_ID);
    if (t) return t;
    t = document.createElement('div');
    t.id = TOAST_ID;
    t.setAttribute('role', 'status');
    t.setAttribute('aria-live', 'polite');
    t.hidden = true;
    t.style.cssText = [
      'position:fixed', 'left:50%', 'bottom:calc(24px + env(safe-area-inset-bottom, 0px))',
      'transform:translateX(-50%)', 'z-index:2147483550',
      'max-width:min(92vw, 420px)', 'padding:12px 18px', 'border-radius:12px',
      'background:#1d1d1f', 'color:#fff', 'font:600 14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif',
      'text-align:center', 'box-shadow:0 12px 34px rgba(0,0,0,.34)',
      'opacity:0', 'transition:opacity .2s ease, transform .2s ease',
      'pointer-events:none', 'white-space:normal', 'word-break:break-word'
    ].join(';');
    (document.body || document.documentElement).appendChild(t);
    return t;
  }
  function showToast(text) {
    try {
      var t = ensureToast();
      t.textContent = text || TOAST_TEXT;
      t.hidden = false;
      t.style.display = 'block';
      t.style.opacity = '1';
      var baseTransform = 'translateX(-50%)';
      t.style.transform = baseTransform + ' translateY(0)';
      state.toastShown = true;
    } catch (e) {}
  }
  function hideToast() {
    try {
      var t = document.getElementById(TOAST_ID);
      if (!t) return;
      t.style.opacity = '0';
      setTimeout(function () { if (t && t.parentNode) t.style.display = 'none'; }, 250);
    } catch (e) {}
  }

  /* --------------------------- reload guard --------------------------- */
  function autoReload(tag) {
    if (state.reloading) return false;
    var rec = null;
    try { rec = JSON.parse(safeRead(RELOAD_KEY, window.sessionStorage) || 'null'); } catch (e) { rec = null; }
    if (rec && typeof rec.ts === 'number') {
      var age = now() - rec.ts;
      /* 同一原因 1 小时内只自动刷新一次；任何原因连续刷新也至少间隔 8 秒（避免相互触发循环） */
      if (rec.tag === tag && age < 3600000) return false;
      if (age < 8000) return false;
    }
    state.reloading = true;
    state.reloadCount += 1;
    safeWrite(RELOAD_KEY, JSON.stringify({ tag: tag, ts: now() }), window.sessionStorage);
    showToast(toastText());
    emit('pz:update-found', { tag: tag, version: state.currentVersion });
    emit('pz:update-reload', { tag: tag, version: state.currentVersion });
    setTimeout(function () {
      try { location.reload(); } catch (e) {}
    }, RELOAD_DELAY_MS);
    return true;
  }

  /* ------------------------ version comparison ------------------------ */
  function applyVersion(version, reason) {
    version = String(version == null ? '' : version).trim();
    if (!version) return { changed: false, error: 'empty-version' };
    state.currentVersion = version;
    state.lastCheckReason = reason || state.lastCheckReason;
    var seen = safeRead(SEEN_KEY, window.localStorage);
    state.seenVersion = seen;
    var base = safeRead(BASE_KEY, window.sessionStorage);
    state.pageVersion = base;
    if (base == null) {
      /* 本标签页第一次检查：记下当前页面版本（= 当前页面 HTML/脚本对应的版本），不刷新；
       * 若 localStorage 尚无已见版本（首访），也一并初始化。 */
      safeWrite(BASE_KEY, version, window.sessionStorage);
      state.pageVersion = version;
      if (seen == null) {
        safeWrite(SEEN_KEY, version, window.localStorage);
        state.seenVersion = version;
      }
      return { changed: false, initialized: true, version: version };
    }
    if (base !== version) {
      /* 本标签页页面还是旧版本，而线上 version.json 已变 → 先把「页面版本/已见版本」写成新值
       * （reload 后一致，不会二次触发），再提示 + 自动刷新一次（sessionStorage guard 防循环）。
       * 用本标签页的 pageVersion 比较而非只看 localStorage：旧标签页即使别的标签已先发现新版本，
       * 也能各自刷新一次；新开的标签页加载的就是新版，不会无谓刷新。 */
      safeWrite(BASE_KEY, version, window.sessionStorage);
      safeWrite(SEEN_KEY, version, window.localStorage);
      state.pageVersion = version;
      state.seenVersion = version;
      state.updateFound = true;
      var reloading = autoReload('version:' + version);
      return { changed: true, previous: base, version: version, reloading: reloading };
    }
    /* 本标签页页面已是最新版本：同步 seen（可能是其它标签/旧版遗留）但不再刷新 */
    if (seen !== version) safeWrite(SEEN_KEY, version, window.localStorage);
    state.seenVersion = version;
    return { changed: false, version: version, seenVersion: version };
  }

  async function fetchVersion(reason) {
    if (!state.supported) return { changed: false, error: 'unsupported' };
    if (navigator.onLine === false) return { changed: false, error: 'offline', skipped: true };
    try {
      var res = await fetch(VERSION_URL + (VERSION_URL.indexOf('?') === -1 ? '?t=' : '&t=') + now(), {
        cache: 'no-store',
        credentials: 'same-origin'
      });
      if (!res || !res.ok) {
        state.lastError = 'version-http-' + (res && res.status);
        return { changed: false, error: state.lastError };
      }
      var data = await res.json();
      if (!data || !data.version) {
        state.lastError = 'version-invalid';
        return { changed: false, error: state.lastError };
      }
      state.lastError = null;
      return applyVersion(data.version, reason);
    } catch (err) {
      state.lastError = 'version-fetch-failed';
      return { changed: false, error: state.lastError };
    }
  }

  function bindRegistration(r) {
    if (!r || r.__pzUpdateBound) return;
    r.__pzUpdateBound = true;
    try {
      r.addEventListener('updatefound', function () {
        state.updateFound = true;
        state.lastCheckReason = 'updatefound';
        emit('pz:update-installed', { state: 'found', waiting: !!r.waiting });
        var nw = r.installing;
        if (nw) {
          nw.addEventListener('statechange', function () {
            syncSwState(r);
            if (nw.state === 'installed') {
              emit('pz:update-installed', { state: 'installed', waiting: !!r.waiting, hasController: hadController });
              try { if (r.waiting) r.waiting.postMessage({ type: 'SKIP_WAITING' }); } catch (e) {}
              fetchVersion('updatefound');
            }
          });
        }
      });
    } catch (e) {}
  }

  function syncSwState(r) {
    if (!r) return;
    state.sw = {
      scope: r.scope || null,
      active: !!(r.active && r.active.state === 'activated'),
      waiting: !!r.waiting,
      installing: !!r.installing
    };
  }

  function setupServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    try {
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        state.controllerChangeCount += 1;
        emit('pz:update-controllerchange', { hadController: hadController, count: state.controllerChangeCount });
        if (hadController) {
          autoReload('controller');
        } else {
          /* 首次安装：页面从无控制器到有控制器，不需要刷新 */
          hadController = true;
        }
      });
    } catch (e) {}
    try {
      navigator.serviceWorker.register(SW_URL, { scope: base, updateViaCache: 'none' }).then(function (r) {
        reg = r;
        syncSwState(r);
        bindRegistration(r);
        emit('pz:update-ready', { scope: r.scope || null, sw: state.sw });
        if (r.waiting) {
          try { r.waiting.postMessage({ type: 'SKIP_WAITING' }); } catch (e) {}
        }
      }).catch(function () {
        state.lastError = 'sw-register-failed';
      });
    } catch (e) {
      state.lastError = 'sw-register-threw';
    }
  }

  async function checkNow(reason) {
    reason = reason || 'manual';
    if (checking) return { changed: false, skipped: true, reason: 'busy' };
    checking = true;
    state.lastCheckAt = now();
    state.lastCheckReason = reason;
    var versionResult = { changed: false };
    try {
      /* 1) SW：检查是否有新 sw.js；新 worker 安装好会 skipWaiting → claim → controllerchange（→ reload） */
      if (reg && typeof reg.update === 'function') {
        try {
          await reg.update();
          syncSwState(reg);
          if (reg.waiting) {
            try { reg.waiting.postMessage({ type: 'SKIP_WAITING' }); } catch (e) {}
          }
        } catch (e) {}
      }
      /* 2) version.json：不用缓存，拿最新；新版本 → toast + 自动 reload（一次性） */
      versionResult = await fetchVersion(reason);
    } finally {
      checking = false;
    }
    var out = {
      changed: !!versionResult.changed,
      initialized: !!versionResult.initialized,
      reloading: !!versionResult.reloading,
      version: versionResult.version || state.currentVersion,
      seenVersion: state.seenVersion,
      error: versionResult.error || null,
      reason: reason
    };
    emit('pz:update-checked', out);
    return out;
  }

  function start() {
    if (booted) return;
    booted = true;
    state.ready = true;
    state.seenVersion = safeRead(SEEN_KEY, window.localStorage);
    try { state.currentVersion = null; } catch (e) {}
    setupServiceWorker();
    /* 启动检查稍微延后，让首屏资源先就绪；但远早于首访用户的耐心 */
    setTimeout(function () { checkNow('startup'); }, STARTUP_SETTLE_MS);
    timer = setInterval(function () { checkNow('interval'); }, CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') checkNow('visibility');
    });
    window.addEventListener('online', function () { checkNow('online'); });
    window.addEventListener('pageshow', function (ev) { if (ev && ev.persisted) checkNow('pageshow'); });
    emit('pz:update-ready', { intervalMs: CHECK_INTERVAL_MS, sw: state.sw });
  }

  window.PZUpdate = {
    version: '1.0.0',
    intervalMs: CHECK_INTERVAL_MS,
    versionUrl: VERSION_URL,
    swUrl: SW_URL,
    checkNow: checkNow,
    checkForUpdate: checkNow,
    reload: function () { autoReload('manual'); },
    showToast: showToast,
    hideToast: hideToast,
    getState: function () {
      var seen = safeRead(SEEN_KEY, window.localStorage);
      return {
        ready: state.ready,
        supported: state.supported,
        swSupported: state.swSupported,
        currentVersion: state.currentVersion,
        seenVersion: seen != null ? seen : state.seenVersion,
        pageVersion: safeRead(BASE_KEY, window.sessionStorage),
        lastCheckAt: state.lastCheckAt,
        lastCheckReason: state.lastCheckReason,
        lastError: state.lastError,
        updateFound: state.updateFound,
        reloading: state.reloading,
        reloadCount: state.reloadCount,
        toastShown: state.toastShown,
        sw: state.sw,
        controllerChangeCount: state.controllerChangeCount,
        hadController: hadController,
        intervalMs: CHECK_INTERVAL_MS,
        toastVisible: (function () { var t = document.getElementById(TOAST_ID); return !!(t && !t.hidden && t.style.display !== 'none'); })()
      };
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
