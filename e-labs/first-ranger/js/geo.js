/**
 * First Ranger: route geometry. No DOM, so Node can test it.
 * Coordinates are [lon, lat]; distances are metres.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FRGeo = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var RAD = Math.PI / 180, R = 6371000, MI = 1609.344;

  function dist(a, b) {
    var s = Math.pow(Math.sin((b[1] - a[1]) * RAD / 2), 2) +
      Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.pow(Math.sin((b[0] - a[0]) * RAD / 2), 2);
    return 2 * R * Math.asin(Math.sqrt(s));
  }
  function bearing(a, b) {
    var y = Math.sin((b[0] - a[0]) * RAD) * Math.cos(b[1] * RAD);
    var x = Math.cos(a[1] * RAD) * Math.sin(b[1] * RAD) - Math.sin(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.cos((b[0] - a[0]) * RAD);
    return (Math.atan2(y, x) / RAD + 360) % 360;
  }

  /** Encoded polyline, five decimals (the Google format), as in data/<city>.json. */
  function decode(str) {
    var out = [], i = 0, la = 0, lo = 0;
    function next() {
      var b, shift = 0, v = 0;
      do { b = str.charCodeAt(i++) - 63; v |= (b & 31) << shift; shift += 5; } while (b >= 32);
      return v & 1 ? ~(v >> 1) : v >> 1;
    }
    while (i < str.length) { la += next(); lo += next(); out.push([lo / 1e5, la / 1e5]); }
    return out;
  }
  function encode(pts) {
    var out = '', la = 0, lo = 0;
    function put(v) {
      v = v < 0 ? ~(v << 1) : v << 1;
      while (v >= 32) { out += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; }
      out += String.fromCharCode(v + 63);
    }
    pts.forEach(function (p) {
      var a = Math.round(p[1] * 1e5), b = Math.round(p[0] * 1e5);
      put(a - la); put(b - lo); la = a; lo = b;
    });
    return out;
  }

  /** A line with its running distance: { xy, m, len }. */
  function track(xy) {
    var m = [0];
    for (var i = 1; i < xy.length; i++) m.push(m[i - 1] + dist(xy[i - 1], xy[i]));
    return { xy: xy, m: m, len: m[m.length - 1] };
  }
  function seek(t, d) {
    var lo = 0, hi = t.m.length - 1;
    while (hi - lo > 1) { var k = (lo + hi) >> 1; if (t.m[k] <= d) lo = k; else hi = k; }
    return lo;
  }
  /** Point at a distance along the line. */
  function at(t, d) {
    d = Math.max(0, Math.min(t.len, d));
    var i = seek(t, d), span = t.m[i + 1] - t.m[i] || 1, f = (d - t.m[i]) / span, a = t.xy[i], b = t.xy[i + 1];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  }
  /** Part of the line from the start to a distance. */
  function upTo(t, d) { var i = seek(t, Math.min(d, t.len)); return t.xy.slice(0, i + 1).concat([at(t, d)]); }
  /** Nearest place on the line: { d: distance along, off: distance away }. `near` breaks ties on out-and-backs. */
  function nearest(t, p, near) {
    var kx = Math.cos(p[1] * RAD) * R * RAD, ky = R * RAD, best = { d: 0, off: Infinity, w: Infinity };
    for (var i = 1; i < t.xy.length; i++) {
      var ax = (t.xy[i - 1][0] - p[0]) * kx, ay = (t.xy[i - 1][1] - p[1]) * ky;
      var vx = (t.xy[i][0] - p[0]) * kx - ax, vy = (t.xy[i][1] - p[1]) * ky - ay, q = vx * vx + vy * vy;
      var f = q ? Math.max(0, Math.min(1, -(ax * vx + ay * vy) / q)) : 0;
      var off = Math.hypot(ax + f * vx, ay + f * vy), d = t.m[i - 1] + f * (t.m[i] - t.m[i - 1]);
      var w = off + (near == null ? 0 : Math.min(40, Math.abs(d - near) / 200));
      if (w < best.w) best = { d: d, off: off, w: w };
    }
    return best;
  }
  /** Height at a distance from evenly spaced samples. */
  function height(z, len, d) {
    var x = Math.max(0, Math.min(1, d / len)) * (z.length - 1), i = Math.min(z.length - 2, Math.floor(x));
    return z[i] + (z[i + 1] - z[i]) * (x - i);
  }
  /** Climb with a dead band, so noise in the terrain data does not add up. */
  function climb(z, band) {
    var g = 0, r = z[0];
    z.forEach(function (v) { if (v - r >= band) { g += v - r; r = v; } else if (r - v >= band) r = v; });
    return g;
  }
  function bounds(pts) {
    return pts.reduce(function (b, p) {
      return [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])];
    }, [180, 90, -180, -90]);
  }
  /** Route outline scaled into a w x h box, for the thumbnails. */
  function thumb(pts, w, h, pad) {
    var b = bounds(pts), k = Math.cos((b[1] + b[3]) / 2 * RAD), W = (b[2] - b[0]) * k || 1e-9, H = b[3] - b[1] || 1e-9;
    var s = Math.min((w - 2 * pad) / W, (h - 2 * pad) / H), ox = (w - W * s) / 2, oy = (h - H * s) / 2, last = null, d = '';
    pts.forEach(function (p) {
      var x = Math.round((ox + (p[0] - b[0]) * k * s) * 10) / 10, y = Math.round((oy + (b[3] - p[1]) * s) * 10) / 10;
      if (last && Math.hypot(x - last[0], y - last[1]) < 0.7) return;
      d += (last ? 'L' : 'M') + x + ' ' + y; last = [x, y];
    });
    return d;
  }
  function time(min) { var h = Math.floor(min / 60), m = Math.round(min - h * 60); if (m === 60) { h++; m = 0; } return h ? h + ' h ' + (m < 10 ? '0' : '') + m : m + ' min'; }

  return { dist: dist, bearing: bearing, decode: decode, encode: encode, track: track, at: at, upTo: upTo, nearest: nearest, height: height, climb: climb, bounds: bounds, thumb: thumb, time: time, MI: MI };
});
