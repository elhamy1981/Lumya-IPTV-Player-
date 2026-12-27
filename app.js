(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var CHUNK = 120;
  var app = $('#app');
  var S = {
    lang: Store.get('lang', null), servers: Store.get('servers', []), active: Store.get('active', null),
    section: 'live', cats: [], catId: null, list: [], drawn: 0, unlocked: false, screen: '', addType: 'xtream',
    digit: null, series: null, token: 0
  };
  var provider = null, toastT = null;

  function t(k) { var d = I18N[S.lang || 'en']; return (d && d[k]) || I18N.en[k] || k; }
  function setLang(l) {
    S.lang = l; Store.set('lang', l);
    document.documentElement.lang = l; document.documentElement.dir = I18N[l].dir;
  }
  function srv() { return S.servers.filter(function (x) { return x.id === S.active; })[0] || null; }
  function kf(k) { return k + '.' + S.active; }
  function connect(s) { catNames = {}; provider = s.type === 'm3u' ? Api.m3u(s) : Api.xtream(s); }
  function toast(m) {
    var e = $('#toast'); e.textContent = m; e.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(function () { e.classList.remove('on'); }, 2500);
  }
  function pin() { return Store.get('pin', null); }
  function isAdult(n) { return /adult|xxx|porn|18\s*\+|erotic|sex|للكبار/i.test(n || ''); }
  function hiddenMap() { return Store.get(kf('hidden'), { live: [], movies: [], series: [] }); }
  function sortMode(sec) { return (Store.get('sort', {}))[sec] || 'def'; }
  function sortArr(a, sec) {
    var m = sortMode(sec);
    if (m === 'def') return a;
    a = a.slice().sort(function (x, y) { return String(x.name).toLowerCase() < String(y.name).toLowerCase() ? -1 : 1; });
    return m === 'za' ? a.reverse() : a;
  }
  function ikey(it) { return it.kind + ':' + (it.url || it.id); }
  /* Parental lock: full category names per section, hidden categories included */
  var catNames = {};
  function loadNames(list) {
    var p = provider, secs = {};
    if (!pin() || S.unlocked) return Promise.resolve();
    list.forEach(function (x) { if (x.sec && !catNames[x.sec]) secs[x.sec] = 1; });
    return Promise.all(Object.keys(secs).map(function (sec) {
      return p.categories(sec).then(function (c) {
        if (p !== provider) return;
        var m = {}; c.forEach(function (x) { m['k' + x.id] = x.name; }); catNames[sec] = m;
      }, function () {});
    }));
  }
  function isLocked(it) {
    if (!pin() || S.unlocked) return false;
    var m = catNames[it.sec];
    if (!m || it.cat == null) return true; /* unknown: ask, never play silently */
    return isAdult(m['k' + it.cat]) || isAdult(it.cat);
  }
  function compact(it) {
    return { id: it.id, name: it.name, icon: it.icon, sec: it.sec, kind: it.kind, ext: it.ext, url: it.url, playable: it.playable, cat: it.cat };
  }
  function favs() { return Store.get(kf('fav'), []); }
  function isFav(it) { var k = ikey(it); return favs().some(function (f) { return ikey(f) === k; }); }
  function toggleFav(it) {
    var k = ikey(it), a = favs(), n = a.filter(function (f) { return ikey(f) !== k; });
    if (n.length === a.length) n.unshift(compact(it));
    Store.set(kf('fav'), n);
  }
  function hist() { return Store.get(kf('hist'), []); }
  function histFor(it) { var k = ikey(it); return hist().filter(function (h) { return ikey(h.item) === k; })[0]; }
  function addHist(it, pos, dur) {
    var k = ikey(it), a = hist().filter(function (h) { return ikey(h.item) !== k; });
    a.unshift({ item: compact(it), pos: pos || 0, dur: dur || 0, t: Date.now() });
    Store.set(kf('hist'), a.slice(0, 100));
  }

  /* ---------- modal helpers ---------- */
  function openModal(html) {
    closeModal();
    var m = document.createElement('div');
    m.className = 'modal';
    m.innerHTML = '<div class="box">' + html + '</div>';
    document.body.appendChild(m);
    Nav.first();
    return m;
  }
  function closeModal() {
    var m = $('.modal');
    if (m) m.parentNode.removeChild(m);
    S.digit = null;
  }
  function confirmBox(msg, yes) {
    openModal('<h2>' + esc(msg) + '</h2><div class="btns"><div class="btn" data-f data-act="mno">' + t('cancel') +
      '</div><div class="btn pri" data-f data-act="myes">' + t('ok') + '</div></div>');
    S.yes = yes;
  }
  function askPin(title, check, done) {
    var buf = '';
    var pad = [1, 2, 3, 4, 5, 6, 7, 8, 9, 'x', 0, 'c'].map(function (d) {
      return '<div class="key" data-f data-d="' + d + '">' + (d === 'x' ? '&#9003;' : d === 'c' ? t('cancel') : d) + '</div>';
    }).join('');
    var m = openModal('<h2>' + esc(title) + '</h2><div class="dots" id="dots"></div><div class="msg" id="pmsg"></div><div class="pad">' + pad + '</div>');
    function dots() {
      var h = ''; for (var i = 0; i < 4; i++) h += '<i class="' + (i < buf.length ? 'on' : '') + '"></i>';
      $('#dots').innerHTML = h;
    }
    function press(d) {
      if (d === 'c') { closeModal(); Nav.first(); return; }
      if (d === 'x') buf = buf.slice(0, -1); else if (buf.length < 4) buf += d;
      dots();
      if (buf.length === 4) {
        var ok = check ? check(buf) : true;
        if (ok) { var v = buf; closeModal(); done(v); }
        else { buf = ''; dots(); $('#pmsg').textContent = t('wrong_pin'); }
      }
    }
    S.digit = press;
    m.onclick = function (e) { var k = e.target.closest('[data-d]'); if (k) press(k.dataset.d); };
    dots();
  }
  function guard(cb) {
    if (!pin() || S.unlocked) { cb(); return; }
    askPin(t('enter_pin'), function (p) { return p === pin(); }, function () { S.unlocked = true; cb(); });
  }

  /* ---------- screens ---------- */
  function go(name, p) {
    S.screen = name;
    app.className = 'scr-' + name;
    ({ welcome: welcome, servers: servers, add: addScreen, home: home, series: seriesScreen, settings: settings, sorthide: sortHide }[name])(p || {});
  }

  function welcome() {
    app.innerHTML = '<div class="page center"><div class="logo">LUMIO<b>TV</b></div><h1>' + t('welcome') + '</h1><p>' + t('choose_lang') +
      '</p><div class="langs">' + I18N_ORDER.map(function (l) {
        return '<div class="btn lang' + (S.lang === l ? ' sel' : '') + '" data-f data-act="lang" data-l="' + l + '">' + I18N[l].name + '</div>';
      }).join('') + '</div><div class="btn pri wide" data-f data-act="wgo">' + t('continue') + '</div></div>';
    Nav.focusSel(S.lang ? '[data-act=wgo]' : '[data-act=lang]');
  }

  function servers() {
    app.innerHTML = '<div class="page"><h1>' + t('servers') + '</h1><div class="sgrid">' +
      '<div class="scard add" data-f data-act="addsrv"><b>+</b><span>' + t('add_new') + '</span></div>' +
      S.servers.map(function (s) {
        return '<div class="scard" data-f data-act="usesrv" data-id="' + esc(s.id) + '"><b>' + esc(s.name) + '</b><small>' +
          (s.type === 'm3u' ? 'M3U' : 'Xtream') + '</small>' + (s.id === S.active ? '<em>' + t('active') + '</em>' : '') + '</div>';
      }).join('') + '</div>' + (S.servers.length ? '<div class="hint">' + t('hint_del') + '</div>' : '') + '</div>';
    Nav.first();
  }

  function addScreen() {
    var x = S.addType === 'xtream';
    app.innerHTML = '<div class="page narrow"><h1>' + t('add_server') + '</h1><div class="tabs">' +
      '<div class="btn' + (x ? ' sel' : '') + '" data-f data-act="tab" data-t="xtream">' + t('xtream') + '</div>' +
      '<div class="btn' + (!x ? ' sel' : '') + '" data-f data-act="tab" data-t="m3u">' + t('m3u') + '</div></div>' +
      '<input data-f id="f_name" placeholder="' + t('srv_name') + '">' +
      '<input data-f id="f_url" placeholder="' + t('url') + '" inputmode="url">' +
      (x ? '<input data-f id="f_user" placeholder="' + t('user') + '"><input data-f id="f_pass" type="password" placeholder="' + t('pass') + '">' : '') +
      '<div class="msg" id="amsg"></div><div class="btn pri wide" data-f data-act="doadd">' + t('add') + '</div></div>';
    Nav.first();
  }

  function doAdd() {
    var x = S.addType === 'xtream', f = function (id) { var e = $(id); return e ? e.value.trim() : ''; };
    var s = { id: 's' + Date.now(), type: S.addType, name: f('#f_name'), url: f('#f_url'), user: f('#f_user'), pass: f('#f_pass') };
    if (!s.name || !s.url || (x && (!s.user || !s.pass))) { $('#amsg').textContent = t('fields_req'); return; }
    s.url = x ? Api.normUrl(s.url) : s.url;
    $('#amsg').textContent = t('loading');
    var p = (s.type === 'm3u' ? Api.m3u(s) : Api.xtream(s));
    p.auth().then(function () {
      S.servers.push(s); Store.set('servers', S.servers);
      S.active = s.id; Store.set('active', s.id);
      connect(s); S.unlocked = false;
      go('home');
    }, function () { var m = $('#amsg'); if (m) m.textContent = t('load_err'); });
  }

  function navHtml() {
    return ['live', 'movies', 'series', 'favorites', 'history', 'settings'].map(function (s) {
      return '<div class="nav' + (s === S.section ? ' on' : '') + '" data-f data-act="sec" data-sec="' + s + '">' + t(s) + '</div>';
    }).join('');
  }

  function home() {
    app.innerHTML = '<div class="home"><nav class="side"><div class="logo sm">LUMIO<b>TV</b></div>' + navHtml() +
      '</nav><section class="main"><div class="cats" id="cats"></div><div class="items" id="items"></div></section><div class="hint foot">' + t('hint_fav') + '</div></div>';
    openSection(S.section, true);
  }

  function openSection(sec, init) {
    if (sec === 'settings') { guard(function () { go('settings'); }); return; }
    S.section = sec;
    [].forEach.call(app.querySelectorAll('.nav'), function (n) { n.classList.toggle('on', n.dataset.sec === sec); });
    var tok = ++S.token;
    if (sec === 'favorites' || sec === 'history') {
      $('#cats').innerHTML = ''; $('#cats').style.display = 'none';
      var l = sec === 'favorites' ? favs() : hist().map(function (h) { return h.item; });
      setList(l, 'live');
      if (init) Nav.focusSel('.nav.on');
      return;
    }
    $('#cats').style.display = '';
    $('#cats').innerHTML = '<div class="empty">' + t('loading') + '</div>';
    $('#items').innerHTML = '';
    provider.categories(sec).then(function (c) {
      if (tok !== S.token) return;
      var hid = hiddenMap()[sec] || [];
      c = c.filter(function (x) { return hid.indexOf(x.id) === -1; });
      S.cats = sortArr(c, sec);
      var h = '<div class="cat" data-f data-act="search">&#128269; ' + t('search') + '</div><div class="cat" data-f data-act="cat" data-id="all">' + t('all') + '</div>';
      h += S.cats.map(function (x) {
        var lk = pin() && isAdult(x.name);
        return '<div class="cat" data-f data-act="cat" data-id="' + esc(x.id) + '">' + esc(x.name) + (lk ? ' <span class="lk">&#128274;</span>' : '') + '</div>';
      }).join('');
      $('#cats').innerHTML = h;
      var open1 = S.cats.filter(function (x) { return !pin() || S.unlocked || !isAdult(x.name); })[0];
      loadCat(open1 ? open1.id : 'all');
      if (init) Nav.focusSel('.nav.on');
    }, function () { if (tok === S.token) $('#cats').innerHTML = '<div class="empty">' + t('load_err') + '</div>'; });
  }

  function loadCat(id) {
    var sec = S.section, tok = ++S.token;
    S.catId = id;
    [].forEach.call(app.querySelectorAll('.cat'), function (c) { c.classList.toggle('on', c.dataset.id === id); });
    $('#items').innerHTML = '<div class="empty">' + t('loading') + '</div>';
    provider.items(sec, id).then(function (a) {
      if (tok !== S.token) return;
      setList(sortArr(a, sec), sec);
    }, function () { if (tok === S.token) $('#items').innerHTML = '<div class="empty">' + t('load_err') + '</div>'; });
  }

  function setList(a, sec) {
    S.list = a; S.drawn = 0;
    var box = $('#items');
    box.className = 'items ' + (sec === 'live' || S.section === 'live' ? 'rows' : 'cards');
    if (S.section === 'favorites' || S.section === 'history') box.className = 'items rows';
    box.innerHTML = '';
    if (!a.length) { box.innerHTML = '<div class="empty">' + t('empty') + '</div>'; return; }
    drawMore();
  }

  function drawMore() {
    var box = $('#items'), end = Math.min(S.list.length, S.drawn + CHUNK), h = '', i, it;
    var rows = box.classList.contains('rows');
    for (i = S.drawn; i < end; i++) {
      it = S.list[i];
      var img = it.icon ? '<img src="' + esc(it.icon) + '" onerror="this.style.visibility=\'hidden\'">' : '<img style="visibility:hidden">';
      if (rows) {
        h += '<div class="row" data-f data-act="item" data-i="' + i + '">' + img + '<span>' + esc(it.name) + '</span>' +
          (isFav(it) ? '<i class="star">&#9733;</i>' : '') + '</div>';
      } else {
        h += '<div class="card" data-f data-act="item" data-i="' + i + '"><div class="poster" style="background-image:url(\'' + esc(it.icon || '') + '\')"></div><span>' + esc(it.name) + '</span>' +
          (isFav(it) ? '<i class="star">&#9733;</i>' : '') + '</div>';
      }
    }
    box.insertAdjacentHTML('beforeend', h);
    S.drawn = end;
  }

  Nav.onFocus = function (el) {
    if (S.screen === 'home' && el.dataset.i && +el.dataset.i > S.drawn - 25 && S.drawn < S.list.length) drawMore();
  };

  function playItem(it, list, i) {
    var live = it.kind === 'live', resume = 0;
    if (!live) { var h = histFor(it); if (h && h.pos > 15000) resume = h.pos; }
    /* Favorites/History mix channels, films and episodes: step only through the same kind */
    list = list.filter(function (x) { return x.kind === it.kind; });
    i = list.indexOf(it);
    addHist(it, resume, 0);
    Player.open({
      items: list, index: i, live: live, resume: resume, err: t('play_err'), locked: isLocked,
      urlOf: function (x) { return provider.url(x); },
      onProgress: function (x, pos, dur) { addHist(x, pos, dur); },
      onClose: function () {
        if (S.screen === 'home' && (S.section === 'history')) openSection('history');
        Nav.valid() ? Nav.focus(Nav.cur) : Nav.first();
      }
    });
  }

  function openItem(i) {
    var it = S.list[i];
    if (!it) return;
    var list = S.list, tok = S.token;
    var go2 = function () {
      if (it.playable === false) { openSeries(it); return; }
      playItem(it, list, i);
    };
    loadNames(list).then(function () {
      if (tok !== S.token || S.screen !== 'home' || Player.active()) return;
      if (isLocked(it)) guard(go2); else go2();
    });
  }

  function openSeries(it) {
    S.series = { item: it, seasons: [], si: 0 };
    go('series');
  }
  function seriesScreen() {
    app.innerHTML = '<div class="page"><h1>' + esc(S.series.item.name) + '</h1><div class="empty">' + t('loading') + '</div></div>';
    provider.seriesInfo(S.series.item.id).then(function (ss) {
      ss.forEach(function (x) { x.episodes.forEach(function (e) { e.cat = S.series.item.cat; }); });
      S.series.seasons = ss;
      drawSeries();
    }, function () { app.innerHTML = '<div class="page"><h1>' + esc(S.series.item.name) + '</h1><div class="empty">' + t('load_err') + '</div></div>'; });
  }
  function drawSeries() {
    var s = S.series, cur = s.seasons[s.si];
    if (!cur) { app.innerHTML = '<div class="page"><h1>' + esc(s.item.name) + '</h1><div class="empty">' + t('empty') + '</div></div>'; return; }
    app.innerHTML = '<div class="page"><h1>' + esc(s.item.name) + '</h1><div class="split"><div class="cats">' +
      s.seasons.map(function (x, i) {
        return '<div class="cat' + (i === s.si ? ' on' : '') + '" data-f data-act="season" data-i="' + i + '">' + t('season') + ' ' + esc(x.season) + '</div>';
      }).join('') + '</div><div class="items rows">' +
      cur.episodes.map(function (e, i) {
        return '<div class="row" data-f data-act="ep" data-i="' + i + '"><span>' + esc(e.name) + '</span></div>';
      }).join('') + '</div></div></div>';
    Nav.focusSel('[data-act=ep]');
  }

  function settings() {
    var has = !!pin();
    app.innerHTML = '<div class="page narrow"><h1>' + t('settings') + '</h1>' +
      '<div class="srow" data-f data-act="pin"><b>' + t('parental') + '</b><span>' + (has ? t('change_pin') : t('set_pin')) + ' - ' + (has ? t('pin_on') : t('pin_off')) + '</span></div>' +
      (has ? '<div class="srow" data-f data-act="rmpin"><b>' + t('remove_pin') + '</b><span>' + t('adult_note') + '</span></div>' : '') +
      '<div class="srow" data-f data-act="sorthide"><b>' + t('sort_hide') + '</b></div>' +
      '<div class="srow" data-f data-act="clrhist"><b>' + t('clear_history') + '</b></div>' +
      '<div class="srow" data-f data-act="lang2"><b>' + t('language') + '</b><span>' + I18N[S.lang].name + '</span></div>' +
      '<div class="srow" data-f data-act="chsrv"><b>' + t('change_server') + '</b></div>' +
      '<div class="btn wide" data-f data-act="backhome">' + t('home_back') + '</div></div>';
    Nav.first();
  }

  var shTab = 'live';
  function sortHide() {
    var tok = ++S.token;
    var modes = { def: t('s_def'), az: t('s_az'), za: t('s_za') };
    app.innerHTML = '<div class="page"><h1>' + t('sort_hide') + '</h1><div class="tabs">' +
      ['live', 'movies', 'series'].map(function (s) {
        return '<div class="btn' + (s === shTab ? ' sel' : '') + '" data-f data-act="shtab" data-s="' + s + '">' + t(s) + '</div>';
      }).join('') + '<div class="btn" data-f data-act="shsort">' + t('sort') + ': ' + modes[sortMode(shTab)] + '</div></div>' +
      '<div class="items rows" id="shlist"><div class="empty">' + t('loading') + '</div></div></div>';
    Nav.focusSel('[data-act=shtab]');
    provider.categories(shTab).then(function (c) {
      if (tok !== S.token) return;
      var hid = hiddenMap()[shTab] || [];
      $('#shlist').innerHTML = c.map(function (x) {
        var h = hid.indexOf(x.id) !== -1;
        return '<div class="row' + (h ? ' off' : '') + '" data-f data-act="shcat" data-id="' + esc(x.id) + '"><span>' + esc(x.name) + '</span><em>' + (h ? t('hidden') : '') + '</em></div>';
      }).join('') || '<div class="empty">' + t('empty') + '</div>';
    }, function () { $('#shlist').innerHTML = '<div class="empty">' + t('load_err') + '</div>'; });
  }

  /* ---------- clicks ---------- */
  function langModal() {
    openModal('<h2>' + t('language') + '</h2><div class="langs">' + I18N_ORDER.map(function (l) {
      return '<div class="btn lang' + (S.lang === l ? ' sel' : '') + '" data-f data-act="setlang" data-l="' + l + '">' + I18N[l].name + '</div>';
    }).join('') + '</div>');
  }
  function searchModal() {
    openModal('<h2>' + t('search') + '</h2><input data-f id="q" placeholder="' + t('search') + '"><div class="btns"><div class="btn" data-f data-act="mno">' + t('cancel') +
      '</div><div class="btn pri" data-f data-act="dosearch">' + t('search') + '</div></div>');
  }
  function doSearch() {
    var q = ($('#q').value || '').trim().toLowerCase();
    closeModal();
    if (!q) return;
    var sec = S.section, tok = ++S.token;
    $('#items').innerHTML = '<div class="empty">' + t('loading') + '</div>';
    provider.items(sec, 'all').then(function (a) {
      if (tok !== S.token) return;
      setList(a.filter(function (x) { return String(x.name).toLowerCase().indexOf(q) !== -1; }).slice(0, 500), sec);
      Nav.focusSel('#items [data-f]');
    }, function () { $('#items').innerHTML = '<div class="empty">' + t('load_err') + '</div>'; });
  }
  function useServer(id) {
    S.active = id; Store.set('active', id);
    S.unlocked = false;
    connect(srv());
    go('home');
  }
  function toSettingsAfter() { go('settings'); }

  document.addEventListener('click', function (e) {
    var a = e.target.closest('[data-act]');
    if (!a) return;
    var d = a.dataset, act = d.act;
    switch (act) {
      case 'lang': setLang(d.l); welcome(); break;
      case 'wgo':
        if (!S.lang) setLang('en');
        if (S.active && srv()) { connect(srv()); go('home'); } else go(S.servers.length ? 'servers' : 'add');
        break;
      case 'addsrv': go('add'); break;
      case 'tab': S.addType = d.t; addScreen(); Nav.focusSel('[data-act=tab][data-t=' + d.t + ']'); break;
      case 'doadd': doAdd(); break;
      case 'usesrv': useServer(d.id); break;
      case 'sec': openSection(d.sec); break;
      case 'cat':
        var c = S.cats.filter(function (x) { return x.id === d.id; })[0];
        if (c && pin() && !S.unlocked && isAdult(c.name)) guard(function () { loadCat(d.id); }); else loadCat(d.id);
        break;
      case 'search': searchModal(); break;
      case 'dosearch': doSearch(); break;
      case 'mno': closeModal(); Nav.first(); break;
      case 'myes': var fn = S.yes; closeModal(); Nav.first(); if (fn) fn(); break;
      case 'item': openItem(+d.i); break;
      case 'season': S.series.si = +d.i; drawSeries(); break;
      case 'ep':
        var eps = S.series.seasons[S.series.si].episodes;
        playItem(eps[+d.i], eps, +d.i);
        break;
      case 'pin':
        askPin(t('new_pin'), null, function (p1) {
          Store.set('pin', p1); S.unlocked = true; toast(t('saved')); settings();
        });
        break;
      case 'rmpin': Store.del('pin'); toast(t('saved')); settings(); break;
      case 'sorthide': go('sorthide'); break;
      case 'shtab': shTab = d.s; sortHide(); break;
      case 'shsort':
        var o = Store.get('sort', {}), cur = o[shTab] || 'def';
        o[shTab] = cur === 'def' ? 'az' : cur === 'az' ? 'za' : 'def';
        Store.set('sort', o); sortHide(); Nav.focusSel('[data-act=shsort]');
        break;
      case 'shcat':
        var hm = hiddenMap(), arr = hm[shTab] || [], ix = arr.indexOf(d.id);
        if (ix === -1) arr.push(d.id); else arr.splice(ix, 1);
        hm[shTab] = arr; Store.set(kf('hidden'), hm);
        a.classList.toggle('off'); a.querySelector('em').textContent = ix === -1 ? t('hidden') : '';
        break;
      case 'clrhist': confirmBox(t('clear_confirm'), function () { Store.del(kf('hist')); toast(t('cleared')); }); break;
      case 'lang2': langModal(); break;
      case 'setlang': setLang(d.l); closeModal(); settings(); break;
      case 'chsrv': go('servers'); break;
      case 'backhome': go('home'); break;
    }
  });

  /* ---------- keys ---------- */
  function back() {
    if ($('.modal')) { closeModal(); Nav.first(); return; }
    switch (S.screen) {
      case 'home':
        if (S.section !== 'live') { openSection('live'); Nav.focusSel('.nav.on'); }
        else exitApp();
        break;
      case 'series': go('home'); break;
      case 'sorthide': go('settings'); break;
      case 'settings': go('home'); break;
      case 'add': go(S.servers.length ? 'servers' : 'welcome'); break;
      case 'servers': if (srv()) go('home'); else exitApp(); break;
      default: exitApp();
    }
  }
  function exitApp() { try { tizen.application.getCurrentApplication().exit(); } catch (e) {} }

  document.addEventListener('keydown', function (e) {
    var k = e.keyCode;
    if (Player.active()) { Player.key(e); e.preventDefault(); return; }
    var ae = document.activeElement;
    if (ae && ae.tagName === 'INPUT') {
      if (k === 13 || k === 65376 || k === 65385 || k === 10009 || k === 27) { ae.blur(); e.preventDefault(); return; }
      if (k === 38 || k === 40) ae.blur(); else return;
    }
    if (S.digit && k >= 48 && k <= 57) { S.digit(String(k - 48)); return; }
    switch (k) {
      case 37: Nav.move('left'); e.preventDefault(); break;
      case 39: Nav.move('right'); e.preventDefault(); break;
      case 38: Nav.move('up'); e.preventDefault(); break;
      case 40: Nav.move('down'); e.preventDefault(); break;
      case 13:
        if (!Nav.valid()) { Nav.first(); break; }
        if (Nav.cur.tagName === 'INPUT') Nav.cur.focus(); else Nav.cur.click();
        e.preventDefault();
        break;
      case 10009: case 27: case 8: back(); e.preventDefault(); break;
      case 405: /* yellow: favorite */
        if (S.screen === 'home' && Nav.valid() && Nav.cur.dataset.act === 'item') {
          var it = S.list[+Nav.cur.dataset.i];
          if (it) {
            toggleFav(it);
            var i = +Nav.cur.dataset.i;
            if (S.section === 'favorites') { openSection('favorites'); Nav.focusSel('#items [data-f]'); }
            else { var star = Nav.cur.querySelector('.star'); if (star) star.parentNode.removeChild(star); else Nav.cur.insertAdjacentHTML('beforeend', '<i class="star">&#9733;</i>'); }
            toast(t('saved'));
          }
        }
        break;
      case 403: /* red: delete server */
        if (S.screen === 'servers' && Nav.valid() && Nav.cur.dataset.act === 'usesrv') {
          var id = Nav.cur.dataset.id;
          confirmBox(t('del_confirm'), function () {
            S.servers = S.servers.filter(function (x) { return x.id !== id; });
            Store.set('servers', S.servers);
            if (S.active === id) { S.active = null; Store.del('active'); }
            servers();
          });
        }
        break;
    }
  });

  /* ---------- boot ---------- */
  try {
    ['MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaStop', 'MediaFastForward', 'MediaRewind', 'ChannelUp', 'ChannelDown',
      'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue',
      '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].forEach(function (k) { tizen.tvinputdevice.registerKey(k); });
  } catch (e) {}
  I18N.en.home_back = 'Back'; I18N.ar.home_back = 'رجوع'; I18N.de.home_back = 'Zurück'; I18N.es.home_back = 'Volver';
  if (S.lang) setLang(S.lang);
  if (S.lang && S.active && srv()) { connect(srv()); go('home'); } else go('welcome');
})();
