/*! ==========================================================================
 * pz-app.js — 僵尸毁灭工程养老鼠服官网 · 手机 App（PWA）安装层
 * --------------------------------------------------------------------------
 * 引入方式（二选一，均可）：
 *   <script src="pz-app.js" defer></script>
 *   <script src="pz-app.js"></script>（放在 </body> 前）
 *
 * 这个脚本只做「增强」，不改 index.html：
 *   1) 动态注入 <link rel="manifest">、apple-touch-icon、iOS/Android Web App meta、
 *      theme-color（页面已有则尊重原值，如新 Apple 浅色主题的 #f5f5f7；缺失时才补 #0a0a0a）、
 *      favicon（统一为头像派生的 icon-192.png）；
 *   2) 注册 Service Worker（sw.js，scope 为站点根目录），离线打开由 sw.js 负责；
 *   3) 注入「安装手机 App」安装层（Shadow DOM，样式见 pz-app.css）：
 *        · 右下角悬浮按钮 #pz-install-fab（宿主 #pz-install-root）
 *        · 顶部 in-flow 提示条 #pz-install-bar（beforeinstallprompt 可用时 / iOS 上自动出现，可关闭）
 *        · 安装指引弹层（iOS → Safari 分享→添加到主屏幕；Android → Chrome 安装应用；桌面 → 二维码）
 *        · 已安装（display-mode: standalone / navigator.standalone）时完全不注入、不显示任何安装 UI
 *   4) 读取 beforeinstallprompt 事件，点击按钮时调用原生安装框；appinstalled 后收起所有安装 UI。
 *
 * 公开 API：window.PZApp
 *   PZApp.ready                   Promise，安装层就绪（或已确认 standalone）后 resolve
 *   PZApp.registerServiceWorker() 返回注册 Promise（幂等；页面 load 后自动调用一次）
 *   PZApp.canInstall()            当前是否握有 beforeinstallprompt 事件
 *   PZApp.promptInstall()         触发原生安装框（需用户手势调用；无事件时返回 'guide'）
 *   PZApp.openGuide(platform?)    打开安装指引：'ios' | 'android' | 'desktop'（默认按 UA 判断）
 *   PZApp.closeGuide()            关闭指引
 *   PZApp.getState()              读取当前状态快照
 *   PZApp.isStandalone()          是否独立窗口（已安装）
 *
 * 事件（window 上派发，便于其它脚本联动）：
 *   pz:sw-registered / pz:ui-ready / pz:install-available / pz:install-choice /
 *   pz:installed / pz:guide-open / pz:guide-close
 * ========================================================================== */

(function () {
  'use strict';

  if (window.__pzAppBooted) return;
  window.__pzAppBooted = true;
  var bootScriptEl = document.currentScript || document.querySelector('script[src*="pz-app.js"]');
  var API_ONLY = false;
  try {
    API_ONLY = !!(window.PZ_APP_API_ONLY === true ||
      (bootScriptEl && (bootScriptEl.hasAttribute('data-pz-api-only') || bootScriptEl.getAttribute('data-pz-mode') === 'api-only')) ||
      document.documentElement.hasAttribute('data-pz-api-only'));
  } catch (err) { API_ONLY = false; }

  /* ------------------------------------------------------------------------
   * 常量 / 基础信息
   * ---------------------------------------------------------------------- */
  /* 与站点 pz-i18n.js 同一开关：localStorage.pz_lang === 'en'（或 html[lang=en]）。
   * EN 模式下安装条 / FAB / 指引弹层 / aria-label / 复制按钮 等全部走英文，EN 下 0 中文。 */
  var IS_EN = false;
  try {
    IS_EN = localStorage.getItem('pz_lang') === 'en' ||
      document.documentElement.lang === 'en' ||
      document.documentElement.classList.contains('lang-en');
  } catch (err) { IS_EN = false; }
  function T(zh, en) { return IS_EN ? en : zh; }
  var APP_VERSION = '1.0.0';
  var APP_NAME = T('僵尸毁灭工程养老鼠服官网', 'Zomboid Retirement Hub');
  var SHORT_NAME = T('养老鼠服官网', 'Retirement Hub');
  var INSTALL_LABEL = T('安装 App', 'Install app');
  var OPEN_APP_LABEL = T('打开 App', 'Open app');
  var BAR_TITLE = T('养老鼠服', 'Retirement Hub');
  var INSTALLED_TITLE = T('养老鼠服 App 已安装', 'Retirement Hub App installed');
  var INSTALLED_FLAG = 'pz-app-installed';
  var SITE_URL = 'https://pzsite-open.surge.sh/';
  var SITE_HOST = 'pzsite-open.surge.sh';
  var THEME_FALLBACK = '#0a0a0a';
  var BAR_FLAG = 'pz-app-bar-dismissed';

  /* 以脚本自身地址推导站点根，index.html / 任意子路径页面引入都能正确解析资源 */
  var scriptEl = document.currentScript || document.querySelector('script[src*="pz-app.js"]');
  var BASE;
  try {
    BASE = new URL('./', scriptEl && scriptEl.src ? scriptEl.src : window.location.href);
  } catch (err) {
    BASE = new URL('./', window.location.href);
  }
  var URLS = {
    base: BASE.href,
    manifest: new URL('manifest.json', BASE).href,
    sw: new URL('sw.js', BASE).href,
    css: new URL('pz-app.css', BASE).href,
    icon: new URL('icon-192.png', BASE).href,
    appleIcon: new URL('apple-touch-icon.png', BASE).href,
    mobileApp: new URL('mobile-app.html', BASE).href,
    terminal: new URL('terminal.html', BASE).href,
    music: new URL('music.html', BASE).href,
    qr: new URL('qr-open.png', BASE).href,
    update: new URL('pz-update.js', BASE).href
  };

  /* ------------------------------------------------------------------------
   * 环境识别
   * ---------------------------------------------------------------------- */
  var ua = navigator.userAgent || '';
  var isIOS = /iphone|ipad|ipod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isAndroid = /android/i.test(ua);
  var isMobile = isIOS || isAndroid || /mobile|harmonyos|openharmony/i.test(ua);
  var isInApp = /MicroMessenger|wxwork|WeCom|QQ\/|Weibo|DingTalk|AlipayClient|aweme|BytedanceWebview/i.test(ua);

  /* ------------------------------------------------------------------------
   * 状态
   * ---------------------------------------------------------------------- */
  var state = {
    deferredPrompt: null,
    standalone: false,
    installed: false,
    ios: isIOS,
    android: isAndroid,
    inApp: isInApp,
    barDismissed: readFlag(BAR_FLAG),
    barReason: null,
    pendingBar: null,
    pendingGuide: null,
    guideOpen: false,
    uiMounted: false,
    uiReady: false,
    cssReady: false,
    /* App 独立窗口（standalone）刷新条 */
    refreshMounted: false,
    refreshReady: false,
    refreshing: false,
    refreshCount: 0,
    lastRefreshAt: 0,
    refreshToastVisible: false,
    apiOnly: API_ONLY
  };
  state.standalone = isStandalone();
  /* .18：同一标签页内 appinstalled 后（或已装标记）显示「打开 App」；新标签仍可走安装入口；standalone 内不显示安装 UI */
  try { state.installed = !state.standalone && sessionStorage.getItem(INSTALLED_FLAG) === '1'; } catch (err) { state.installed = false; }

  var ui = {};
  var scrollLock = null;
  var readyResolved = false;
  var resolveReady;
  var readyPromise = new Promise(function (resolve) { resolveReady = resolve; });
  var swPromise = null;

  /* ------------------------------------------------------------------------
   * 小工具
   * ---------------------------------------------------------------------- */
  function isStandalone() {
    try {
      if (window.matchMedia && (
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches
      )) return true;
    } catch (err) { /* ignore */ }
    return window.navigator.standalone === true;
  }

  function readFlag(key) {
    try { return window.sessionStorage.getItem(key) === '1'; } catch (err) { return false; }
  }
  function writeFlag(key) {
    try { window.sessionStorage.setItem(key, '1'); } catch (err) { /* ignore */ }
  }

  function emit(name, detail) {
    try {
      window.dispatchEvent(new CustomEvent(name, { detail: detail || {} }));
    } catch (err) { /* ignore */ }
  }

  function settleReady() {
    if (readyResolved) return;
    readyResolved = true;
    try { resolveReady(api.getState()); } catch (err) { resolveReady(); }
  }

  function currentPlatform() {
    if (state.ios) return 'ios';
    if (state.android || isMobile) return 'android';
    return 'desktop';
  }

  function safeFocus(el) {
    if (!el || typeof el.focus !== 'function') return;
    try { el.focus({ preventScroll: true }); } catch (err) { try { el.focus(); } catch (e2) { /* ignore */ } }
  }

  /* ------------------------------------------------------------------------
   * <head> 注入：manifest / theme-color / apple 图标 / iOS meta / favicon
   * ---------------------------------------------------------------------- */
  function ensureMeta(name, content, overwrite) {
    var head = document.head;
    if (!head) return null;
    var el = head.querySelector('meta[name="' + name + '"]');
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute('name', name);
      el.setAttribute('content', content);
      head.appendChild(el);
    } else if (overwrite || !el.getAttribute('content')) {
      el.setAttribute('content', content);
    }
    return el;
  }

  function colorIsDark(value) {
    if (!value) return true;
    var m = String(value).trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (!m) return true;
    var hex = m[1];
    if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    var r = parseInt(hex.slice(0, 2), 16) / 255;
    var g = parseInt(hex.slice(2, 4), 16) / 255;
    var b = parseInt(hex.slice(4, 6), 16) / 255;
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) < 0.5;
  }

  function injectHead() {
    var head = document.head;
    if (!head) return;

    /* manifest（已存在则确保指向本站 manifest.json） */
    var manifest = head.querySelector('link[rel="manifest"]');
    if (!manifest) {
      manifest = document.createElement('link');
      manifest.setAttribute('rel', 'manifest');
      head.appendChild(manifest);
    }
    manifest.setAttribute('href', URLS.manifest);

    /* theme-color：尊重页面原有主题色（新版 Apple 浅色为 #f5f5f7）；缺失时补 manifest 的 #0a0a0a */
    var themeMeta = head.querySelector('meta[name="theme-color"]');
    var themeColor = themeMeta ? themeMeta.getAttribute('content') : '';
    if (!themeMeta) {
      themeMeta = document.createElement('meta');
      themeMeta.setAttribute('name', 'theme-color');
      themeMeta.setAttribute('content', THEME_FALLBACK);
      head.appendChild(themeMeta);
      themeColor = THEME_FALLBACK;
    }

    /* Apple 主屏幕图标 */
    var apple = head.querySelector('link[rel="apple-touch-icon"]');
    if (!apple) {
      apple = document.createElement('link');
      apple.setAttribute('rel', 'apple-touch-icon');
      head.appendChild(apple);
    }
    apple.setAttribute('href', URLS.appleIcon);
    apple.setAttribute('sizes', '180x180');

    /* 独立窗口 / 标题 / 状态栏 */
    ensureMeta('apple-mobile-web-app-capable', 'yes', true);
    ensureMeta('mobile-web-app-capable', 'yes', true);
    ensureMeta('apple-mobile-web-app-title', SHORT_NAME, true);
    ensureMeta('application-name', SHORT_NAME, true);
    ensureMeta('apple-mobile-web-app-status-bar-style', colorIsDark(themeColor) ? 'black' : 'default', true);

    /* favicon：统一成头像图标（icon-192.png 由 avatar.jpg 原图缩放而来） */
    var iconLinks = head.querySelectorAll('link[rel~="icon"]');
    if (iconLinks.length) {
      for (var i = 0; i < iconLinks.length; i++) {
        if (i === 0) {
          iconLinks[i].setAttribute('href', URLS.icon);
          iconLinks[i].setAttribute('type', 'image/png');
          iconLinks[i].removeAttribute('sizes');
        } else if (iconLinks[i].parentNode) {
          iconLinks[i].parentNode.removeChild(iconLinks[i]);
        }
      }
    } else {
      var fav = document.createElement('link');
      fav.setAttribute('rel', 'icon');
      fav.setAttribute('type', 'image/png');
      fav.setAttribute('href', URLS.icon);
      head.appendChild(fav);
    }
  }

  /* ------------------------------------------------------------------------
   * Service Worker
   * ---------------------------------------------------------------------- */
  function registerServiceWorker() {
    if (swPromise) return swPromise;
    if (!('serviceWorker' in navigator)) {
      swPromise = Promise.resolve(null);
      return swPromise;
    }
    if (window.isSecureContext === false) {
      console.warn('[PZ App] Service Worker 未注册：需要 HTTPS 或 localhost。');
      swPromise = Promise.resolve(null);
      return swPromise;
    }
    try {
      swPromise = navigator.serviceWorker.register(URLS.sw, {
        scope: URLS.base,
        updateViaCache: 'none'
      }).then(function (reg) {
        console.info('[PZ App] Service Worker registered · scope:', reg.scope);
        emit('pz:sw-registered', { scope: reg.scope, script: URLS.sw });
        return reg;
      }).catch(function (err) {
        console.warn('[PZ App] Service Worker registration failed:', err);
        return null;
      });
    } catch (err) {
      console.warn('[PZ App] Service Worker registration threw:', err);
      swPromise = Promise.resolve(null);
    }
    return swPromise;
  }

  function scheduleServiceWorker() {
    if (document.readyState === 'complete') registerServiceWorker();
    else window.addEventListener('load', registerServiceWorker, { once: true });
  }

  /* ------------------------------------------------------------------------
   * 自动升级控制器：所有加载 pz-app.js 的页面（index + live/stocks/shop/feed/guides）
   * 都会自动注入同源 pz-update.js；它负责 registration.update()、version.json 轮询、
   * toast + reload-once、controllerchange。mobile-app.html 直接 defer 引入同一脚本。
   * ---------------------------------------------------------------------- */
  var updateLoading = false;
  function ensureUpdateController() {
    if (window.PZUpdate || updateLoading) return;
    updateLoading = true;
    try {
      var s = document.createElement('script');
      s.src = URLS.update;
      s.async = false;
      s.setAttribute('data-pz-update', '1');
      s.onerror = function () { updateLoading = false; };
      (document.head || document.documentElement).appendChild(s);
    } catch (err) {
      updateLoading = false;
    }
  }

  /* ------------------------------------------------------------------------
   * 安装事件（越早监听越好）
   * ---------------------------------------------------------------------- */
  window.addEventListener('beforeinstallprompt', function (event) {
    if (state.standalone || state.installed) return;
    event.preventDefault();
    state.deferredPrompt = event;
    emit('pz:install-available', {});
    requestBar('prompt');
  });

  window.addEventListener('appinstalled', function () {
    onInstalled('appinstalled');
  });

  /* ------------------------------------------------------------------------
   * 顶部提示条
   * ---------------------------------------------------------------------- */
  function requestBar(reason) {
    if (state.standalone || state.installed || state.barDismissed) return;
    state.pendingBar = reason;
    if (state.uiReady) showBar(reason);
  }

  function showBar(reason) {
    if (!ui.barHost || state.standalone || state.installed) return;
    state.barReason = reason;
    state.pendingBar = null;
    if (ui.barTitle) ui.barTitle.textContent = BAR_TITLE;
    if (ui.barCta) { ui.barCta.textContent = reason === 'ios' ? T('添加到主屏幕', 'Add to Home Screen') : INSTALL_LABEL; ui.barCta.classList.remove('pz-bar-cta--open'); }
    ui.barHost.hidden = false;
    ui.barHost.setAttribute('data-reason', reason);
    queueFabSync();
  }

  function hideBar(persist) {
    if (ui.barHost) ui.barHost.hidden = true;
    state.barReason = null;
    state.pendingBar = null;
    if (persist) {
      state.barDismissed = true;
      writeFlag(BAR_FLAG);
    }
    queueFabSync();
  }

  /* 手机窄屏上，顶栏提示条在视口内时先不显示右下 FAB（避免两个安装入口 + 遮挡首屏内容）；
   * 顶栏随页面滚走、或被关闭后，FAB 自动出现。桌面始终显示 FAB。 */
  var fabSyncQueued = false;
  function queueFabSync() {
    if (fabSyncQueued) return;
    fabSyncQueued = true;
    var run = function () {
      fabSyncQueued = false;
      syncFabVisibility();
    };
    if (window.requestAnimationFrame) window.requestAnimationFrame(run);
    else window.setTimeout(run, 16);
  }

  function syncFabVisibility() {
    if (!ui.rootShadow) return;
    var root = ui.rootShadow.querySelector('.pz-root');
    if (!root) return;
    var barOnScreen = false;
    if (state.barReason && ui.barHost && !ui.barHost.hidden) {
      var r = ui.barHost.getBoundingClientRect();
      barOnScreen = r.bottom > 4 && r.top < window.innerHeight;
    }
    var narrow = window.innerWidth <= 640;
    /* 首屏避让：极窄屏（≤360，含验收宽度 320）首屏阶段也不显示安装 FAB——即使没有顶栏
     * （Android 无 BIP / 桌面窄窗）也不让它压住 hero 标签或“系统标签”。≤360 时首屏与
     * 滚动后（pz-design 的 .pz-fab-tucked 从 scrollY>150 起隐藏）都不显示 FAB；
     * 安装入口仍在：顶部提示条（iOS/BIP）、浏览器菜单、mobile-app 落地页。 */
    var veryNarrowFirstScreen = window.innerWidth <= 360 && window.scrollY < 150;
    if (narrow && (barOnScreen || veryNarrowFirstScreen)) root.classList.add('pz-fab-deferred');
    else root.classList.remove('pz-fab-deferred');
  }

  function onBarCta() {
    if (state.installed) { openApp(); return; }
    if (state.barReason === 'prompt' && state.deferredPrompt) {
      triggerInstall();
    } else {
      openGuide(state.barReason === 'ios' ? 'ios' : undefined);
    }
  }

  /* ------------------------------------------------------------------------
   * 原生安装框
   * ---------------------------------------------------------------------- */
  /* .18：已安装时主按钮变「打开 App」——同窗口打开应用起始地址（PWA 已安装时由系统按 scope 接管） */
  function openApp() {
    if (state.standalone) return;
    state.openingApp = true;
    emit('pz:open-app', {});
    try { window.location.assign(new URL('index.html?utm=open-app', BASE).href); }
    catch (err) { try { window.location.href = 'index.html?utm=open-app'; } catch (e2) { /* ignore */ } }
  }

  function triggerInstall() {
    if (state.standalone || state.installed) return Promise.resolve(state.installed ? 'installed' : 'standalone');
    var promptEvent = state.deferredPrompt;
    if (!promptEvent) {
      openGuide();
      return Promise.resolve('guide');
    }
    state.deferredPrompt = null;
    var promptResult;
    try {
      promptResult = promptEvent.prompt();
    } catch (err) {
      console.warn('[PZ App] install prompt threw:', err);
      hideBar(true);
      openGuide();
      return Promise.resolve('error');
    }
    return Promise.resolve(promptResult).then(function () {
      return promptEvent.userChoice;
    }).then(function (choice) {
      var outcome = (choice && choice.outcome) ? choice.outcome : 'dismissed';
      emit('pz:install-choice', { outcome: outcome });
      if (outcome === 'accepted') {
        onInstalled('accepted');
      } else {
        hideBar(true);
      }
      return outcome;
    }).catch(function (err) {
      console.warn('[PZ App] install prompt failed:', err);
      hideBar(true);
      return 'error';
    });
  }

  function onInstalled(from) {
    if (state.installed) return;
    state.installed = true;
    state.deferredPrompt = null;
    try { sessionStorage.setItem(INSTALLED_FLAG, '1'); } catch (err) { /* ignore */ }
    if (state.standalone) {
      /* 已在独立 App 窗口内：安装入口全部收起，只保留 App 刷新栏 */
      hideBar(false);
      teardownUI();
      settleReady();
      emit('pz:installed', { from: from || 'unknown', mode: 'standalone' });
      console.info('[PZ App] 正在以独立 App 方式运行');
      return;
    }
    /* .18：普通浏览器里装好之后，不把入口收光——主按钮改成「打开 App」 */
    if (state.guideOpen) closeGuide();
    showInstalledUI();
    settleReady();
    emit('pz:installed', { from: from || 'unknown', mode: 'browser' });
    console.info('[PZ App] 已安装：入口已切换为「打开 App」');
  }

  function showInstalledUI() {
    if (state.standalone) return;
    if (ui.barHost) {
      state.barReason = 'installed';
      state.pendingBar = null;
      if (ui.barTitle) ui.barTitle.textContent = INSTALLED_TITLE;
      if (ui.barCta) { ui.barCta.textContent = OPEN_APP_LABEL; ui.barCta.classList.add('pz-bar-cta--open'); }
      ui.barHost.hidden = false;
      ui.barHost.setAttribute('data-reason', 'installed');
    }
    if (ui.fab) {
      var lab = ui.fab.querySelector('.pz-fab-label');
      if (lab) lab.textContent = OPEN_APP_LABEL;
      ui.fab.setAttribute('aria-label', T('打开养老鼠服 App', 'Open Retirement Hub app'));
      ui.fab.classList.add('pz-fab--open');
      var go = ui.fab.querySelector('.pz-fab-go');
      if (go) go.innerHTML = SVG_ARROW;
    }
    queueFabSync();
  }

  /* ------------------------------------------------------------------------
   * UI 构建
   * ---------------------------------------------------------------------- */
  var SVG_CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="m5.5 5.5 13 13M18.5 5.5l-13 13"/></svg>';
  var SVG_DOWNLOAD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11.5"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/></svg>';
  var SVG_ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 12h15"/><path d="m13 5.5 6.5 6.5L13 18.5"/></svg>';
  var SVG_SHARE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3"/><path d="m8 7 4-4 4 4"/><path d="M8 11H6.5A2.5 2.5 0 0 0 4 13.5v5A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5v-5A2.5 2.5 0 0 0 17.5 11H16"/></svg>';
  var SVG_DOTS = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5.4" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="12" cy="18.6" r="1.7"/></svg>';
  var SVG_PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4.5"/><path d="M12 8.4v7.2M8.4 12h7.2"/></svg>';
  var SVG_SAFARI = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5.2-5.2 2 2-5.2z" fill="currentColor" stroke="none" opacity=".9"/><path d="m15.5 8.5-2 5.2-5.2 2 2-5.2z"/></svg>';
  var SVG_INFO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.2M12 7.5v.3"/></svg>';
  var SVG_COPY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.6"/><path d="M16 8V6.6A2.6 2.6 0 0 0 13.4 4H6.6A2.6 2.6 0 0 0 4 6.6v6.8A2.6 2.6 0 0 0 6.6 16H8"/></svg>';
  var SVG_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 6.5"/></svg>';
  var SVG_REFRESH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8.1 8.1 0 0 0-14.9-4.5L4 8"/><path d="M4 3v5h5"/><path d="M4 13a8.1 8.1 0 0 0 14.9 4.5L20 16"/><path d="M20 21v-5h-5"/></svg>';
  var SVG_MUSIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5.5l10-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/></svg>';

  function makeShadowHost(id) {
    var host = document.createElement('div');
    host.id = id;
    host.hidden = true; /* 等样式加载好再显示，避免闪一下无样式内容 */
    var shadow = host.attachShadow({ mode: 'open' });
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = URLS.css;
    shadow.appendChild(link);
    return { host: host, shadow: shadow, link: link };
  }

  /* ShadowRoot 没有 insertAdjacentHTML（它不是 Element），统一用 <template> 解析后塞入 */
  function appendHTML(root, html) {
    var tpl = document.createElement('template');
    tpl.innerHTML = html;
    root.appendChild(tpl.content.cloneNode(true));
  }

  function buildBarHost() {
    var made = makeShadowHost('pz-install-bar');
    ui.barHost = made.host;
    ui.barShadow = made.shadow;
    ui.barLink = made.link;
    appendHTML(ui.barShadow,
      '<div class="pz-bar" role="region" aria-label="' + T('安装手机 App 提示', 'Install app prompt') + '">' +
        '<div class="pz-bar-inner">' +
          '<img class="pz-bar-icon" src="' + URLS.icon + '" alt="" width="36" height="36" draggable="false">' +
          '<div class="pz-bar-copy"><strong id="pz-bar-title">' + BAR_TITLE + '</strong></div>' +
          '<button type="button" class="pz-bar-cta" id="pz-bar-cta">' + INSTALL_LABEL + '</button>' +
          '<button type="button" class="pz-bar-close" id="pz-bar-close" aria-label="' + T('关闭安装提示', 'Dismiss install prompt') + '">' + SVG_CLOSE + '</button>' +
        '</div>' +
      '</div>'
    );
    ui.barTitle = ui.barShadow.getElementById('pz-bar-title');
    ui.barCta = ui.barShadow.getElementById('pz-bar-cta');
    ui.barClose = ui.barShadow.getElementById('pz-bar-close');
    ui.barCta.addEventListener('click', onBarCta);
    ui.barClose.addEventListener('click', function () { hideBar(true); });
  }

  function buildRootHost() {
    var made = makeShadowHost('pz-install-root');
    ui.rootHost = made.host;
    ui.rootShadow = made.shadow;
    ui.rootLink = made.link;
    appendHTML(ui.rootShadow,
      '<div class="pz-root">' +
        '<button type="button" class="pz-fab" id="pz-install-fab" aria-label="' + INSTALL_LABEL + '" aria-haspopup="dialog" aria-controls="pz-install-guide">' +
          '<img class="pz-fab-icon" src="' + URLS.icon + '" alt="" width="34" height="34" draggable="false">' +
          '<span class="pz-fab-label">' + INSTALL_LABEL + '</span>' +
          '<span class="pz-fab-go" aria-hidden="true">' + SVG_DOWNLOAD + '</span>' +
        '</button>' +
        '<div class="pz-guide" id="pz-install-guide" hidden>' +
          '<div class="pz-guide-backdrop" data-pz-close aria-hidden="true"></div>' +
          '<section class="pz-sheet" role="dialog" aria-modal="true" aria-labelledby="pz-sheet-title" tabindex="-1">' +
            '<div class="pz-sheet-grab" aria-hidden="true"></div>' +
            '<button type="button" class="pz-sheet-close" id="pz-sheet-close" aria-label="' + T('关闭安装指引', 'Close install guide') + '" data-pz-close>' + SVG_CLOSE + '</button>' +
            '<div class="pz-sheet-scroll" id="pz-sheet-scroll"><div id="pz-sheet-body"></div></div>' +
          '</section>' +
        '</div>' +
      '</div>'
    );
    ui.fab = ui.rootShadow.getElementById('pz-install-fab');
    ui.guide = ui.rootShadow.getElementById('pz-install-guide');
    ui.sheet = ui.guide.querySelector('.pz-sheet');
    ui.sheetBody = ui.rootShadow.getElementById('pz-sheet-body');
    ui.sheetScroll = ui.rootShadow.getElementById('pz-sheet-scroll');
    ui.sheetClose = ui.rootShadow.getElementById('pz-sheet-close');

    ui.rootShadow.addEventListener('click', function (event) {
      var target = event.target;
      if (!target || typeof target.closest !== 'function') return;
      if (target.closest('#pz-install-fab')) {
        onFabClick();
        return;
      }
      if (target.closest('[data-pz-close]')) {
        closeGuide();
        return;
      }
      if (target.closest('[data-pz-install]')) {
        triggerInstall();
        return;
      }
      var iosAdd = target.closest('[data-pz-ios-add]');
      if (iosAdd) {
        var hint = ui.rootShadow && ui.rootShadow.getElementById('pz-ios-hint');
        if (hint) { hint.hidden = false; hint.classList.add('is-visible'); }
        emit('pz:ios-add-hint', {});
        return;
      }
      var copyBtn = target.closest('[data-pz-copy]');
      if (copyBtn) copyToClipboard(copyBtn);
    });
  }

  function ensureSpacer() {
    if (ui.spacer && ui.spacer.parentNode) return;
    var spacer = document.createElement('div');
    spacer.id = 'pz-install-spacer';
    spacer.setAttribute('aria-hidden', 'true');
    /* 给页面末尾留出 FAB + 留言钮的高度（底部安全 padding），滚动到底时不遮住页脚内容 */
    spacer.style.cssText = 'height:calc(92px + env(safe-area-inset-bottom, 0px));width:100%;flex:none;pointer-events:none;';
    document.body.appendChild(spacer);
    ui.spacer = spacer;
  }

  function bindUiEvents() {
    document.addEventListener('keydown', onDocumentKeydown, true);
    window.addEventListener('scroll', queueFabSync, { passive: true });
    window.addEventListener('resize', queueFabSync, { passive: true });
  }

  function initUI() {
    /* API-only（鼠服终端）：不注入安装层/刷新栏/顶栏；manifest + SW + 自动升级照常，ready 立即完成 */
    if (API_ONLY) { settleReady(); return; }
    if (state.uiMounted || state.standalone) {
      settleReady();
      return;
    }
    if (!document.body) return;
    if (!('attachShadow' in document.body)) {
      settleReady();
      return;
    }
    state.uiMounted = true;

    buildBarHost();
    buildRootHost();
    bindUiEvents();

    /* 先以 hidden 状态放进 DOM；等 pz-app.css 加载好再显示 */
    document.body.insertBefore(ui.barHost, document.body.firstChild);
    document.body.appendChild(ui.rootHost);

    var pendingCss = 2;
    function cssSettled() {
      pendingCss -= 1;
      if (pendingCss <= 0 && !state.cssReady) onCssReady();
    }
    [ui.barLink, ui.rootLink].forEach(function (link) {
      link.addEventListener('load', cssSettled, { once: true });
      link.addEventListener('error', function () {
        console.warn('[PZ App] pz-app.css 加载失败，安装 UI 将以无样式方式显示。');
        cssSettled();
      }, { once: true });
    });
    /* 保底：样式请求异常慢或事件丢失时，不让安装层永远隐身 */
    setTimeout(function () {
      if (!state.cssReady) {
        state.cssReady = true;
        onCssReady();
      }
    }, 2600);
  }

  function onCssReady() {
    if (state.cssReady && state.uiReady) return;
    state.cssReady = true;
    state.uiReady = true;

    if (state.standalone) {
      teardownUI();
      settleReady();
      return;
    }

    if (ui.rootHost) ui.rootHost.hidden = false;
    if (ui.barHost) ui.barHost.hidden = true;
    ensureSpacer();

    emit('pz:ui-ready', {});
    settleReady();

    if (state.installed) {
      showInstalledUI();
    } else if (state.pendingBar) {
      showBar(state.pendingBar);
    } else if (state.ios && !state.barDismissed) {
      showBar('ios');
    }

    if (state.pendingGuide) {
      var pending = state.pendingGuide;
      state.pendingGuide = null;
      openGuide(pending);
    }
    queueFabSync();
  }

  function teardownUI() {
    if (ui.guide) ui.guide.hidden = true;
    state.guideOpen = false;
    state.uiReady = false;
    state.uiMounted = false;
    unlockScroll();
    [ui.rootHost, ui.barHost, ui.spacer].forEach(function (node) {
      if (node && node.parentNode) node.parentNode.removeChild(node);
    });
    ui.rootHost = null;
    ui.barHost = null;
    ui.rootLink = null;
    ui.barLink = null;
    ui.spacer = null;
    ui.guide = null;
    ui.fab = null;
    ui.sheet = null;
    ui.sheetBody = null;
    ui.barCta = null;
    ui.barClose = null;
  }

  /* ------------------------------------------------------------------------
   * 交互：FAB / 指引弹层
   * ---------------------------------------------------------------------- */
  function onFabClick() {
    if (state.standalone) return;
    if (state.installed) { openApp(); return; }
    if (state.deferredPrompt) triggerInstall();
    else openGuide();
  }

  function openGuide(platform) {
    if (state.standalone) return;
    if (state.installed) { openApp(); return; }
    if (!state.uiReady || !ui.guide) {
      state.pendingGuide = platform || currentPlatform();
      return;
    }
    if (state.guideOpen) return;

    var plat = platform || currentPlatform();
    var active = null;
    try {
      if (ui.barShadow && ui.barShadow.activeElement) active = ui.barShadow.activeElement;
      if (!active && ui.rootShadow && ui.rootShadow.activeElement) active = ui.rootShadow.activeElement;
    } catch (err) { /* ignore */ }
    state.lastFocus = active;

    var mode = state.deferredPrompt ? 'bip' : (plat === 'ios' ? 'ios' : (plat === 'android' ? 'android' : 'desktop'));
    ui.sheetBody.setAttribute('data-pz-guide-mode', mode);
    ui.sheetBody.innerHTML = guideHtml(plat);
    ui.guide.hidden = false;
    state.guideOpen = true;
    lockScroll();

    if (ui.sheetScroll) ui.sheetScroll.scrollTop = 0;
    window.requestAnimationFrame(function () { safeFocus(ui.sheetClose); });
    emit('pz:guide-open', { platform: plat });
  }

  function closeGuide() {
    if (!state.guideOpen || !ui.guide) return;
    ui.guide.hidden = true;
    state.guideOpen = false;
    unlockScroll();
    var returnEl = state.lastFocus;
    state.lastFocus = null;
    if (!returnEl || !returnEl.isConnected) {
      returnEl = ui.fab && !ui.fab.hidden ? ui.fab : null;
    }
    safeFocus(returnEl);
    emit('pz:guide-close', {});
  }

  function lockScroll() {
    if (scrollLock) return;
    var html = document.documentElement;
    var body = document.body;
    var scrollbar = window.innerWidth - html.clientWidth;
    scrollLock = {
      htmlOverflow: html.style.overflow,
      bodyPaddingRight: body ? body.style.paddingRight : ''
    };
    html.style.overflow = 'hidden';
    if (body && scrollbar > 0) {
      var current = parseFloat(window.getComputedStyle(body).paddingRight) || 0;
      body.style.paddingRight = (current + scrollbar) + 'px';
    }
  }

  function unlockScroll() {
    if (!scrollLock) return;
    document.documentElement.style.overflow = scrollLock.htmlOverflow;
    if (document.body) document.body.style.paddingRight = scrollLock.bodyPaddingRight;
    scrollLock = null;
  }

  function onDocumentKeydown(event) {
    if (!state.guideOpen || !ui.guide || !ui.sheet) return;
    if (event.key === 'Escape' || event.key === 'Esc') {
      event.preventDefault();
      closeGuide();
      return;
    }
    if (event.key !== 'Tab') return;

    var nodes = ui.sheet.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])');
    var visible = [];
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].getClientRects().length && !nodes[i].closest('[hidden]')) visible.push(nodes[i]);
    }
    if (!visible.length) {
      event.preventDefault();
      safeFocus(ui.sheet);
      return;
    }
    var first = visible[0];
    var last = visible[visible.length - 1];
    var active = ui.rootShadow.activeElement;
    if (!active || !ui.sheet.contains(active)) {
      event.preventDefault();
      safeFocus(event.shiftKey ? last : first);
    } else if (event.shiftKey && active === first) {
      event.preventDefault();
      safeFocus(last);
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      safeFocus(first);
    }
  }

  /* ------------------------------------------------------------------------
   * 指引内容
   * ---------------------------------------------------------------------- */
  function step(num, title, desc) {
    return '<li class="pz-step"><span class="pz-num">' + num + '</span><div>' +
      '<div class="pz-step-title">' + title + '</div>' +
      '<p class="pz-step-desc">' + desc + '</p></div></li>';
  }

  function sheetHero(iconSize, title) {
    return '<div class="pz-hero">' +
        '<img class="pz-hero-icon" src="' + URLS.icon + '" alt="" width="' + iconSize + '" height="' + iconSize + '">' +
        '<div class="pz-hero-copy"><h2 id="pz-sheet-title">' + title + '</h2></div>' +
      '</div>';
  }

  /* .18 极简安装指引：BIP 可用 → 1 个主按钮「安装 App」+ 一句说明（一键系统安装框）；
   * iOS →「添加到主屏幕」+ 一键复制链接；Android 无 BIP → 1 个「复制链接」+ 一句说明；
   * 桌面无 BIP → 扫码 + 一句说明 + 1 个「复制链接」（不再堆步骤/图文链接）。 */
  function guideHtml(platform) {
    var inappNote = state.inApp
      ? '<div class="pz-note">' + SVG_INFO + '<span>' + T(
          '你正在微信 / QQ 等内置浏览器中打开；请先点右上角「···」→「在浏览器打开」。',
          'You are in an in-app browser (WeChat / QQ). Tap ··· at the top right → Open in browser.'
        ) + '</span></div>'
      : '';
    var copyBtn = function (wide) {
      return '<button type="button" class="pz-copy' + (wide ? ' pz-copy--wide' : '') + '" data-pz-copy="' + SITE_URL + '">' + SVG_COPY + '<span>' + T('复制链接', 'Copy link') + '</span></button>';
    };
    /* BIP（Android Chrome/Edge、桌面 Edge/Chrome）：显眼主按钮，一键弹系统安装框 */
    if (state.deferredPrompt) {
      return sheetHero(56, T('安装 App，像应用一样打开', 'Install the app')) +
        inappNote +
        '<p class="pz-onelead">' + T('一键安装到这台设备，从主屏幕或桌面像 App 一样打开。', 'Install in one tap — then open it from your home screen or desktop like an app.') + '</p>' +
        '<div class="pz-actions pz-actions--single">' +
          '<button type="button" class="pz-btn pz-btn-primary pz-btn--install" data-pz-install>' + SVG_DOWNLOAD + '<span>' + T('安装 App', 'Install app') + '</span></button>' +
        '</div>';
    }
    if (platform === 'ios') {
      return sheetHero(56, T('添加到主屏幕', 'Add to Home Screen')) +
        inappNote +
        '<p class="pz-onelead">' + T('点 Safari 底部的分享按钮 →「添加到主屏幕」，或一键复制链接到 Safari 打开。', 'Tap Share in Safari → Add to Home Screen, or copy the link and open it in Safari.') + '</p>' +
        '<div class="pz-actions pz-actions--ios">' +
          '<button type="button" class="pz-btn pz-btn-primary pz-btn--install" data-pz-ios-add>' + SVG_PLUS + '<span>' + T('添加到主屏幕', 'Add to Home Screen') + '</span></button>' +
          copyBtn(true) +
        '</div>' +
        '<p class="pz-ios-hint" id="pz-ios-hint" hidden>' + T('Safari：点底部「分享」→「添加到主屏幕」→「添加」。', 'Safari: tap Share → Add to Home Screen → Add.') + '</p>';
    }
    if (platform === 'android') {
      return sheetHero(56, T('安装 App，像应用一样打开', 'Install the app')) +
        inappNote +
        '<p class="pz-onelead">' + T('请用 Chrome / Edge 打开本页后重试；也可一键复制链接，在浏览器里安装。', 'Open this page in Chrome or Edge and try again — or copy the link and install from your browser.') + '</p>' +
        '<div class="pz-actions pz-actions--single">' + copyBtn(true) + '</div>';
    }
    /* desktop no BIP：扫码 + 一句说明 + 仅 1 个「复制链接」按钮 */
    var qrRow = '<div class="pz-qr-row">' +
        '<div class="pz-qr-tile"><img src="' + URLS.qr + '" width="142" height="142" alt="' + T('扫码打开 僵尸毁灭工程养老鼠服官网', 'Scan to open Zomboid Retirement Hub') + '"></div>' +
        '<div class="pz-qr-copy"><span class="pz-url">' + SITE_HOST + '</span></div>' +
      '</div>';
    return sheetHero(56, T('手机扫码，装进口袋', 'Scan. Install. Go.')) +
      inappNote +
      '<p class="pz-onelead">' + T('手机扫码打开，或用浏览器菜单安装；也可以一键复制链接。', 'Scan with your phone, install from your browser menu, or copy the link.') + '</p>' +
      qrRow +
      '<div class="pz-actions pz-actions--single">' + copyBtn(true) + '</div>';
  }

  /* ------------------------------------------------------------------------
   * 复制链接（小工具）
   * ---------------------------------------------------------------------- */
  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (err) {
      return false;
    }
  }

  function copyToClipboard(btn) {
    var text = btn.getAttribute('data-pz-copy') || SITE_URL;
    function mark(ok) {
      if (!ok || !btn.isConnected) return;
      if (btn.__pzTimer) clearTimeout(btn.__pzTimer);
      if (!btn.getAttribute('data-pz-label')) btn.setAttribute('data-pz-label', btn.innerHTML);
      btn.classList.add('is-done');
      btn.innerHTML = SVG_CHECK + '<span>' + T('已复制', 'Copied') + '</span>';
      btn.__pzTimer = setTimeout(function () {
        if (!btn.isConnected) return;
        btn.classList.remove('is-done');
        btn.innerHTML = btn.getAttribute('data-pz-label') || '';
      }, 1800);
    }
    if (navigator.clipboard && window.isSecureContext !== false) {
      navigator.clipboard.writeText(text).then(function () { mark(true); }, function () { mark(legacyCopy(text)); });
    } else {
      mark(legacyCopy(text));
    }
  }

  /* ------------------------------------------------------------------------
   * App 独立窗口刷新（standalone / iOS WebClip）
   * ------------------------------------------------------------------------
   * 仅已安装（standalone/navigator.standalone）注入一条 in-flow 的 App 顶部刷新栏：
   *   左侧 App 标识，右侧「刷新 / Refresh」按钮（44px 可点）+ 底部「已刷新」toast。
   * 点击流程：旋转反馈 → PZUpdate.checkNow('refresh')（registration.update + version.json）
   *   → 若发现新版本：由 pz-update 显示「发现新版本」toast 并自动 reload（不重复提示）
   *   → 否则显示「已刷新 / Refreshed」toast 后 reload 当前页（离线时同样从 SW 缓存重载）。
   * 普通浏览器不注入（网站刷新按钮由 pz-design 负责）；PZApp.refresh() 可供其调用。
   * ---------------------------------------------------------------------- */
  function refreshToastLabel() { return T('已刷新', 'Refreshed'); }

  function showRefreshToast(text) {
    text = text || refreshToastLabel();
    if (ui.refreshToast) {
      var span = ui.refreshToast.querySelector('.pz-appbar-toast-text');
      if (span) span.textContent = text;
      ui.refreshToast.hidden = false;
      void ui.refreshToast.offsetWidth;
      ui.refreshToast.classList.add('is-visible');
      state.refreshToastVisible = true;
      return;
    }
    /* 非 standalone（例如站点刷新按钮调用 PZApp.refresh()）用轻量全局 toast */
    if (!document.body) return;
    var g = document.getElementById('pz-refresh-global-toast');
    if (!g) {
      g = document.createElement('div');
      g.id = 'pz-refresh-global-toast';
      g.setAttribute('role', 'status');
      g.setAttribute('aria-live', 'polite');
      g.style.cssText = 'position:fixed;left:50%;bottom:calc(22px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:2147483560;padding:11px 18px;border-radius:999px;background:#1d1d1f;color:#fff;font:600 14px/1.2 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;box-shadow:0 12px 34px rgba(0,0,0,.34);white-space:nowrap;pointer-events:none;';
      document.body.appendChild(g);
    }
    g.textContent = text;
    g.hidden = false;
    clearTimeout(g.__pzTimer);
    g.__pzTimer = setTimeout(function () { g.hidden = true; }, 1500);
    state.refreshToastVisible = true;
  }

  function setRefreshBusy(busy) {
    state.refreshing = !!busy;
    if (ui.refreshBtn) {
      ui.refreshBtn.classList.toggle('is-busy', !!busy);
      ui.refreshBtn.disabled = !!busy;
      ui.refreshBtn.setAttribute('aria-busy', busy ? 'true' : 'false');
    }
  }

  function refreshApp() {
    if (state.refreshing) return Promise.resolve('busy');
    setRefreshBusy(true);
    state.refreshCount = (state.refreshCount || 0) + 1;
    emit('pz:refresh-start', { count: state.refreshCount });
    var check;
    if (window.PZUpdate && typeof window.PZUpdate.checkNow === 'function') {
      check = Promise.resolve(window.PZUpdate.checkNow('refresh')).catch(function () { return null; });
    } else {
      try {
        if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
          navigator.serviceWorker.getRegistration().then(function (r) {
            if (r && typeof r.update === 'function') r.update().catch(function () {});
          }).catch(function () {});
        }
      } catch (err) {}
      check = Promise.resolve(null);
    }
    var timeout = new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 1800); });
    return Promise.race([check, timeout]).then(function (result) {
      /* 发现新版本：pz-update 已排定「发现新版本」toast + 自动 reload，这里不再叠加「已刷新」 */
      if (result && result.reloading) {
        emit('pz:refresh-update', result);
        return 'update';
      }
      var text = refreshToastLabel();
      state.lastRefreshAt = Date.now();
      showRefreshToast(text);
      emit('pz:refresh', { text: text, update: result || null });
      setTimeout(function () {
        try { location.reload(); } catch (err) { setRefreshBusy(false); }
      }, 950);
      return 'reloading';
    });
  }

  /* .20 实时使用人数：只读 pz-design 的同一套 presence（window.PZPresence / pz:presence 事件，topic pzsite_presence_v1），
   * 不另开网络连接/心跳；App 外壳刷新栏显示「官方站 + App · 当前 N 人在使用」。 */
  function readPresenceCount() {
    try {
      if (window.PZPresence && typeof window.PZPresence.getCount === 'function') {
        var n = window.PZPresence.getCount();
        return (typeof n === 'number' && isFinite(n) && n >= 0) ? Math.round(n) : null;
      }
    } catch (err) { /* ignore */ }
    return null;
  }

  function applyPresenceCount(n) {
    if (!ui.presenceN) return;
    var ok = (typeof n === 'number' && isFinite(n) && n >= 0);
    var v = ok ? Math.round(n) : null;
    ui.presenceN.textContent = ok ? String(v) : '--';
    if (ui.presence) {
      ui.presence.classList.toggle('is-live', ok);
      ui.presence.setAttribute('data-count', ok ? String(v) : '');
      ui.presence.setAttribute('aria-label', ok
        ? T('官方站与 App 实时使用人数：当前 ' + v + ' 人在使用', v + ' people using the official site and App now')
        : T('官方站与 App 实时使用人数：读取中', 'Official site and App live users: loading'));
    }
  }

  var presenceBound = false;
  function bindPresence() {
    applyPresenceCount(readPresenceCount());
    if (presenceBound) return;
    presenceBound = true;
    document.addEventListener('pz:presence', function (ev) {
      var n = ev && ev.detail && typeof ev.detail.count === 'number' ? ev.detail.count : readPresenceCount();
      applyPresenceCount(n);
    });
    /* pz-presence.js 可能晚于 pz-app.js 初始化：补几次轻量读取（只读 API，不发请求） */
    [350, 900, 1900, 3600].forEach(function (ms) { setTimeout(function () { applyPresenceCount(readPresenceCount()); }, ms); });
  }

  function initStandaloneRefresh() {
    if (API_ONLY || state.refreshMounted || !state.standalone) return;
    if (!document.body || !('attachShadow' in document.body)) return;
    state.refreshMounted = true;
    var made = makeShadowHost('pz-app-refresh');
    ui.refreshHost = made.host;
    ui.refreshShadow = made.shadow;
    ui.refreshLink = made.link;
    var isTerminalPage = /\/terminal\.html$/.test(location.pathname);
    var isMusicPage = /\/music\.html$/.test(location.pathname);
    appendHTML(ui.refreshShadow,
      '<div class="pz-appbar-root">' +
        '<div class="pz-appbar" role="region" aria-label="' + T('App 顶部刷新栏', 'App refresh bar') + '">' +
          '<a class="pz-appbar-home" href="./index.html" aria-label="' + T('返回首页', 'Go to homepage') + '">' +
            '<img class="pz-appbar-icon" src="' + URLS.icon + '" alt="" width="26" height="26" draggable="false">' +
            '<span class="pz-appbar-title">' + T('养老鼠服官网', 'Retirement Hub') + '</span>' +
          '</a>' +
          '<a class="pz-appbar-terminal" id="pz-app-terminal-link" href="' + URLS.terminal + '"' + (isTerminalPage ? ' aria-current="page"' : '') + ' aria-label="' + T('打开鼠服终端', 'Open Rat Server Terminal') + '">' + T('终端', 'Terminal') + '</a>' +
          '<a class="pz-appbar-music" id="pz-app-music-link" href="' + URLS.music + '"' + (isMusicPage ? ' aria-current="page"' : '') + ' aria-label="' + T('打开鼠服 MIDI 库', 'Open the Rat Server MIDI library') + '">' + SVG_MUSIC + '<span class="pz-appbar-music-label">' + T('音乐', 'Music') + '</span></a>' +
          '<button type="button" class="pz-appbar-refresh" id="pz-app-refresh-btn" aria-label="' + T('刷新当前页面并检查更新', 'Refresh page and check for updates') + '" title="' + T('刷新当前页面并检查更新', 'Refresh page and check for updates') + '">' + SVG_REFRESH + '<span>' + T('刷新', 'Refresh') + '</span></button>' +
        '</div>' +
        '<div class="pz-appbar-presence" id="pz-app-presence" role="status" aria-live="polite" aria-label="' + T('官方站与 App 实时使用人数', 'Official site and App live users') + '">' +
          '<span class="pz-appbar-presence-dot" aria-hidden="true"></span>' +
          '<span class="pz-appbar-presence-text">' + T('官方站 + App · 当前', 'Official site + App ·') + ' <b id="pz-app-presence-n">--</b> ' + T('人在使用', 'people using now') + '</span>' +
        '</div>' +
        '<div class="pz-appbar-toast" id="pz-app-refresh-toast" role="status" aria-live="polite" hidden>' + SVG_CHECK + '<span class="pz-appbar-toast-text"></span></div>' +
      '</div>'
    );
    ui.refreshBtn = ui.refreshShadow.getElementById('pz-app-refresh-btn');
    ui.refreshToast = ui.refreshShadow.getElementById('pz-app-refresh-toast');
    ui.refreshBtn.addEventListener('click', function () { refreshApp(); });
    ui.presence = ui.refreshShadow.getElementById('pz-app-presence');
    ui.presenceN = ui.refreshShadow.getElementById('pz-app-presence-n');
    bindPresence();
    document.body.insertBefore(ui.refreshHost, document.body.firstChild);
    var show = function () {
      if (ui.refreshHost) ui.refreshHost.hidden = false;
      if (!state.refreshReady) {
        state.refreshReady = true;
        emit('pz:refresh-ready', {});
      }
    };
    if (ui.refreshLink) {
      ui.refreshLink.addEventListener('load', show, { once: true });
      ui.refreshLink.addEventListener('error', show, { once: true });
    }
    setTimeout(show, 1400);
  }

  /* ------------------------------------------------------------------------
   * standalone 监听
   * ---------------------------------------------------------------------- */
  function bindStandaloneWatch() {
    if (window.matchMedia) {
      try {
        var mq = window.matchMedia('(display-mode: standalone)');
        var onChange = function () {
          if (API_ONLY) return;
          if (isStandalone() && !state.installed) {
            state.standalone = true;
            onInstalled('display-mode');
            initStandaloneRefresh();
          }
        };
        if (mq.addEventListener) mq.addEventListener('change', onChange);
        else if (mq.addListener) mq.addListener(onChange);
      } catch (err) { /* ignore */ }
    }
    window.addEventListener('pageshow', function () {
      if (API_ONLY) return;
      if (isStandalone() && !state.installed) {
        state.standalone = true;
        onInstalled('pageshow');
        initStandaloneRefresh();
      }
    });
  }

  /* ------------------------------------------------------------------------
   * 公开 API
   * ---------------------------------------------------------------------- */
  var api = {
    version: APP_VERSION,
    appName: APP_NAME,
    shortName: SHORT_NAME,
    installLabel: INSTALL_LABEL,
    baseUrl: URLS.base,
    manifestUrl: URLS.manifest,
    swUrl: URLS.sw,
    mobileAppUrl: URLS.mobileApp,
    siteUrl: SITE_URL,
    ready: readyPromise,
    isStandalone: isStandalone,
    canInstall: function () { return !!state.deferredPrompt; },
    registerServiceWorker: registerServiceWorker,
    checkForUpdate: function (reason) {
      return window.PZUpdate ? window.PZUpdate.checkNow(reason || 'manual') : Promise.resolve(null);
    },
    getUpdateState: function () {
      return window.PZUpdate ? window.PZUpdate.getState() : null;
    },
    /* App/独立窗口刷新：旋转反馈 → 检查 SW/version 更新 → 「已刷新」toast → reload 当前页；
     * 普通页面的站点刷新按钮也可以直接调用 PZApp.refresh()。 */
    refresh: refreshApp,
    getRefreshState: function () {
      return {
        mounted: !!state.refreshMounted,
        ready: !!state.refreshReady,
        visible: !!(ui.refreshHost && !ui.refreshHost.hidden),
        refreshing: !!state.refreshing,
        count: state.refreshCount || 0,
        lastRefreshAt: state.lastRefreshAt || 0,
        toastVisible: !!state.refreshToastVisible,
        label: T('刷新', 'Refresh')
      };
    },
    promptInstall: triggerInstall,
    openApp: openApp,
    getPresenceState: function () {
      return {
        available: !!(window.PZPresence && typeof window.PZPresence.getCount === 'function'),
        apiCount: readPresenceCount(),
        shown: (ui.presenceN && ui.presenceN.textContent) || '',
        visible: !!(ui.presence && ui.refreshHost && !ui.refreshHost.hidden),
        el: !!ui.presence
      };
    },
    getSplashState: function () {
      var sp = window.__PZ_SPLASH || {};
      return {
        shown: !!sp.shown, finished: !!sp.finished, reason: sp.reason || '', lang: sp.lang || '',
        holdMs: sp.holdMs || 0, fadeMs: sp.fadeMs || 0,
        pending: document.documentElement.classList.contains('pz-splash-pending'),
        leaving: document.documentElement.classList.contains('pz-splash-leaving'),
        overlay: !!document.getElementById('pz-splash')
      };
    },
    openGuide: openGuide,
    closeGuide: closeGuide,
    getState: function () {
      return {
        version: APP_VERSION,
        apiOnly: API_ONLY,
        standalone: state.standalone,
        installed: state.installed,
        ios: state.ios,
        android: state.android,
        inApp: state.inApp,
        barDismissed: state.barDismissed,
        barReason: state.barReason,
        topbarVisible: !!(ui.barHost && !ui.barHost.hidden),
        guideOpen: state.guideOpen,
        uiReady: state.uiReady,
        refreshReady: !!state.refreshReady,
        refreshVisible: !!(ui.refreshHost && !ui.refreshHost.hidden),
        refreshing: !!state.refreshing,
        canInstall: !!state.deferredPrompt,
        openingApp: !!state.openingApp,
        platform: currentPlatform()
      };
    }
  };
  window.PZApp = api;

  /* ------------------------------------------------------------------------
   * 启动
   * ---------------------------------------------------------------------- */
  injectHead();
  bindStandaloneWatch();
  ensureUpdateController();
  if (!API_ONLY && state.standalone) {
    if (document.body) initStandaloneRefresh();
    else document.addEventListener('DOMContentLoaded', initStandaloneRefresh, { once: true });
  }

  if (document.body) initUI();
  else document.addEventListener('DOMContentLoaded', initUI, { once: true });

  scheduleServiceWorker();
})();
