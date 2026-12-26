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
  /** Part of the line between two distances. */
  function cut(t, a, b) {
    var out = [at(t, a)];
    for (var i = seek(t, a) + 1; i < t.m.length && t.m[i] < b; i++) if (t.m[i] > a) out.push(t.xy[i]);
    out.push(at(t, b)); return out;
  }
  /** Stretches of similar grade, [grade in %, from, to] in metres, measured over 200 m. */
  function slopes(z, len, limits) {
    var out = [], n = Math.max(1, Math.round(len / 100)), step = len / n;
    for (var i = 0; i < n; i++) {
      var a = Math.max(0, (i - 0.5) * step), b = Math.min(len, (i + 1.5) * step), g = (height(z, len, b) - height(z, len, a)) / (b - a) * 100;
      var k = 0; limits.forEach(function (v) { if (g >= v) k++; });
      var last = out[out.length - 1];
      if (last && last[0] === k) last[2] = (i + 1) * step; else out.push([k, i * step, (i + 1) * step]);
    }
    return out;
  }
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
  /** Way a loop turns: 1 clockwise, -1 counterclockwise, 0 when it goes out and back on the same line. */
  function spin(t) {
    var k = Math.cos(t.xy[0][1] * RAD) * R * RAD, y = R * RAD, o = t.xy[0], A = 0;
    for (var i = 1; i < t.xy.length; i++) A += ((t.xy[i][0] - o[0]) * (t.xy[i - 1][1] - o[1]) - (t.xy[i - 1][0] - o[0]) * (t.xy[i][1] - o[1])) * k * y / 2;
    return Math.abs(A) < 0.02 * t.len * t.len / (4 * Math.PI) ? 0 : A > 0 ? 1 : -1;
  }
  /** Names of a course as given and turned round; null when both are the same: out and back on one line. */
  function sides(t) {
    var w = spin(t); if (w) return w > 0 ? ['Clockwise', 'Counterclockwise'] : ['Counterclockwise', 'Clockwise'];
    var same = 0, n = 100; // is every point of the way out met again on the way back, at about the same distance from the end?
    for (var i = 0; i < n; i++) for (var p = at(t, t.len / 2 * i / n), w = 0.08 * t.len, j = -w; j <= w; j += 90) if (dist(p, at(t, Math.max(0, Math.min(t.len, t.len * (1 - i / n / 2) + j)))) < 75) { same++; break; }
    if (same / n >= 0.8) return null;
    var side = function (d) { return ['North', 'East', 'South', 'West'][Math.round(bearing(at(t, 0), at(t, d)) / 90 + 4) % 4] + ' first'; }, try_ = [0.12, 0.2, 0.06];
    for (var k = 0; k < 3; k++) { var a = side(t.len * try_[k]), b = side(t.len * (1 - try_[k])); if (a !== b) return [a, b]; }
    return ['As mapped', 'Reversed'];
  }
  /** Climbs worth naming, [from, to, grade in %, metres up]: 3% or more, at least 250 m long and 12 m high. */
  function climbs(z, len) {
    var out = [], n = Math.max(2, Math.round(len / 50)), h = [];
    for (var i = 0; i <= n; i++) h.push(height(z, len, i / n * len));
    var step = len / n, a = 0;
    while (a < n) {
      if (h[a + 1] <= h[a]) { a++; continue; }
      var top = a, dip = 0; // carry on over small dips, stop once 8 m or a quarter of the climb is lost
      for (var j = a + 1; j <= n; j++) { if (h[j] > h[top]) top = j; dip = h[top] - h[j]; if (dip > Math.max(8, (h[top] - h[a]) * 0.25) || (j - top) * step > 400) break; }
      var b = top, lo = a; // trim the flat ends
      while (lo < b && (h[Math.min(b, lo + 3)] - h[lo]) / (3 * step) < 0.02) lo++;
      while (b > lo && (h[b] - h[Math.max(lo, b - 3)]) / (3 * step) < 0.02) b--;
      var up = h[b] - h[lo], l = (b - lo) * step;
      if (l >= 250 && up >= 12 && up / l >= 0.03) out.push([lo * step, b * step, up / l * 100, up]);
      a = Math.max(top, a + 1);
    }
    return out;
  }
  /** A GPX file run the other way round. The first waypoint stays the start. */
  function reverseGpx(text, name, km) {
    var pts = text.match(/<trkpt[\s\S]*?<\/trkpt>/g) || [], i = pts.length;
    text = text.replace(/<trkpt[\s\S]*?<\/trkpt>/g, function () { return pts[--i]; });
    if (km) text = text.replace(/<desc>km ([\d.]+)/g, function (_, v) { return '<desc>km ' + (+v ? Math.max(0, km - v) : 0).toFixed(1); });
    return text.replace(/(<(?:metadata|trk)>\s*<name>)([^<]*)/g, function (_, tag, was) { return tag + was + (name ? ', ' + name : ''); });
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

  return { dist: dist, bearing: bearing, decode: decode, encode: encode, track: track, at: at, upTo: upTo, cut: cut, slopes: slopes, nearest: nearest, height: height, climb: climb, bounds: bounds, spin: spin, sides: sides, climbs: climbs, reverseGpx: reverseGpx, thumb: thumb, time: time, MI: MI };
});
