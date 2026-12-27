/* Spatial D-pad navigation. Any element with data-f is focusable. */
var Nav = (function () {
  var cur = null;
  var N = { cur: null, onFocus: null };

  function scope() { return document.querySelector('.modal') || document.getElementById('app'); }
  function list() {
    return [].slice.call(scope().querySelectorAll('[data-f]')).filter(function (e) { return e.offsetParent !== null; });
  }
  function focus(el) {
    if (!el) return;
    if (cur && cur.classList) cur.classList.remove('focus');
    cur = el; N.cur = el;
    el.classList.add('focus');
    if (el.scrollIntoViewIfNeeded) el.scrollIntoViewIfNeeded(false); else if (el.scrollIntoView) el.scrollIntoView(false);
    if (N.onFocus) N.onFocus(el);
  }
  function first() { var l = list(); if (l.length) focus(l[0]); }
  function valid() { return cur && document.body.contains(cur) && scope().contains(cur); }
  function move(dir) {
    if (!valid()) { first(); return; }
    var r = cur.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    var best = null, bs = 1e12;
    list().forEach(function (e) {
      if (e === cur) return;
      var b = e.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2, p, q;
      if (dir === 'left') { p = cx - x; q = Math.abs(cy - y); }
      else if (dir === 'right') { p = x - cx; q = Math.abs(cy - y); }
      else if (dir === 'up') { p = cy - y; q = Math.abs(cx - x); }
      else { p = y - cy; q = Math.abs(cx - x); }
      if (p <= 2) return;
      var s = p + q * 2.5;
      if (s < bs) { bs = s; best = e; }
    });
    if (best) focus(best);
  }
  N.focus = focus; N.first = first; N.move = move; N.valid = valid;
  N.focusSel = function (sel) { var e = scope().querySelector(sel); if (e) focus(e); else first(); };
  return N;
})();
