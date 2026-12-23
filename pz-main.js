(function(){
  var ADMIN_NAMES = window.PZ_ADMIN_NAMES || (window.PZ_ADMIN_NAMES = [{ name: '魔丸腐竹少年游', role: '服主' }, { name: '服主', role: '管理员' }]);
  function adminRoleOf(name) { for (var ai = 0; ai < ADMIN_NAMES.length; ai++) { if (ADMIN_NAMES[ai].name === name) return ADMIN_NAMES[ai].role || '管理员'; } return ''; }
  'use strict';

  /* ---------- tiny helpers ---------- */
  var $ = function(sel, root){ return (root || document).querySelector(sel); };
  var toastEl = $('#toast');
  var toastTimer = null;
  function toast(msg){
    if(!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function(){ toastEl.classList.remove('show'); }, 2100);
  }
  function esc(value){
    return String(value == null ? '' : value).replace(/[&<>"']/g, function(ch){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch];
    });
  }
  function isEnglishUI(){
    try{ return document.documentElement.lang === 'en' || document.documentElement.classList.contains('lang-en'); }catch(e){ return false; }
  }
  function L(zh, en){ return isEnglishUI() ? en : zh; }
  function readJSON(key, fallback){
    try{
      var raw = localStorage.getItem(key);
      if(!raw) return fallback;
      return JSON.parse(raw);
    }catch(e){ return fallback; }
  }
  function writeJSON(key, value){
    try{ localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch(e){ return false; }
  }

  /* ---------- mobile navigation ---------- */
  var header = $('#siteHeader');
  var navToggle = $('#navToggle');
  var mobileNav = $('#mobileNav');
  var menuOpen = false;
  var menuCloseTimer = null;

  function setMenu(open){
    var next = !!open;
    if(!header || !navToggle || !mobileNav) return;
    if(next === menuOpen && (next ? !mobileNav.hidden : mobileNav.hidden)) return;
    menuOpen = next;
    navToggle.setAttribute('aria-expanded', String(menuOpen));
    navToggle.setAttribute('aria-label', menuOpen ? '关闭导航菜单' : '打开导航菜单');
    header.classList.toggle('menu-open', menuOpen);
    clearTimeout(menuCloseTimer);
    if(menuOpen){
      mobileNav.hidden = false;
      mobileNav.classList.remove('is-open');
      requestAnimationFrame(function(){
        if(menuOpen) mobileNav.classList.add('is-open');
      });
    }else{
      mobileNav.classList.remove('is-open');
      menuCloseTimer = setTimeout(function(){
        if(!menuOpen) mobileNav.hidden = true;
      }, 240);
    }
  }

  if(header && navToggle && mobileNav){
    navToggle.addEventListener('click', function(){ setMenu(!menuOpen); });
    mobileNav.addEventListener('click', function(e){
      if(e.target.closest('a, [data-orders-trigger], [data-admin-open]')) setMenu(false);
    });
    document.addEventListener('click', function(e){
      if(menuOpen && !e.target.closest('#siteHeader')) setMenu(false);
    });
    document.addEventListener('keydown', function(e){
      if(e.key === 'Escape' && menuOpen){
        setMenu(false);
        navToggle.focus();
      }
    });
    window.addEventListener('resize', function(){
      if(menuOpen && window.innerWidth > 1060) setMenu(false);
    });
  }

  /* ---------- copy server address ---------- */
  function legacyCopy(text){
    var area = document.createElement('textarea');
    var active = document.activeElement;
    area.value = text;
    area.setAttribute('readonly', '');
    area.setAttribute('aria-hidden', 'true');
    area.style.position = 'fixed';
    area.style.top = '-9999px';
    area.style.left = '-9999px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    var ok = false;
    try{
      area.focus();
      area.select();
      area.setSelectionRange(0, area.value.length);
      ok = document.execCommand('copy');
    }catch(e){ ok = false; }
    if(area.parentNode) area.parentNode.removeChild(area);
    if(active && typeof active.focus === 'function') active.focus();
    return ok;
  }
  function copyToClipboard(text){
    if(navigator.clipboard && typeof navigator.clipboard.writeText === 'function' && window.isSecureContext !== false){
      return navigator.clipboard.writeText(text).then(function(){ return true; }, function(){ return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }
  var copyButtons = document.querySelectorAll('[data-copy-address]');
  Array.prototype.forEach.call(copyButtons, function(btn){
    btn.addEventListener('click', function(){
      var address = btn.getAttribute('data-copy-address') || '';
      var serverName = btn.getAttribute('data-server-name') || '服务器';
      var label = btn.querySelector('.copy-label');
      if(!address) return;
      copyToClipboard(address).then(function(ok){
        if(ok){
          toast('已复制 ' + serverName + '：' + address);
          if(label) label.textContent = '已复制';
          btn.classList.add('copied');
          clearTimeout(btn._copyTimer);
          btn._copyTimer = setTimeout(function(){
            btn.classList.remove('copied');
            if(label) label.textContent = '复制 IP:端口';
          }, 1800);
        }else{
          toast('复制失败，请手动长按或选中地址复制：' + address);
        }
      });
    });
  });

  /* ---------- players' moments ---------- */
  var STORAGE_POSTS = 'pz_posts';
  var STORAGE_LIKED = 'pz_liked';
  var STORAGE_COMMENTS = 'pz_comments_v1';
  var AVATARS = ['av-0','av-1','av-2','av-3','av-4','av-5','av-6'];
  var DEFAULT_POSTS = [
    {id:'d1', name:'Knox老陈', time:'2 小时前', text:'开局第五天，找车成功。第一件事不是兜风，是给油箱灌满，再把后备箱塞满罐头。\n#今日战绩', likes:42, comments:8},
    {id:'d2', name:'河畔钓鱼佬', time:'4 小时前', text:'在 Riverside 河对岸钓到一条 20 斤的鱼，够吃三天。水电停了也不用慌。\n#地图探路', likes:36, comments:5},
    {id:'d3', name:'Muldraugh搬砖工', time:'昨天', text:'提醒新人：二楼封窗要留逃生口，别把自己焊死。别问我怎么知道的。\n#新手求助', likes:51, comments:12},
    {id:'d4', name:'西点亡命徒', time:'昨天', text:'西点的枪店值得去，前提是你能活着把枪带出来。我做到了，队友没做到。\n#今日战绩', likes:28, comments:6},
    {id:'d5', name:'rosewood消防员', time:'2 天前', text:'消防局开局，一根撬棍能打三只。注意声音，别把整条街的邻居都叫来。', likes:33, comments:3},
    {id:'d6', name:'模组收集癖', time:'3 天前', text:'Brita\'s + 二手车 + 拖车，体验起飞。联机记得服务器也装同样的模组！\n#联机', likes:19, comments:2},
    {id:'d7', name:'一个人的第七天', time:'3 天前', text:'第 7 天了，水电都停了。发电机和木桶雨存水，才算真正开始。', likes:24, comments:4}
  ];
  var DEFAULT_POSTS_EN = [
    {id:'d1', name:'Knox Chen', time:'2 hours ago', text:'Day five. Found a car. First thing I did wasn\'t a joyride — I filled the tank, then stuffed the trunk with canned food.\n#TodayRun', likes:42, comments:8},
    {id:'d2', name:'Riverside Angler', time:'4 hours ago', text:'Caught a 20-pound fish across the river in Riverside — enough to eat for three days. No power or water? Still not panicking.\n#MapScout', likes:36, comments:5},
    {id:'d3', name:'Muldraugh Bricklayer', time:'Yesterday', text:'Newbie tip: leave an escape hatch when you board up the second floor. Don\'t weld yourself in. Don\'t ask how I know.\n#NewbieHelp', likes:51, comments:12},
    {id:'d4', name:'West Point Desperado', time:'Yesterday', text:'The West Point gun shop is worth the trip — if you can get out alive with the guns. I made it. My teammate didn\'t.\n#TodayRun', likes:28, comments:6},
    {id:'d5', name:'Rosewood Firefighter', time:'2 days ago', text:'Fire station start: one crowbar, three zombies down. Watch the noise — don\'t invite the whole street over.', likes:33, comments:3},
    {id:'d6', name:'Mod Collector', time:'3 days ago', text:'Brita\'s + used cars + trailers is a whole new game. For co-op, make sure the server runs the same mods!\n#Coop', likes:19, comments:2},
    {id:'d7', name:'The Seventh Day', time:'3 days ago', text:'Day 7. Power and water are gone. Only now, with a generator and rain barrels, does it really begin.', likes:24, comments:4}
  ];
  function localizeFeedTime(value){
    var v = String(value == null ? '' : value).trim();
    if(!isEnglishUI()) return v;
    var map = {
      '刚刚': 'Just now', '2 小时前': '2 hours ago', '3 小时前': '3 hours ago', '4 小时前': '4 hours ago',
      '昨天': 'Yesterday', '2 天前': '2 days ago', '3 天前': '3 days ago', '刚才': 'Just now'
    };
    return map[v] || v;
  }
  function getDisplayPost(p){
    if(!isEnglishUI() || !p) return p;
    var idx = -1;
    for(var i = 0; i < DEFAULT_POSTS.length; i++){ if(DEFAULT_POSTS[i].id === p.id){ idx = i; break; } }
    if(idx < 0) return p;
    var zh = DEFAULT_POSTS[idx], en = DEFAULT_POSTS_EN[idx];
    if(p.text === zh.text || p.text === en.text || !p.text){
      return {name: en.name, time: en.time, text: en.text};
    }
    return p;
  }
  function localizeFeedStatics(){
    if(!isEnglishUI()) return;
    var map = {
      '@Knox老陈': '@Knox Chen',
      '@河畔钓鱼佬': '@Riverside Angler',
      '@rosewood消防员': '@Rosewood Firefighter',
      '@一个人的第七天': '@The Seventh Day'
    };
    var nodes = document.querySelectorAll('#feed .leader-who b');
    for(var i = 0; i < nodes.length; i++){
      var raw = nodes[i].textContent.trim();
      if(map[raw]) nodes[i].textContent = map[raw];
    }
  }

  function cloneDefaults(){
    return (isEnglishUI() ? DEFAULT_POSTS_EN : DEFAULT_POSTS).map(function(p){
      return {id:p.id, name:p.name, time:p.time, text:p.text, likes:p.likes, comments:p.comments, media:[]};
    });
  }
  function normalizeMediaMeta(raw){
    if(!Array.isArray(raw)) return [];
    var out = [], images = 0, videos = 0;
    raw.forEach(function(m){
      if(!m || typeof m !== 'object') return;
      var kind = m.kind === 'video' ? 'video' : (m.kind === 'image' ? 'image' : '');
      var id = (typeof m.id === 'string' && /^[A-Za-z0-9_-]{4,80}$/.test(m.id)) ? m.id : '';
      if(!kind || !id) return;
      if(kind === 'image' && images >= 9) return;
      if(kind === 'video' && videos >= 1) return;
      var item = {
        id: id,
        kind: kind,
        type: (typeof m.type === 'string') ? m.type.slice(0, 60) : (kind === 'video' ? 'video/mp4' : 'image/jpeg'),
        name: (typeof m.name === 'string') ? m.name.slice(0, 120) : '',
        size: isFinite(Number(m.size)) ? Math.max(0, Math.round(Number(m.size))) : 0,
        width: isFinite(Number(m.width)) ? Math.max(0, Math.round(Number(m.width))) : 0,
        height: isFinite(Number(m.height)) ? Math.max(0, Math.round(Number(m.height))) : 0
      };
      if(kind === 'image' && typeof m.dataUrl === 'string' && m.dataUrl.indexOf('data:image/') === 0 && m.dataUrl.length < 600000) item.dataUrl = m.dataUrl;
      if(kind === 'image') images++; else videos++;
      out.push(item);
    });
    return out;
  }
  function normalizePosts(raw){
    if(!Array.isArray(raw)) return cloneDefaults();
    var clean = [];
    raw.forEach(function(p, index){
      if(!p || typeof p !== 'object') return;
      var media = normalizeMediaMeta(p.media);
      var text = (typeof p.text === 'string') ? p.text.slice(0, 500) : '';
      if(!text.trim() && !media.length) return;
      var id = (typeof p.id === 'string' && p.id.trim()) ? p.id.trim().slice(0, 80) : 'p' + index;
      var name = (typeof p.name === 'string' && p.name.trim()) ? p.name.trim().slice(0, 40) : '玩家';
      var time = (typeof p.time === 'string' && p.time.trim()) ? p.time.trim().slice(0, 30) : '刚刚';
      var likes = Number(p.likes);
      var comments = Number(p.comments);
      clean.push({
        id: id,
        name: name,
        time: time,
        text: text,
        likes: isFinite(likes) ? Math.max(0, Math.floor(likes)) : 0,
        comments: isFinite(comments) ? Math.max(0, Math.floor(comments)) : 0,
        mine: false,
        media: media
      });
    });
    return clean;
  }
  function normalizeLiked(raw){
    var out = Object.create(null);
    if(raw && typeof raw === 'object' && !Array.isArray(raw)){
      Object.keys(raw).forEach(function(k){ if(raw[k] === true) out[k] = true; });
    }
    return out;
  }
  function normalizeComments(raw){
    var out = Object.create(null);
    if(!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    Object.keys(raw).forEach(function(postId){
      var list = raw[postId];
      if(!Array.isArray(list)) return;
      var clean = [];
      list.forEach(function(c){
        if(!c || typeof c !== 'object' || typeof c.text !== 'string' || !c.text.trim()) return;
        if(clean.length >= 100) return;
        clean.push({
          name: (typeof c.name === 'string' && c.name.trim()) ? c.name.trim().slice(0, 40) : '我（玩家）',
          text: c.text.trim().slice(0, 160),
          time: (typeof c.time === 'string' && c.time.trim()) ? c.time.trim().slice(0, 30) : '刚刚',
          mine: false
        });
      });
      if(clean.length) out[postId] = clean;
    });
    return out;
  }

  var posts = normalizePosts(readJSON(STORAGE_POSTS, null));
  var liked = normalizeLiked(readJSON(STORAGE_LIKED, null));
  var comments = normalizeComments(readJSON(STORAGE_COMMENTS, null));
  var openComments = Object.create(null);

  var feedList = $('#feedList');
  var postText = $('#postText');
  var postCount = $('#postCount');
  var publishBtn = $('#publishBtn');

  function savePosts(){
    var ok = writeJSON(STORAGE_POSTS, posts.slice(0, 60));
    return ok;
  }
  function saveLiked(){
    var data = {};
    Object.keys(liked).forEach(function(k){ if(liked[k]) data[k] = true; });
    return writeJSON(STORAGE_LIKED, data);
  }
  function saveComments(){
    var data = {};
    Object.keys(comments).forEach(function(k){ data[k] = comments[k]; });
    return writeJSON(STORAGE_COMMENTS, data);
  }
  function commentsFor(id){
    return Array.isArray(comments[id]) ? comments[id] : [];
  }
  function focusCommentInput(id){
    if(!feedList || !id) return;
    var forms = feedList.querySelectorAll('[data-comment-form]');
    for(var i = 0; i < forms.length; i++){
      if(forms[i].getAttribute('data-comment-form') === id){
        var input = forms[i].querySelector('input');
        if(input){ input.focus({preventScroll:false}); }
        break;
      }
    }
  }

  function renderFeed(focusId){
    if(!feedList) return;
    var html = posts.map(function(p, index){
      var extraComments = commentsFor(p.id);
      var total = (p.comments || 0) + extraComments.length;
      var isLiked = !!liked[p.id];
      var likes = (p.likes || 0) + (isLiked ? 1 : 0);
      var isOpen = !!openComments[p.id];
      var avClass = AVATARS[index % AVATARS.length];
      var display = getDisplayPost(p) || p;
      var displayName = display.name || p.name || '';
      var displayText = display.text || '';
      var displayTime = localizeFeedTime(display.time || p.time || '');
      var initial = String(displayName || L('玩', 'P')).slice(0, 1);
      var likeLabel = isLiked
        ? L('取消点赞，当前 ' + likes + ' 个赞', 'Unlike — ' + likes + ' likes')
        : L('点赞，当前 ' + likes + ' 个赞', 'Like — ' + likes + ' likes');
      var commentPanelId = 'comments-' + index;

      var commentHtml = '';
      if(extraComments.length){
        commentHtml = '<div class="comment-list">' + extraComments.map(function(c){
          var cInitial = c.mine ? L('我', 'Me') : String(c.name || L('玩', 'P')).slice(0, 1);
          var cName = c.mine ? L('我（玩家）', 'Me (player)') : c.name;
          var cTime = localizeFeedTime(c.time);
          return '<div class="comment"><span class="comment-av" aria-hidden="true">' + esc(cInitial) + '</span>'
            + '<div class="comment-body"><div class="comment-meta"><b>' + esc(cName) + '</b><span>' + esc(cTime) + '</span></div>'
            + '<p class="comment-text">' + esc(c.text) + '</p></div></div>';
        }).join('') + '</div>';
      }else{
        commentHtml = '<p class="comments-empty">' + esc(L('本机还没有新增评论，来写第一条。', 'No local comments yet — be the first.')) + '</p>';
      }
      var mediaHtml = renderPostMediaHTML(p);

      return '<article class="post" data-post-id="' + esc(p.id) + '">'
        + '<div class="post-head">'
        +   '<span class="av ' + avClass + '" aria-hidden="true">' + esc(initial) + '</span>'
        +   '<div class="who"><div class="post-name">' + esc(displayName) + (p.mine ? '<span class="mine-badge">' + esc(L('我发的', 'Mine')) + '</span>' : '') + '</div>'
        +   '<div class="post-meta">' + esc(displayTime) + '</div></div>'
        + '</div>'
        + (displayText ? '<p class="post-body">' + esc(displayText) + '</p>' : '')
        + mediaHtml
        + '<div class="post-actions">'
        +   '<button type="button" class="actbtn' + (isLiked ? ' liked' : '') + '" data-like="' + esc(p.id) + '" aria-pressed="' + (isLiked ? 'true' : 'false') + '" aria-label="' + likeLabel + '">'
        +     '<svg class="icon" aria-hidden="true"><use href="#i-heart"></use></svg><span>' + esc(isLiked ? L('已赞', 'Liked') : L('赞', 'Like')) + '</span><span class="act-count">' + likes + '</span>'
        +   '</button>'
        +   '<button type="button" class="actbtn' + (isOpen ? ' is-open' : '') + '" data-comment="' + esc(p.id) + '" aria-expanded="' + (isOpen ? 'true' : 'false') + '" aria-controls="' + commentPanelId + '">'
        +     '<svg class="icon" aria-hidden="true"><use href="#i-comment"></use></svg><span>' + esc(L('评论', 'Comment')) + '</span><span class="act-count">' + total + '</span>'
        +   '</button>'
        + '</div>'
        + '<div class="comments" id="' + commentPanelId + '"' + (isOpen ? '' : ' hidden') + '>'
        +   '<div class="comments-head"><span>' + esc(L('最新评论', 'Latest comments')) + ' <b>' + total + '</b></span><span>' + esc(L('本机新增 ' + extraComments.length + ' 条', extraComments.length + ' local')) + '</span></div>'
        +   commentHtml
        +   '<form class="comment-form" data-comment-form="' + esc(p.id) + '">'
        +     '<label class="sr-only" for="comment-input-' + index + '">' + esc(L('给 ' + displayName + ' 写评论', 'Comment on ' + displayName)) + '</label>'
        +     '<input id="comment-input-' + index + '" type="text" name="comment" maxlength="160" autocomplete="off" placeholder="' + esc(L('写下你的评论…', 'Write a comment…')) + '">'
        +     '<button type="submit" class="comment-submit" aria-label="' + esc(L('发送评论', 'Send comment')) + '"><svg class="icon" aria-hidden="true"><use href="#i-send"></use></svg></button>'
        +   '</form>'
        + '</div>'
        + '</article>';
    }).join('');

    feedList.innerHTML = html || '<div class="feed-empty"><span class="feed-empty-ic" aria-hidden="true"><svg class="icon"><use href="#i-send"></use></svg></span><b>' + esc(L('还没有动态', 'No posts yet')) + '</b><p>' + esc(L('来发第一条吧，让其他幸存者看到你。', 'Be the first — let other survivors hear from you.')) + '</p></div>';
    hydrateFeedMedia();
    if(focusId) focusCommentInput(focusId);
  }

  function updatePostCount(){
    if(postText && postCount) postCount.textContent = postText.value.length + ' / 300';
  }

  async function publishPost(){
    if(!postText) return;
    if(mediaBusy){
      toast(L('正在处理图片 / 视频，请稍候…', 'Still processing your media — one moment…'));
      return;
    }
    var text = (postText.value || '').trim();
    if(!text && !pendingMedia.length){
      toast(L('先写点什么，或添加图片 / 视频再发布～', 'Write something, or add a photo / video first.'));
      postText.focus();
      return;
    }
    var prepared = null;
    if(pendingMedia.length){
      setPublishBusy(true);
      setMediaStatus(L('正在保存媒体到本机…', 'Saving media on this device…'), false);
      prepared = await persistPendingMedia();
      setPublishBusy(false);
      if(!prepared.ok){
        setMediaStatus(prepared.message || L('媒体保存失败，请重试。', 'Could not save the media — please try again.'), true);
        toast(prepared.message || L('媒体保存失败，请重试。', 'Could not save the media — please try again.'));
        return;
      }
    }
    var id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    var meName = (currentUser && (currentUser.gameName || currentUser.nickname)) ? String(currentUser.gameName || currentUser.nickname).trim().slice(0, 40) : L('我（玩家）', 'Me (player)');
    var post = {
      id: id,
      name: meName,
      time: L('刚刚', 'Just now'),
      text: text.slice(0, 300),
      likes: 0,
      comments: 0,
      mine: false,
      media: prepared ? prepared.metas : []
    };
    posts.unshift(post);
    var saved = savePosts();
    if(!saved && prepared && prepared.metas.length){
      posts.shift();
      if(prepared.idbIds && prepared.idbIds.length) deleteMediaFromDB(prepared.idbIds);
      if(prepared.cached) prepared.cached.forEach(function(c){ if(c.fromIdb) removeCachedMedia(c.id, false); });
      toast(L('本机存储空间不足，带媒体的动态发布失败。请减少图片或清理旧动态后重试。', 'Local storage is full — the post with media was not published. Use fewer images or clean up old posts.'));
      return;
    }
    if(prepared && prepared.cached){
      prepared.cached.forEach(function(c){ if(c.fromIdb) mediaUrlCache[c.id] = c.url; });
    }
    if(prepared){
      pendingMedia.forEach(function(item){
        if(prepared.cached && prepared.cached.some(function(c){ return c.id === item.id && c.fromIdb; })) return;
        try{ URL.revokeObjectURL(item.url); }catch(e){}
      });
      pendingMedia = [];
      renderMediaPreviews();
    }
    postText.value = '';
    updatePostCount();
    clearMediaStatus();
    renderFeed();
    toast(saved ? L('发布成功 · 已保存在本机朋友圈', 'Posted — saved to local Moments') : L('发布成功 · 本机存储不可用，刷新后会丢失', 'Posted — local storage is unavailable, so this will vanish on refresh.'));
  }

  if(feedList){
    feedList.addEventListener('click', function(e){
      var lbBtn = e.target.closest('[data-lightbox]');
      if(lbBtn){
        var lbImg = lbBtn.querySelector('img');
        if(lbImg && lbImg.src){
          var postEl = lbBtn.closest('.post');
          var authorEl = postEl ? postEl.querySelector('.post-name') : null;
          var author = authorEl ? authorEl.innerText.replace(/\s+/g, ' ').replace(/我发的|Mine/g, '').trim() : '';
          openLightbox(lbImg.src, (author ? author + ' · ' : '') + L('图片预览', 'Photo preview'));
        }
        return;
      }
      var likeBtn = e.target.closest('[data-like]');
      if(likeBtn){
        var likeId = likeBtn.getAttribute('data-like');
        if(!likeId) return;
        if(liked[likeId]) delete liked[likeId]; else liked[likeId] = true;
        var ok = saveLiked();
        renderFeed();
        if(!ok) toast(L('点赞成功 · 本机存储不可用，刷新后会丢失', 'Liked — local storage is unavailable, so this will reset on refresh.'));
        return;
      }
      var commentBtn = e.target.closest('[data-comment]');
      if(commentBtn){
        var id = commentBtn.getAttribute('data-comment');
        if(!id) return;
        if(openComments[id]) delete openComments[id]; else openComments[id] = true;
        var opening = !!openComments[id];
        renderFeed(opening ? id : null);
      }
    });

    feedList.addEventListener('submit', function(e){
      var form = e.target.closest('[data-comment-form]');
      if(!form) return;
      e.preventDefault();
      var postId = form.getAttribute('data-comment-form');
      var input = form.querySelector('input');
      if(!postId || !input) return;
      var text = (input.value || '').trim();
      if(!text){
        toast(L('先写点评论再发送～', 'Write a comment first.'));
        input.focus();
        return;
      }
      var post = null;
      for(var i = 0; i < posts.length; i++){ if(posts[i].id === postId){ post = posts[i]; break; } }
      if(!post){ toast(L('这条动态已经找不到了', 'This post can no longer be found.')); return; }
      var list = commentsFor(postId).slice();
      var meNameC = (currentUser && (currentUser.gameName || currentUser.nickname)) ? String(currentUser.gameName || currentUser.nickname).trim().slice(0, 40) : L('我（玩家）', 'Me (player)');
      list.unshift({name:meNameC, text:text.slice(0, 160), time:L('刚刚', 'Just now'), mine:false});
      comments[postId] = list.slice(0, 100);
      openComments[postId] = true;
      var ok = saveComments();
      renderFeed(postId);
      toast(ok ? L('评论已发布 · 已保存在本机', 'Comment posted — saved locally') : L('评论已发布 · 本机存储不可用，刷新后会丢失', 'Comment posted — local storage is unavailable, so this will reset on refresh.'));
    });
  }

  if(postText){
    postText.addEventListener('input', updatePostCount);
    postText.addEventListener('keydown', function(e){
      if((e.ctrlKey || e.metaKey) && e.key === 'Enter'){
        e.preventDefault();
        publishPost();
      }
    });
    updatePostCount();
  }
  if(publishBtn) publishBtn.addEventListener('click', publishPost);

  /* ============================================================
     MOMENTS MEDIA — IndexedDB blobs, previews, image lightbox
     ============================================================ */
  var MEDIA_DB_NAME = 'pz_moments_media';
  var MEDIA_STORE = 'media';
  var IMAGE_MAX_BYTES = 3 * 1024 * 1024;
  var VIDEO_MAX_BYTES = 30 * 1024 * 1024;
  var MAX_IMAGES = 9;
  var pendingMedia = [];
  var mediaBusy = false;
  var mediaUrlCache = Object.create(null);
  var mediaMissing = Object.create(null);
  var mediaDbPromise = null;
  var mediaInput = document.getElementById('mediaInput');
  var pickImagesBtn = document.getElementById('pickImagesBtn');
  var pickVideoBtn = document.getElementById('pickVideoBtn');
  var mediaPreviews = document.getElementById('mediaPreviews');
  var mediaStatus = document.getElementById('mediaStatus');
  var lightbox = document.getElementById('lightbox');
  var lightboxImage = document.getElementById('lightboxImage');
  var lightboxCaption = document.getElementById('lightboxCaption');
  var lightboxLastFocus = null;

  function newMediaId(prefix){
    return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }
  function formatBytes(bytes){
    var n = Number(bytes) || 0;
    if(n >= 1048576) return (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + ' MB';
    return Math.max(1, Math.round(n / 1024)) + ' KB';
  }
  function setMediaStatus(text, isError){
    if(!mediaStatus) return;
    mediaStatus.textContent = text || '';
    mediaStatus.hidden = !text;
    mediaStatus.classList.toggle('is-error', !!isError);
  }
  function clearMediaStatus(){ setMediaStatus('', false); }
  function setPublishBusy(busy){
    if(!publishBtn) return;
    publishBtn.disabled = !!busy;
    publishBtn.classList.toggle('is-busy', !!busy);
  }
  function openMediaDB(){
    if(mediaDbPromise) return mediaDbPromise;
    mediaDbPromise = new Promise(function(resolve){
      var settled = false;
      function finish(db){ if(settled) return; settled = true; resolve(db || null); }
      if(!window.indexedDB){ finish(null); return; }
      var req;
      try{ req = window.indexedDB.open(MEDIA_DB_NAME, 1); }catch(e){ finish(null); return; }
      req.onupgradeneeded = function(){
        try{
          var db = req.result;
          if(!db.objectStoreNames.contains(MEDIA_STORE)) db.createObjectStore(MEDIA_STORE, {keyPath:'id'});
        }catch(e){}
      };
      req.onsuccess = function(){ finish(req.result); };
      req.onerror = function(){ finish(null); };
      setTimeout(function(){ finish(null); }, 1800);
    });
    return mediaDbPromise;
  }
  function idbPutMedia(record){
    return openMediaDB().then(function(db){
      if(!db) return false;
      return new Promise(function(resolve){
        try{
          var tx = db.transaction(MEDIA_STORE, 'readwrite');
          tx.objectStore(MEDIA_STORE).put(record);
          tx.oncomplete = function(){ resolve(true); };
          tx.onerror = function(){ resolve(false); };
          tx.onabort = function(){ resolve(false); };
        }catch(e){ resolve(false); }
      });
    });
  }
  function idbGetMedia(id){
    return openMediaDB().then(function(db){
      if(!db) return null;
      return new Promise(function(resolve){
        try{
          var req = db.transaction(MEDIA_STORE, 'readonly').objectStore(MEDIA_STORE).get(id);
          req.onsuccess = function(){ resolve(req.result || null); };
          req.onerror = function(){ resolve(null); };
        }catch(e){ resolve(null); }
      });
    });
  }
  function idbDeleteMedia(ids){
    if(!ids || !ids.length) return Promise.resolve(false);
    return openMediaDB().then(function(db){
      if(!db) return false;
      return new Promise(function(resolve){
        try{
          var tx = db.transaction(MEDIA_STORE, 'readwrite');
          var store = tx.objectStore(MEDIA_STORE);
          ids.forEach(function(id){ try{ store.delete(id); }catch(e){} });
          tx.oncomplete = function(){ resolve(true); };
          tx.onerror = function(){ resolve(false); };
          tx.onabort = function(){ resolve(false); };
        }catch(e){ resolve(false); }
      });
    });
  }
  function deleteMediaFromDB(ids){ idbDeleteMedia(ids).catch(function(){}); }
  function removeCachedMedia(id, revoke){
    var url = mediaUrlCache[id];
    if(url && revoke !== false){
      try{ if(url.indexOf('blob:') === 0) URL.revokeObjectURL(url); }catch(e){}
    }
    delete mediaUrlCache[id];
    delete mediaMissing[id];
  }
  function cleanupPostMedia(post){
    if(!post || !Array.isArray(post.media)) return;
    var ids = [];
    post.media.forEach(function(m){
      if(m && m.id){ ids.push(m.id); removeCachedMedia(m.id, true); }
    });
    if(ids.length) deleteMediaFromDB(ids);
  }
  function blobToDataURL(blob){
    return new Promise(function(resolve){
      try{
        if(typeof FileReader === 'undefined'){ resolve(''); return; }
        var reader = new FileReader();
        reader.onload = function(){ resolve(typeof reader.result === 'string' ? reader.result : ''); };
        reader.onerror = function(){ resolve(''); };
        reader.readAsDataURL(blob);
      }catch(e){ resolve(''); }
    });
  }
  function compressImageFile(file){
    return new Promise(function(resolve){
      if(file.type === 'image/gif' || file.type === 'image/svg+xml'){ resolve({blob:file, width:0, height:0}); return; }
      var url;
      try{ url = URL.createObjectURL(file); }catch(e){ resolve({blob:file, width:0, height:0}); return; }
      var img = new Image();
      img.onload = function(){
        try{
          var w = img.naturalWidth || 0, h = img.naturalHeight || 0;
          var needResize = w > 1280 || h > 1280;
          var needShrink = file.size > 900 * 1024;
          if(!needResize && !needShrink){
            try{ URL.revokeObjectURL(url); }catch(e){}
            resolve({blob:file, width:w, height:h});
            return;
          }
          var scale = Math.min(1, 1280 / Math.max(w || 1, h || 1));
          var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
          var canvas = document.createElement('canvas');
          canvas.width = cw; canvas.height = ch;
          var ctx = canvas.getContext('2d');
          if(!ctx){
            try{ URL.revokeObjectURL(url); }catch(e){}
            resolve({blob:file, width:w, height:h});
            return;
          }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          canvas.toBlob(function(blob){
            try{ URL.revokeObjectURL(url); }catch(e){}
            if(blob) resolve({blob:blob, width:cw, height:ch});
            else resolve({blob:file, width:w, height:h});
          }, 'image/jpeg', 0.82);
        }catch(e){
          try{ URL.revokeObjectURL(url); }catch(_e){}
          resolve({blob:file, width:0, height:0});
        }
      };
      img.onerror = function(){
        try{ URL.revokeObjectURL(url); }catch(e){}
        resolve({blob:file, width:0, height:0});
      };
      img.src = url;
    });
  }
  async function processSelectedFiles(files){
    if(mediaBusy) return;
    files = Array.prototype.slice.call(files || []);
    if(!files.length) return;
    mediaBusy = true;
    setPublishBusy(true);
    setMediaStatus(L('正在处理媒体…', 'Processing media…'), false);
    var errors = [], added = 0;
    for(var i = 0; i < files.length; i++){
      var file = files[i];
      var type = String(file.type || '');
      var imageCount = pendingMedia.filter(function(m){ return m.kind === 'image'; }).length;
      var hasVideo = pendingMedia.some(function(m){ return m.kind === 'video'; });
      if(type.indexOf('image/') === 0){
        if(imageCount >= MAX_IMAGES){ errors.push(L('最多只能添加 9 张图片。', 'You can add up to 9 photos.')); continue; }
        if(file.size > IMAGE_MAX_BYTES){ errors.push(L('图片「' + file.name + '」超过 3MB，已跳过。', 'Photo "' + file.name + '" is over 3MB and was skipped.')); continue; }
        var compressed;
        try{ compressed = await compressImageFile(file); }catch(e){ compressed = {blob:file, width:0, height:0}; }
        if(!compressed || !compressed.blob){ errors.push(L('图片「' + file.name + '」处理失败，已跳过。', 'Could not process "' + file.name + '" — skipped.')); continue; }
        pendingMedia.push({
          id: newMediaId('img'),
          kind: 'image',
          blob: compressed.blob,
          url: URL.createObjectURL(compressed.blob),
          type: compressed.blob.type || file.type || 'image/jpeg',
          name: file.name || 'photo',
          size: compressed.blob.size,
          width: compressed.width || 0,
          height: compressed.height || 0
        });
        added++;
      }else if(type.indexOf('video/') === 0){
        if(hasVideo){ errors.push(L('最多只能添加 1 个视频。', 'You can add only 1 video.')); continue; }
        if(file.size > VIDEO_MAX_BYTES){ errors.push(L('视频「' + file.name + '」超过 30MB，已跳过。', 'Video "' + file.name + '" is over 30MB and was skipped.')); continue; }
        pendingMedia.push({
          id: newMediaId('vid'),
          kind: 'video',
          blob: file,
          url: URL.createObjectURL(file),
          type: file.type || 'video/mp4',
          name: file.name || 'video',
          size: file.size,
          width: 0,
          height: 0
        });
        added++;
      }else{
        errors.push(L('仅支持图片或视频文件，已跳过「' + file.name + '」。', 'Only image or video files are supported — skipped "' + file.name + '".'));
      }
    }
    mediaBusy = false;
    setPublishBusy(false);
    if(mediaInput) mediaInput.value = '';
    renderMediaPreviews();
    if(errors.length){
      setMediaStatus(errors.join(' '), true);
      toast(errors[0]);
    }else if(added){
      setMediaStatus(L('已添加 ' + added + ' 项媒体，发布后保存在本机。', 'Added ' + added + ' media item(s) — saved locally when you post.'), false);
    }else{
      clearMediaStatus();
    }
  }
  function renderMediaPreviews(){
    if(!mediaPreviews) return;
    if(!pendingMedia.length){
      mediaPreviews.hidden = true;
      mediaPreviews.innerHTML = '';
      return;
    }
    mediaPreviews.hidden = false;
    mediaPreviews.innerHTML = pendingMedia.map(function(item){
      var remove = L('移除', 'Remove');
      if(item.kind === 'video'){
        return '<div class="media-preview media-preview--video" data-preview-id="' + esc(item.id) + '">'
          + '<div class="media-preview-frame"><video src="' + esc(item.url) + '" controls playsinline preload="metadata"></video></div>'
          + '<button type="button" class="media-remove" data-remove-media="' + esc(item.id) + '" aria-label="' + esc(remove + ' ' + L('视频', 'video')) + '">×</button>'
          + '<span class="media-size">' + esc(formatBytes(item.size)) + '</span></div>';
      }
      return '<div class="media-preview" data-preview-id="' + esc(item.id) + '">'
        + '<div class="media-preview-frame"><img src="' + esc(item.url) + '" alt="' + esc(L('图片预览', 'Photo preview')) + '" loading="lazy" decoding="async"></div>'
        + '<button type="button" class="media-remove" data-remove-media="' + esc(item.id) + '" aria-label="' + esc(remove + ' ' + L('图片', 'photo')) + '">×</button>'
        + '<span class="media-size">' + esc(formatBytes(item.size)) + '</span></div>';
    }).join('');
  }
  async function persistPendingMedia(){
    var metas = [], cached = [], idbIds = [];
    var db = await openMediaDB();
    for(var i = 0; i < pendingMedia.length; i++){
      var item = pendingMedia[i];
      var meta = {id:item.id, kind:item.kind, type:item.type, name:item.name, size:item.size, width:item.width || 0, height:item.height || 0};
      var stored = false;
      if(db){
        try{
          stored = await idbPutMedia({
            id:item.id, blob:item.blob, kind:item.kind, type:item.type,
            name:item.name, size:item.size, createdAt:Date.now()
          });
        }catch(e){ stored = false; }
      }
      if(stored){
        idbIds.push(item.id);
        metas.push(meta);
        cached.push({id:item.id, url:item.url, fromIdb:true});
        continue;
      }
      if(item.kind === 'image'){
        var dataUrl = await blobToDataURL(item.blob);
        if(dataUrl && dataUrl.length <= 600000){
          meta.dataUrl = dataUrl;
          metas.push(meta);
          cached.push({id:item.id, url:dataUrl, fromIdb:false});
          continue;
        }
        await idbDeleteMedia(idbIds);
        return {ok:false, message:L('图片「' + item.name + '」太大，无法在本机保存。请减少图片或换用较小图片。', '"' + item.name + '" is too large to save locally. Use fewer or smaller photos.')};
      }
      await idbDeleteMedia(idbIds);
      return {ok:false, message:L('当前浏览器无法保存视频（IndexedDB 不可用）。请改用图片，或换一个浏览器重试。', 'This browser cannot store the video (IndexedDB unavailable). Use photos, or try another browser.')};
    }
    return {ok:true, metas:metas, cached:cached, idbIds:idbIds};
  }
  function fillMediaSlot(slot, url, kind){
    if(!slot || !url) return;
    slot.classList.remove('is-loading');
    slot.removeAttribute('data-media-hydrating');
    if(kind === 'video'){
      var video = document.createElement('video');
      video.controls = true;
      video.playsInline = true;
      video.preload = 'metadata';
      video.src = url;
      slot.innerHTML = '';
      slot.appendChild(video);
    }else{
      var img = document.createElement('img');
      img.src = url;
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      slot.innerHTML = '';
      slot.appendChild(img);
    }
  }
  function fillMediaMissing(slot, kind){
    if(!slot) return;
    slot.classList.remove('is-loading');
    slot.classList.add('is-missing');
    slot.setAttribute('data-media-missing', '1');
    slot.innerHTML = '<span class="media-placeholder">' + esc(kind === 'video' ? L('视频不可用', 'Video unavailable') : L('图片不可用', 'Photo unavailable')) + '</span>';
  }
  function renderPostMediaHTML(post){
    var list = Array.isArray(post.media) ? post.media : [];
    if(!list.length) return '';
    var images = list.filter(function(m){ return m && m.kind === 'image'; }).slice(0, MAX_IMAGES);
    var video = null;
    for(var i = 0; i < list.length; i++){ if(list[i] && list[i].kind === 'video'){ video = list[i]; break; } }
    var out = '<div class="post-media">';
    if(images.length){
      var cls = images.length === 1 ? '1' : (images.length === 2 ? '2' : 'many');
      out += '<div class="post-media-grid post-media-grid--' + cls + '">';
      images.forEach(function(m, idx){
        var src = m.dataUrl || mediaUrlCache[m.id] || '';
        var label = L('放大查看图片 ', 'View photo ') + (idx + 1);
        out += '<button type="button" class="post-media-thumb' + (src ? '' : ' is-loading') + '" data-lightbox="' + esc(m.id) + '" data-media-slot="' + esc(m.id) + '" data-media-kind="image" aria-label="' + esc(label) + '">'
          + (src
            ? '<img src="' + esc(src) + '" alt="" loading="lazy" decoding="async">'
            : '<span class="media-placeholder"><span class="media-spinner" aria-hidden="true"></span>' + esc(L('图片加载中…', 'Loading photo…')) + '</span>')
          + '</button>';
      });
      out += '</div>';
    }
    if(video){
      var vsrc = video.dataUrl || mediaUrlCache[video.id] || '';
      out += '<div class="post-video' + (vsrc ? '' : ' is-loading') + '" data-media-slot="' + esc(video.id) + '" data-media-kind="video">'
        + (vsrc
          ? '<video controls playsinline preload="metadata" src="' + esc(vsrc) + '"></video>'
          : '<span class="media-placeholder"><span class="media-spinner" aria-hidden="true"></span>' + esc(L('视频加载中…', 'Loading video…')) + '</span>')
        + '</div>';
    }
    out += '</div>';
    return out;
  }
  function hydrateFeedMedia(){
    if(!feedList) return;
    var slots = feedList.querySelectorAll('[data-media-slot]');
    Array.prototype.forEach.call(slots, function(slot){
      if(slot.getAttribute('data-media-hydrating') === '1' || slot.getAttribute('data-media-missing') === '1') return;
      if(slot.querySelector('img, video')) return;
      var id = slot.getAttribute('data-media-slot');
      var kind = slot.getAttribute('data-media-kind') || 'image';
      if(!id) return;
      if(mediaUrlCache[id]){ fillMediaSlot(slot, mediaUrlCache[id], kind); return; }
      if(mediaMissing[id]){ fillMediaMissing(slot, kind); return; }
      slot.setAttribute('data-media-hydrating', '1');
      idbGetMedia(id).then(function(record){
        if(!slot.isConnected) return;
        if(!record || !record.blob){
          mediaMissing[id] = true;
          fillMediaMissing(slot, kind);
          return;
        }
        try{
          var url = URL.createObjectURL(record.blob);
          mediaUrlCache[id] = url;
          fillMediaSlot(slot, url, kind);
        }catch(e){
          mediaMissing[id] = true;
          fillMediaMissing(slot, kind);
        }
      }).catch(function(){
        if(slot.isConnected){ mediaMissing[id] = true; fillMediaMissing(slot, kind); }
      });
    });
  }
  function openLightbox(src, caption){
    if(!lightbox || !lightboxImage || !src) return;
    lightboxLastFocus = document.activeElement;
    lightboxImage.src = src;
    if(lightboxCaption) lightboxCaption.textContent = caption || L('图片预览', 'Photo preview');
    lightbox.hidden = false;
    syncModalLock();
    setTimeout(function(){
      var closeBtn = lightbox.querySelector('.lightbox-close');
      if(closeBtn && !lightbox.hidden){ try{ closeBtn.focus(); }catch(e){} }
    }, 50);
  }
  function closeLightbox(){
    if(!lightbox || lightbox.hidden) return;
    lightbox.hidden = true;
    if(lightboxImage) lightboxImage.removeAttribute('src');
    syncModalLock();
    if(lightboxLastFocus && typeof lightboxLastFocus.focus === 'function' && document.contains(lightboxLastFocus)){
      try{ lightboxLastFocus.focus(); }catch(e){}
    }
  }
  if(pickImagesBtn) pickImagesBtn.addEventListener('click', function(){ if(!mediaBusy && mediaInput){ mediaInput.value = ''; mediaInput.click(); } });
  if(pickVideoBtn) pickVideoBtn.addEventListener('click', function(){ if(!mediaBusy && mediaInput){ mediaInput.value = ''; mediaInput.click(); } });
  if(mediaInput) mediaInput.addEventListener('change', function(){
    var files = this.files ? Array.prototype.slice.call(this.files) : [];
    processSelectedFiles(files);
  });
  if(mediaPreviews) mediaPreviews.addEventListener('click', function(e){
    var btn = e.target.closest('[data-remove-media]');
    if(!btn) return;
    var id = btn.getAttribute('data-remove-media');
    var idx = -1;
    for(var i = 0; i < pendingMedia.length; i++){ if(pendingMedia[i].id === id){ idx = i; break; } }
    if(idx < 0) return;
    var item = pendingMedia[idx];
    try{ URL.revokeObjectURL(item.url); }catch(err){}
    pendingMedia.splice(idx, 1);
    renderMediaPreviews();
    if(pendingMedia.length) setMediaStatus(L('已移除媒体，可继续添加。', 'Media removed — you can add more.'), false);
    else clearMediaStatus();
  });
  if(lightbox) lightbox.addEventListener('click', function(e){
    if(e.target.closest('[data-lightbox-close]')) closeLightbox();
  });
  document.addEventListener('keydown', function(e){
    if(e.key === 'Escape' && lightbox && !lightbox.hidden){
      closeLightbox();
    }
  });

  /* ---------- mobile: tuck the pz-app install FAB away once content is scrolled ---------- */
  function setupMobileFabTuck(){
    var tries = 0;
    function attempt(){
      var host = document.getElementById('pz-install-root');
      var sh = host && host.shadowRoot;
      var root = sh && sh.querySelector('.pz-root');
      if(!root){
        if(tries++ < 30) setTimeout(attempt, 250);
        return;
      }
      if(!sh.querySelector('style[data-pz-fab-tuck]')){
        var st = document.createElement('style');
        st.setAttribute('data-pz-fab-tuck', '1');
        st.textContent = '.pz-root.pz-fab-tucked .pz-fab{opacity:0 !important;visibility:hidden !important;pointer-events:none !important;transform:translateY(14px) !important;}';
        sh.appendChild(st);
      }
      var ticking = false;
      function sync(){
        ticking = false;
        var rootNow = sh.querySelector('.pz-root');
        if(!rootNow) return;
        var hide = window.innerWidth <= 640 && window.scrollY > 150;
        rootNow.classList.toggle('pz-fab-tucked', hide);
      }
      function onScroll(){
        if(ticking) return;
        ticking = true;
        window.requestAnimationFrame(sync);
      }
      if(!window.__pzFabTuckBound){
        window.__pzFabTuckBound = true;
        window.addEventListener('scroll', onScroll, {passive:true});
        window.addEventListener('resize', onScroll);
      }
      sync();
      setTimeout(sync, 80);
      setTimeout(sync, 600);
    }
    attempt();
  }

  /* ---------- deep-link hash alignment after deferred modules finish rendering ---------- */
  var hashAlignState = {active:false, userLocked:false, until:0, raf:0};
  function hashAlignTarget(){
    if(!location.hash || location.hash.length < 2) return null;
    var id = location.hash.slice(1);
    try{ id = decodeURIComponent(id); }catch(e){}
    return document.getElementById(id);
  }
  function alignHashIfNeeded(){
    if(!hashAlignState.active || hashAlignState.userLocked) return;
    if(Date.now() > hashAlignState.until){ hashAlignState.active = false; return; }
    var el = hashAlignTarget();
    if(!el) return;
    var rect = el.getBoundingClientRect();
    if(rect.top >= 40 && rect.top <= 120) return;
    var y = rect.top + window.pageYOffset - 64;
    if(y < 0) y = 0;
    window.scrollTo(0, y);
  }
  function scheduleHashAlign(){
    if(hashAlignState.raf) return;
    hashAlignState.raf = window.requestAnimationFrame(function(){
      hashAlignState.raf = 0;
      alignHashIfNeeded();
    });
  }
  function beginHashAlignment(){
    if(!location.hash || location.hash.length < 2) return;
    hashAlignState.active = true;
    hashAlignState.userLocked = false;
    hashAlignState.until = Date.now() + 7000;
    try{ alignHashIfNeeded(); }catch(e){}
    [60, 220, 500, 900, 1400, 2100, 3000, 4200, 5600].forEach(function(ms){
      setTimeout(scheduleHashAlign, ms);
    });
  }
  window.addEventListener('load', function(){ if(location.hash) scheduleHashAlign(); });
  window.addEventListener('hashchange', function(){
    hashAlignState.active = true;
    hashAlignState.userLocked = false;
    hashAlignState.until = Date.now() + 3500;
    scheduleHashAlign();
    setTimeout(scheduleHashAlign, 250);
    setTimeout(scheduleHashAlign, 800);
  });
  ['wheel', 'touchmove'].forEach(function(evt){
    window.addEventListener(evt, function(){ hashAlignState.userLocked = true; }, {passive:true});
  });
  window.addEventListener('keydown', function(e){
    if(e.key && /^(ArrowDown|ArrowUp|PageDown|PageUp|Home|End| )$/.test(e.key)) hashAlignState.userLocked = true;
  });
  if(typeof ResizeObserver !== 'undefined'){
    try{
      new ResizeObserver(function(){
        if(hashAlignState.active && !hashAlignState.userLocked) scheduleHashAlign();
      }).observe(document.body);
    }catch(e){}
  }
  try{
    var hashObserver = new MutationObserver(function(){
      if(hashAlignState.active && !hashAlignState.userLocked) scheduleHashAlign();
    });
    hashObserver.observe(document.body, {childList:true, subtree:true});
  }catch(e){}

  /* ---------- scroll progress + back to top ---------- */
  var scrollBar = $('#scrollProgressBar');
  var backTopBtn = $('#backTopBtn');
  var scrollTicking = false;
  function updateScrollUI(){
    scrollTicking = false;
    var doc = document.documentElement;
    var max = Math.max(1, doc.scrollHeight - window.innerHeight);
    var ratio = Math.max(0, Math.min(1, (window.scrollY || doc.scrollTop || 0) / max));
    if(scrollBar) scrollBar.style.transform = 'scaleX(' + ratio.toFixed(4) + ')';
    if(backTopBtn) backTopBtn.hidden = (window.scrollY || 0) < 560;
  }
  window.addEventListener('scroll', function(){
    if(!scrollTicking){ scrollTicking = true; requestAnimationFrame(updateScrollUI); }
  }, {passive:true});
  window.addEventListener('resize', updateScrollUI, {passive:true});
  if(backTopBtn) backTopBtn.addEventListener('click', function(){
    try{ window.scrollTo({top:0, behavior:'smooth'}); }catch(e){ window.scrollTo(0,0); }
  });
  updateScrollUI();

  /* ============================================================
     ACCOUNT — email register / login, device binding, admin
     ============================================================ */
  var ADMIN_EMAIL = '3876358890@qq.com';
  var PATRON_EMAIL = '863377349@qq.com'; // 魔丸腐竹少年游的邮箱：与站长同权
  var PATRON_QQ = '863377349'; // 魔丸 QQ 号：登录邮箱输入即自动补全 @qq.com 并免密登录（与站长 QQ 自动登录同逻辑）
  var OWNER_QQ = '3876358890';
  var USERS_KEY = 'pz_users';
  var SESSION_KEY = 'pz_session';
  var DEVICE_ID_KEY = 'pz_device_id';
  var DEVICE_OWNER_KEY = 'pz_device_owner';
  var DEVICE_BOUND_AT_KEY = 'pz_device_bound_at';
  var ADMIN_DEVICES_KEY = 'pz_admin_devices'; // 管理员设备绑定：{ email: [deviceId...] }，站长/魔丸各自独立
  /* ===== v22 多管理员：配置数组 + 本机动态名单（pz_admin_emails）；核心两位（站长/魔丸）不可移除 ===== */
  window.PZ_ADMIN_EMAILS = window.PZ_ADMIN_EMAILS || ['3876358890@qq.com', '863377349@qq.com'];
  var ADMIN_EMAILS_KEY = 'pz_admin_emails';
  var ADMIN_EMAIL_RE = /^[1-9]\d{4,10}@qq\.com$/;
  function normalizeAdminEmail(v){ return String(v == null ? '' : v).trim().toLowerCase(); }
  function readDynamicAdminEmails(){ try{ var a = JSON.parse(localStorage.getItem(ADMIN_EMAILS_KEY) || '[]'); if(!Array.isArray(a)) return []; var out = []; a.forEach(function(x){ var e = normalizeAdminEmail(x); if(ADMIN_EMAIL_RE.test(e) && out.indexOf(e) < 0) out.push(e); }); return out; }catch(e){ return []; } }
  function writeDynamicAdminEmails(list){ try{ localStorage.setItem(ADMIN_EMAILS_KEY, JSON.stringify(list || [])); return true; }catch(e){ return false; } }
  function configuredAdminEmails(){ var out = [ADMIN_EMAIL, PATRON_EMAIL]; (Array.isArray(window.PZ_ADMIN_EMAILS) ? window.PZ_ADMIN_EMAILS : []).concat(readDynamicAdminEmails()).forEach(function(x){ var e = normalizeAdminEmail(x); if(e && out.indexOf(e) < 0) out.push(e); }); return out; }
  function isCoreAdminEmail(email){ var e = normalizeAdminEmail(email); return e === ADMIN_EMAIL || e === PATRON_EMAIL; }
  function adminRoleCode(email){ var e = normalizeAdminEmail(email); if(e === ADMIN_EMAIL) return 'owner'; if(e === PATRON_EMAIL) return 'patron'; if(configuredAdminEmails().indexOf(e) >= 0) return 'admin'; return ''; }

  var ADMIN_CODES_KEY = 'pz_admin_codes';
  var GAME_NAMES_KEY = 'pz_game_names';
  var GAME_STATS_KEY = 'pz_game_stats';
  var ROSTER_KEY = 'pz_roster';
  var ROSTER_VERSION_KEY = 'pz_roster_v2';
  var OWNER_GAME_NAME = '魔丸腐竹少年游';
  var DEFAULT_ROSTER = ['魔丸腐竹少年游','05JZS','养老鼠_阿强','河畔钓鱼佬','Knox老陈','西点亡命徒','模组收集癖','rosewood消防员','一个人的第七天','夜班工人','橘子汽水','开卡车的王师傅','Muldraugh搬砖工','二楼安全屋'];
  var authListeners = [];
  var currentUser = null;
  var accountMenuOpen = false;
  var authMode = 'login';
  var pendingPurchase = null;
  var authLastFocus = null;
  var adminLastFocus = null;
  var adminTab = 'overview';

  var authModal = $('#authModal');
  var authDialog = authModal ? authModal.querySelector('.auth-dialog') : null;
  var adminModal = $('#adminModal');
  var adminDialog = adminModal ? adminModal.querySelector('.admin-dialog') : null;
  var gameGateModal = $('#gameGateModal');
  var gameGateDialog = $('#gameGateDialog');
  var gameGateForm = $('#gameGateForm');
  var gameGateInput = $('#gameGateInput');
  var gameGateMsg = $('#gameGateMsg');
  var gameGateLead = $('#gameGateLead');
  var gameGateLock = $('#gameGateLock');
  var ownerLoginStatus = $('#ownerLoginStatus');
  var ownerLoginStatusText = $('#ownerLoginStatusText');
  var ownerAutoTimer = 0;
  var ownerLoginInFlight = false;
  var authTrigger = $('#authTrigger');
  var authGuest = $('#authGuest');
  var authUser = $('#authUser');
  var authUserAvatar = $('#authUserAvatar');
  var authUserName = $('#authUserName');
  var accountMenu = $('#accountMenu');
  var loginForm = $('#loginForm');
  var registerForm = $('#registerForm');
  var loginMsg = $('#loginMsg');
  var registerMsg = $('#registerMsg');

  function normalizeEmail(value){ return String(value == null ? '' : value).trim().toLowerCase(); }
  function isValidEmail(value){ return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || '').trim()); }
  function isQQEmail(value){ return /@qq\.com$/i.test(String(value || '').trim()) && isValidEmail(value); }
  function qqEmailFromInput(raw){ var v = String(raw == null ? '' : raw).trim(); if(/^[1-9]\d{4,11}$/.test(v)) v += '@qq.com'; return normalizeEmail(v); }
  function isLegacyPasswordlessUser(user){ if(!user) return false; var a = String(user.algo || '').toLowerCase(); return a === 'owner-qq' || a === 'patron-qq' || user.qqAuto === true || !user.salt || !user.hash || !user.algo; }
  function pad2(n){ return (n < 10 ? '0' : '') + n; }
  function formatDate(value){
    if(!value) return '—';
    var d = new Date(value);
    if(isNaN(d.getTime())) return '—';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function formatDateTime(value){
    var d = value ? new Date(value) : new Date();
    if(isNaN(d.getTime())) return '—';
    return formatDate(d) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function formatClock(d){
    d = d || new Date();
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function formatMoney(value){
    var n = Number(value);
    if(!isFinite(n)) n = 0;
    var s = String(Math.round(n * 100) / 100);
    if(s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return '¥' + s;
  }
  function bytesToHex(buffer){
    var arr = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    var out = '';
    for(var i = 0; i < arr.length; i++) out += (arr[i] < 16 ? '0' : '') + arr[i].toString(16);
    return out;
  }
  function randomSalt(){
    var arr = new Uint8Array(16);
    try{
      if(window.crypto && typeof window.crypto.getRandomValues === 'function') window.crypto.getRandomValues(arr);
      else for(var i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
    }catch(e){ for(var j = 0; j < arr.length; j++) arr[j] = Math.floor(Math.random() * 256); }
    return bytesToHex(arr);
  }
  function randomBlock(len){
    var alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    var out = '';
    try{
      if(window.crypto && typeof window.crypto.getRandomValues === 'function'){
        var arr = new Uint8Array(len);
        window.crypto.getRandomValues(arr);
        for(var i = 0; i < len; i++) out += alphabet.charAt(arr[i] % alphabet.length);
        return out;
      }
    }catch(e){}
    for(var j = 0; j < len; j++) out += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
    return out;
  }
  function fnv1a(text){
    var h = 0x811c9dc5;
    for(var i = 0; i < text.length; i++){
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }
  function fallbackHash(text){ return fnv1a(text) + fnv1a('pz|' + text + '|salt'); }
  function hashPassword(password, salt, preferredAlgo){
    var text = String(salt) + ':' + String(password);
    if(preferredAlgo !== 'fnv' && window.crypto && window.crypto.subtle && window.TextEncoder){
      try{
        return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function(buf){
          return {algo:'sha256', hash: bytesToHex(buf)};
        }, function(){
          return {algo:'fnv', hash: fallbackHash(text)};
        });
      }catch(e){}
    }
    return Promise.resolve({algo:'fnv', hash: fallbackHash(text)});
  }

  function loadUsersObj(){
    var raw = readJSON(USERS_KEY, {});
    if(!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return raw;
  }
  function saveUsersObj(users){ return writeJSON(USERS_KEY, users); }
  function loadGameNames(){
    var raw = readJSON(GAME_NAMES_KEY, {});
    if(!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return raw;
  }
  function saveGameNameForEmail(email, name){
    var map = loadGameNames();
    map[normalizeEmail(email)] = String(name || '').trim().slice(0, 24);
    try{ localStorage.setItem(GAME_NAMES_KEY, JSON.stringify(map)); return true; }catch(e){ return false; }
  }
  function getGameNameForEmail(email){
    var e = normalizeEmail(email);
    if(!e) return '';
    var users = loadUsersObj();
    if(users[e] && typeof users[e].gameName === 'string' && users[e].gameName.trim()) return users[e].gameName.trim().slice(0, 24);
    var map = loadGameNames();
    return (typeof map[e] === 'string') ? map[e].trim().slice(0, 24) : '';
  }
  function normalizeGameStats(raw){
    var level = parseInt(raw && raw.level, 10);
    if(!isFinite(level) || level < 1) level = 1;
    level = Math.min(999, level);
    var kills = parseInt(raw && raw.kills, 10);
    if(!isFinite(kills) || kills < 0) kills = 0;
    kills = Math.min(999999, kills);
    var health = (raw && (raw.health === 'injured' || raw.health === 'infected')) ? raw.health : 'healthy';
    var days = parseInt(raw && raw.days, 10);
    if(!isFinite(days) || days < 1) days = 1;
    days = Math.min(99999, days);
    return {
      level: level,
      kills: kills,
      days: days,
      health: health,
      updatedAt: (raw && typeof raw.updatedAt === 'string') ? raw.updatedAt : ''
    };
  }
  function getGameStats(email){
    var e = normalizeEmail(email);
    var map = readJSON(GAME_STATS_KEY, {});
    if(!map || typeof map !== 'object' || Array.isArray(map)) map = {};
    return normalizeGameStats(map[e] || null);
  }
  function saveGameStats(email, stats){
    var e = normalizeEmail(email);
    var clean = normalizeGameStats(stats);
    clean.updatedAt = new Date().toISOString();
    var map = readJSON(GAME_STATS_KEY, {});
    if(!map || typeof map !== 'object' || Array.isArray(map)) map = {};
    map[e] = clean;
    return writeJSON(GAME_STATS_KEY, map) ? clean : null;
  }
  // 可在 <script> 中覆盖 1 服开服日期：window.PZ_OPENED = { bao: '2026-09-14T23:50:26+08:00', ace: '...' }
  window.PZ_OPENED = (window.PZ_OPENED && typeof window.PZ_OPENED === 'object') ? window.PZ_OPENED : { bao: '', ace: '2026-09-14T23:50:26+08:00' };
  function gameTimeLabel(iso){
    var d = iso ? new Date(iso) : new Date();
    if(isNaN(d.getTime())) d = new Date();
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function normalizeGameName(name){
    return String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, 24);
  }
  function normalizeRoster(raw){
    var out = [], seen = {};
    if(!Array.isArray(raw)) return out;
    raw.forEach(function(item){
      var n = normalizeGameName(typeof item === 'string' ? item : (item && item.name));
      var key = n.toLowerCase();
      if(!n || seen[key] || out.length >= 200) return;
      seen[key] = true;
      out.push(n);
    });
    return out;
  }
  function loadRoster(){
    var stored = readJSON(ROSTER_KEY, null);
    if(stored === null || !Array.isArray(stored)){
      var seeded = DEFAULT_ROSTER.slice();
      writeJSON(ROSTER_KEY, seeded);
      writeJSON(ROSTER_VERSION_KEY, '2');
      return seeded;
    }
    var list = normalizeRoster(stored);
    if(readJSON(ROSTER_VERSION_KEY, null) !== '2'){
      if(!findRosterName(OWNER_GAME_NAME, list)) list.unshift(OWNER_GAME_NAME);
      if(!findRosterName('05JZS', list)) list.push('05JZS');
      writeJSON(ROSTER_KEY, list);
      writeJSON(ROSTER_VERSION_KEY, '2');
    }
    return list;
  }
  function saveRoster(list){
    var clean = normalizeRoster(list);
    return writeJSON(ROSTER_KEY, clean) ? clean : null;
  }
  function findRosterName(name, roster){
    var target = normalizeGameName(name).toLowerCase();
    if(!target) return '';
    var list = roster || loadRoster();
    for(var i = 0; i < list.length; i++){
      if(String(list[i]).toLowerCase() === target) return list[i];
    }
    return '';
  }
  function getGameNameOwner(gameName, exceptEmail){
    var target = normalizeGameName(gameName).toLowerCase();
    if(!target) return '';
    var ex = exceptEmail ? normalizeEmail(exceptEmail) : '';
    var users = loadUsersObj();
    for(var e in users){
      if(!Object.prototype.hasOwnProperty.call(users, e)) continue;
      if(ex && normalizeEmail(e) === ex) continue;
      var gn = normalizeGameName(users[e] && users[e].gameName);
      if(gn && gn.toLowerCase() === target) return normalizeEmail(e);
    }
    var map = loadGameNames();
    for(var k in map){
      if(!Object.prototype.hasOwnProperty.call(map, k)) continue;
      if(ex && normalizeEmail(k) === ex) continue;
      if(normalizeGameName(map[k]).toLowerCase() === target) return normalizeEmail(k);
    }
    return '';
  }
  function validateGameBinding(name, exceptEmail){
    var raw = normalizeGameName(name);
    if(!raw) return {ok:false, code:'empty', message:L('请填写游戏角色名（游戏内昵称）。', 'Enter your in-game character name.')};
    // 名册制度已关闭：任意游戏角色名都可以绑定（只要没被其他账号占用）
    var canonical = raw;
    if(getGameNameOwner(canonical, exceptEmail)) return {ok:false, code:'taken', message:L('该游戏角色已被其他账号绑定，无法重复绑定。', 'This game character is already bound to another account.')};
    return {ok:true, name:canonical};
  }
  function getDeviceId(){
    var plc = '';
    try{ plc = String(localStorage.getItem('plc_device_id') || '').trim(); }catch(e){}
    if(plc){
      try{ if(!localStorage.getItem(DEVICE_ID_KEY)) localStorage.setItem(DEVICE_ID_KEY, plc); }catch(e){}
      return plc;
    }
    var current = '';
    try{ current = String(localStorage.getItem(DEVICE_ID_KEY) || '').trim(); }catch(e){}
    if(current) return current;
    var id = 'PZDEV-' + randomBlock(6);
    try{ localStorage.setItem(DEVICE_ID_KEY, id); }catch(e){}
    return id;
  }
  function readDeviceOwner(){
    try{ return normalizeEmail(localStorage.getItem(DEVICE_OWNER_KEY) || ''); }catch(e){ return ''; }
  }
  function setDeviceOwner(email){
    try{
      localStorage.setItem(DEVICE_OWNER_KEY, normalizeEmail(email));
      localStorage.setItem(DEVICE_BOUND_AT_KEY, new Date().toISOString());
      return true;
    }catch(e){ return false; }
  }
  function clearDeviceOwner(){
    try{ localStorage.removeItem(DEVICE_OWNER_KEY); localStorage.removeItem(DEVICE_BOUND_AT_KEY); }catch(e){}
  }
  /* ---- 管理员设备绑定（pz_admin_devices：email -> [deviceId...]，站长/魔丸独立列表） ---- */
  function isLocalDevHost(){
    try{
      if(location.protocol === 'file:') return true;
      var h = String(location.hostname || '').toLowerCase();
      if(h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]' || /\.localhost$/.test(h)) return true;
    }catch(e){}
    return false;
  }
  function readAdminDevicesMap(){
    try{
      var raw = localStorage.getItem(ADMIN_DEVICES_KEY);
      var o = raw ? JSON.parse(raw) : {};
      if(!o || typeof o !== 'object' || Array.isArray(o)) return {};
      var out = {};
      Object.keys(o).forEach(function(k){
        var e = normalizeEmail(k); if(!e) return;
        var arr = Array.isArray(o[k]) ? o[k] : [];
        out[e] = arr.map(function(x){ return String(x == null ? '' : x).trim(); }).filter(Boolean);
      });
      return out;
    }catch(e){ return {}; }
  }
  function saveAdminDevicesMap(map){
    try{ localStorage.setItem(ADMIN_DEVICES_KEY, JSON.stringify(map || {})); return true; }catch(e){ return false; }
  }
  function adminDeviceList(map, key){ var a = map && Array.isArray(map[key]) ? map[key] : []; return a.slice(); }
  function adminDeviceKeyFor(email, gameName){
    var e = normalizeEmail(email || ''), g = normalizeGameName(gameName || '');
    // v22 多管理员：任意在名单中的邮箱（核心 + 动态）都拥有独立设备列表；首次登录自动绑定，之后按设备绑定
    if(e && configuredAdminEmails().indexOf(e) >= 0) return e;
    if(g === OWNER_GAME_NAME) return e || PATRON_EMAIL; // 角色 魔丸腐竹少年游：同魔丸身份，走其邮箱设备列表
    return '';
  }
  function anyAdminDeviceListed(map, dev){
    var keys = Object.keys(map || {});
    for(var i = 0; i < keys.length; i++){ if(Array.isArray(map[keys[i]]) && map[keys[i]].indexOf(dev) >= 0) return true; }
    return false;
  }
  function ensureLocalDevAdminBootstrap(){
    // 仅本机开发环境（localhost / 127.0.0.1 / file:）且两管理员设备列表皆空时，首次信任本机设备；生产（?admin=1 亦不生效）不走此路。
    if(!isLocalDevHost()) return false;
    try{
      var dev = getDeviceId(); if(!dev) return false;
      var map = readAdminDevicesMap();
      if(Object.keys(map).some(function(k){ return Array.isArray(map[k]) && map[k].length; })) return anyAdminDeviceListed(map, dev);
      var owner = readDeviceOwner();
      if(owner && configuredAdminEmails().indexOf(owner) < 0) return false;
      map[ADMIN_EMAIL] = [dev]; map[PATRON_EMAIL] = [dev];
      return saveAdminDevicesMap(map);
    }catch(e){ return false; }
  }
  function adminLoginDeviceAllowed(email, gameName){
    // 登录路径：列表为空 → 本次登录设备自动绑定；列表已有设备且不含本机 → 拒绝；站长/魔丸各自列表互不影响。
    var key = adminDeviceKeyFor(email, gameName);
    if(!key) return {ok:false, reason:'not-admin'};
    var dev = getDeviceId(); if(!dev) return {ok:false, key:key, reason:'device'};
    var map = readAdminDevicesMap(); var list = adminDeviceList(map, key); var owner = readDeviceOwner();
    if(list.indexOf(dev) >= 0) return {ok:true, key:key, bound:true};
    if(list.length) return {ok:false, key:key, reason:'bound-other'};
    // 列表为空=首次登录：若设备已属于一个普通用户，则保留一机一账号规则（不抢普通用户设备）；管理员设备/空设备照常自动绑定。
    if(owner && configuredAdminEmails().indexOf(owner) < 0 && owner !== normalizeEmail(email || '')) return {ok:false, key:key, reason:'owner'};
    map[key] = [dev];
    if(!saveAdminDevicesMap(map)) return {ok:false, key:key, reason:'storage'};
    return {ok:true, key:key, bound:true, autoBound:true};
  }
  function adminDeviceKeyState(key){
    // isAdmin 路径：当前设备必须在该管理员列表；列表为空且设备所有者即该管理员时自动迁移绑定（首次信任），列表已有别设备则拒。
    if(!key) return false;
    var dev = getDeviceId(); if(!dev) return false;
    var map = readAdminDevicesMap(); var list = adminDeviceList(map, key);
    if(list.indexOf(dev) >= 0) return true;
    if(!list.length && readDeviceOwner() === key){
      map[key] = [dev]; saveAdminDevicesMap(map); return true;
    }
    return false;
  }
  function isAdminDeviceBoundFor(email, gameName){
    var key = adminDeviceKeyFor(email, gameName);
    return !!key && adminDeviceKeyState(key);
  }
  function adminDeviceDeniedMessage(){
    return L('该管理员账号已绑定其他设备，无法在本设备登录（本机设备号：' + getDeviceId() + '）。如确需更换设备，请在已绑定设备的后台「设备」区授权或解绑。',
             'This admin account is bound to another device and cannot sign in on this device (device ID: ' + getDeviceId() + '). To change devices, authorize or unbind from Admin → Devices on a bound device.');
  }
  function adminDeviceAdminEmails(map){
    var arr = configuredAdminEmails();
    Object.keys(map || {}).forEach(function(k){ var e = normalizeAdminEmail(k); if(e && arr.indexOf(e) < 0) arr.push(e); });
    return arr;
  }
  function adminDeviceState(){
    var map = readAdminDevicesMap(); var dev = getDeviceId();
    return {
      deviceId: dev, owner: readDeviceOwner(), isAdmin: isAdmin(),
      currentEmail: (currentUser && currentUser.email) || '',
      admins: adminDeviceAdminEmails(map).map(function(e){
        return {email:e, role: adminRoleCode(e), core: isCoreAdminEmail(e), devices: adminDeviceList(map, e).map(function(d){ return {id:d, current:d===dev}; })};
      })
    };
  }
  /* ===== v22 管理员团队 API（多管理员）：名单/角色/绑定设备数/添加/移除/操作记录 ===== */
  function adminTeamList(){
    var map = readAdminDevicesMap(), dev = getDeviceId(), cur = (currentUser && currentUser.email) || '';
    return configuredAdminEmails().map(function(e){
      var list = adminDeviceList(map, e), code = adminRoleCode(e);
      return { email: e, role: code, core: isCoreAdminEmail(e), dynamic: !isCoreAdminEmail(e), deviceCount: list.length, devices: list, currentDevice: list.indexOf(dev) >= 0, current: cur === e, isSelf: cur === e, qq: e.split('@')[0] };
    });
  }
  function adminTeamAdd(email){
    try{ if(!isAdmin()) return {ok:false, reason:'forbidden'}; }catch(e){ return {ok:false, reason:'forbidden'}; }
    var e = normalizeAdminEmail(email);
    if(!ADMIN_EMAIL_RE.test(e)) return {ok:false, reason:'format'};
    if(configuredAdminEmails().indexOf(e) >= 0) return {ok:false, reason:'exists'};
    var dyn = readDynamicAdminEmails(); dyn.push(e);
    if(!writeDynamicAdminEmails(dyn)) return {ok:false, reason:'storage'};
    return {ok:true, email:e};
  }
  function adminTeamRemove(email){
    try{ if(!isAdmin()) return {ok:false, reason:'forbidden'}; }catch(e){ return {ok:false, reason:'forbidden'}; }
    var e = normalizeAdminEmail(email);
    if(isCoreAdminEmail(e)) return {ok:false, reason:'core'};
    var dyn = readDynamicAdminEmails();
    if(dyn.indexOf(e) < 0) return {ok:false, reason:'missing'};
    if(currentUser && normalizeAdminEmail(currentUser.email) === e) return {ok:false, reason:'self'};
    dyn = dyn.filter(function(x){ return x !== e; });
    if(!writeDynamicAdminEmails(dyn)) return {ok:false, reason:'storage'};
    try{ var map = readAdminDevicesMap(); if(map && Object.prototype.hasOwnProperty.call(map, e)){ delete map[e]; saveAdminDevicesMap(map); } }catch(e2){}
    return {ok:true, email:e};
  }
  window.PZAdminTeam = {
    key: ADMIN_EMAILS_KEY,
    config: function(){ return Array.isArray(window.PZ_ADMIN_EMAILS) ? window.PZ_ADMIN_EMAILS.slice() : []; },
    list: adminTeamList,
    add: adminTeamAdd,
    remove: adminTeamRemove,
    roleOf: function(email){ return adminRoleCode(email); },
    isAdminEmail: function(email){ return configuredAdminEmails().indexOf(normalizeAdminEmail(email)) >= 0; },
    isCore: function(email){ return isCoreAdminEmail(email); },
    emails: function(){ return configuredAdminEmails(); },
    storageNote: function(){ return L('管理员名单与操作记录保存在本机 localStorage（pz_admin_emails / pz_admin_requests / pz_server_player_requests）；跨设备共享 / 云同步为后续能力。', 'Admin roster and operation records are stored in this browser (localStorage: pz_admin_emails / pz_admin_requests / pz_server_player_requests). Cross-device sharing / cloud sync is a future feature.'); }
  };
  window.PZDeviceAdmin = {
    key: ADMIN_DEVICES_KEY,
    getState: adminDeviceState,
    authorizeCurrent: function(email){
      if(!isAdmin()) return {ok:false, reason:'forbidden'};
      var e = normalizeEmail(email || ''); var map = readAdminDevicesMap();
      if(adminDeviceAdminEmails(map).indexOf(e) < 0) return {ok:false, reason:'admin'};
      var dev = getDeviceId(); var list = adminDeviceList(map, e);
      if(list.indexOf(dev) < 0) list.push(dev);
      map[e] = list;
      if(!saveAdminDevicesMap(map)) return {ok:false, reason:'storage'};
      return {ok:true};
    },
    authorizeDevice: function(email, deviceId){
      if(!isAdmin()) return {ok:false, reason:'forbidden'};
      var e = normalizeEmail(email || ''); var map = readAdminDevicesMap();
      if(adminDeviceAdminEmails(map).indexOf(e) < 0) return {ok:false, reason:'admin'};
      var id = String(deviceId == null ? '' : deviceId).trim();
      if(!/^[A-Za-z0-9._:-]{4,48}$/.test(id)) return {ok:false, reason:'device'};
      var list = adminDeviceList(map, e); if(list.indexOf(id) < 0) list.push(id);
      map[e] = list;
      if(!saveAdminDevicesMap(map)) return {ok:false, reason:'storage'};
      return {ok:true};
    },
    unbindDevice: function(email, deviceId){
      if(!isAdmin()) return {ok:false, reason:'forbidden'};
      var e = normalizeEmail(email || ''); var id = String(deviceId == null ? '' : deviceId).trim();
      if(!id) return {ok:false, reason:'device'};
      if(id === getDeviceId()) return {ok:false, reason:'current'};
      var map = readAdminDevicesMap(); var list = adminDeviceList(map, e);
      var idx = list.indexOf(id); if(idx < 0) return {ok:false, reason:'missing'};
      list.splice(idx, 1);
      if(list.length) map[e] = list; else delete map[e];
      if(!saveAdminDevicesMap(map)) return {ok:false, reason:'storage'};
      return {ok:true};
    }
  };
  function clearStoredSession(){
    try{ localStorage.removeItem(SESSION_KEY); }catch(e){}
    try{ sessionStorage.removeItem(SESSION_KEY); }catch(e){}
  }
  function writeSession(email, remember){
    var payload = JSON.stringify({email: normalizeEmail(email), at: new Date().toISOString()});
    try{
      if(remember){
        localStorage.setItem(SESSION_KEY, payload);
        try{ sessionStorage.removeItem(SESSION_KEY); }catch(e){}
      }else{
        sessionStorage.setItem(SESSION_KEY, payload);
        try{ localStorage.removeItem(SESSION_KEY); }catch(e){}
      }
      return true;
    }catch(e){ return false; }
  }
  function readSessionEmail(){
    var s = readJSON(SESSION_KEY, null);
    if(s && typeof s.email === 'string' && s.email) return normalizeEmail(s.email);
    try{
      var raw = sessionStorage.getItem(SESSION_KEY);
      if(raw){ var p = JSON.parse(raw); if(p && typeof p.email === 'string') return normalizeEmail(p.email); }
    }catch(e){}
    return '';
  }
  function publicUser(user){
    var email = normalizeEmail(user && user.email);
    var local = (email.split('@')[0] || '幸存者').slice(0, 20);
    var nickname = local || '幸存者';
    var createdAt = (user && typeof user.createdAt === 'string') ? user.createdAt : '';
    var gameName = (user && typeof user.gameName === 'string') ? user.gameName.trim().slice(0, 24) : '';
    if(!gameName) gameName = getGameNameForEmail(email);
    return {
      email: email,
      nickname: nickname,
      gameName: gameName,
      createdAt: createdAt,
      createdAtLabel: formatDate(createdAt),
      avatarText: (nickname.charAt(0) || 'P').toUpperCase()
    };
  }
  function getCurrentUser(){
    if(!currentUser) return null;
    var stats = getGameStats(currentUser.email);
    return {
      email: currentUser.email,
      nickname: currentUser.nickname,
      gameName: currentUser.gameName || '',
      gameBound: validateGameBinding(currentUser.gameName || '', currentUser.email).ok || isRosterAdminIdentity(),
      level: stats.level,
      kills: stats.kills,
      health: stats.health,
      infected: stats.health === 'infected',
      gameStats: stats,
      createdAt: currentUser.createdAt,
      createdAtLabel: currentUser.createdAtLabel,
      avatarText: currentUser.avatarText,
      isAdmin: isAdmin()
    };
  }
  function isLocalHostEnv(){
    try{
      if(location.protocol === 'file:') return true;
      var h = String(location.hostname || '').toLowerCase();
      if(h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]' || /\.localhost$/.test(h)) return true;
      if(new URLSearchParams(location.search).get('admin') === '1') return true;
    }catch(e){}
    return false;
  }
  function isAdmin(){
    // 管理员权限绑定设备：必须有管理员身份，且当前设备在本管理员设备列表中（列表空且设备所有者即该管理员时首次信任自动登记）。
    if(!currentUser){
      // 本机开发环境 QA：仅当管理员设备列表为空且本机未被普通用户占用时，首次信任本机；生产环境不生效。
      return isLocalDevHost() && ensureLocalDevAdminBootstrap();
    }
    if(!adminDeviceKeyFor(currentUser.email, currentUser.gameName)) return false;
    return isAdminDeviceBoundFor(currentUser.email, currentUser.gameName);
  }
  function updateSurvivorCount(){
    var n = 0;
    try{ n = Object.keys(loadUsersObj()).length; }catch(e){}
    var shown = Math.max(1, n);
    var en = document.documentElement.lang === 'en' || document.documentElement.classList.contains('lang-en');
    var heroLine = document.getElementById('survivorHeroLine');
    if(heroLine){
      heroLine.textContent = en
        ? ('Registered survivors: ' + shown + ' · Local demo stat')
        : ('注册幸存者 ' + shown + ' 人 · 本机演示统计');
    }
    var footerLine = document.getElementById('survivorFooterLine');
    if(footerLine){
      footerLine.textContent = en
        ? ('Serving ' + shown + ' survivors so far · Local demo stat')
        : ('本站已服务 ' + shown + ' 位幸存者 · 本机演示统计');
    }
  }
  function notifyAuthChange(){
    var user = getCurrentUser();
    for(var i = 0; i < authListeners.length; i++){
      try{ authListeners[i](user); }catch(e){}
    }
    try{
      document.dispatchEvent(new CustomEvent('pz-auth-change', {detail:{user:user, isAdmin:isAdmin(), deviceId:getDeviceId()}}));
    }catch(e){}
  }
  function onAuthChange(fn){
    if(typeof fn !== 'function') return function(){};
    authListeners.push(fn);
    try{ fn(getCurrentUser()); }catch(e){}
    return function(){
      var idx = authListeners.indexOf(fn);
      if(idx >= 0) authListeners.splice(idx, 1);
    };
  }
  function syncModalLock(){
    var open = !!(authModal && !authModal.hidden) || !!(adminModal && !adminModal.hidden) || !!(lightbox && !lightbox.hidden) || !!(gameGateModal && !gameGateModal.hidden);
    document.documentElement.classList.toggle('modal-open', open);
  }
  function clearFormErrors(form){
    if(!form) return;
    var inputs = form.querySelectorAll('input');
    for(var i = 0; i < inputs.length; i++) inputs[i].removeAttribute('aria-invalid');
    var msg = form.querySelector('.auth-msg');
    if(msg){ msg.textContent = ''; msg.classList.remove('is-ok'); }
  }
  function showAuthError(form, message, focusEl){
    if(!form) return;
    var box = form.querySelector('.auth-msg');
    if(box){ box.textContent = message; box.classList.remove('is-ok'); }
    if(focusEl){
      focusEl.setAttribute('aria-invalid', 'true');
      try{ focusEl.focus(); }catch(e){}
    }
  }
  function setAuthBusy(btn, busy, busyLabel){
    if(!btn) return;
    var label = btn.querySelector('.auth-submit-label');
    if(busy){
      if(label){ btn._idleLabel = label.textContent; label.textContent = busyLabel || '请稍候…'; }
      btn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
    }else{
      if(label && btn._idleLabel) label.textContent = btn._idleLabel;
      btn.disabled = false;
      btn.removeAttribute('aria-busy');
    }
  }
  function setAuthMode(mode, shouldFocus){
    authMode = mode === 'register' ? 'register' : 'login';
    var isReg = authMode === 'register';
    if(isReg){
      if(ownerLoginInFlight || ownerAutoTimer) resetOwnerLoginUi();
      else setOwnerLoginStatus('', false);
    }
    var tabLogin = $('#tabLogin');
    var tabRegister = $('#tabRegister');
    if(tabLogin){
      tabLogin.classList.toggle('is-active', !isReg);
      tabLogin.setAttribute('aria-selected', String(!isReg));
      tabLogin.setAttribute('tabindex', isReg ? '-1' : '0');
    }
    if(tabRegister){
      tabRegister.classList.toggle('is-active', isReg);
      tabRegister.setAttribute('aria-selected', String(isReg));
      tabRegister.setAttribute('tabindex', isReg ? '0' : '-1');
    }
    if(loginForm) loginForm.hidden = isReg;
    if(registerForm) registerForm.hidden = !isReg;
    var title = $('#authTitle');
    var sub = $('#authSub');
    if(title) title.textContent = isReg ? L('加入养老鼠服', 'Join the Rat Server') : L('欢迎回到诺克斯县', 'Welcome back to Knox County');
    if(sub) sub.textContent = isReg
      ? L('用 QQ 邮箱 + 两次密码注册；角色名不用现在填，登录后到「我的 → 游戏角色」再绑定（任意角色名均可）。注册成功即登录并绑定本机设备。', 'Register with your QQ email and the same password twice. No character name is needed now — bind any in-game character later under “My → Game character”. Signing up also signs you in and binds this device.')
      : L('用 QQ 邮箱 + 密码登录。仅支持 @qq.com，不再免密；尚未绑定角色可登录后到「我的 → 游戏角色」再绑定。', 'Sign in with your QQ email + password. Only @qq.com is supported; passwordless login is gone. If no character is bound yet, bind one under “My → Game character” after signing in.');
    updateRosterPickSelection();
    clearFormErrors(loginForm);
    clearFormErrors(registerForm);
    if(shouldFocus){
      setTimeout(function(){
        if(!authModal || authModal.hidden) return;
        var input = isReg ? $('#registerEmail') : $('#loginEmail');
        if(input) input.focus();
      }, 80);
    }
  }
  function closeAuth(keepPending){
    if(!authModal || authModal.hidden) return;
    if(ownerLoginInFlight || ownerAutoTimer) resetOwnerLoginUi();
    setOwnerLoginStatus('', false);
    authModal.hidden = true;
    if(!keepPending) pendingPurchase = null;
    syncModalLock();
    if(authLastFocus && typeof authLastFocus.focus === 'function' && document.contains(authLastFocus)){
      try{ authLastFocus.focus({preventScroll:true}); }catch(e){}
    }
  }
  function openAuth(mode){
    if(!authModal) return;
    var nextMode = mode === 'register' ? 'register' : 'login';
    if(!authModal.hidden){
      if(authMode !== nextMode) setAuthMode(nextMode, true);
      return;
    }
    if(accountMenuOpen) closeAccountMenu();
    setMenu(false);
    authLastFocus = document.activeElement;
    authModal.hidden = false;
    document.documentElement.classList.add('modal-open');
    setAuthMode(nextMode, true);
    try{ updateLoginOwnerHint(); }catch(e){}
  }
  function updateLoginOwnerHint(){
    var el = $('#loginOwnerHint');
    if(!el) return;
    var owner = readDeviceOwner();
    el.textContent = owner
      ? L('当前设备上次登录：' + owner + '。直接输入其他 QQ 邮箱 + 密码登录或注册即可，本机会自动改绑到新账号；也可点下方「换账号登录（解除本机绑定）」。', 'Last account on this device: ' + owner + '. Enter another QQ email + password to sign in or register — this device switches automatically. Or click “Switch account (clear device binding)” below.')
      : L('输入 QQ 邮箱 + 密码登录；新邮箱请切到「注册」。本机可随时换用其他 QQ 邮箱登录 / 注册。', 'Enter your QQ email + password, or switch to Sign up for a new email. You can use another QQ email on this device at any time.');
  }
  function resumePendingPurchase(){
    var pending = pendingPurchase;
    pendingPurchase = null;
    if(!pending) return;
    if(!pending.sku) return;
    if(window.PZShop && typeof window.PZShop.open === 'function'){
      setTimeout(function(){
        try{ window.PZShop.open(pending.sku); }catch(e){}
      }, 180);
    }else{
      toast('已登录，请再次点击「立即购买」继续');
    }
  }
  function isAdminEditIdentity(email){
    var e = normalizeEmail(email || '');
    return configuredAdminEmails().indexOf(e) >= 0; // v22：多管理员同权（含动态管理员）
  }
  function ensurePatronRoleBinding(email, userRecord){
    // 863377349@qq.com 与角色「魔丸腐竹少年游」视为同一管理员身份：
    // 登录时若账号尚未绑定角色、且魔丸的角色名仍空闲，则自动绑定；已被占用或已有角色则不覆盖。
    try{
      email = normalizeEmail(email);
      if(email !== PATRON_EMAIL || !userRecord) return userRecord;
      var existingName = normalizeGameName(userRecord.gameName || '') || normalizeGameName(getGameNameForEmail(email) || '');
      if(existingName) return userRecord;
      var roster = loadRoster();
      var canonical = findRosterName(OWNER_GAME_NAME, roster);
      if(!canonical) return userRecord;
      if(getGameNameOwner(canonical, email)) return userRecord;
      var users = loadUsersObj();
      var rec = users[email];
      if(!rec || typeof rec.hash !== 'string') return userRecord;
      rec.gameName = canonical;
      rec.gameNameUpdatedAt = new Date().toISOString();
      if(!saveUsersObj(users)) return userRecord;
      saveGameNameForEmail(email, canonical);
      return rec;
    }catch(e){ return userRecord; }
  }
  function isRosterAdminIdentity(){
    if(!currentUser) return false;
    return isAdminDeviceBoundFor(currentUser.email, currentUser.gameName);
  }
  function currentGameBindingValid(){
    return !!currentUser && (validateGameBinding(currentUser.gameName || '', currentUser.email).ok || isRosterAdminIdentity());
  }
  function needsGameBind(){
    return !!currentUser && !currentGameBindingValid();
  }
  function openGameGate(){
    if(!currentUser || !gameGateModal) return;
    var storedName = normalizeGameName(currentUser.gameName || '');
    var locked = !!storedName;
    var check = validateGameBinding(storedName, currentUser.email);
    if(gameGateLead){
      if(locked){
        gameGateLead.textContent = L('账号已绑定游戏角色「' + storedName + '」，但该角色当前无法通过校验（可能已被其他账号占用）。角色名已锁定，无法自行更换。', 'This account is linked to game character "' + storedName + '", but it cannot be verified (it may already be used by another account). Character names are locked and cannot be changed here.');
        if(gameGateLock){
          gameGateLock.textContent = check.code === 'taken'
            ? L('该角色已被其他账号占用。请联系管理员在管理面板「用户」中点击「解绑角色」，解绑后再重新绑定游戏角色。', 'This character is already used by another account. Ask an admin to click “Unbind” for this account under Admin → Users, then bind a game character again.')
            : L('该角色当前无法通过校验。请联系管理员在管理面板「用户」中点击「解绑角色」，解绑后再重新绑定游戏角色。', 'This character cannot be verified right now. Ask an admin to click “Unbind” for this account under Admin → Users, then bind a game character again.');
        }
      }else{
        gameGateLead.textContent = L('当前账号还没有绑定游戏角色。请输入你的游戏角色名（任意名字均可；仅本机账号绑定，未校验服务器玩家表）。绑定后才能使用完整功能。', 'This account has no game character yet. Enter your in-game character name (any name is fine) to unlock full features.');
      }
    }
    if(gameGateLock) gameGateLock.hidden = !locked;
    if(gameGateForm) gameGateForm.hidden = locked;
    if(gameGateMsg) gameGateMsg.textContent = '';
    if(gameGateInput){
      gameGateInput.disabled = locked;
      gameGateInput.value = '';
      gameGateInput.removeAttribute('aria-invalid');
    }
    if(authModal && !authModal.hidden) closeAuth(true);
    if(adminModal && !adminModal.hidden) closeAdmin();
    if(accountMenuOpen) closeAccountMenu();
    gameGateModal.hidden = false;
    syncModalLock();
    setTimeout(function(){
      if(gameGateModal && !gameGateModal.hidden){
        try{
          if(locked){ var lo = document.getElementById('gameGateLogout'); if(lo) lo.focus(); }
          else if(gameGateInput){ gameGateInput.focus(); }
        }catch(e){}
      }
    }, 80);
  }
  function closeGameGate(){
    if(!gameGateModal) return;
    gameGateModal.hidden = true;
    if(gameGateMsg) gameGateMsg.textContent = '';
    syncModalLock();
  }
  function maybeEnforceGameGate(){
    if(!currentUser){
      if(gameGateModal && !gameGateModal.hidden) closeGameGate();
      return false;
    }
    if(validateGameBinding(currentUser.gameName || '', currentUser.email).ok || isRosterAdminIdentity()){
      if(gameGateModal && !gameGateModal.hidden) closeGameGate();
      return false;
    }
    openGameGate();
    return true;
  }
  function handleGameGateSubmit(e){
    if(e) e.preventDefault();
    if(!currentUser){ closeGameGate(); return; }
    if(normalizeGameName(currentUser.gameName || '')){
      if(gameGateMsg) gameGateMsg.textContent = L('角色名已绑定并锁定，无法自行更换。请联系管理员在管理面板「用户」中解绑角色。', 'The character name is bound and locked — it cannot be changed here. Ask an admin to unbind it under Admin → Users.');
      return;
    }
    var raw = normalizeGameName(gameGateInput ? gameGateInput.value : '');
    var check = validateGameBinding(raw, currentUser.email);
    if(!check.ok){
      if(gameGateMsg) gameGateMsg.textContent = check.message;
      if(gameGateInput){
        try{ gameGateInput.setAttribute('aria-invalid', 'true'); gameGateInput.focus(); }catch(err){}
      }
      return;
    }
    var users = loadUsersObj();
    var email = currentUser.email;
    var rec = users[email];
    if(!rec || typeof rec.hash !== 'string'){
      if(gameGateMsg) gameGateMsg.textContent = L('账号不存在，请重新登录。', 'Account not found — sign in again.');
      return;
    }
    rec.gameName = check.name;
    rec.gameNameUpdatedAt = new Date().toISOString();
    if(!saveUsersObj(users)){
      if(gameGateMsg) gameGateMsg.textContent = L('本机存储不可用，保存失败。', 'Local storage unavailable — could not save.');
      return;
    }
    saveGameNameForEmail(email, check.name);
    currentUser = publicUser(Object.assign({}, rec, {email: email}));
    closeGameGate();
    updateAuthUI();
    notifyAuthChange();
    toast(L('游戏角色绑定成功：' + check.name, 'Game character bound: ' + check.name));
    resumePendingPurchase();
    resumePendingLookup();
  }
  function finishLogin(email, userRecord, remember, message, alreadyRegistered){
    if(adminDeviceKeyFor(email, userRecord && userRecord.gameName) && !isAdminDeviceBoundFor(email, userRecord && userRecord.gameName)){
      var denyForm = (typeof authMode !== 'undefined' && authMode === 'register') ? registerForm : loginForm;
      try{ showAuthError(denyForm, adminDeviceDeniedMessage(), denyForm === loginForm ? $('#loginEmail') : null); }catch(e){}
      try{ currentUser = null; clearStoredSession(); }catch(e){}
      return false;
    }
    userRecord = ensurePatronRoleBinding(email, userRecord);
    setDeviceOwner(email);
    writeSession(email, remember);
    currentUser = publicUser(Object.assign({}, userRecord, {email:email}));
    updateAuthUI();
    closeAuth(true);
    notifyAuthChange();
    toast(message);
    if(maybeEnforceGameGate()){
      toast(L('请先绑定有效的游戏角色，绑定后才能使用完整功能。', 'Bind a valid game character to unlock full features.'));
      return;
    }
    resumePendingPurchase();
    resumePendingLookup();
  }
  function getOwnerAutoEmail(raw){ return ''; } // 免密自动登录已取消：全部账号统一 QQ 邮箱 + 密码登录
  function ownerAutoIdentity(email){
    if(email === PATRON_EMAIL) return {status:L('正在以魔丸腐竹少年游身份自动登录…', 'Signing in as 魔丸腐竹少年游…')};
    return {status:L('正在以站长身份登录…', 'Signing in as the site owner…')};
  }
  function setOwnerLoginStatus(text, show){
    if(!ownerLoginStatus) return;
    ownerLoginStatus.hidden = !show;
    if(ownerLoginStatusText) ownerLoginStatusText.textContent = text || '';
  }
  function cancelOwnerAutoTimer(){
    if(ownerAutoTimer){ clearTimeout(ownerAutoTimer); ownerAutoTimer = 0; }
  }
  function resetOwnerLoginUi(){
    ownerLoginInFlight = false;
    cancelOwnerAutoTimer();
    setOwnerLoginStatus('', false);
    var ei = $('#loginEmail');
    if(ei) ei.disabled = false;
    var btn = $('#loginSubmit');
    if(btn) setAuthBusy(btn, false);
  }
  function scheduleOwnerAutoLogin(){
    if(ownerLoginInFlight) return;
    cancelOwnerAutoTimer();
    var emailInput = $('#loginEmail');
    if(!emailInput || !authModal || authModal.hidden || authMode !== 'login') return;
    var ownerEmail = getOwnerAutoEmail(emailInput.value);
    if(!ownerEmail){
      setOwnerLoginStatus('', false);
      return;
    }
    if(loginMsg) loginMsg.textContent = '';
    var statusText = ownerAutoIdentity(ownerEmail).status;
    setOwnerLoginStatus(statusText, true);
    ownerAutoTimer = setTimeout(function(){
      ownerAutoTimer = 0;
      ownerAutoLogin();
    }, 380);
  }
  async function ownerAutoLogin(){
    if(ownerLoginInFlight) return;
    if(!authModal || authModal.hidden || authMode !== 'login') return;
    var emailInput = $('#loginEmail');
    if(!emailInput) return;
    var targetEmail = getOwnerAutoEmail(emailInput.value);
    if(!targetEmail){ setOwnerLoginStatus('', false); return; }
    var isPatronLogin = targetEmail === PATRON_EMAIL;
    var ident = ownerAutoIdentity(targetEmail);
    cancelOwnerAutoTimer();
    ownerLoginInFlight = true;
    emailInput.value = targetEmail;
    emailInput.disabled = true;
    clearFormErrors(loginForm);
    var statusText = ident.status;
    if(loginMsg) loginMsg.textContent = '';
    setAuthBusy($('#loginSubmit'), true, statusText);
    setOwnerLoginStatus(statusText, true);
    await new Promise(function(resolve){ setTimeout(resolve, 480); });
    try{
      if(!authModal || authModal.hidden || authMode !== 'login' || !emailInput.isConnected){
        resetOwnerLoginUi();
        return;
      }
      if(adminDeviceKeyFor(targetEmail, '')){
        var autoAdminCheck = adminLoginDeviceAllowed(targetEmail, '');
        if(!autoAdminCheck.ok){
          resetOwnerLoginUi();
          showAuthError(loginForm, adminDeviceDeniedMessage(), emailInput);
          return;
        }
      }
      var users = loadUsersObj();
      var rec = users[targetEmail];
      var dirty = false, created = false;
      if(!rec || typeof rec.hash !== 'string'){
        rec = {
          email: targetEmail,
          salt: randomSalt(),
          hash: randomSalt() + randomSalt(),
          algo: isPatronLogin ? 'patron-qq' : 'owner-qq',
          createdAt: new Date().toISOString(),
          qqAuto: true
        };
        users[targetEmail] = rec;
        dirty = true;
        created = true;
      }
      if(!isPatronLogin){
        var currentName = normalizeGameName(rec.gameName || '');
        // 站长 QQ 自动登录不再占用「魔丸腐竹少年游」；旧版误绑的自动释放，让服主账号使用。
        var ownerMap = loadGameNames();
        var ownerMapName = normalizeGameName(ownerMap[ADMIN_EMAIL] || '');
        if(currentName === OWNER_GAME_NAME || ownerMapName === OWNER_GAME_NAME){
          delete rec.gameName;
          delete rec.gameNameUpdatedAt;
          dirty = true;
          if(ownerMapName === OWNER_GAME_NAME){
            delete ownerMap[ADMIN_EMAIL];
            writeJSON(GAME_NAMES_KEY, ownerMap);
          }
        }
      }
      if(dirty && !saveUsersObj(users)){
        resetOwnerLoginUi();
        showAuthError(loginForm, L('本机存储不可用，自动登录失败。', 'Local storage unavailable — auto sign-in failed.'), emailInput);
        return;
      }
      if(isPatronLogin){
        // 魔丸邮箱 = 魔丸腐竹少年游：若该角色名被站长旧绑定占用，先释放（站长默认不占魔丸），再由 ensurePatronRoleBinding 绑定。
        try{
          var holder = getGameNameOwner(OWNER_GAME_NAME, PATRON_EMAIL);
          if(holder === ADMIN_EMAIL){
            var uu = loadUsersObj();
            if(uu[ADMIN_EMAIL] && normalizeGameName(uu[ADMIN_EMAIL].gameName || '') === OWNER_GAME_NAME){
              delete uu[ADMIN_EMAIL].gameName; delete uu[ADMIN_EMAIL].gameNameUpdatedAt; saveUsersObj(uu);
            }
            var gm = loadGameNames();
            if(gm[ADMIN_EMAIL] === OWNER_GAME_NAME){ delete gm[ADMIN_EMAIL]; writeJSON(GAME_NAMES_KEY, gm); }
          }
        }catch(eRel){}
        rec = ensurePatronRoleBinding(PATRON_EMAIL, rec) || rec;
      }
      resetOwnerLoginUi();
      var welcome = isPatronLogin
        ? (created ? L('魔丸腐竹少年游账号已自动创建并登录 · 管理员权限已启用', 'Patron account created and signed in — admin access enabled.') : L('已以魔丸腐竹少年游身份自动登录', 'Signed in automatically as 魔丸腐竹少年游.'))
        : (created ? L('站长账号已自动创建并登录 · 管理员权限已启用', 'Owner account created and signed in — admin access enabled.') : L('已以站长身份自动登录', 'Signed in automatically as the site owner.'));
      finishLogin(targetEmail, rec, true, welcome, false);
    }catch(err){
      resetOwnerLoginUi();
      showAuthError(loginForm, isPatronLogin ? L('魔丸自动登录失败，请稍后重试。', 'Patron auto sign-in failed — please try again.') : L('站长自动登录失败，请稍后重试。', 'Owner auto sign-in failed — please try again.'), emailInput);
    }
  }
  var pendingSetPwEmail = '';
  function closeSetPasswordFlow(){
    pendingSetPwEmail = '';
    var box = $('#setPasswordBox'); if(box) box.hidden = true;
    var m1 = $('#setPasswordMsg'); if(m1) m1.textContent = '';
    var p1 = $('#setPassword1'); if(p1) p1.value = '';
    var p2 = $('#setPassword2'); if(p2) p2.value = '';
    var b = $('#setPasswordSubmit'); if(b) setAuthBusy(b, false);
  }
  function openSetPasswordFlow(email, user){
    pendingSetPwEmail = email;
    var box = $('#setPasswordBox'); if(!box) return;
    box.hidden = false;
    var m1 = $('#setPasswordMsg'); if(m1) m1.textContent = '';
    var p1 = $('#setPassword1'); if(p1) p1.value = '';
    var p2 = $('#setPassword2'); if(p2) p2.value = '';
    var lm = $('#loginMsg'); if(lm) lm.textContent = L('此账号需先设置密码：请在下方设置新密码（两次输入），设置后即可用 QQ 邮箱 + 密码登录。', 'This account needs a password first: set a new password below (enter it twice), then sign in with your QQ email + password.');
    try{ box.scrollIntoView({block:'nearest'}); if(p1) p1.focus(); }catch(e){}
  }
  async function handleSetPassword(){
    var email = pendingSetPwEmail; if(!email) return;
    var p1 = $('#setPassword1'), p2 = $('#setPassword2'), msg = $('#setPasswordMsg'), btn = $('#setPasswordSubmit');
    var pw = p1 ? p1.value : '', cf = p2 ? p2.value : '';
    function err(t){ if(msg) msg.textContent = t; }
    if(!pw && !cf){ err(L('请输入新密码（两次）。', 'Enter the new password twice.')); return; }
    if(pw.length < 6){ err(L('密码至少需要 6 位。', 'Password must be at least 6 characters.')); return; }
    if(pw !== cf){ err(L('两次输入的密码不一致。', 'Passwords do not match.')); return; }
    var users = loadUsersObj(); var user = users[email];
    if(!user){ err(L('账号不存在，请重新登录或注册。', 'Account not found — sign in or register again.')); return; }
    if(adminDeviceKeyFor(email, user.gameName)){
      var chk = adminLoginDeviceAllowed(email, user.gameName);
      if(!chk.ok){ err(adminDeviceDeniedMessage()); return; }
    }
    setAuthBusy(btn, true, '保存中…');
    try{
      var salt = randomSalt();
      var hashed = await hashPassword(pw, salt);
      user.salt = salt; user.hash = hashed.hash; user.algo = hashed.algo;
      delete user.qqAuto; user.passwordSetAt = new Date().toISOString();
      if(!saveUsersObj(users)){ setAuthBusy(btn, false); err(L('本机存储不可用，密码设置失败。', 'Local storage unavailable — password was not set.')); return; }
      setAuthBusy(btn, false);
      pendingSetPwEmail = '';
      var box = $('#setPasswordBox'); if(box) box.hidden = true;
      var lm = $('#loginMsg'); if(lm) lm.textContent = '';
      loginForm.reset(); clearFormErrors(loginForm);
      finishLogin(email, users[email], true, L('密码设置成功，已登录 · 欢迎回来', 'Password set — you are now signed in.'), false);
    }catch(e){ setAuthBusy(btn, false); err(L('保存失败，请稍后再试。', 'Could not save — please try again.')); }
  }

  async function handleLogin(e){
    if(e) e.preventDefault();
    if(!loginForm) return;
    clearFormErrors(loginForm);
    var emailInput = $('#loginEmail');
    var passInput = $('#loginPassword');
    var remember = $('#loginRemember');
    var btn = $('#loginSubmit');
    var email = qqEmailFromInput(emailInput && emailInput.value);
    if(emailInput && /^[1-9]\d{4,11}$/.test(String(emailInput.value || '').trim())) emailInput.value = email;
    var password = passInput ? passInput.value : '';
    if(!email){ showAuthError(loginForm, L('请输入 QQ 邮箱地址。', 'Enter your QQ email address.'), emailInput); return; }
    if(!isValidEmail(email)){ showAuthError(loginForm, L('QQ 邮箱格式好像不对，请检查后再试（例如 123456@qq.com）。', 'That QQ email looks invalid — check it and try again (e.g. 123456@qq.com).'), emailInput); return; }
    if(!isQQEmail(email)){ showAuthError(loginForm, L('请使用 QQ 邮箱（@qq.com），其他邮箱暂不支持。', 'Please use a QQ email address (@qq.com). Other email providers are not supported.'), emailInput); return; }
    if(pendingSetPwEmail){ closeSetPasswordFlow(); var lm0=$('#loginMsg'); if(lm0) lm0.textContent=''; }
    var users = loadUsersObj();
    var user = users[email];
    if(!user){ showAuthError(loginForm, L('该 QQ 邮箱尚未注册，请先切到「注册」创建账号。', 'This QQ email is not registered yet — switch to “Sign up” to create an account.'), emailInput); return; }
    if(isLegacyPasswordlessUser(user)){
      // 旧版免密自动创建的账号没有可用密码：先在登录时引导设置新密码；管理员仍先过设备绑定。
      if(adminDeviceKeyFor(email, user.gameName)){
        var legacyGate = adminLoginDeviceAllowed(email, user.gameName);
        if(!legacyGate.ok){ showAuthError(loginForm, adminDeviceDeniedMessage(), emailInput); return; }
      }
      openSetPasswordFlow(email, user);
      return;
    }
    if(typeof user.hash !== 'string' || typeof user.salt !== 'string'){ showAuthError(loginForm, L('邮箱或密码不正确，请再试一次。', 'Incorrect email or password — please try again.'), passInput); return; }
    if(!password){ showAuthError(loginForm, L('请输入密码。', 'Enter your password.'), passInput); return; }
    if(adminDeviceKeyFor(email, user.gameName)){
      var loginKey = adminDeviceKeyFor(email, user.gameName);
      var loginMap = readAdminDevicesMap(), loginList = adminDeviceList(loginMap, loginKey), loginDev = getDeviceId();
      if(loginList.length && loginList.indexOf(loginDev) < 0){
        showAuthError(loginForm, adminDeviceDeniedMessage(), emailInput);
        return;
      }
      // 管理员首次登录（设备列表为空）待密码校验通过后再自动绑定本设备。
    }
    setAuthBusy(btn, true, '登录中…');
    try{
      var hashed = await hashPassword(password, user.salt, user.algo);
      if(hashed.hash !== user.hash){
        setAuthBusy(btn, false);
        showAuthError(loginForm, L('邮箱或密码不正确，请再试一次。', 'Incorrect email or password — please try again.'), passInput);
        return;
      }
      if(adminDeviceKeyFor(email, user.gameName)){
        var postLoginCheck = adminLoginDeviceAllowed(email, user.gameName);
        if(!postLoginCheck.ok){ setAuthBusy(btn, false); showAuthError(loginForm, adminDeviceDeniedMessage(), emailInput); return; }
      }
      setAuthBusy(btn, false);
      var remembered = !!(remember && remember.checked);
      loginForm.reset();
      clearFormErrors(loginForm);
      finishLogin(email, user, remembered, '登录成功，欢迎回来 · 已绑定本机设备', false);
    }catch(err){
      setAuthBusy(btn, false);
      showAuthError(loginForm, '登录失败，请稍后再试。', null);
    }
  }
  async function handleRegister(e){
    if(e) e.preventDefault();
    if(!registerForm) return;
    clearFormErrors(registerForm);
    var emailInput = $('#registerEmail');
    var gameInput = $('#registerGameName');
    var passInput = $('#registerPassword');
    var confirmInput = $('#registerConfirm');
    var remember = $('#registerRemember');
    var btn = $('#registerSubmit');
    var email = qqEmailFromInput(emailInput && emailInput.value);
    if(emailInput && /^[1-9]\d{4,11}$/.test(String(emailInput.value || "").trim())) emailInput.value = email;
    var gameName = gameInput ? String(gameInput.value || '').trim().replace(/\s+/g, ' ').slice(0, 24) : '';
    var password = passInput ? passInput.value : '';
    var confirmValue = confirmInput ? confirmInput.value : '';
    if(!email){ showAuthError(registerForm, L('请输入 QQ 邮箱地址。', 'Enter your QQ email address.'), emailInput); return; }
    if(!isValidEmail(email)){ showAuthError(registerForm, L('QQ 邮箱格式好像不对，请检查后再试（例如 123456@qq.com）。', 'That QQ email looks invalid — check it and try again (e.g. 123456@qq.com).'), emailInput); return; }
    if(!isQQEmail(email)){ showAuthError(registerForm, L('请使用 QQ 邮箱（@qq.com），其他邮箱暂不支持。', 'Please use a QQ email address (@qq.com). Other email providers are not supported.'), emailInput); return; }
    // 注册只需 QQ 邮箱 + 密码（+确认密码）；角色名登录后到「我的 → 游戏角色」再绑定。
    if(password.length < 6){ showAuthError(registerForm, L('密码至少需要 6 位。', 'Password must be at least 6 characters.'), passInput); return; }
    if(!confirmValue){ showAuthError(registerForm, L('请再次输入密码。', 'Enter your password again.'), confirmInput); return; }
    if(password !== confirmValue){ showAuthError(registerForm, L('两次输入的密码不一致。', 'Passwords do not match.'), confirmInput); return; }
    var users = loadUsersObj();
    if(users[email]){
      setAuthMode('login', false);
      var le = $('#loginEmail');
      if(le) le.value = email;
      showAuthError(loginForm, L('这个邮箱已经注册过了，已切换到登录；请输入密码，或点击「忘记密码」查看联系方式。', 'This email is already registered — switched to sign in. Enter your password, or see “Forgot password?” for contact details.'), $('#loginPassword'));
      return;
    }
    if(adminDeviceKeyFor(email, gameName)){
      var regKey = adminDeviceKeyFor(email, gameName);
      var regMap = readAdminDevicesMap(), regList = adminDeviceList(regMap, regKey), regDev = getDeviceId(), regOwner = readDeviceOwner();
      var regOwnerBlocks = !regList.length && regOwner && regOwner !== ADMIN_EMAIL && regOwner !== PATRON_EMAIL && regOwner !== normalizeEmail(email || '');
      if((regList.length && regList.indexOf(regDev) < 0) || regOwnerBlocks){
        showAuthError(registerForm, adminDeviceDeniedMessage(), emailInput);
        return;
      }
    }
    setAuthBusy(btn, true, '注册中…');
    try{
      var salt = randomSalt();
      var hashed = await hashPassword(password, salt);
      var createdAt = new Date().toISOString();
      users[email] = {email: email, salt: salt, hash: hashed.hash, algo: hashed.algo, createdAt: createdAt};
      if(gameName){ users[email].gameName = gameName; users[email].gameNameUpdatedAt = createdAt; }
      if(!saveUsersObj(users)){
        setAuthBusy(btn, false);
        showAuthError(registerForm, L('本机存储不可用，注册失败。请检查浏览器是否允许本地存储。', 'Local storage is unavailable — registration failed. Check that this browser allows local storage.'), null);
        return;
      }
      saveGameNameForEmail(email, gameName);
      if(adminDeviceKeyFor(email, gameName)){
        var postRegCheck = adminLoginDeviceAllowed(email, gameName);
        if(!postRegCheck.ok){ setAuthBusy(btn, false); showAuthError(registerForm, adminDeviceDeniedMessage(), emailInput); return; }
      }
      setAuthBusy(btn, false);
      var remembered = !!(remember && remember.checked);
      registerForm.reset();
      clearFormErrors(registerForm);
      finishLogin(email, users[email], remembered, '注册成功，已自动登录并绑定邮箱', true);
    }catch(err){
      setAuthBusy(btn, false);
       showAuthError(registerForm, L('注册失败，请稍后再试。', 'Registration failed — please try again shortly.'), null);
    }
  }
  function unbindGameCharacter(){
    if(!currentUser) return;
    var email = currentUser.email, old = normalizeGameName(currentUser.gameName || '');
    if(!old) return;
    var users = loadUsersObj();
    if(users[email]){
      users[email].gameName = '';
      users[email].gameNameUpdatedAt = new Date().toISOString();
      if(!saveUsersObj(users)){ toast(L('本机存储不可用，解绑失败。', 'Local storage unavailable — could not unbind.')); return; }
    }
    saveGameNameForEmail(email, '');
    currentUser = publicUser(Object.assign({}, users[email], {email: email}));
    closeGameNameEditor();
    closeAccountMenu();
    updateAuthUI();
    notifyAuthChange();
    toast(L('已解绑游戏角色「' + old + '」；请重新绑定任意角色名（仅本机账号绑定，未校验服务器）。', 'Unbound character “' + old + '”. Bind any character name again (local account binding only — not verified against the server).'));
    try{ maybeEnforceGameGate(); }catch(e){}
  }
  function ensureGameNameUnbindBtn(){
    var form = document.getElementById('gameNameForm'); if(!form || document.getElementById('gameNameUnbindBtn')) return;
    var actions = form.querySelector('.account-game-form-actions'); if(!actions) return;
    var btn = document.createElement('button'); btn.type = 'button'; btn.id = 'gameNameUnbindBtn'; btn.className = 'account-game-cancel account-game-unbind'; btn.hidden = true;
    btn.textContent = L('解绑当前角色', 'Unbind character');
    btn.addEventListener('click', unbindGameCharacter);
    var cancel = document.getElementById('cancelGameNameBtn'); if(cancel && cancel.parentNode === actions) actions.insertBefore(btn, cancel); else actions.appendChild(btn);
  }
  function unbindDevice(){
    if(!currentUser) return;
    currentUser = null;
    clearDeviceOwner();
    clearStoredSession();
    closeAccountMenu();
    updateAuthUI();
    notifyAuthChange();
    try{ updateLoginOwnerHint(); }catch(e){}
    toast(L('已解除本机绑定并退出登录', 'Device binding cleared — you are now signed out'));
  }
  function logoutAuth(){
    currentUser = null;
    pendingPurchase = null;
    clearStoredSession();
    clearDeviceOwner();
    closeAccountMenu();
    updateAuthUI();
    notifyAuthChange();
    toast('已退出登录，并解除本机设备绑定');
  }
  function closeGameNameEditor(){
    var view = $('#accountGameView');
    var form = $('#gameNameForm');
    var msg = $('#gameNameMsg');
    if(view) view.hidden = false;
    if(form) form.hidden = true;
    if(msg) msg.textContent = '';
    var ub = $('#gameNameUnbindBtn'); if(ub) ub.hidden = true;
  }
  function startEditGameName(){
    if(!currentUser) return;
    var view = $('#accountGameView');
    var form = $('#gameNameForm');
    var input = $('#gameNameInput');
    var msg = $('#gameNameMsg');
    var editBox = $('#gameNameEditBox');
    var lockNote = $('#gameNameLockNote');
    // v16：绑定后允许自助换绑/解绑（同一角色名仍只能绑定一个账号；名册不再校验）
    var locked = false;
    if(view) view.hidden = true;
    if(form) form.hidden = false;
    if(editBox) editBox.hidden = false;
    if(lockNote) lockNote.hidden = true;
    if(msg) msg.textContent = '';
    if(input){ input.value = normalizeGameName(currentUser.gameName || ''); input.removeAttribute('aria-invalid'); }
    var ubBtn = $('#gameNameUnbindBtn'); if(ubBtn) ubBtn.hidden = !normalizeGameName(currentUser.gameName || '');
    var stats = getGameStats(currentUser.email);
    var levelInput = $('#gameLevelInput');
    var killsInput = $('#gameKillsInput');
    var healthInput = $('#gameHealthInput');
    var daysInput = $('#gameDaysInput');
    if(levelInput) levelInput.value = stats.level;
    if(killsInput) killsInput.value = stats.kills;
    if(healthInput) healthInput.value = stats.health;
    if(daysInput) daysInput.value = stats.days;
    if(input){
      input.value = currentUser.gameName || '';
      setTimeout(function(){
        try{ (locked && levelInput ? levelInput : input).focus(); }catch(e){}
      }, 60);
    }
    updateRosterPickSelection();
    renderLookupChips();
  }
  function handleGameNameSave(e){
    if(e) e.preventDefault();
    if(!currentUser) return;
    var input = $('#gameNameInput');
    var msg = $('#gameNameMsg');
    var isLocked = false; // v16：允许自助换绑/解绑；占用冲突由 validateGameBinding 校验
    var raw = input ? normalizeGameName(input.value) : '';
    if(!isLocked){
      if(!raw){
        if(msg) msg.textContent = L('请填写游戏角色名（游戏内昵称）。', 'Enter your in-game character name.');
        if(input){ try{ input.focus(); }catch(err){} }
        return;
      }
      var bindingCheck = validateGameBinding(raw, currentUser.email);
      if(!bindingCheck.ok){
        if(msg) msg.textContent = bindingCheck.message;
        if(input){
          try{ input.setAttribute('aria-invalid', 'true'); input.focus(); }catch(err){}
        }
        return;
      }
      raw = bindingCheck.name;
    }
    var users = loadUsersObj();
    var email = currentUser.email;
    var levelInput = $('#gameLevelInput');
    var killsInput = $('#gameKillsInput');
    var healthInput = $('#gameHealthInput');
    var daysInput = $('#gameDaysInput');
    var levelVal = parseInt(levelInput ? levelInput.value : '1', 10);
    var killsVal = parseInt(killsInput ? killsInput.value : '0', 10);
    var daysVal = parseInt(daysInput ? daysInput.value : '1', 10);
    var healthVal = healthInput ? healthInput.value : 'healthy';
    if(!isFinite(levelVal) || levelVal < 1 || levelVal > 999){
      if(msg) msg.textContent = L('等级请填写 1–999 的整数。', 'Level must be a whole number from 1 to 999.');
      if(levelInput){ try{ levelInput.focus(); }catch(err){} }
      return;
    }
    if(!isFinite(killsVal) || killsVal < 0 || killsVal > 999999){
      if(msg) msg.textContent = L('击杀数请填写 0–999999 的整数。', 'Zombie kills must be a whole number from 0 to 999999.');
      if(killsInput){ try{ killsInput.focus(); }catch(err){} }
      return;
    }
    if(!isFinite(daysVal) || daysVal < 1 || daysVal > 99999){
      if(msg) msg.textContent = L('生存天数请填写 1–99999 的整数（第几天）。', 'Survival days must be a whole number from 1 to 99999 (which day you are on).');
      if(daysInput){ try{ daysInput.setAttribute('aria-invalid', 'true'); daysInput.focus(); }catch(err){} }
      return;
    }
    if(['healthy','injured','infected'].indexOf(healthVal) === -1) healthVal = 'healthy';
    if(!users[email] || typeof users[email].hash !== 'string'){
      if(msg) msg.textContent = L('账号不存在，请重新登录。', 'Account not found — sign in again.');
      return;
    }
    if(!isLocked){
      users[email].gameName = raw;
      users[email].gameNameUpdatedAt = new Date().toISOString();
    }
    if(!saveUsersObj(users)){
      if(msg) msg.textContent = L('本机存储不可用，保存失败。', 'Local storage unavailable — could not save.');
      return;
    }
    if(!isLocked) saveGameNameForEmail(email, raw);
    var savedStats = saveGameStats(email, {level:levelVal, kills:killsVal, days:daysVal, health:healthVal});
    if(!savedStats){
      if(msg) msg.textContent = L('本机存储不可用，角色数据保存失败。', 'Local storage unavailable — character data could not be saved.');
      return;
    }
    currentUser = publicUser(Object.assign({}, users[email], {email:email}));
    closeGameNameEditor();
    updateAuthUI();
    notifyAuthChange();
    toast(isLocked
      ? L('角色数据已保存 · 角色名已锁定（如需更换请联系管理员解绑）', 'Character data saved — the character name is locked (ask an admin to unbind it to change it).')
      : L('角色资料已保存：' + raw + ' · Lv.' + levelVal + ' · ' + killsVal + ' 只 · ' + (healthVal === 'infected' ? '已感染' : (healthVal === 'injured' ? '受伤' : '健康')), 'Character profile saved: ' + raw + ' · Lv.' + levelVal + ' · ' + killsVal + ' kills'));
  }
  function refreshGameStats(){
    if(!currentUser) return;
    var btn = $('#refreshGameStatsBtn');
    if(!btn || btn.disabled) return;
    var label = btn.querySelector('.refresh-label');
    btn.disabled = true;
    btn.classList.add('is-refreshing');
    if(label) label.textContent = L('刷新中…', 'Refreshing…');
    var email = currentUser.email;
    setTimeout(function(){
      var map = readJSON(GAME_STATS_KEY, {});
      if(!map || typeof map !== 'object' || Array.isArray(map)) map = {};
      var existing = map[email];
      var stats = null;
      if(existing){
        stats = saveGameStats(email, existing);
      }else{
        var seed = 0;
        for(var i = 0; i < email.length; i++) seed = (seed * 31 + email.charCodeAt(i)) >>> 0;
        var level = 3 + (seed % 18);
        var kills = 80 + ((seed >>> 3) % 900) + level * 23;
        var roll = (seed >>> 7) % 100;
        var health = roll < 68 ? 'healthy' : (roll < 86 ? 'injured' : 'infected');
        stats = saveGameStats(email, {level: level, kills: kills, health: health});
      }
      btn.disabled = false;
      btn.classList.remove('is-refreshing');
      if(label) label.textContent = L('刷新游戏数据', 'Refresh game data');
      if(!stats){
        toast(L('刷新失败：本机存储不可用。', 'Refresh failed — local storage unavailable.'));
        return;
      }
      updateAuthUI();
      notifyAuthChange();
      toast(existing ? L('已刷新游戏数据（本机演示）', 'Game data refreshed (local demo)') : L('已载入演示角色数据（本机演示）', 'Demo character data loaded (local demo)'));
    }, 520);
  }
  function openGameBind(){
    if(!currentUser){
      openAuth('login');
      return false;
    }
    if(isAdminEditIdentity(currentUser.email)){
      openAccountMenu();
      startEditGameName();
      return true;
    }
    if(normalizeGameName(currentUser.gameName || '')){
      if(!currentGameBindingValid()){
        openGameGate();
        return true;
      }
      openAccountMenu();
      return true;
    }
    openAccountMenu();
    startEditGameName();
    return true;
  }
  function openAccountMenu(){
    if(!accountMenu || !currentUser) return;
    setMenu(false);
    accountMenuOpen = true;
    accountMenu.hidden = false;
    closeGameNameEditor();
    if(authTrigger) authTrigger.setAttribute('aria-expanded', 'true');
    updateAuthUI();
  }
  function closeAccountMenu(){
    if(!accountMenuOpen) return;
    accountMenuOpen = false;
    if(accountMenu) accountMenu.hidden = true;
    if(authTrigger && currentUser) authTrigger.setAttribute('aria-expanded', 'false');
  }
  function updateAuthUI(){
    var admin = isAdmin();
    try{ updateLoginOwnerHint(); }catch(e){}
    updateSurvivorCount();
    var adminEls = document.querySelectorAll('[data-admin-open]');
    for(var a = 0; a < adminEls.length; a++) adminEls[a].hidden = !admin;
    if(authTrigger){
      if(currentUser){
        authTrigger.classList.add('is-user');
        if(authGuest) authGuest.hidden = true;
        if(authUser) authUser.hidden = false;
        if(authUserAvatar) authUserAvatar.textContent = currentUser.avatarText;
        if(authUserName) authUserName.textContent = currentUser.gameName ? zonePrefixedName(currentUser.gameName, false) : (currentUser.nickname || '');
        authTrigger.setAttribute('aria-label', '账号：' + currentUser.email + '，打开账号菜单');
        authTrigger.setAttribute('aria-haspopup', 'menu');
        authTrigger.setAttribute('aria-controls', 'accountMenu');
        authTrigger.setAttribute('aria-expanded', accountMenuOpen ? 'true' : 'false');
      }else{
        authTrigger.classList.remove('is-user');
        if(authGuest) authGuest.hidden = false;
        if(authUser) authUser.hidden = true;
        authTrigger.setAttribute('aria-label', L('登录或注册账号', 'Sign in or register'));
        authTrigger.setAttribute('aria-haspopup', 'dialog');
        authTrigger.setAttribute('aria-controls', 'authModal');
        authTrigger.setAttribute('aria-expanded', 'false');
      }
    }
    if(accountMenu && !accountMenu.hidden && currentUser){
      var owner = readDeviceOwner();
      var deviceId = getDeviceId();
      var bound = owner && owner === currentUser.email;
      var av = $('#accountMenuAvatar');
      var em = $('#accountMenuEmail');
      var nick = $('#accountMenuNick');
      var boundEl = $('#accountBoundEmail');
      var createdEl = $('#accountCreatedAt');
      var badge = $('#accountAdminBadge');
      var deviceText = $('#accountDeviceText');
      var unbindBtn = $('#unbindDeviceBtn');
      var gameEl = $('#accountGameName');
      var gameInlineEl = $('#accountGameNameInline');
      var gameLabel = currentUser.gameName ? zonePrefixedName(currentUser.gameName, false) : L('未设置', 'Not set');
      if(av) av.textContent = currentUser.avatarText;
      if(em) em.textContent = currentUser.email;
      if(nick) nick.textContent = L('昵称：' + currentUser.nickname, 'Nickname: ' + currentUser.nickname);
      if(boundEl) boundEl.textContent = currentUser.email;
      var accNickEl = $('#accountNickname'); if(accNickEl) accNickEl.textContent = currentUser.nickname || '—';
      var accRoleEl = $('#accountRoleName'); if(accRoleEl) accRoleEl.textContent = gameLabel;
      if(createdEl) createdEl.textContent = currentUser.createdAtLabel;
      if(gameEl) gameEl.textContent = gameLabel;
      if(gameInlineEl) gameInlineEl.textContent = gameLabel;
      var gameLockEl = $('#accountGameLock');
      var bindBtnEl = $('#gameBindBtn');
      var hasBoundRole = !!normalizeGameName(currentUser.gameName || '');
      var isOwnerAcct = isAdminEditIdentity(currentUser.email);
      if(gameLockEl) gameLockEl.hidden = !hasBoundRole || isOwnerAcct;
      if(bindBtnEl) bindBtnEl.textContent = hasBoundRole ? L('编辑', 'Edit') : L('绑定角色', 'Bind character');
      var stats = getGameStats(currentUser.email);
      var levelEl = $('#accountGameLevel');
      var killsEl = $('#accountGameKills');
      var daysEl = $('#accountGameDays');
      var healthEl = $('#accountGameHealth');
      var updatedEl = $('#accountGameUpdated');
      if(levelEl) levelEl.textContent = 'Lv.' + stats.level;
      if(killsEl) killsEl.textContent = stats.kills.toLocaleString('en-US') + (isEnglishUI() ? '' : ' 只');
      if(daysEl) daysEl.textContent = L('第 ' + stats.days + ' 天', 'Day ' + stats.days);
      if(healthEl){
        var healthMap = {
          healthy: {main: L('健康', 'Healthy'), sub: L('未感染', 'Not infected'), cls: 'healthy'},
          injured: {main: L('受伤', 'Injured'), sub: L('未感染', 'Not infected'), cls: 'injured'},
          infected: {main: L('已感染', 'Infected'), sub: '', cls: 'infected'}
        };
        var hv = healthMap[stats.health] || healthMap.healthy;
        healthEl.className = 'game-health game-health--' + hv.cls;
        healthEl.innerHTML = '<i aria-hidden="true"></i><b>' + esc(hv.main) + '</b>' + (hv.sub ? '<small>' + esc(hv.sub) + '</small>' : '');
      }
      if(updatedEl) updatedEl.textContent = stats.updatedAt ? (L('本机演示 · 更新于 ', 'Local demo · updated ') + gameTimeLabel(stats.updatedAt)) : L('本机演示数据', 'Local demo data');
      if(badge) badge.hidden = !admin;
      if(deviceText){
        deviceText.textContent = L('本机设备：', 'This device: ') + deviceId + ' · ' + (bound ? (L('已绑定 ', 'linked to ') + owner) : L('未绑定', 'not linked'));
        var dot = deviceText.parentNode ? deviceText.parentNode.querySelector('.device-dot') : null;
        if(dot) dot.classList.toggle('is-off', !bound);
      }
      if(unbindBtn) unbindBtn.disabled = !bound;
    }
  }

  /* ---------- admin console ---------- */
  var adminWho = $('#adminWho');
  var adminUpdated = $('#adminUpdated');
  var adminStats = $('#adminStats');
  var adminOverviewExtra = $('#adminOverviewExtra');
  var adminOrderList = $('#adminOrderList');
  var adminPostList = $('#adminPostList');
  var adminCodeList = $('#adminCodeList');
  var adminUserList = $('#adminUserList');
  var adminUserCount = $('#adminUserCount');
  var adminRosterList = $('#adminRosterList');
  var adminRosterCount = $('#adminRosterCount');
  var adminOrderCount = $('#adminOrderCount');
  var adminPostCount = $('#adminPostCount');
  var adminCodeCount = $('#adminCodeCount');
  var adminShopMaintToggle = $('#adminShopMaintToggle');
  var adminShopMaintText = $('#adminShopMaintText');
  var adminShopMaintHint = $('#adminShopMaintHint');
  var adminStocksMaintToggle = $('#adminStocksMaintToggle');
  var adminStocksMaintText = $('#adminStocksMaintText');
  var adminStocksMaintHint = $('#adminStocksMaintHint');
  var adminTabExplain = $('#adminTabExplain');

  function loadAdminCodes(){
    var raw = readJSON(ADMIN_CODES_KEY, []);
    if(!Array.isArray(raw)) return [];
    return raw.filter(function(c){ return c && typeof c.code === 'string'; }).map(function(c){
      return {
        code: c.code,
        createdAt: (typeof c.createdAt === 'string') ? c.createdAt : '',
        createdBy: (typeof c.createdBy === 'string') ? c.createdBy : 'local-admin'
      };
    });
  }
  function loadAdminOrders(){
    var raw = readJSON('pz_orders', []);
    if(Array.isArray(raw)) return raw;
    if(raw && Array.isArray(raw.orders)) return raw.orders;
    try{
      if(window.PZShop && typeof window.PZShop.orders === 'function'){
        var list = window.PZShop.orders();
        if(Array.isArray(list)) return list;
      }
    }catch(e){}
    return [];
  }
  function orderStatusInfo(status){
    status = String(status || 'pending').toLowerCase();
    if(status === 'delivered') return {label:'已发货', cls:'delivered'};
    if(status === 'paid') return {label:'发货中', cls:'paid'};
    if(status === 'pending') return {label:'待支付', cls:'pending'};
    if(status === 'cancelled' || status === 'canceled') return {label:'已取消', cls:'other'};
    if(status === 'refunded') return {label:'已退款', cls:'other'};
    return {label:status, cls:'other'};
  }
  function renderAdminOrders(orders){
    if(!adminOrderList) return;
    if(!orders.length){
      adminOrderList.innerHTML = '<div class="admin-empty">还没有订单。去「补给商店」下一单后，回来点「刷新数据」就能看到全部订单与交付信息。</div>';
      return;
    }
    adminOrderList.innerHTML = orders.map(function(o){
      if(!o || typeof o !== 'object') return '';
      var st = orderStatusInfo(o.status);
      var id = o.id || o.orderId || '—';
      var name = o.name || o.sku || '未知商品';
      var email = o.email || o.customerEmail || '—';
      var amount = (o.amount != null) ? o.amount : (o.price != null ? o.price : (o.total != null ? o.total : 0));
      var sku = o.sku || '—';
      var time = formatDateTime(o.createdAt || o.created || o.time);
      var bits = [
        '下单邮箱 <b>' + esc(email) + '</b>',
        '下单时间 ' + esc(time),
        '订单号 ' + esc(id),
        'SKU ' + esc(sku)
      ];
      if(o.ticket) bits.push('受理编号 ' + esc(o.ticket));
      if(o.code) bits.push('兑换码 <b class="admin-order-code">' + esc(o.code) + '</b>');
      if(o.message) bits.push('交付 ' + esc(o.message));
      return '<div class="admin-order"><div class="admin-order-main">'
        + '<div class="admin-order-top"><span class="admin-order-name">' + esc(name) + '</span><span class="admin-status admin-status--' + st.cls + '">' + esc(st.label) + '</span></div>'
        + '<div class="admin-order-meta">' + bits.map(function(b){ return '<span>' + b + '</span>'; }).join('') + '</div>'
        + '</div><div class="admin-order-price">' + esc(formatMoney(amount)) + '</div></div>';
    }).join('');
  }
  function renderAdminPosts(){
    if(!adminPostList) return;
    if(!posts.length){
      adminPostList.innerHTML = '<div class="admin-empty">朋友圈目前没有动态，或已全部被删除。</div>';
      return;
    }
    adminPostList.innerHTML = posts.map(function(p, i){
      var initial = String(p.name || '玩').slice(0, 1);
      return '<div class="admin-post"><span class="admin-post-av" aria-hidden="true">' + esc(initial) + '</span>'
        + '<div class="admin-post-main"><div class="admin-post-head"><b>' + esc(p.name) + '</b><span>' + esc(p.time) + (p.mine ? ' · 我发的' : '') + '</span></div>'
        + '<div class="admin-post-text">' + esc(p.text) + '</div></div>'
        + '<button type="button" class="admin-delete-btn" data-delete-post="' + esc(p.id) + '" aria-label="删除 ' + esc(p.name) + ' 的动态"><svg class="icon" aria-hidden="true"><use href="#i-trash"></use></svg>删除</button></div>';
    }).join('');
  }
  function renderAdminUsers(users){
    if(!adminUserList) return;
    var map = loadGameNames();
    var emails = Object.keys(users || {});
    if(!emails.length){
      adminUserList.innerHTML = '<div class="admin-empty">' + esc(L('还没有注册用户。新用户注册后会显示在这里，并带上游戏角色名。', 'No registered users yet. New accounts will appear here with their in-game character name.')) + '</div>';
      return;
    }
    emails.sort(function(a, b){
      return String((users[b] && users[b].createdAt) || '').localeCompare(String((users[a] && users[a].createdAt) || ''));
    });
    var owner = readDeviceOwner();
    adminUserList.innerHTML = emails.map(function(email){
      var u = users[email] || {};
      var gn = (typeof u.gameName === 'string' && u.gameName.trim()) ? u.gameName.trim() : (typeof map[email] === 'string' ? map[email].trim() : '');
      var gnDisplay = gn ? zonePrefixedName(gn, true) : '';
      var joined = formatDate(u.createdAt || '');
      var boundHere = owner && owner === email;
      var st = getGameStats(email);
      var healthLabel = st.health === 'infected' ? L('已感染', 'Infected') : (st.health === 'injured' ? L('受伤', 'Injured') : L('健康', 'Healthy'));
      return '<div class="admin-user">'
        + '<span class="admin-user-av" aria-hidden="true">' + esc((gn || email || '?').slice(0, 1).toUpperCase()) + '</span>'
        + '<div class="admin-user-main"><div class="admin-user-head"><b>' + esc(email) + '</b>'
        + (boundHere ? '<span class="admin-user-chip">' + esc(L('本机绑定', 'Linked on this device')) + '</span>' : '')
        + '</div><div class="admin-user-meta"><span>' + esc(L('游戏角色：', 'Game character: ')) + '<b>' + esc(gn ? gnDisplay : L('未设置', 'Not set')) + '</b></span>'
        + '<span>' + esc(L('等级：', 'Level: ')) + 'Lv.' + st.level + '</span>'
        + '<span>' + esc(L('击杀：', 'Kills: ')) + esc(st.kills.toLocaleString('en-US')) + '</span>'
        + '<span>' + esc(L('生存天数：', 'Days survived: ')) + esc(L('第 ' + st.days + ' 天', 'Day ' + st.days)) + '</span>'
        + '<span class="admin-user-health admin-user-health--' + st.health + '">' + esc(L('感染状态：', 'Infection: ')) + esc(healthLabel) + '</span>'
        + '<span>' + esc(L('注册：', 'Joined: ')) + esc(joined) + '</span></div></div>'
        + (gn ? '<button type="button" class="admin-unbind-user" data-unbind-user="' + esc(email) + '" aria-label="' + esc(L('解绑角色：', 'Unbind character for ') + email) + '">' + esc(L('解绑角色', 'Unbind')) + '</button>' : '')
        + '</div>';
    }).join('');
  }
  function renderAdminCodes(){
    if(!adminCodeList) return;
    var codes = loadAdminCodes();
    if(adminCodeCount) adminCodeCount.textContent = String(codes.length);
    if(!codes.length){
      adminCodeList.innerHTML = '<div class="admin-empty">还没有生成兑换码。点上方「生成兑换码」，会得到 <code>PZ-XXXX-XXXX</code> 格式的演示码，保存在本机，可复制或移除。</div>';
      return;
    }
    adminCodeList.innerHTML = codes.map(function(c){
      return '<div class="admin-code"><strong>' + esc(c.code) + '</strong>'
        + '<small>生成 ' + esc(formatDateTime(c.createdAt)) + ' · ' + esc(c.createdBy || 'local-admin') + '</small>'
        + '<div class="admin-code-actions">'
        + '<button type="button" class="admin-icon-btn" data-copy-code="' + esc(c.code) + '" aria-label="复制兑换码 ' + esc(c.code) + '" title="复制兑换码"><svg class="icon" aria-hidden="true"><use href="#i-copy"></use></svg></button>'
        + '<button type="button" class="admin-icon-btn admin-icon-btn--danger" data-delete-code="' + esc(c.code) + '" aria-label="移除兑换码 ' + esc(c.code) + '" title="移除兑换码"><svg class="icon" aria-hidden="true"><use href="#i-trash"></use></svg></button>'
        + '</div></div>';
    }).join('');
  }
  function renderAdminRoster(){
    if(!adminRosterList) return;
    var roster = loadRoster();
    if(!roster.length){
      adminRosterList.innerHTML = '<div class="admin-empty">' + esc(L('角色候选名单为空。可在下方添加候选角色名（仅作提示）；名册校验已关闭，任意角色名均可注册或绑定。', 'The suggestion list is empty. Add candidate character names below (hints only) — any character name can register or bind; roster checks are off.')) + '</div>';
      return;
    }
    adminRosterList.innerHTML = roster.map(function(name){
      var owner = getGameNameOwner(name);
      var zoneName = zonePrefixedName(name, true);
      return '<div class="roster-row">'
        + '<span class="roster-av" aria-hidden="true">' + esc(name.slice(0, 1).toUpperCase()) + '</span>'
        + '<div class="roster-main"><b>' + esc(zoneName) + '</b><small>' + esc(owner ? (L('已绑定：', 'Bound: ') + owner) : L('未绑定', 'Unbound')) + '</small></div>'
        + '<button type="button" class="roster-remove" data-remove-roster="' + esc(name) + '" aria-label="' + esc(L('Remove from roster ', 'Remove from roster ') + name) + '">' + esc(L('移除', 'Remove')) + '</button>'
        + '</div>';
    }).join('');
  }
  function adminUnbindUser(email){
    if(!isAdmin()){ toast(L('仅管理员可解绑角色', 'Only admins can unbind characters.')); return; }
    email = normalizeEmail(email);
    var users = loadUsersObj();
    var u = users[email];
    if(!u){ toast(L('没有找到这个账号。', 'Account not found.')); return; }
    var map = loadGameNames();
    var oldName = normalizeGameName(u.gameName || '') || normalizeGameName(map[email] || '');
    if(!oldName){ toast(L('该账号当前没有绑定角色。', 'This account has no bound character.')); return; }
    delete u.gameName;
    delete u.gameNameUpdatedAt;
    if(!saveUsersObj(users)){
      toast(L('本机存储不可用，无法解绑角色。', 'Local storage unavailable — the character could not be unbound.'));
      return;
    }
    var m = loadGameNames();
    if(Object.prototype.hasOwnProperty.call(m, email)){
      delete m[email];
      writeJSON(GAME_NAMES_KEY, m);
    }
    var isSelf = !!(currentUser && normalizeEmail(currentUser.email) === email);
    if(isSelf){
      currentUser = publicUser(Object.assign({}, users[email], {email: email}));
      updateAuthUI();
      notifyAuthChange();
    }
    refreshAdmin();
    if(isSelf && currentUser) maybeEnforceGameGate();
    toast(L('已解绑角色：' + oldName + '（账号保留，可重新绑定任意角色名）', 'Unbound character: ' + oldName + ' (account kept — any character name can be bound again)'));
  }
  function renderRosterDatalist(){
    var dl = document.getElementById('rosterNames');
    if(!dl) return;
    dl.innerHTML = loadRoster().map(function(name){ return '<option value="' + esc(name) + '"></option>'; }).join('');
    renderRosterPickers();
  }
  function renderRosterPickers(){
    var roster = loadRoster();
    var hintText = roster.length
      ? L('填写你游戏里的角色名（任意名字均可，无需名册审核；也可点下方常用角色快速填入）。', 'Enter your in-game character name — any name is fine, no roster approval needed. Or tap a suggested name below.')
      : L('暂无候选角色名，直接输入任意游戏角色名即可注册 / 绑定。', 'No suggested names right now — just enter any in-game character name to register or bind.');
    var demoNote = L('角色名保存在本机；名册仅作候选提示，任意已绑定角色名均可查询 / 绑定（同一角色名只能绑定一个账号）。', 'Character names are stored locally. The roster is only a suggestion list — any name can be bound (one account per character name).');
    var hints = document.querySelectorAll('[data-roster-hint]');
    for(var h = 0; h < hints.length; h++){
      hints[h].textContent = hintText;
      hints[h].classList.toggle('is-empty', !roster.length);
    }
    var notes = document.querySelectorAll('[data-roster-demo-note]');
    for(var n = 0; n < notes.length; n++) notes[n].textContent = demoNote;
    var wraps = document.querySelectorAll('[data-roster-target]');
    for(var w = 0; w < wraps.length; w++){
      var wrap = wraps[w];
      wrap.innerHTML = roster.map(function(name){
        return '<button type="button" class="roster-pick-chip" data-roster-pick="' + esc(name) + '" aria-pressed="false">' + esc(name) + '</button>';
      }).join('');
      wrap.classList.toggle('is-empty', !roster.length);
    }
    updateRosterPickSelection();
  }
  function updateRosterPickSelection(){
    var wraps = document.querySelectorAll('[data-roster-target]');
    for(var i = 0; i < wraps.length; i++){
      var wrap = wraps[i];
      var target = wrap.getAttribute('data-roster-target') || '';
      var input = target ? document.getElementById(target) : null;
      var val = input ? normalizeGameName(input.value).toLowerCase() : '';
      var chips = wrap.querySelectorAll('[data-roster-pick]');
      for(var j = 0; j < chips.length; j++){
        var name = normalizeGameName(chips[j].getAttribute('data-roster-pick')).toLowerCase();
        var on = !!val && val === name;
        chips[j].classList.toggle('is-selected', on);
        chips[j].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }
  }
  function renderLookupChips(){
    var boxes = document.querySelectorAll('[data-lookup-roster]');
    if(!boxes.length) return;
    var roster = loadRoster();
    for(var i = 0; i < boxes.length; i++){
      boxes[i].innerHTML = roster.map(function(name){
        return '<button type="button" class="roster-pick-chip lookup-chip" data-lookup-name="' + esc(name) + '">' + esc(name) + '</button>';
      }).join('');
    }
  }
  function lookupVehiclesFor(name){
    try{
      if(window.PZVehicles && typeof window.PZVehicles.forPlayer === 'function'){
        var list = window.PZVehicles.forPlayer(name);
        if(Array.isArray(list)) return list;
      }
    }catch(e){}
    try{
      var map = readJSON('pz_vehicles', {});
      var key = normalizeGameName(name).toLowerCase();
      if(map && typeof map === 'object' && !Array.isArray(map) && Array.isArray(map[key])) return map[key];
    }catch(e2){}
    return [];
  }
  function zoneLabelFromServer(s){
    s = String(s == null ? '' : s);
    if(!s) return '';
    if(s === 'bao' || s === '一区' || s === '宝贝一服' || /Baobei/i.test(s)) return '一区';
    if(s === 'ace' || s === '二区' || s === '血十字二服' || /Blood\s*Cross/i.test(s)) return '二区';
    return '';
  }
  function zoneForPlayerName(name){
    var target = normalizeGameName(name || '').toLowerCase();
    if(!target) return '';
    try{
      var cache = readJSON('pz_status_cache_v1', null);
      var servers = cache && cache.d && Array.isArray(cache.d.servers) ? cache.d.servers : [];
      for(var i = 0; i < servers.length; i++){
        var s = servers[i]; if(!s) continue;
        var list = Array.isArray(s.players) ? s.players : [];
        for(var j = 0; j < list.length; j++){
          var p = list[j]; var pn = String(typeof p === 'string' ? p : (p && (p.name || p.n)) || '').trim().toLowerCase();
          if(pn && pn === target){ var zc = zoneLabelFromServer(s.id) || zoneLabelFromServer(s.name); if(zc) return zc; }
        }
      }
    }catch(e){}
    try{
      var vs = lookupVehiclesFor(name);
      if(Array.isArray(vs)){
        for(var k = 0; k < vs.length; k++){
          var v = vs[k]; if(!v) continue;
          var zv = zoneLabelFromServer(v.serverName) || zoneLabelFromServer(v.server) || zoneLabelFromServer(v.serverId);
          if(zv) return zv;
        }
      }
    }catch(e2){}
    return '';
  }
  function zonePrefixedName(name, allowUnknownFallback){
    var raw = normalizeGameName(name || '') || String(name || '').trim();
    if(!raw) return '';
    var z = zoneForPlayerName(raw);
    if(z) return z + ' · ' + raw;
    return allowUnknownFallback ? '区待确认 · ' + raw : raw;
  }
  function lookupHealthBadge(health, hasData){
    if(!hasData) return '<span class="lookup-health lookup-health--none">' + esc(L('暂无数据', 'No data')) + '</span>';
    if(health === 'infected') return '<span class="lookup-health lookup-health--infected"><i aria-hidden="true"></i>' + esc(L('已感染', 'Infected')) + '</span>';
    if(health === 'injured') return '<span class="lookup-health lookup-health--injured"><i aria-hidden="true"></i>' + esc(L('受伤', 'Injured')) + ' <small>' + esc(L('未感染', 'Not infected')) + '</small></span>';
    return '<span class="lookup-health lookup-health--healthy"><i aria-hidden="true"></i>' + esc(L('健康', 'Healthy')) + ' <small>' + esc(L('未感染', 'Not infected')) + '</small></span>';
  }
  function findBoundGameName(name){
    var target = normalizeGameName(name).toLowerCase();
    if(!target) return '';
    var users = loadUsersObj();
    for(var e in users){
      if(!Object.prototype.hasOwnProperty.call(users, e)) continue;
      var rec = users[e]; var gn = normalizeGameName(rec && rec.gameName);
      if(gn && gn.toLowerCase() === target) return gn;
    }
    var map = loadGameNames();
    for(var k in map){
      if(!Object.prototype.hasOwnProperty.call(map, k)) continue;
      var gn2 = normalizeGameName(map[k]);
      if(gn2 && gn2.toLowerCase() === target) return gn2;
    }
    return '';
  }
  var __lookupLiveCache = { t: 0, p: null };
  function lookupLiveFetch(){
    if(__lookupLiveCache.p && Date.now() - __lookupLiveCache.t < 15000) return __lookupLiveCache.p;
    __lookupLiveCache.t = Date.now();
    __lookupLiveCache.p = fetch('server-status.json?t=' + Date.now(), { cache: 'no-store' }).then(function(r){ return r.ok ? r.json() : null; }).catch(function(){ return null; });
    return __lookupLiveCache.p;
  }
  function hydrateLookupLive(name, zoneFallback){
    var st = document.getElementById('lookupLiveStatus'), sv = document.getElementById('lookupLiveServer');
    if(!st) return;
    var target = String(name || '').trim().toLowerCase();
    lookupLiveFetch().then(function(d){
      if(!d || !Array.isArray(d.servers)){ st.textContent = L('暂无实时数据（请看在线地图）', 'Live data unavailable — see the live map'); return; }
      var found = null;
      d.servers.forEach(function(s){
        var sid = s.id === 'ace' ? 'ace' : 'bao';
        (s.players || []).forEach(function(p){ if(p && String(p.name || '').trim().toLowerCase() === target) found = { sid: sid, sname: s.name || (sid === 'ace' ? '血十字二服' : '宝贝一服'), p: p }; });
      });
      if(found){
        var zone = found.sid === 'ace' ? '二区' : '一区';
        var zEN = found.sid === 'ace' ? 'Zone 2' : 'Zone 1';
        var snameEN = found.sid === 'ace' ? 'Blood Cross Server 2' : 'Baobei Server 1';
        st.innerHTML = '<span style="color:#15803d;font-weight:800">● ' + esc(L('在线', 'Online')) + '</span>' + esc(L(' · server-status 实时名单匹配', ' · matched in live server-status roster'));
        if(sv){
          var located = (typeof found.p.x === 'number' && typeof found.p.y === 'number');
          sv.innerHTML = esc((isEnglishUI() ? zEN + ' · ' + snameEN : zone + ' · ' + found.sname)) + (located ? esc(L(' · 位置已上报（见地图）', ' · located (see map)')) : esc(L(' · 位置未上报', ' · position not reported')));
        }
      } else {
        st.innerHTML = '<span style="color:#8a8578;font-weight:800">○ ' + esc(L('离线', 'Offline')) + '</span>' + esc(L(' · 当前在线名单未出现（以 server-status 为准）', ' · not in the current live roster (per server-status)'));
        if(sv){ sv.textContent = zoneFallback ? (zoneFallback + ' · ' + (zoneFallback === '二区' ? L('血十字二服', 'Blood Cross Server 2') : L('宝贝一服', 'Baobei Server 1')) + L('（本机绑定，当前未在线）', ' (local binding, not currently online)')) : L('以实时在线名单为准', 'See the live roster'); }
      }
    });
  }
  function performPlayerLookup(name, fromSelf){
    var input = document.getElementById('lookupInput');
    var msg = document.getElementById('lookupMsg');
    var result = document.getElementById('lookupResult');
    if(!input || !result) return;
    var raw = normalizeGameName(name);
    var roster = loadRoster();
    // 名册校验已关闭：优先接受任意已绑定角色名（pz_game_names / pz_users.gameName）；名册仅作候选提示兜底
    var canonical = raw ? (findBoundGameName(raw) || findRosterName(raw, roster)) : '';
    function showError(text){
      if(msg){ msg.hidden = false; msg.classList.add('is-error'); msg.textContent = text; }
      result.hidden = true;
      result.innerHTML = '';
    }
    if(!raw){
      showError(L('请输入游戏角色名后再查询。', 'Enter a game character name to search.'));
      input.focus();
      return;
    }
    if(!canonical){
      showError(L('没有找到该玩家（请确认角色名；或该角色尚未绑定账号）', 'No such player found — check the name, or the character may not be bound to an account.'));
      return;
    }
    input.value = canonical;
    if(msg){ msg.hidden = true; msg.textContent = ''; msg.classList.remove('is-error'); }
    var ownerEmail = getGameNameOwner(canonical);
    var users = loadUsersObj();
    var account = ownerEmail && users[ownerEmail] && typeof users[ownerEmail].hash === 'string' ? users[ownerEmail] : null;
    var registered = !!account;
    var statsMap = readJSON(GAME_STATS_KEY, {});
    if(!statsMap || typeof statsMap !== 'object' || Array.isArray(statsMap)) statsMap = {};
    var statsKey = ownerEmail ? normalizeEmail(ownerEmail) : '';
    var hasStatsRecord = !!(statsKey && statsMap[statsKey]);
    var stats = getGameStats(statsKey || '');
    var hasGameData = !!ownerEmail;
    var vehicles = lookupVehiclesFor(canonical);
    var vehModelEN = {'皮卡':'Pickup','厢式货车':'Cargo van','警车':'Police car','越野车':'Off-roader','房车':'RV','小轿车':'Sedan','摩托':'Motorcycle'};
    var vehColorEN = {'军绿色':'Army green','米白色':'Cream','警蓝白':'Police blue/white','沙黄色':'Sand','奶白色':'Milk white','银灰色':'Silver grey','暗红色':'Dark red','棕褐色':'Brown'};
    var vehStatusEN = {'可驾驶':'Drivable','停放中':'Parked','需维修':'Needs repair','缺油':'Low fuel','已改装':'Modified'};
    var vehServerEN = {'宝贝一服':'Baobei Server 1','血十字二服':'Blood Cross Server 2'};
    var vehiclesHtml = '';
    if(vehicles.length){
      vehiclesHtml = '<div class="lookup-vehicles">'
        + '<div class="lookup-vehicles-head"><h4>' + esc(L('名下车辆', 'Vehicles')) + ' <span>' + esc(L(vehicles.length + ' 辆', vehicles.length + (vehicles.length === 1 ? ' vehicle' : ' vehicles'))) + '</span></h4><small>' + esc(L('数据来自车管所 pz_vehicles（含登记车辆）', 'From DMV data pz_vehicles (includes registered vehicles)')) + '</small></div>'
        + '<div class="lookup-vehicle-list">' + vehicles.map(function(v){
            var meta = [];
            if(v.plate) meta.push(v.plate);
            if(v.color) meta.push(isEnglishUI() ? (vehColorEN[v.color] || v.color) : v.color);
            if(v.serverName) meta.push(isEnglishUI() ? (vehServerEN[v.serverName] || v.serverName) : v.serverName);
            if(v.statusLabel) meta.push(isEnglishUI() ? (vehStatusEN[v.statusLabel] || v.statusLabel) : v.statusLabel);
            return '<div class="lookup-vehicle"><span class="lookup-vehicle-emoji" aria-hidden="true">' + esc(v.emoji || '🚗') + '</span><div class="lookup-vehicle-info"><b>' + esc(isEnglishUI() ? (vehModelEN[v.model] || v.model || L('未知车型', 'Unknown model')) : (v.model || L('未知车型', 'Unknown model'))) + '</b><small>' + esc(meta.join(' · ') || '—') + '</small></div></div>';
          }).join('') + '</div></div>';
    }else{
      vehiclesHtml = '<div class="lookup-vehicles"><div class="lookup-vehicles-head"><h4>' + esc(L('名下车辆', 'Vehicles')) + ' <span>0</span></h4></div><p class="lookup-vehicles-empty">' + esc(L('暂无车辆数据', 'No vehicle data yet.')) + '</p></div>';
    }
    var levelText = ownerEmail ? ('Lv.' + stats.level) : '—';
    var killsText = ownerEmail ? (stats.kills.toLocaleString('en-US') + (isEnglishUI() ? '' : ' 只')) : '—';
    var daysText = ownerEmail ? L('第 ' + stats.days + ' 天', 'Day ' + stats.days) : '—';
    var lookupZone = zoneForPlayerName(canonical);
    var displayGameName = lookupZone ? (lookupZone + ' · ' + canonical) : L('区待确认 · ', 'Zone pending · ') + canonical;
    var lookupAdminRole = adminRoleOf(canonical);
    var lookupNameHtml = lookupAdminRole ? ('<span class="pz-admin-name">' + esc(displayGameName) + '</span><span class="pz-admin-badge">' + esc(lookupAdminRole) + '</span>') : esc(displayGameName);
    var zoneBadge = lookupZone ? '<span class="lookup-badge lookup-badge--zone lookup-badge--zone-' + (lookupZone === '一区' ? 'bao' : 'ace') + '">' + esc(lookupZone + ' · ' + (lookupZone === '一区' ? L('宝贝一服', 'Baobei Server 1') : L('血十字二服', 'Blood Cross Server 2'))) + '</span>' : '';
    var healthHtml = lookupHealthBadge(stats.health, ownerEmail && (hasStatsRecord || registered));
    var badges = zoneBadge + '<span class="lookup-badge lookup-badge--roster">' + esc(L('角色', 'Character')) + '</span>'
      + (registered ? '<span class="lookup-badge lookup-badge--registered">' + esc(L('已注册账号', 'Account registered')) + '</span>' : '<span class="lookup-badge lookup-badge--unregistered">' + esc(L('未注册账号', 'No account yet')) + '</span>')
      + (fromSelf ? '<span class="lookup-badge lookup-badge--self">' + esc(L('我自己', 'Me')) + '</span>' : '');
    var accountText = ownerEmail ? esc(ownerEmail) : esc(L('未绑定账号', 'No account bound'));
    var joinedText = registered ? esc(formatDate(account.createdAt || '')) : '—';
    result.innerHTML = '<article class="lookup-card">'
      + '<div class="lookup-card-head">'
      +   '<span class="lookup-avatar" aria-hidden="true">' + esc(canonical.slice(0, 1).toUpperCase()) + '</span>'
      +   '<div class="lookup-who"><h3>' + lookupNameHtml + '</h3><div class="lookup-badges">' + badges + '</div></div>'
      +   '<span class="lookup-server-pill"><svg class="icon" aria-hidden="true"><use href="#i-shield"></use></svg>' + esc(L('养老鼠服', 'Retirement Hub')) + '</span>'
      + '</div>'
      + '<p class="lookup-data-note lookup-data-note--local" id="lookupLocalNote"><svg class="icon" aria-hidden="true"><use href="#i-info"></use></svg>' + esc(L('角色等级 / 生存天数 / 击杀 / 感染状态来自本机自填档案（pz_game_stats），仅本机可见、未与服务器校验，不是实时状态。', 'Level / days survived / kills / infection status come from the locally filled profile (pz_game_stats) — local only, not verified by the server, not live.')) + '</p>'
      + '<div class="lookup-stats">'
      +   '<div class="lookup-stat"><span class="lookup-stat-label">' + esc(L('等级', 'Level')) + '</span><b class="lookup-stat-value">' + esc(levelText) + '</b></div>'
      +   '<div class="lookup-stat"><span class="lookup-stat-label">' + esc(L('生存天数', 'Days survived')) + '</span><b class="lookup-stat-value lookup-stat-value--days">' + esc(daysText) + '</b></div>'
      +   '<div class="lookup-stat"><span class="lookup-stat-label">' + esc(L('击杀僵尸', 'Zombie kills')) + '</span><b class="lookup-stat-value">' + esc(killsText) + '</b></div>'
      +   '<div class="lookup-stat"><span class="lookup-stat-label">' + esc(L('感染状态', 'Infection status')) + '</span>' + (ownerEmail ? healthHtml : '<span class="lookup-health lookup-health--none">' + esc(L('暂无数据', 'No data')) + '</span>') + '</div>'
      +   '<div class="lookup-stat"><span class="lookup-stat-label">' + esc(L('名下车辆', 'Vehicles')) + '</span><b class="lookup-stat-value">' + esc(L(vehicles.length + ' 辆', String(vehicles.length))) + '</b></div>'
      + '</div>'
      + (!hasStatsRecord && ownerEmail ? '<p class="lookup-data-note"><svg class="icon" aria-hidden="true"><use href="#i-info"></use></svg>' + esc(L('暂无详细角色数据，显示默认值；可在「我的 → 刷新游戏数据」生成角色数据。', 'No detailed character data yet — showing defaults. Use “My → Refresh game data” to generate character data.')) + '</p>' : '')
      + vehiclesHtml
      + '<dl class="lookup-meta">'
      +   '<div><dt>' + esc(L('绑定账号', 'Bound account')) + '</dt><dd>' + accountText + '</dd></div>'
      +   '<div><dt>' + esc(L('注册时间', 'Registered')) + '</dt><dd>' + joinedText + '</dd></div>'
      +   '<div><dt>' + esc(L('所在服务器', 'Server')) + '</dt><dd id="lookupLiveServer">' + esc(lookupZone ? (lookupZone + ' · ' + (lookupZone === '一区' ? L('宝贝一服', 'Baobei Server 1') : L('血十字二服', 'Blood Cross Server 2'))) : L('以实时在线面板为准', 'See the live online panel')) + '</dd></div>'
      +   '<div><dt>' + esc(L('在线状态', 'Online status')) + '</dt><dd id="lookupLiveStatus">' + esc(L('正在匹配实时在线名单…', 'Checking the live roster…')) + '</dd></div>'
      + '</dl>'
      + '<p class="lookup-source">' + esc(L('数据来源：在线状态 / 所在区服 / 位置 = server-status 实时名单（A2S + livemap）匹配；绑定账号 = pz_game_names（本机）；等级 / 生存天数 / 击杀 / 感染状态 = pz_game_stats 本机自填档案，未与服务器校验；车辆 = pz_vehicles（本机）。', 'Sources: online status / server / position = live match against server-status (A2S + livemap); bound account = pz_game_names (local); level / days / kills / infection = locally filled pz_game_stats profile, not verified by the server; vehicles = pz_vehicles (local).')) + '</p>'
      + '</article>';
    result.hidden = false;
    try { hydrateLookupLive(canonical, lookupZone); } catch (e) {}
    var chips = document.querySelectorAll('[data-lookup-name]');
    for(var c = 0; c < chips.length; c++) chips[c].classList.toggle('is-selected', normalizeGameName(chips[c].getAttribute('data-lookup-name')).toLowerCase() === canonical.toLowerCase());
  }
  function scrollToLookup(){
    var el = document.getElementById('lookup');
    if(!el) return;
    var y = el.getBoundingClientRect().top + window.pageYOffset - 64;
    if(y < 0) y = 0;
    window.scrollTo(0, y);
  }
  function lookupSelf(){
    var input = document.getElementById('lookupInput');
    var msg = document.getElementById('lookupMsg');
    var cur = window.PZ_AUTH && typeof window.PZ_AUTH.current === 'function' ? window.PZ_AUTH.current() : null;
    if(!cur){
      scrollToLookup();
      if(msg){ msg.hidden = false; msg.classList.remove('is-error'); msg.textContent = L('请先登录后查看自己的角色；登录成功后会自动回到这里。', 'Sign in to view your own character — you will return here after signing in.'); }
      window.__pzLookupPending = true;
      openAuth('login');
      return;
    }
    if(!cur.gameName || !cur.gameBound){
      scrollToLookup();
      if(normalizeGameName(cur.gameName || '')) openGameGate(); else openGameBind();
      return;
    }
    if(input) input.value = cur.gameName;
    scrollToLookup();
    performPlayerLookup(cur.gameName, true);
  }
  function resumePendingLookup(){
    if(!window.__pzLookupPending) return;
    var cur = window.PZ_AUTH && typeof window.PZ_AUTH.current === 'function' ? window.PZ_AUTH.current() : null;
    if(!cur || !cur.gameName || !cur.gameBound) return;
    window.__pzLookupPending = false;
    setTimeout(function(){ lookupSelf(); }, 320);
  }
  function handleRosterAdd(e){
    if(e) e.preventDefault();
    var input = $('#rosterAddInput');
    if(!input) return;
    var name = normalizeGameName(input.value);
    if(!name){
      toast(L('请输入玩家角色名。', 'Enter a player character name.'));
      input.focus();
      return;
    }
    var roster = loadRoster();
    if(findRosterName(name, roster)){
      toast(L('名册中已有该游戏角色。', 'That game character is already on the roster.'));
      input.focus();
      return;
    }
    roster.push(name);
    if(roster.length > 200){
      toast(L('名册最多 200 个玩家角色。', 'The roster can hold at most 200 characters.'));
      return;
    }
    if(!saveRoster(roster)){
      toast(L('本机存储不可用，无法保存名册。', 'Local storage unavailable — the roster could not be saved.'));
      return;
    }
    input.value = '';
    refreshAdmin();
    renderRosterDatalist();
    maybeEnforceGameGate();
    toast(L('已添加玩家角色：' + name, 'Player character added: ' + name));
  }
  function removeRosterName(name){
    var target = normalizeGameName(name).toLowerCase();
    var roster = loadRoster();
    var idx = -1;
    for(var i = 0; i < roster.length; i++){ if(String(roster[i]).toLowerCase() === target){ idx = i; break; } }
    if(idx < 0){ toast(L('名册中没有这个角色。', 'That character is not on the roster.')); return; }
    var removed = roster[idx];
    roster.splice(idx, 1);
    if(!saveRoster(roster)){
      toast(L('本机存储不可用，无法保存名册。', 'Local storage unavailable — the roster could not be saved.'));
      return;
    }
    refreshAdmin();
    renderRosterDatalist();
    maybeEnforceGameGate();
    toast(L('已从候选名单移除：' + removed + '（仅移除候选提示，不影响已绑定账号）', 'Removed from suggestions: ' + removed + ' (hints only — bound accounts are unaffected)'));
  }
  var serverStartBtn = $('#serverStartBtn');
  var serverStopBtn = $('#serverStopBtn');
  var serverStatusBadge = $('#serverStatusBadge');
  var serverControlMsg = $('#serverControlMsg');
  var serverControlLog = $('#serverControlLog');
  var serverConfirmBox = $('#serverConfirmBox');
  var serverConfirmText = $('#serverConfirmText');
  var serverConfirmYes = $('#serverConfirmYes');
  var serverConfirmNo = $('#serverConfirmNo');
  var serverConfirmAction = null;
  (function(){
    var REQ_KEY = 'pz_server_control_requests';
    var STATUS_KEY = 'pz_server_control_status';
    function readRequests(){
      try{ var a = JSON.parse(localStorage.getItem(REQ_KEY) || '[]'); return Array.isArray(a) ? a : []; }catch(e){ return []; }
    }
    var state = {status:'offline', pending:false, pendingAction:null, lastAction:null, lastAt:null};
    try{ state.status = localStorage.getItem(STATUS_KEY) === 'online' ? 'online' : 'offline'; }catch(e){}
    function emit(){ try{ document.dispatchEvent(new CustomEvent('pz-server-control:change', {detail: api.getState()})); }catch(e){} }
    function record(action){
      if(state.pending) return {ok:false, reason:'pending'};
      var at = new Date().toISOString();
      var req = {id:'SRV-' + Date.now().toString(36).toUpperCase(), action:action, at:at, status:'sent', placeholder:true, note:'占位接口：仅记录请求，等待真实通道同步'};
      var list = readRequests(); list.unshift(req); list = list.slice(0, 20);
      try{ localStorage.setItem(REQ_KEY, JSON.stringify(list)); }catch(e){}
      state.pending = true; state.pendingAction = action; state.lastAction = action; state.lastAt = at;
      emit();
      var token = at;
      setTimeout(function(){ if(state.pending && state.lastAt === token){ state.pending = false; state.pendingAction = null; emit(); } }, 3600);
      return {ok:true, request:req};
    }
    var PLAYER_REQ_KEY = 'pz_server_player_requests';
    function readPlayerRequests(){
      try{ var a = JSON.parse(localStorage.getItem(PLAYER_REQ_KEY) || '[]'); return Array.isArray(a) ? a : []; }catch(e){ return []; }
    }
    function playerReqZone(meta, name){
      var s = (meta && (meta.serverId || meta.serverName)) || '';
      var sv = String(meta && meta.serverName || '');
      if(s === 'bao' || /宝贝/.test(sv)) return '一区';
      if(s === 'ace' || /血十字/.test(sv)) return '二区';
      return '';
    }
    function recordPlayerRequest(action, name, reason, meta){
      try{ if(typeof isAdmin === 'function' && !isAdmin()) return {ok:false, reason:'forbidden'}; }catch(e){ return {ok:false, reason:'forbidden'}; }
      var allowed = {kick:1, ban:1, unban:1, grant:1, revoke:1, clear_inventory:1};
      if(!allowed[action]) return {ok:false, reason:'action'};
      name = String(name == null ? '' : name).trim().slice(0, 40);
      if(!name) return {ok:false, reason:'player'};
      reason = String(reason == null ? '' : reason).trim().slice(0, 80);
      meta = meta || {};
      var at = new Date().toISOString();
      var who = '';
      try{ who = (currentUser && (currentUser.email || currentUser.gameName)) || (isLocalHostEnv() ? 'local' : ''); }catch(e){}
      var req = {
        id: 'PM-' + Date.now().toString(36).toUpperCase() + '-' + Math.floor(Math.random() * 900 + 100),
        at: at, status: (action === 'clear_inventory' ? 'pending' : 'sent'), placeholder: true, action: action,
        player: {name: name, serverId: String(meta.serverId || ''), serverName: String(meta.serverName || ''), zone: playerReqZone(meta, name)},
        reason: reason, by: who
      };
      var list = readPlayerRequests(); list.unshift(req); list = list.slice(0, 60);
      try{ localStorage.setItem(PLAYER_REQ_KEY, JSON.stringify(list)); }catch(e){ return {ok:false, reason:'storage'}; }
      // 管理请求总队列（统一结构，供后续服务器/桥接消费）：清空背包等管理操作写 pz_admin_requests，状态 pending
      try{
        var adminReq = { id: req.id, admin: who, target: name, at: at, type: action, status: (action === 'clear_inventory' ? 'pending' : 'sent'), placeholder: true, reason: reason, serverId: String(meta.serverId || ''), serverName: String(meta.serverName || ''), source: 'admin-panel' };
        var ar = JSON.parse(localStorage.getItem('pz_admin_requests') || '[]'); if(!Array.isArray(ar)) ar = [];
        ar.unshift(adminReq); ar = ar.slice(0, 100); localStorage.setItem('pz_admin_requests', JSON.stringify(ar));
      }catch(e){}

      try{ document.dispatchEvent(new CustomEvent('pz-server-player:change', {detail: req})); }catch(e){}
      return {ok:true, request:req};
    }
    var api = {
      version: '1.0.0',
      placeholder: true,
      getState: function(){
        return {status:state.status, pending:state.pending, pendingAction:state.pendingAction, lastAction:state.lastAction, lastAt:state.lastAt, requests:readRequests().slice(0,10)};
      },
      getRequests: readRequests,
      requestStart: function(){ return record('start'); },
      requestStop: function(){ return record('stop'); },
      playerRequestKey: PLAYER_REQ_KEY,
      getPlayerRequests: readPlayerRequests,
      requestClearInventory: function(name, reason, meta){ return recordPlayerRequest('clear_inventory', name, reason, meta); },
      requestKick: function(name, reason, meta){ return recordPlayerRequest('kick', name, reason, meta); },
      requestBan: function(name, reason, meta){ return recordPlayerRequest('ban', name, reason, meta); },
      requestUnban: function(name, reason, meta){ return recordPlayerRequest('unban', name, reason, meta); },
      requestGrantAdmin: function(name, reason, meta){ return recordPlayerRequest('grant', name, reason, meta); },
      requestRevokeAdmin: function(name, reason, meta){ return recordPlayerRequest('revoke', name, reason, meta); },
      setStatus: function(status){
        state.status = status === 'online' ? 'online' : 'offline';
        state.pending = false; state.pendingAction = null;
        try{ localStorage.setItem(STATUS_KEY, state.status); }catch(e){}
        emit();
        return api.getState();
      }
    };
    window.PZServerControl = api;
  })();
  function renderServerControl(){
    if(!window.PZServerControl) return;
    var st = window.PZServerControl.getState();
    if(serverStatusBadge){
      serverStatusBadge.textContent = st.status === 'online' ? L('在线', 'Online') : L('离线', 'Offline');
      serverStatusBadge.className = 'server-status-badge ' + (st.status === 'online' ? 'is-online' : 'is-offline');
    }
    if(serverStartBtn) serverStartBtn.disabled = !!st.pending;
    if(serverStopBtn) serverStopBtn.disabled = !!st.pending;
    if(serverControlMsg){
      if(st.pending){
        serverControlMsg.textContent = L('已发送' + (st.pendingAction === 'start' ? '启动' : '关闭') + '指令 · 等待服务器同步（占位接口）', 'Sent ' + (st.pendingAction === 'start' ? 'start' : 'stop') + ' command · waiting for server sync (placeholder).');
        serverControlMsg.className = 'server-control-msg is-pending';
      }else if(st.lastAction){
        var d = st.lastAt ? new Date(st.lastAt) : null;
        var tm = d && !isNaN(d.getTime()) ? (' · ' + String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0') + ':' + String(d.getSeconds()).padStart(2,'0')) : '';
        serverControlMsg.textContent = L('已发送' + (st.lastAction === 'start' ? '启动' : '关闭') + '指令 · 等待服务器同步（占位接口' + tm + '）', 'Sent ' + (st.lastAction === 'start' ? 'start' : 'stop') + ' command · waiting for server sync (placeholder' + tm + ').');
        serverControlMsg.className = 'server-control-msg';
      }else{
        serverControlMsg.textContent = L('尚未发送指令；点击上方按钮并二次确认后可记录请求。当前为占位接口，不会真实启动 / 关闭服务器。', 'No command sent yet. Click a button and confirm to record a request. This is a placeholder — it will not start or stop a real server.');
        serverControlMsg.className = 'server-control-msg is-idle';
      }
    }
    if(serverControlLog){
      var reqs = st.requests || [];
      serverControlLog.innerHTML = reqs.length
        ? '<span class="server-log-label">' + esc(L('最近请求', 'Recent requests')) + '</span>' + reqs.slice(0, 4).map(function(r){
            var d = r.at ? new Date(r.at) : null;
            var tm = d && !isNaN(d.getTime()) ? String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0') + ':' + String(d.getSeconds()).padStart(2,'0') : '';
            return '<span class="server-log-item">' + (r.action === 'start' ? '🟢' : '🔴') + ' ' + esc((r.action === 'start' ? L('启动', 'Start') : L('关闭', 'Stop')) + ' · ' + r.id + ' · ' + tm) + '</span>';
          }).join('')
        : '';
    }
  }
  function openServerConfirm(action){
    serverConfirmAction = action;
    if(!serverConfirmBox) return;
    if(serverConfirmText) serverConfirmText.textContent = action === 'start'
      ? L('确认要启动服务器吗？此操作会记录一条「启动」指令并等待服务器同步（当前为占位接口，不会立刻真实开服）。', 'Start the server? This records a “start” request and waits for server sync (placeholder — it will not actually start the server yet).')
      : L('确认要关闭服务器吗？此操作会记录一条「关闭」指令并等待服务器同步（当前为占位接口，不会立刻真实关服；请确认没有玩家正在游戏）。', 'Stop the server? This records a “stop” request and waits for server sync (placeholder — it will not actually stop the server yet; make sure no players are in-game).');
    if(serverConfirmYes){
      serverConfirmYes.textContent = action === 'start' ? L('确认启动', 'Confirm start') : L('确认关闭', 'Confirm stop');
      serverConfirmYes.classList.toggle('is-stop', action !== 'start');
    }
    serverConfirmBox.hidden = false;
    if(serverConfirmYes){ try{ serverConfirmYes.focus(); }catch(e){} }
  }
  function closeServerConfirm(){
    serverConfirmAction = null;
    if(serverConfirmBox) serverConfirmBox.hidden = true;
  }
  function executeServerAction(){
    if(!serverConfirmAction || !window.PZServerControl) return;
    var action = serverConfirmAction;
    closeServerConfirm();
    var res = action === 'start' ? window.PZServerControl.requestStart() : window.PZServerControl.requestStop();
    if(res && res.ok){
      toast(action === 'start'
        ? L('已发送启动指令 · 等待服务器同步（占位接口）', 'Start command sent · waiting for server sync (placeholder).')
        : L('已发送关闭指令 · 等待服务器同步（占位接口）', 'Stop command sent · waiting for server sync (placeholder).'));
    }else{
      toast(L('上一条指令仍在等待同步，请稍后再试。', 'The previous command is still waiting for sync — try again shortly.'));
    }
    renderServerControl();
  }
  document.addEventListener('pz-server-control:change', function(){
    if(adminModal && !adminModal.hidden) renderServerControl();
  });
  var adminDeliveryPromise = null;
  function readShopMaintFlag(){
    try{
      var v = localStorage.getItem('pz_shop_maintenance');
      if(v === null || v === '') return true;
      return !(v === '0' || v === 'false' || v === 'off');
    }catch(e){ return true; }
  }
  function readStocksMaintFlag(){
    try{
      var v = localStorage.getItem('pz_stock_maintenance');
      if(v === null || v === '') return true;
      return !(v === 'false' || v === '0' || v === 'off');
    }catch(e){ return true; }
  }
  function renderAdminSwitches(){
    function apply(toggle, textEl, hintEl, on, onText, offText, onHint, offHint){
      if(toggle){
        toggle.classList.toggle('is-on', !!on);
        toggle.setAttribute('aria-checked', on ? 'true' : 'false');
      }
      if(textEl) textEl.textContent = on ? onText : offText;
      if(hintEl) hintEl.textContent = on ? onHint : offHint;
    }
    var sm = readShopMaintFlag();
    apply(adminShopMaintToggle, adminShopMaintText, adminShopMaintHint, sm,
      L('维护中 · 暂停买卖', 'Maintenance · trading paused'), L('营业中 · 正常开放', 'Open · normal trading'),
      L('当前维护中；点击开关恢复营业，新窗口生效。', 'Currently in maintenance. Toggle to reopen; takes effect in new windows.'),
      L('当前营业中（默认开放）；点击开关进入维护，新窗口生效。', 'Currently open (default). Toggle to pause trading; takes effect in new windows.'));
    var st = readStocksMaintFlag();
    apply(adminStocksMaintToggle, adminStocksMaintText, adminStocksMaintHint, st,
      L('维护中 · 仅可看行情', 'Maintenance · view-only'), L('营业中 · 可正常买卖', 'Open · trading enabled'),
      L('当前维护中（默认）；点击开关恢复买卖，新窗口生效。', 'Currently in maintenance (default). Toggle to reopen trading; takes effect in new windows.'),
      L('当前营业中（默认开放）；点击开关进入维护，新窗口生效。', 'Currently open (default). Toggle to pause trading; takes effect in new windows.'));
  }
  function ensureAdminDelivery(){
    if(window.PZShop) return Promise.resolve(true);
    if(adminDeliveryPromise) return adminDeliveryPromise;
    adminDeliveryPromise = new Promise(function(resolve){
      function loadDelivery(){
        var s = document.createElement('script');
        s.src = 'pz-delivery.js';
        s.async = true;
        s.onload = function(){
          var tries = 0;
          (function wait(){
            if(window.PZShop && typeof window.PZShop.openCatalogAdmin === 'function'){ resolve(true); return; }
            if(tries++ < 40){ setTimeout(wait, 150); return; }
            resolve(!!window.PZShop);
          })();
        };
        s.onerror = function(){ adminDeliveryPromise = null; resolve(false); };
        document.body.appendChild(s);
      }
      /* 全量物品目录（3673 件）先于 pz-delivery 加载，保证后台商品管理也是 3747 件全量目录 */
      if(window.PZ_ITEMS_ALL || window.__PZ_ITEMS_ALL_LOADING__){ loadDelivery(); return; }
      window.__PZ_ITEMS_ALL_LOADING__ = true;
      var a = document.createElement('script');
      a.src = 'pz-items-all.js';
      a.async = true;
      var started = false;
      function startDelivery(){ if(started) return; started = true; window.__PZ_ITEMS_ALL_LOADING__ = false; loadDelivery(); }
      a.onload = startDelivery;
      a.onerror = startDelivery;
      document.body.appendChild(a);
      setTimeout(startDelivery, 6000);
    });
    return adminDeliveryPromise;
  }
  function openAdminCatalog(){
    if(!isAdmin()){ toast(L('仅管理员可打开商品管理', 'Only admins can open product management.')); return; }
    function call(){
      if(window.PZShop && typeof window.PZShop.openCatalogAdmin === 'function'){
        try{ window.PZShop.openCatalogAdmin(); return true; }catch(e){}
      }
      return false;
    }
    if(call()) return;
    toast(L('正在载入商品管理…', 'Loading product management…'));
    ensureAdminDelivery().then(function(ok){
      if(call()){ if(adminModal && !adminModal.hidden) refreshAdmin(); }
      else toast(L('商品管理模块尚未就绪，请稍后重试。', 'Product management is not ready yet — please try again.'));
    });
  }
  function toggleAdminMaintenance(kind){
    if(!isAdmin()){ toast(L('仅管理员可调整站点开关', 'Only admins can change site switches.')); return; }
    var isShop = kind === 'shop';
    var cur = isShop ? readShopMaintFlag() : readStocksMaintFlag();
    var next = !cur;
    try{
      localStorage.setItem(isShop ? 'pz_shop_maintenance' : 'pz_stock_maintenance', isShop ? (next ? '1' : '0') : (next ? 'true' : 'false'));
    }catch(e){
      toast(L('本机存储不可用，无法保存开关。', 'Local storage unavailable — the switch could not be saved.'));
      return;
    }
    try{
      if(isShop && window.PZShop && typeof window.PZShop.setMaintenance === 'function') window.PZShop.setMaintenance(next);
      if(!isShop && window.PZStocks && typeof window.PZStocks.setMaintenance === 'function') window.PZStocks.setMaintenance(next);
    }catch(e2){}
    renderAdminSwitches();
    toast(isShop
      ? (next ? L('游戏商店已切换为维护中', 'Game store is now in maintenance.') : L('游戏商店已恢复营业', 'Game store is now open.'))
      : (next ? L('股市已切换为维护中', 'Stock exchange is now in maintenance.') : L('股市已恢复营业', 'Stock exchange is now open.')));
  }
  function refreshAdmin(){
    if(!adminModal || adminModal.hidden) return;
    if(!isAdmin()){ closeAdmin(); return; }
    var users = loadUsersObj();
    var userCount = Object.keys(users).length;
    var orders = loadAdminOrders();
    var codes = loadAdminCodes();
    var counts = {pending:0, paid:0, delivered:0, other:0};
    orders.forEach(function(o){
      var s = String(o && o.status || 'pending').toLowerCase();
      if(s === 'delivered') counts.delivered++;
      else if(s === 'paid') counts.paid++;
      else if(s === 'pending') counts.pending++;
      else counts.other++;
    });
    if(adminWho){
      var who = [];
      who.push(currentUser ? ('当前登录：<b>' + esc(currentUser.email) + '</b>') : '本机管理员模式（未登录）');
      who.push('数据仅保存在当前浏览器');
      adminWho.innerHTML = who.join(' · ');
    }
    if(adminUpdated) adminUpdated.textContent = '最后刷新 ' + formatClock(new Date());
    if(adminStats){
      var cards = [
        {label:'注册用户', value:userCount, sub:'localStorage · pz_users', accent:true},
        {label:'全部订单', value:orders.length, sub:'待支付 ' + counts.pending + ' · 发货中 ' + counts.paid + ' · 已发货 ' + counts.delivered},
        {label:'朋友圈动态', value:posts.length, sub:'可前往「朋友圈」管理'},
        {label:'已生成兑换码', value:codes.length, sub:'localStorage · pz_admin_codes'}
      ];
      adminStats.innerHTML = cards.map(function(c){
        return '<div class="admin-stat' + (c.accent ? ' admin-stat--accent' : '') + '">'
          + '<span class="admin-stat-label">' + esc(c.label) + '</span>'
          + '<span class="admin-stat-value">' + esc(String(c.value)) + '</span>'
          + '<span class="admin-stat-sub">' + esc(c.sub) + '</span></div>';
      }).join('');
    }
    if(adminOverviewExtra){
      var owner = readDeviceOwner();
      var deviceId = getDeviceId();
      adminOverviewExtra.innerHTML = '<div class="admin-bind-strip"><span>本机设备：<b>' + esc(deviceId) + '</b> · '
        + (owner ? ('已绑定 <b>' + esc(owner) + '</b>') : '未绑定账号') + '</span>'
        + '<span>客服邮箱：<a href="mailto:3876358890@qq.com">3876358890@qq.com</a></span></div>'
        + '<div class="admin-quick-actions">'
        +   '<button type="button" class="admin-quick-btn" data-admin-open-catalog><span class="admin-quick-ico" aria-hidden="true">🛒</span><span><b>商品管理</b><small>上架 / 改价 / 库存 / 下架 · 74 件</small></span><svg class="icon" aria-hidden="true"><use href="#i-chevron-right"></use></svg></button>'
        +   '<button type="button" class="admin-quick-btn" data-admin-goto-tab="switches"><span class="admin-quick-ico" aria-hidden="true">🎛️</span><span><b>站点开关</b><small>游戏商店 / 股市 维护模式</small></span><svg class="icon" aria-hidden="true"><use href="#i-chevron-right"></use></svg></button>'
        +   '<button type="button" class="admin-quick-btn" data-admin-goto-tab="switches"><span class="admin-quick-ico" aria-hidden="true">🖥️</span><span><b>服务器一键开关</b><small>启动 / 关闭 · 状态 · 二次确认</small></span><svg class="icon" aria-hidden="true"><use href="#i-chevron-right"></use></svg></button>'
        + '</div>'
        + '<div class="admin-note">数据来源：<code>pz_users</code> 账号、<code>pz_roster</code> 玩家名册、<code>pz_game_names</code> 角色绑定、<code>pz_game_stats</code> 角色数据、<code>pz_orders</code> 订单（含玩家交易成交）、<code>pz_posts</code> 朋友圈、<code>pz_admin_codes</code> 兑换码；玩家交易数据在 <code>pz_trades</code> / <code>pz_wallets</code> / <code>pz_inventory</code> / <code>pz_wallet_log</code>；全部只存在当前浏览器，清除浏览器数据会丢失。管理员由站长邮箱 3876358890@qq.com、魔丸邮箱 863377349@qq.com、角色名 魔丸腐竹少年游 或本机环境自动识别，属于纯前端演示权限。</div>';
    }
    if(adminOrderCount) adminOrderCount.textContent = String(orders.length);
    if(adminUserCount) adminUserCount.textContent = String(userCount);
    if(adminRosterCount) adminRosterCount.textContent = String(loadRoster().length);
    if(adminPostCount) adminPostCount.textContent = String(posts.length);
    if(adminCodeCount) adminCodeCount.textContent = String(codes.length);
    renderAdminOrders(orders);
    renderAdminUsers(users);
    renderAdminRoster();
    renderAdminPosts();
    renderAdminCodes();
    renderAdminSwitches();
    renderServerControl();
  }
  function switchAdminTab(tab){
    var allowed = ['overview','users','roster','orders','posts','codes','switches'];
    var tabExplain = {
      overview: L('总览：注册用户、订单、朋友圈与兑换码的关键数字；下方可直达商品管理与站点开关。', 'Overview: key numbers for users, orders, Moments and codes; shortcuts below open product management and site switches.'),
      users: L('用户：查看全部注册账号、游戏角色、等级 / 击杀 / 感染状态；可在这里解绑角色（只解绑，不删账号）。', 'Users: every registered account, game character, level / kills / infection; unbind a character here without deleting the account.'),
      roster: L('角色候选名单（原玩家名册）：仅作候选提示，任意角色名均可注册 / 绑定（名册校验已关闭）；支持添加 / 移除候选，移除候选不会锁定已绑定账号。', 'Character suggestions (formerly player roster): hints only — any character name can register or bind (roster checks are off). Add / remove suggestions; removing one does not lock a bound account.'),
      orders: L('订单：读取本机 pz_orders 全量（含游戏商店与玩家交易），可查看邮箱、角色、金额、交付码与留言。', 'Orders: all local pz_orders (game store and player trades) with email, character, amount, delivery code and message.'),
      posts: L('朋友圈：审阅并删除本机朋友圈动态；删除会同步清理评论、点赞与 IndexedDB 中的图片 / 视频。', 'Moments: review and delete local posts; comments, likes and IndexedDB photos / videos are removed too.'),
      codes: L('兑换码：生成、复制或移除 PZ-XXXX-XXXX 格式的站内兑换码（保存在本机 pz_admin_codes）。', 'Codes: generate, copy or remove PZ-XXXX-XXXX codes stored locally in pz_admin_codes.'),
      switches: L('站点开关：用大号开关调整游戏商店 / 股市的维护模式，并显示当前状态；仅对当前浏览器生效。', 'Site switches: large toggles for game store / stock exchange maintenance with live state; applies to this browser only.')
    };
    adminTab = allowed.indexOf(tab) >= 0 ? tab : 'overview';
    if(adminTab !== 'switches') closeServerConfirm();
    if(adminTab === 'switches'){ renderAdminSwitches(); renderServerControl(); }
    if(adminTabExplain) adminTabExplain.textContent = tabExplain[adminTab] || '';
    var tabs = adminModal ? adminModal.querySelectorAll('[data-admin-tab]') : [];
    for(var i = 0; i < tabs.length; i++){
      var name = tabs[i].getAttribute('data-admin-tab');
      var active = name === adminTab;
      tabs[i].classList.toggle('is-active', active);
      tabs[i].setAttribute('aria-selected', String(active));
      tabs[i].setAttribute('tabindex', active ? '0' : '-1');
    }
    var panels = adminModal ? adminModal.querySelectorAll('[data-admin-panel]') : [];
    for(var j = 0; j < panels.length; j++){
      panels[j].hidden = panels[j].getAttribute('data-admin-panel') !== adminTab;
    }
  }
  function openAdmin(){
    if(!adminModal) return;
    if(!isAdmin()){ toast(L('仅管理员可访问后台管理中心', 'Only admins can open the control center.')); return; }
    setMenu(false);
    closeAccountMenu();
    adminLastFocus = document.activeElement;
    adminModal.hidden = false;
    document.documentElement.classList.add('modal-open');
    refreshAdmin();
    switchAdminTab(adminTab);
    ensureAdminDelivery().then(function(ok){
      if(ok && adminModal && !adminModal.hidden){ refreshAdmin(); }
    });
    setTimeout(function(){
      if(adminDialog && !adminModal.hidden){
        try{ adminDialog.focus({preventScroll:true}); }catch(e){}
      }
    }, 60);
  }
  function closeAdmin(){
    if(!adminModal || adminModal.hidden) return;
    closeServerConfirm();
    adminModal.hidden = true;
    syncModalLock();
    if(adminLastFocus && typeof adminLastFocus.focus === 'function' && document.contains(adminLastFocus)){
      try{ adminLastFocus.focus({preventScroll:true}); }catch(e){}
    }
  }
  function generateAdminCode(){
    if(!isAdmin()){ toast('仅管理员可生成兑换码'); return; }
    var codes = loadAdminCodes();
    var existing = {};
    codes.forEach(function(c){ existing[c.code] = true; });
    var code = '';
    for(var t = 0; t < 40; t++){
      var candidate = 'PZ-' + randomBlock(4) + '-' + randomBlock(4);
      if(!existing[candidate]){ code = candidate; break; }
    }
    if(!code){ toast('生成兑换码失败，请重试'); return; }
    codes.unshift({
      code: code,
      createdAt: new Date().toISOString(),
      createdBy: currentUser ? currentUser.email : 'local-admin'
    });
    codes = codes.slice(0, 60);
    if(!writeJSON(ADMIN_CODES_KEY, codes)){
      toast('本机存储不可用，无法保存兑换码');
      return;
    }
    refreshAdmin();
    toast('已生成兑换码：' + code);
  }
  function deleteAdminPost(id){
    var idx = -1;
    for(var i = 0; i < posts.length; i++){ if(posts[i].id === id){ idx = i; break; } }
    if(idx < 0){ toast('没有找到这条动态'); return; }
    var removedPost = posts[idx];
    cleanupPostMedia(removedPost);
    posts.splice(idx, 1);
    if(comments[id]) delete comments[id];
    if(liked[id]) delete liked[id];
    if(openComments[id]) delete openComments[id];
    var ok = savePosts();
    saveComments();
    saveLiked();
    renderFeed();
    refreshAdmin();
    toast(ok ? '已删除朋友圈动态' : '已删除动态（本机存储不可用，刷新后会恢复）');
  }
  function deleteAdminCode(code){
    var codes = loadAdminCodes().filter(function(c){ return c.code !== code; });
    if(!writeJSON(ADMIN_CODES_KEY, codes)){ toast('本机存储不可用，无法移除兑换码'); return; }
    refreshAdmin();
    toast('已移除兑换码：' + code);
  }
  function copyAdminCode(code){
    copyToClipboard(code).then(function(ok){
      toast(ok ? ('已复制兑换码：' + code) : ('复制失败，请手动选中复制：' + code));
    });
  }
  function trapFocus(e, container){
    if(!container) return;
    var nodes = container.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])');
    var list = [];
    for(var i = 0; i < nodes.length; i++){
      if(nodes[i].hidden || nodes[i].closest('[hidden]')) continue;
      var cs = window.getComputedStyle(nodes[i]);
      if(cs.display === 'none' || cs.visibility === 'hidden') continue;
      list.push(nodes[i]);
    }
    if(!list.length) return;
    var first = list[0], last = list[list.length - 1];
    if(e.shiftKey){
      if(document.activeElement === first || !container.contains(document.activeElement)){
        e.preventDefault();
        last.focus();
      }
    }else{
      if(document.activeElement === last || !container.contains(document.activeElement)){
        e.preventDefault();
        first.focus();
      }
    }
  }

  (function initAuthState(){
    getDeviceId();
    var users = loadUsersObj();
    // 仅按登录会话（localStorage 记住我 / sessionStorage 本标签会话）恢复登录；pz_device_owner 仅用于设备绑定提示/切换，不再自动登录。
    var email = '';
    var sessionEmail = readSessionEmail();
    if(sessionEmail && users[sessionEmail] && typeof users[sessionEmail].hash === 'string'){
      email = sessionEmail;
      if(!readDeviceOwner()) setDeviceOwner(email);
    }
    if(email) currentUser = publicUser(users[email]);
  })();

  if(authTrigger){
    authTrigger.addEventListener('click', function(e){
      e.stopPropagation();
      if(currentUser){
        if(accountMenuOpen) closeAccountMenu(); else openAccountMenu();
      }else{
        if(accountMenuOpen) closeAccountMenu();
        openAuth('login');
      }
    });
  }
  if(authModal){
    authModal.addEventListener('click', function(e){
      if(e.target.closest('[data-auth-close]')){ closeAuth(false); return; }
      var tabBtn = e.target.closest('[data-auth-tab]');
      if(tabBtn && tabBtn.getAttribute('data-auth-tab')){
        setAuthMode(tabBtn.getAttribute('data-auth-tab'), true);
      }
    });
  }
  if(adminModal){
    adminModal.addEventListener('click', function(e){
      if(e.target.closest('[data-admin-close]')){ closeAdmin(); return; }
      if(e.target.closest('#serverStartBtn')){ openServerConfirm('start'); return; }
      if(e.target.closest('#serverStopBtn')){ openServerConfirm('stop'); return; }
      if(e.target.closest('#serverConfirmYes')){ executeServerAction(); return; }
      if(e.target.closest('#serverConfirmNo')){ closeServerConfirm(); return; }
      if(e.target.closest('#adminOpenCatalogBtn, [data-admin-open-catalog]')){ openAdminCatalog(); return; }
      if(e.target.closest('#adminShopMaintToggle')){ toggleAdminMaintenance('shop'); return; }
      if(e.target.closest('#adminStocksMaintToggle')){ toggleAdminMaintenance('stocks'); return; }
      var gotoTab = e.target.closest('[data-admin-goto-tab]');
      if(gotoTab){ switchAdminTab(gotoTab.getAttribute('data-admin-goto-tab') || 'overview'); return; }
      var tab = e.target.closest('[data-admin-tab]');
      if(tab){ switchAdminTab(tab.getAttribute('data-admin-tab')); return; }
      if(e.target.closest('#adminRefreshBtn')){ refreshAdmin(); toast('已刷新本机数据'); return; }
      if(e.target.closest('#generateCodeBtn')){ generateAdminCode(); return; }
      var cp = e.target.closest('[data-copy-code]');
      if(cp){ copyAdminCode(cp.getAttribute('data-copy-code') || ''); return; }
      var dc = e.target.closest('[data-delete-code]');
      if(dc){ deleteAdminCode(dc.getAttribute('data-delete-code') || ''); return; }
      var dp = e.target.closest('[data-delete-post]');
      if(dp){ deleteAdminPost(dp.getAttribute('data-delete-post') || ''); return; }
      var rr = e.target.closest('[data-remove-roster]');
      if(rr){ removeRosterName(rr.getAttribute('data-remove-roster') || ''); return; }
      var ub = e.target.closest('[data-unbind-user]');
      if(ub){ adminUnbindUser(ub.getAttribute('data-unbind-user') || ''); return; }
    });
  }
  if(loginForm) loginForm.addEventListener('submit', handleLogin);
  var loginUnbindBtn = $('#loginUnbindBtn');
  if(loginUnbindBtn) loginUnbindBtn.addEventListener('click', function(){
    if(currentUser){ logoutAuth(); }
    else { clearDeviceOwner(); clearStoredSession(); updateAuthUI(); notifyAuthChange(); }
    try{ updateLoginOwnerHint(); }catch(e){}
    var msg = $('#loginSwitchMsg');
    if(msg){ msg.hidden = false; msg.textContent = L('已解除本机绑定并退出当前账号，现在可直接输入另一个 QQ 邮箱或角色名登录 / 注册。', 'Device binding cleared and current account signed out — enter another QQ email or character name to sign in or register.'); }
    var em = $('#loginEmail'); if(em){ try{ em.focus(); }catch(e){} }
    toast(L('已解除本机绑定，可直接登录其他账号', 'Device binding cleared — you can sign in with another account now'));
  });
  function bindQQEmailInput(id){
    var input = $(id); if(!input) return; var timer = 0;
    function fill(){
      var v = String(input.value || '').trim();
      if(/^[1-9]\d{4,11}$/.test(v)){ input.value = v + '@qq.com'; input.dispatchEvent(new Event('input', {bubbles:true})); }
    }
    input.addEventListener('input', function(){ clearTimeout(timer); timer = setTimeout(fill, 550); });
    input.addEventListener('blur', function(){ clearTimeout(timer); fill(); });
  }
  bindQQEmailInput('#loginEmail'); bindQQEmailInput('#registerEmail');
  var setPwBtn = $('#setPasswordSubmit'); if(setPwBtn) setPwBtn.addEventListener('click', handleSetPassword);
  var setPwCancel = $('#setPasswordCancel'); if(setPwCancel) setPwCancel.addEventListener('click', function(){ closeSetPasswordFlow(); var lm = $('#loginMsg'); if(lm) lm.textContent = ''; });
  var setPwBox = $('#setPasswordBox'); if(setPwBox) setPwBox.addEventListener('keydown', function(ev){ if(ev.key === 'Enter' && !ev.isComposing){ ev.preventDefault(); handleSetPassword(); } });
  if(registerForm) registerForm.addEventListener('submit', handleRegister);
  var gameNameForm = document.getElementById('gameNameForm');
  if(gameNameForm) gameNameForm.addEventListener('submit', handleGameNameSave);
  var rosterAddForm = document.getElementById('rosterAddForm');
  if(rosterAddForm) rosterAddForm.addEventListener('submit', handleRosterAdd);
  if(gameGateForm) gameGateForm.addEventListener('submit', handleGameGateSubmit);
  if(gameGateInput) gameGateInput.addEventListener('input', function(){
    if(gameGateMsg) gameGateMsg.textContent = '';
    gameGateInput.removeAttribute('aria-invalid');
  });
  var gameGateLogout = document.getElementById('gameGateLogout');
  if(gameGateLogout) gameGateLogout.addEventListener('click', function(){
    closeGameGate();
    logoutAuth();
    setTimeout(function(){ openAuth('login'); }, 140);
  });
  var refreshGameStatsBtn = document.getElementById('refreshGameStatsBtn');
  if(refreshGameStatsBtn) refreshGameStatsBtn.addEventListener('click', refreshGameStats);
  var cancelGameNameBtn = document.getElementById('cancelGameNameBtn');
  if(cancelGameNameBtn) cancelGameNameBtn.addEventListener('click', function(){ closeGameNameEditor(); });
  ensureGameNameUnbindBtn();
  var gameNameInput = document.getElementById('gameNameInput');
  if(gameNameInput) gameNameInput.addEventListener('input', function(){
    var msg = document.getElementById('gameNameMsg');
    if(msg) msg.textContent = '';
    gameNameInput.removeAttribute('aria-invalid');
  });
  [loginForm, registerForm].forEach(function(form){
    if(!form) return;
    form.addEventListener('input', function(e){
      var target = e.target;
      if(target && typeof target.removeAttribute === 'function' && target.hasAttribute && target.hasAttribute('aria-invalid')) target.removeAttribute('aria-invalid');
      var msg = form.querySelector('.auth-msg');
      if(msg && msg.textContent) msg.textContent = '';
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-pw-toggle]'), function(btn){
    btn.addEventListener('click', function(){
      var input = document.getElementById(btn.getAttribute('data-pw-toggle') || '');
      if(!input) return;
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? '隐藏' : '显示';
      btn.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
      try{ input.focus(); }catch(e){}
    });
  });
  document.addEventListener('click', function(e){
    if(e.target.closest('[data-game-bind]')){
      e.preventDefault();
      if(!currentUser){ openAuth('login'); return; }
      openAccountMenu();
      startEditGameName();
      return;
    }
    var adminOpener = e.target.closest('[data-admin-open]');
    if(adminOpener){
      if(isAdmin()) openAdmin();
      return;
    }
    if(accountMenuOpen && !e.target.closest('#accountMenu') && !e.target.closest('#authTrigger')){
      closeAccountMenu();
    }
    if(e.target.closest('#unbindDeviceBtn')){
      unbindDevice();
      return;
    }
    if(e.target.closest('#logoutBtn')){
      closeAccountMenu();
      logoutAuth();
      return;
    }
    if(e.target.closest('#accountMenu [data-orders-trigger]')){
      closeAccountMenu();
    }
  });
  document.addEventListener('click', function(e){
    var chip = e.target && e.target.closest ? e.target.closest('[data-roster-pick]') : null;
    if(!chip) return;
    var wrap = chip.closest('[data-roster-target]');
    var targetId = wrap ? wrap.getAttribute('data-roster-target') : '';
    var input = targetId ? document.getElementById(targetId) : null;
    if(!input) return;
    input.value = chip.getAttribute('data-roster-pick') || '';
    input.removeAttribute('aria-invalid');
    input.dispatchEvent(new Event('input', {bubbles:true}));
    var form = chip.closest('form');
    if(form){
      var msg = form.querySelector('.auth-msg');
      if(msg) msg.textContent = '';
    }
    if(targetId === 'gameNameInput'){
      var gm = document.getElementById('gameNameMsg');
      if(gm) gm.textContent = '';
    }
    updateRosterPickSelection();
    try{ input.focus(); }catch(err){}
  });
  document.addEventListener('input', function(e){
    var id = e.target && e.target.id;
    if(id === 'registerGameName' || id === 'gameNameInput' || id === 'gameGateInput') updateRosterPickSelection();
  });
  var lookupForm = document.getElementById('lookupForm');
  if(lookupForm) lookupForm.addEventListener('submit', function(e){
    e.preventDefault();
    var input = document.getElementById('lookupInput');
    performPlayerLookup(input ? input.value : '', false);
  });
  var lookupInputEl = document.getElementById('lookupInput');
  if(lookupInputEl) lookupInputEl.addEventListener('input', function(){
    var msg = document.getElementById('lookupMsg');
    if(msg){ msg.hidden = true; msg.textContent = ''; msg.classList.remove('is-error'); }
    var chips = document.querySelectorAll('[data-lookup-name]');
    for(var i = 0; i < chips.length; i++) chips[i].classList.remove('is-selected');
  });
  document.addEventListener('click', function(e){
    var selfBtn = e.target && e.target.closest ? e.target.closest('#lookupSelfBtn, #accountLookupBtn, [data-lookup-self]') : null;
    if(selfBtn){
      e.preventDefault();
      if(accountMenuOpen) closeAccountMenu();
      lookupSelf();
      return;
    }
    var lc = e.target && e.target.closest ? e.target.closest('[data-lookup-name]') : null;
    if(lc){
      var name = lc.getAttribute('data-lookup-name') || '';
      var inp = document.getElementById('lookupInput');
      if(inp){ inp.value = name; inp.dispatchEvent(new Event('input', {bubbles:true})); }
      performPlayerLookup(name, false);
      return;
    }
  });
  window.addEventListener('storage', function(e){
    if(!e || !e.key) return;
    if(e.key === SESSION_KEY || e.key === DEVICE_OWNER_KEY || e.key === USERS_KEY || e.key === GAME_NAMES_KEY){
      var users = loadUsersObj();
      var email = readSessionEmail();
      currentUser = (email && users[email] && typeof users[email].hash === 'string') ? publicUser(users[email]) : null;
      updateAuthUI();
      notifyAuthChange();
      if(gameGateModal && (!gameGateModal.hidden || (currentUser && !currentGameBindingValid()))) maybeEnforceGameGate();
    }
    if(e.key === 'pz_orders' && adminModal && !adminModal.hidden) refreshAdmin();
    if(e.key === USERS_KEY && adminModal && !adminModal.hidden) refreshAdmin();
    if(e.key === ROSTER_KEY){
      renderRosterDatalist();
      if(adminModal && !adminModal.hidden) refreshAdmin();
      maybeEnforceGameGate();
    }
  });
  document.addEventListener('keydown', function(e){
    if(e.key === 'Escape'){
      if(adminModal && !adminModal.hidden){ closeAdmin(); return; }
      if(authModal && !authModal.hidden){ closeAuth(false); return; }
      if(accountMenuOpen){ closeAccountMenu(); if(authTrigger) authTrigger.focus(); return; }
    }
    if(e.key === 'Tab'){
      if(gameGateModal && !gameGateModal.hidden){ trapFocus(e, gameGateDialog); return; }
      if(adminModal && !adminModal.hidden){ trapFocus(e, adminDialog); return; }
      if(authModal && !authModal.hidden){ trapFocus(e, authDialog); }
    }
  });
  document.addEventListener('keydown', function(e){
    if(e.key === 'Escape' && accountMenuOpen && authModal && authModal.hidden && adminModal && adminModal.hidden){
      closeAccountMenu();
      if(authTrigger) authTrigger.focus();
    }
  });

  /* Purchase gate: unauthenticated clicks are stopped here before pz-delivery.js handles them. */
  window.addEventListener('click', function(e){
    if(e.defaultPrevented) return;
    var buy = e.target && e.target.closest ? e.target.closest('.buy[data-sku], .buy[data-item]') : null;
    if(!buy) return;
    if(buy.closest('.pzdl-overlay, .pzdl-layer, .pzdl-dock, #pzdl-root, [data-pzdl]')) return;
    if(buy.tagName === 'A' && buy.hasAttribute('href')) return;
    if(currentUser) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    e.stopPropagation();
    pendingPurchase = {sku: buy.getAttribute('data-sku') || '', item: buy.getAttribute('data-item') || ''};
    openAuth('login');
    toast('请先登录或注册，登录后订单会自动带上绑定邮箱');
  }, true);

  /* ---------- 鼠服终端（terminal.html）登录 API：游戏角色名 / QQ 邮箱 + 密码 ---------- */
  function findAccountEmailByCharacter(name){
    var target = normalizeGameName(name).toLowerCase();
    if(!target) return '';
    var users = loadUsersObj();
    var fallback = '';
    for(var e in users){
      if(!Object.prototype.hasOwnProperty.call(users, e)) continue;
      var rec = users[e];
      var gn = normalizeGameName(rec && rec.gameName);
      if(gn && gn.toLowerCase() === target){
        var em = normalizeEmail(e);
        if(typeof rec.hash === 'string' && typeof rec.salt === 'string') return em;
        if(!fallback) fallback = em;
      }
    }
    var map = loadGameNames();
    for(var k in map){
      if(!Object.prototype.hasOwnProperty.call(map, k)) continue;
      if(normalizeGameName(map[k]).toLowerCase() === target){
        var em2 = normalizeEmail(k);
        if(users[em2] && typeof users[em2].hash === 'string' && typeof users[em2].salt === 'string') return em2;
        if(!fallback) fallback = em2;
      }
    }
    return fallback;
  }
  async function loginAccountWithPassword(identifier, password, mode){
    var id = String(identifier == null ? '' : identifier).trim();
    var pwd = String(password == null ? '' : password);
    var byCharOnly = mode === 'character';
    var byEmailOnly = mode === 'email';
    if(!id) return {ok:false, code:'EMPTY_ID', message:L('请输入游戏角色名或 QQ 邮箱。', 'Enter your character name or QQ email.')};
    if(!pwd) return {ok:false, code:'EMPTY_PASSWORD', message:L('请输入密码。', 'Enter your password.')};
    var looksEmail = id.indexOf('@') >= 0 || /^[1-9]\d{4,11}$/.test(id);
    var email = '';
    if(byCharOnly){
      email = findAccountEmailByCharacter(id);
    }else if(byEmailOnly || looksEmail){
      email = qqEmailFromInput(id);
      if(!isValidEmail(email) || !isQQEmail(email)){
        return {ok:false, code:'EMAIL', message:L('请使用 QQ 邮箱（@qq.com），其他邮箱暂不支持。', 'Please use a QQ email address (@qq.com). Other email providers are not supported.')};
      }
    }else{
      email = findAccountEmailByCharacter(id);
    }
    if(!email){
      return {ok:false, code:'NOT_FOUND', message: byCharOnly
        ? L('没有找到这个游戏角色对应的账号，请检查角色名是否正确（区分大小写不敏感）。', 'No account found for that character — check the name and try again.')
        : L('没有找到对应的账号：请检查游戏角色名，或直接用 QQ 邮箱登录。', 'No matching account — check the character name, or sign in with your QQ email.')};
    }
    var users = loadUsersObj();
    var user = users[email];
    if(!user) return {ok:false, code:'NOT_FOUND', message:L('账号不存在，请检查角色名 / 邮箱，或先到官网注册。', 'Account not found — check the name/email, or register on the main site first.')};
    if(isLegacyPasswordlessUser(user) || typeof user.hash !== 'string' || typeof user.salt !== 'string'){
      return {ok:false, code:'LEGACY_PASSWORD', message:L('此账号是旧版免密账号，请先到官网登录并设置密码，再用密码登录鼠服终端。', 'This legacy account has no password yet — sign in on the main site and set a password first.')};
    }
    var adminKey = adminDeviceKeyFor(email, user.gameName);
    if(adminKey){
      var preList = adminDeviceList(readAdminDevicesMap(), adminKey), preDev = getDeviceId();
      if(preList.length && preList.indexOf(preDev) < 0){
        return {ok:false, code:'ADMIN_DEVICE', message: adminDeviceDeniedMessage()};
      }
    }
    var hashed;
    try{ hashed = await hashPassword(pwd, user.salt, user.algo); }
    catch(e){ return {ok:false, code:'HASH', message:L('密码校验失败，请稍后重试。', 'Could not verify the password — please try again.')}; }
    if(!hashed || hashed.hash !== user.hash){
      return {ok:false, code:'BAD_PASSWORD', message:L('游戏角色名 / QQ 邮箱或密码不正确，请再试一次。', 'Incorrect character name / QQ email or password.')};
    }
    var gameName = normalizeGameName(getGameNameForEmail(email) || user.gameName);
    if(!gameName){
      return {ok:false, code:'NO_CHARACTER', message:L('该账号尚未绑定游戏角色，请先到官网「我的 → 游戏角色」绑定后再登录鼠服终端。', 'This account has no game character yet — bind one on the main site, then sign in to the terminal.')};
    }
    if(adminKey){
      var gate = adminLoginDeviceAllowed(email, user.gameName);
      if(!gate.ok) return {ok:false, code:'ADMIN_DEVICE', message: adminDeviceDeniedMessage()};
    }
    var finished = false;
    try{ finished = finishLogin(email, user, true, L('登录成功 · 欢迎来到鼠服终端', 'Signed in — welcome to the Rat Server Terminal'), false); }catch(e){}
    if(!finished && !(currentUser && normalizeEmail(currentUser.email) === email)){
      try{
        setDeviceOwner(email);
        writeSession(email, true);
        currentUser = publicUser(Object.assign({}, user, {email: email}));
        notifyAuthChange();
      }catch(e2){}
    }
    var cu = getCurrentUser();
    if(!cu || normalizeEmail(cu.email) !== email){
      return {ok:false, code:'LOGIN_FAILED', message:L('登录失败，请稍后重试。', 'Sign-in failed — please try again.')};
    }
    return {ok:true, code:'OK', user: cu, admin: isAdmin()};
  }

  window.PZ_AUTH = {
    version: '1.2.0',
    current: getCurrentUser,
    onChange: onAuthChange,
    open: function(mode){
      if(mode === 'game' || mode === 'gameName') return openGameBind();
      return openAuth(mode === 'register' ? 'register' : 'login');
    },
    openGameBind: openGameBind,
    openGameGate: openGameGate,
    getRoster: function(){ return loadRoster(); },
    isGameBound: function(email){
      var e = email ? normalizeEmail(email) : (currentUser ? currentUser.email : '');
      if(!e) return false;
      return validateGameBinding(getGameNameForEmail(e), e).ok;
    },
    getGameName: function(email){
      if(email){ return getGameNameForEmail(email); }
      return currentUser ? (currentUser.gameName || '') : '';
    },
    getGameStats: function(email){
      var e = email || (currentUser ? currentUser.email : '');
      if(!e) return null;
      return getGameStats(e);
    },
    refreshGameStats: refreshGameStats,
    logout: logoutAuth,
    requireLogin: function(){ if(currentUser) return true; openAuth('login'); return false; },
    isAdmin: isAdmin,
    openAdmin: openAdmin,
    deviceId: getDeviceId,
    deviceOwner: readDeviceOwner,
    loginAccount: function(identifier, password){ return loginAccountWithPassword(identifier, password, 'auto'); },
    loginByCharacter: function(name, password){ return loginAccountWithPassword(name, password, 'character'); },
    loginByEmail: function(email, password){ return loginAccountWithPassword(email, password, 'email'); },
    findEmailByCharacter: function(name){ return findAccountEmailByCharacter(name); }
  };

  updateAuthUI();
  localizeFeedStatics();
  renderFeed();
  renderRosterDatalist();
  maybeEnforceGameGate();
  beginHashAlignment();
  setupMobileFabTuck();
  document.addEventListener('click', function(e){
    var tr = e.target && e.target.closest ? e.target.closest('[data-orders-trigger]') : null;
    if(!tr || window.PZShop) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    window.location.href = 'shop.html';
  }, true);
  function syncHomeEntryStates(){
    var shopEl = document.getElementById('entryShopState');
    if(shopEl){
      var sm = readShopMaintFlag();
      shopEl.textContent = sm ? L('维护中 · 可浏览', 'Maintenance · browse only') : L('营业中 · 可购买', 'Open · trading');
      shopEl.classList.toggle('is-open', !sm);
      shopEl.classList.toggle('is-maint', sm);
    }
    var stockEl = document.getElementById('entryStocksState');
    if(stockEl){
      var st = readStocksMaintFlag();
      stockEl.textContent = st ? L('维护中 · 可看行情', 'Maintenance · view only') : L('营业中 · 可交易', 'Open · trading');
      stockEl.classList.toggle('is-open', !st);
      stockEl.classList.toggle('is-maint', st);
    }
  }
  window.addEventListener('storage', function(e){
    if(!e || !e.key) return;
    if(e.key === 'pz_shop_maintenance' || e.key === 'pz_stock_maintenance') syncHomeEntryStates();
  });
})();
