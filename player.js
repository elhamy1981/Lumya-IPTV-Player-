/* Player: Samsung AVPlay when available (real TV), HTML5 <video> fallback (browser testing). */
var Player = (function () {
  var av = (window.webapis && window.webapis.avplay) || null;
  if (!av) { var ao = document.getElementById('avplayer'); if (ao) ao.style.display = 'none'; }
  var o = null, idx = 0, cur = 0, dur = 0, tries = 0, hideT = null, lastSave = 0, on = false, curUrl = '';
  var started = false, session = 0, away = false;
  var $ = function (s) { return document.querySelector(s); };

  function fmt(ms) {
    var s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
    s = s % 60;
    return (h ? h + ':' : '') + (h && m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function show() {
    var osd = $('#osd');
    osd.classList.add('on');
    clearTimeout(hideT);
    hideT = setTimeout(function () { osd.classList.remove('on'); }, 4000);
  }
  function ui() {
    if (!o) return;
    $('#otime').textContent = o.live ? 'LIVE' : fmt(cur) + ' / ' + fmt(dur);
    $('#obar').style.width = (dur ? Math.min(100, cur / dur * 100) : 0) + '%';
  }
  function spin(b) { $('#spin').style.display = b ? 'block' : 'none'; }
  function save(force) {
    var now = Date.now();
    if (o && started && o.onProgress && (force || now - lastSave > 10000)) {
      lastSave = now;
      o.onProgress(o.items[idx], cur, dur);
    }
  }
  function fail() {
    if (!on || !o) return;
    spin(false);
    if (o.live && tries < 1 && /\.m3u8/.test(curUrl)) { tries++; begin(curUrl.replace(/\.m3u8/, '.ts')); return; }
    $('#perr').textContent = o.err;
    $('#perr').style.display = 'block';
  }
  function halt() {
    if (av) { try { av.stop(); } catch (e) {} try { av.close(); } catch (e2) {} }
    else { var v = $('#html5'); v.pause(); v.removeAttribute('src'); v.load(); }
  }
  function begin(u) {
    var me = ++session;
    curUrl = u; cur = 0; dur = 0; started = false;
    spin(true);
    $('#perr').style.display = 'none';
    var resume = o.resume || 0;
    try {
      if (av) {
        halt();
        av.open(u);
        av.setDisplayRect(0, 0, 1920, 1080);
        av.setListener({
          onbufferingstart: function () { spin(true); },
          onbufferingcomplete: function () { spin(false); },
          oncurrentplaytime: function (ms) { if (me !== session) return; cur = ms; if (ms > 0) started = true; ui(); save(); },
          onstreamcompleted: function () { if (!o.live) next(1, true); },
          onerror: function () { if (me === session) fail(); }
        });
        av.prepareAsync(function () {
          if (me !== session || !on || away) return;
          try { dur = av.getDuration(); } catch (e) {}
          if (resume && !o.live && dur > resume + 30000) { try { av.seekTo(resume); } catch (e2) {} }
          o.resume = 0;
          av.play(); spin(false); ui();
        }, function () { if (me === session) fail(); });
      } else {
        var v = $('#html5');
        v.onwaiting = function () { spin(true); };
        v.onplaying = function () { spin(false); };
        v.onerror = fail;
        v.onended = function () { if (!o.live) next(1, true); };
        v.ontimeupdate = function () { if (!on) return; if (v.currentTime > 0) started = true; cur = v.currentTime * 1000; dur = isFinite(v.duration) ? v.duration * 1000 : 0; ui(); save(); };
        v.onloadedmetadata = function () { if (resume && !o.live) v.currentTime = resume / 1000; o.resume = 0; };
        v.src = u;
        v.play();
      }
    } catch (e) { fail(); }
  }
  function title() { $('#otitle').textContent = o.items[idx].name || ''; }
  function next(d, ended) {
    var n = idx, c = 0, len = o.items.length;
    /* PIN-protected items are skipped while locked */
    do {
      n += d;
      if (o.live) n = (n + len) % len;
      else if (n < 0 || n >= len) { if (ended) close(); return; }
      if (++c > len) return;
    } while (o.locked && o.locked(o.items[n]));
    if (n === idx) return;
    save(true);
    idx = n; tries = 0; o.resume = 0;
    title(); show();
    begin(o.urlOf(o.items[idx]));
  }
  function toggle() {
    try {
      if (av) { if (av.getState() === 'PLAYING') av.pause(); else av.play(); }
      else { var v = $('#html5'); if (v.paused) v.play(); else v.pause(); }
    } catch (e) {}
  }
  function seek(ms) {
    try {
      if (av) { if (ms > 0) av.jumpForward(ms); else av.jumpBackward(-ms); }
      else { var v = $('#html5'); v.currentTime = Math.max(0, v.currentTime + ms / 1000); }
    } catch (e) {}
  }
  function open(opts) {
    o = opts; idx = opts.index || 0; tries = 0; on = true;
    document.body.classList.add('playing');
    $('#player').classList.remove('hidden');
    $('#app').style.display = 'none';
    $('#html5').style.display = av ? 'none' : 'block';
    title(); show();
    lastSave = Date.now();
    begin(o.urlOf(o.items[idx]));
  }
  function close() {
    if (!on) return;
    save(true);
    on = false; session++; away = false;
    halt();
    document.body.classList.remove('playing');
    $('#player').classList.add('hidden');
    $('#app').style.display = '';
    var cb = o && o.onClose;
    o = null;
    if (cb) cb();
  }
  /* Home button / return to app */
  function leave() {
    if (!on || away) return;
    save(true); away = true;
    try { if (av) av.suspend(); else $('#html5').pause(); } catch (e) {}
  }
  function comeBack() {
    if (!on || !away) return;
    away = false;
    var ready = started;
    try {
      if (!ready) throw new Error('not started');
      if (av) av.restore(); else $('#html5').play();
      show();
    } catch (e) {
      if (!o.live && ready) o.resume = cur;
      begin(curUrl);
    }
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden) leave(); else comeBack(); });
  function key(e) {
    var k = e.keyCode;
    show();
    switch (k) {
      case 10009: case 27: case 8: case 413: close(); break;
      case 13: case 415: case 19: case 10252: toggle(); break;
      case 38: case 428: if (o.live) next(-1); break;
      case 40: case 427: if (o.live) next(1); break;
      case 37: case 412: if (!o.live) seek(-10000); break;
      case 39: case 417: if (!o.live) seek(10000); break;
    }
    return true;
  }
  return { open: open, close: close, key: key, active: function () { return on; } };
})();
