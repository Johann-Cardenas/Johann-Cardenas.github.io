/**
 * First Ranger: where the sun is, and the shadows buildings throw on the ground.
 * The position follows the usual low-precision solar formulas (good to about 0.1 degree).
 * sun() and hull() have no DOM, so Node can test them.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FRSky = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var RAD = Math.PI / 180, TILT = 23.4397 * RAD;

  /** Direction (degrees clockwise from north) and height (degrees) of the sun. */
  function sun(date, lat, lng) {
    var d = date / 864e5 - 10957.5, M = (357.5291 + 0.98560028 * d) * RAD;
    var L = M + (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M) + 102.9372 + 180) * RAD;
    var dec = Math.asin(Math.sin(TILT) * Math.sin(L)), ra = Math.atan2(Math.sin(L) * Math.cos(TILT), Math.cos(L));
    var H = (280.16 + 360.9856235 * d + lng) * RAD - ra, p = lat * RAD;
    return {
      az: (Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(p) - Math.tan(dec) * Math.cos(p)) / RAD + 540) % 360,
      alt: Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(H)) / RAD
    };
  }
  var zones = {}; // one formatter per zone: making them is slow
  /** Milliseconds a time zone is ahead of UTC at a moment. */
  function ahead(date, zone) {
    var p = {}; (zones[zone] || (zones[zone] = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }))).formatToParts(date).forEach(function (x) { p[x.type] = +x.value; });
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(date / 6e4) * 6e4;
  }
  /** Today in a city at a local clock time, in hours. */
  function clock(zone, hour, now) {
    now = now || Date.now(); var off = ahead(now, zone), day = Math.floor((now + off) / 864e5) * 864e5;
    return day + hour * 36e5 - ahead(day + hour * 36e5 - off, zone);
  }
  function hourNow(zone, now) { now = now || Date.now(); return ((now + ahead(now, zone)) % 864e5) / 36e5; }

  /** Smallest convex outline around points (Andrew's monotone chain). */
  function hull(pts) {
    var p = pts.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }), side = function (o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); };
    function half(list) { var h = []; list.forEach(function (v) { while (h.length > 1 && side(h[h.length - 2], h[h.length - 1], v) <= 0) h.pop(); h.push(v); }); h.pop(); return h; }
    return p.length < 4 ? p : half(p).concat(half(p.reverse()));
  }
  function mx(lng) { return (lng + 180) / 360; }
  function my(lat) { return 0.5 - Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2)) / (2 * Math.PI); }
  function lat(y) { return (2 * Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) - Math.PI / 2) / RAD; }

  /**
   * Paints the shadows of building outlines on a canvas that covers `half` metres around a point.
   * Returns the corners of the canvas for the map. `list`: [{ h, base, rings }] in lon, lat.
   */
  function paint(canvas, list, at, half, s, dark) {
    var N = canvas.width, per = 1 / (40075016.7 * Math.cos(at[1] * RAD)), cx = mx(at[0]), cy = my(at[1]), w = half * per, tone = dark ? '#000' : '#1f3044';
    var px = function (p) { return [(mx(p[0]) - cx + w) / (2 * w) * N, (my(p[1]) - cy + w) / (2 * w) * N]; }, m = N / (2 * half);
    var up = Math.max(4, s.alt), reach = 1 / Math.tan(up * RAD), dx = -Math.sin(s.az * RAD) * reach * m, dy = Math.cos(s.az * RAD) * reach * m;
    // outlines are filled sharp on a second canvas and softened once, when copied
    var raw = canvas.raw || (canvas.raw = document.createElement('canvas')), out = canvas.getContext('2d'); raw.width = raw.height = N; var x = raw.getContext('2d');
    out.clearRect(0, 0, N, N);
    function ring(p) { p.forEach(function (v, i) { if (i) x.lineTo(v[0], v[1]); else x.moveTo(v[0], v[1]); }); x.closePath(); }
    function fill(p) { x.beginPath(); ring(p); x.fill(); }
    function copy(soft, alpha) { if ('filter' in out) out.filter = 'blur(' + (soft * m).toFixed(1) + 'px)'; out.globalAlpha = alpha; out.drawImage(raw, 0, 0); out.globalAlpha = 1; if ('filter' in out) out.filter = 'none'; }
    list.forEach(function (b) { b.px = b.rings.map(function (r) { return r.map(px); }); });
    x.fillStyle = tone;
    if (s.alt > 0) {
      list.forEach(function (b) {
        var len = Math.min(b.h, 420), ax = dx * len, ay = dy * len, far = 900 * m / Math.max(1, Math.hypot(ax, ay)); if (far < 1) { ax *= far; ay *= far; }
        b.px.forEach(function (p) {
          var q = p.map(function (v) { return [v[0] + ax, v[1] + ay]; });
          // small outlines: one convex shape; larger ones edge by edge, so courts and wings stay open
          if (p.length < 9) return fill(hull(p.concat(q)));
          fill(p); fill(q); for (var i = 1; i < p.length; i++) fill([p[i - 1], p[i], q[i], q[i - 1]]);
        });
      });
      copy(1.2, 1); x.clearRect(0, 0, N, N);
    }
    // soft contact shade around every building
    list.forEach(function (b) { b.px.forEach(fill); }); copy(5, 0.55);
    var W = (cx - w) * 360 - 180, E = (cx + w) * 360 - 180, n = lat(cy - w), so = lat(cy + w);
    return [[W, n], [E, n], [E, so], [W, so]];
  }
  return { sun: sun, clock: clock, hourNow: hourNow, hull: hull, paint: paint };
});
