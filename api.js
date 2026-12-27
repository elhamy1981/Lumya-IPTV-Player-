var Api = (function () {
  function withTimeout(p, ms) {
    return new Promise(function (res, rej) {
      var tm = setTimeout(function () { rej(new Error('timeout')); }, ms);
      p.then(function (v) { clearTimeout(tm); res(v); }, function (e) { clearTimeout(tm); rej(e); });
    });
  }
  function json(u) {
    return withTimeout(fetch(u).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }), 30000);
  }
  function text(u) {
    return withTimeout(fetch(u).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    }), 60000);
  }
  function normUrl(u) {
    u = (u || '').trim();
    if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
    return u.replace(/\/(player_api|get|panel_api)\.php.*$/i, '').replace(/\/+$/, '');
  }

  /* ---------- M3U ---------- */
  function parseM3U(txt) {
    var lines = txt.split(/\r?\n/), out = [], cur = null, n = 0, i, l, m, re, c;
    for (i = 0; i < lines.length; i++) {
      l = lines[i].trim();
      if (!l) continue;
      if (l.indexOf('#EXTINF') === 0) {
        cur = { attrs: {} };
        re = /([\w-]+)="([^"]*)"/g;
        while ((m = re.exec(l))) cur.attrs[m[1].toLowerCase()] = m[2];
        c = l.lastIndexOf(',');
        cur.name = (c > -1 ? l.slice(c + 1).trim() : '') || cur.attrs['tvg-name'] || 'Channel';
      } else if (l.charAt(0) === '#') {
        if (l.indexOf('#EXTGRP:') === 0 && cur && !cur.attrs['group-title']) cur.attrs['group-title'] = l.slice(8).trim();
      } else if (cur) {
        cur.url = l;
        out.push(finishM3U(cur, n++));
        cur = null;
      }
    }
    return out;
  }
  function finishM3U(c, n) {
    var u = c.url, sec = 'live', kind = 'live';
    if (/\/movie\//i.test(u) || /\.(mp4|mkv|avi)(\?|$)/i.test(u)) { sec = 'movies'; kind = 'movie'; }
    else if (/\/series\//i.test(u)) { sec = 'series'; kind = 'episode'; }
    return { id: n, name: c.name, icon: c.attrs['tvg-logo'] || '', cat: c.attrs['group-title'] || 'Uncategorized',
      sec: sec, kind: kind, url: u, playable: true };
  }
  function m3u(s) {
    var all = null;
    function load() {
      if (all) return Promise.resolve(all);
      return text(s.url).then(function (t) {
        if (t.indexOf('#EXTM3U') === -1 && t.indexOf('#EXTINF') === -1) throw new Error('not m3u');
        all = parseM3U(t);
        return all;
      });
    }
    return {
      auth: load,
      categories: function (sec) {
        return load().then(function (a) {
          var seen = {}, out = [];
          a.forEach(function (x) { if (x.sec === sec && !seen[x.cat]) { seen[x.cat] = 1; out.push({ id: x.cat, name: x.cat }); } });
          return out;
        });
      },
      items: function (sec, cat) {
        return load().then(function (a) {
          return a.filter(function (x) { return x.sec === sec && (!cat || cat === 'all' || x.cat === cat); });
        });
      },
      seriesInfo: function () { return Promise.resolve([]); },
      url: function (it) { return it.url; }
    };
  }

  /* ---------- Xtream Codes ---------- */
  function xtream(s) {
    var base = s.url;
    var q = 'username=' + encodeURIComponent(s.user) + '&password=' + encodeURIComponent(s.pass);
    var api = base + '/player_api.php?' + q;
    var A = { live: ['get_live_categories', 'get_live_streams'], movies: ['get_vod_categories', 'get_vod_streams'],
      series: ['get_series_categories', 'get_series'] };
    var cache = {};
    function getJ(u) {
      if (cache[u]) return Promise.resolve(cache[u]);
      return json(u).then(function (d) { cache[u] = d; return d; });
    }
    function norm(sec, x) {
      if (sec === 'live') return { id: x.stream_id, name: x.name, icon: x.stream_icon, cat: String(x.category_id), sec: sec, kind: 'live', ext: 'm3u8', playable: true };
      if (sec === 'movies') return { id: x.stream_id, name: x.name, icon: x.stream_icon, cat: String(x.category_id), sec: sec, kind: 'movie',
        ext: x.container_extension || 'mp4', rating: x.rating, playable: true };
      return { id: x.series_id, name: x.name, icon: x.cover, cat: String(x.category_id), sec: sec, kind: 'series', playable: false };
    }
    return {
      auth: function () {
        return json(api).then(function (d) {
          if (!d || !d.user_info || Number(d.user_info.auth) !== 1) throw new Error('auth');
          return d.user_info;
        });
      },
      categories: function (sec) {
        return getJ(api + '&action=' + A[sec][0]).then(function (a) {
          return (a || []).map(function (c) { return { id: String(c.category_id), name: c.category_name }; });
        });
      },
      items: function (sec, cat) {
        var u = api + '&action=' + A[sec][1] + (cat && cat !== 'all' ? '&category_id=' + encodeURIComponent(cat) : '');
        return getJ(u).then(function (a) { return (a || []).map(function (x) { return norm(sec, x); }); });
      },
      seriesInfo: function (id) {
        return getJ(api + '&action=get_series_info&series_id=' + id).then(function (d) {
          var eps = (d && d.episodes) || {}, out = [];
          Object.keys(eps).sort(function (a, b) { return a - b; }).forEach(function (sn) {
            out.push({ season: sn, episodes: eps[sn].map(function (e) {
              return { id: e.id, name: 'E' + e.episode_num + '  ' + (e.title || ''), icon: (e.info && e.info.movie_image) || '',
                kind: 'episode', sec: 'series', ext: e.container_extension || 'mp4', playable: true };
            }) });
          });
          return out;
        });
      },
      url: function (it) {
        var p = base + '/%/' + s.user + '/' + s.pass + '/' + it.id + '.' + (it.ext || 'mp4');
        return p.replace('%', it.kind === 'live' ? 'live' : it.kind === 'movie' ? 'movie' : 'series');
      }
    };
  }

  return { normUrl: normUrl, parseM3U: parseM3U, m3u: m3u, xtream: xtream };
})();
