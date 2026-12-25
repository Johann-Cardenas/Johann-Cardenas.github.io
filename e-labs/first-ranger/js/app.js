/**
 * First Ranger: running routes by US city on one interactive map.
 *
 * data/cities.json lists the cities and a summary of every route; data/<city>.json
 * holds the lines, heights and stops, loaded when a city opens. Both, and gpx/, are
 * written by tools/build.mjs. The address (#city/route) is the whole view state.
 */
(function () {
  'use strict';
  var G = window.FRGeo, WB = window.Workbench;
  var $ = function (s) { return document.querySelector(s); };
  var LIGHT = ['#c8410b', '#1d56d8', '#04795a', '#7a35e0', '#be185d', '#8a6100'];
  var DARK = ['#ff8a4c', '#6ea2ff', '#35cf9b', '#b59bff', '#ff7ab2', '#e3b341'];
  // 8 and 13 km are close to 5 and 8 miles
  var BANDS = [[0, 99, 'All', 'All'], [0, 8.05, 'Under 8', 'Under 5'], [8.05, 12.9, '8 to 13', '5 to 8'], [12.9, 99, 'Over 13', 'Over 8']];
  var SITE = 'https://www.johanncardenas.com/e-labs/first-ranger/';
  var KEY = 'first-ranger';
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)');

  var S = { index: null, city: null, route: null, unit: 'km', pace: 6, band: 0, tilt: false, wc: false, q: '', fly: 0 };
  var cache = {}, map = null, ready = false, markers = [], runner = null, fromHash = false, chart = null;
  try { var kept = JSON.parse(localStorage.getItem(KEY) || '{}'); if (kept.unit === 'mi') S.unit = 'mi'; if (kept.pace >= 3.5 && kept.pace <= 9) S.pace = kept.pace; } catch (e) { /* session only */ }
  function keep() { try { localStorage.setItem(KEY, JSON.stringify({ unit: S.unit, pace: S.pace })); } catch (e) { /* session only */ } }

  /* ---------- words and numbers ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function dark() { return document.documentElement.getAttribute('data-theme') === 'dark'; }
  function color(i) { return (dark() ? DARK : LIGHT)[i % 6]; }
  function num(km, unitless) { var v = S.unit === 'mi' ? km * 1000 / G.MI : km; return v.toFixed(1) + (unitless ? '' : ' ' + S.unit); }
  function high(m) { return S.unit === 'mi' ? Math.round(m * 3.28084 / 10) * 10 + ' ft' : Math.round(m / 5) * 5 + ' m'; }
  function paceText() { var p = S.unit === 'mi' ? S.pace * 1.609344 : S.pace, m = Math.floor(p), s = Math.round((p - m) * 60); if (s === 60) { m++; s = 0; } return m + ':' + (s < 10 ? '0' : '') + s + ' /' + S.unit; }
  function shown() { return S.city.routes.filter(function (r) { return r.km >= BANDS[S.band][0] && r.km < BANDS[S.band][1]; }); }
  function gpx(r) { return 'gpx/' + r.file; }
  var ICON = {
    down: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.500v7.500M4.800 7L8 10.200 11.200 7M3 13h10" fill="none"/></svg>',
    back: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.500L5.500 8l4.500 4.500" fill="none"/></svg>'
  };

  /* ---------- the map ---------- */
  function fc(list) { return { type: 'FeatureCollection', features: list }; }
  function lines() {
    if (!S.city) return fc([]);
    var list = S.route ? S.city.routes : shown(), n = list.length;
    return fc(list.map(function (r, k) {
      return { type: 'Feature', id: r.i, properties: { i: r.i, c: color(r.i), on: S.route ? (S.route === r ? 2 : 0) : 1, off: S.route ? 0 : (k - (n - 1) / 2) * 3.4 }, geometry: { type: 'LineString', coordinates: r.t.xy } };
    }).sort(function (a, b) { return a.properties.on - b.properties.on; }));
  }
  function ticks() {
    if (!S.route) return fc([]);
    var out = [], step = S.unit === 'mi' ? G.MI : 1000, n = Math.floor(S.route.t.len / step - 0.15);
    for (var k = 1; k <= n; k++) out.push({ type: 'Feature', properties: { t: String(k) }, geometry: { type: 'Point', coordinates: G.at(S.route.t, k * step) } });
    return fc(out);
  }
  function taps() {
    if (!S.city || !S.wc) return fc([]);
    var seen = {}, out = [];
    (S.route ? [S.route] : shown()).forEach(function (r) {
      r.wc.forEach(function (w) { var k = w[0] + w[1] + w[2]; if (seen[k]) return; seen[k] = 1; out.push({ type: 'Feature', properties: { k: w[0] === 't' ? 'WC' : 'W' }, geometry: { type: 'Point', coordinates: [w[2], w[1]] } }); });
    });
    return fc(out);
  }
  function dots() { return fc(S.index.cities.map(function (c, i) { return { type: 'Feature', id: i, properties: { id: c.id, name: c.name, n: c.routes.length, side: c.side || 'left' }, geometry: { type: 'Point', coordinates: c.c } }; })); }

  function arrow() {
    var s = 30, c = document.createElement('canvas'); c.width = c.height = s;
    var x = c.getContext('2d'); x.lineWidth = 4.4; x.lineCap = x.lineJoin = 'round'; x.strokeStyle = '#fff';
    x.beginPath(); x.moveTo(11, 7.5); x.lineTo(19, 15); x.lineTo(11, 22.5); x.stroke();
    return x.getImageData(0, 0, s, s);
  }
  function overlay() {
    var c = dark() ? window.FRStyle.DARK : window.FRStyle.LIGHT, halo = dark() ? '#0d1115' : '#ffffff';
    if (!map.hasImage('arrow')) map.addImage('arrow', arrow(), { pixelRatio: 2 });
    var src = { routes: lines(), ticks: ticks(), taps: taps(), dots: dots(), done: fc([]) };
    Object.keys(src).forEach(function (k) { if (!map.getSource(k)) map.addSource(k, { type: 'geojson', data: src[k] }); });
    var join = { 'line-cap': 'round', 'line-join': 'round' };
    var wide = function (a, b, d) { return ['interpolate', ['linear'], ['zoom'], 9, a, 13, b, 17, d]; };
    var on = function (a, b, d) { return ['match', ['get', 'on'], 2, a, 1, b, d]; };
    var before = 't-water';
    map.addLayer({ id: 'r-case', type: 'line', source: 'routes', layout: join, paint: { 'line-color': halo, 'line-offset': ['get', 'off'], 'line-opacity': on(1, 0.9, 0.35), 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 3.4, 13, on(9, 6, 4), 17, on(15, 10, 7)] } }, before);
    map.addLayer({ id: 'r-line', type: 'line', source: 'routes', layout: join, paint: { 'line-color': ['get', 'c'], 'line-offset': ['get', 'off'], 'line-opacity': on(1, 0.95, 0.32), 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 2, 13, on(5.5, 3.2, 2), 17, on(10, 6, 4)] } }, before);
    map.addLayer({ id: 'r-done', type: 'line', source: 'done', layout: join, paint: { 'line-color': dark() ? '#ffffff' : '#17212b', 'line-opacity': 0.55, 'line-width': wide(1, 2, 4) } }, before);
    map.addLayer({ id: 'r-arrow', type: 'symbol', source: 'routes', filter: ['==', ['get', 'on'], 2], minzoom: 11.5, layout: { 'symbol-placement': 'line', 'symbol-spacing': 92, 'icon-image': 'arrow', 'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.5, 16, 0.9], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-rotation-alignment': 'map' } }, before);
    map.addLayer({ id: 'r-hit', type: 'line', source: 'routes', layout: join, paint: { 'line-color': '#000', 'line-opacity': 0.001, 'line-offset': ['get', 'off'], 'line-width': 20 } });
    map.addLayer({ id: 'w-dot', type: 'circle', source: 'taps', minzoom: 11, paint: { 'circle-color': ['match', ['get', 'k'], 'W', dark() ? '#2f86b5' : '#2477a8', dark() ? '#5d6b7a' : '#5b6876'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 3, 14, 8], 'circle-stroke-color': halo, 'circle-stroke-width': 1.5 } });
    map.addLayer({ id: 'w-txt', type: 'symbol', source: 'taps', minzoom: 13.2, layout: { 'text-field': ['get', 'k'], 'text-font': ['Noto Sans Bold'], 'text-size': 8.5, 'text-allow-overlap': true }, paint: { 'text-color': '#fff' } });
    map.addLayer({ id: 'k-txt', type: 'symbol', source: 'ticks', minzoom: 10.5, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-offset': [0, -1.05], 'text-padding': 1 }, paint: { 'text-color': S.route ? color(S.route.i) : '#000', 'text-halo-color': halo, 'text-halo-width': 2 } });
    map.addLayer({ id: 'k-dot', type: 'circle', source: 'ticks', minzoom: 10.5, paint: { 'circle-radius': 2.6, 'circle-color': halo, 'circle-stroke-width': 1.2, 'circle-stroke-color': S.route ? color(S.route.i) : '#000' } });
    map.addLayer({ id: 'c-dot', type: 'circle', source: 'dots', maxzoom: 8, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, ['case', ['boolean', ['feature-state', 'hot'], false], 9, 7], 3.3, ['case', ['boolean', ['feature-state', 'hot'], false], 13, 10]], 'circle-color': dark() ? '#22d3d1' : '#0b7675', 'circle-stroke-color': halo, 'circle-stroke-width': 2.5 } });
    map.addLayer({ id: 'c-num', type: 'symbol', source: 'dots', maxzoom: 8, layout: { 'text-field': ['to-string', ['get', 'n']], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 2, 8.5, 3.3, 11], 'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { 'text-color': dark() ? '#06201f' : '#fff' } });
    map.addLayer({ id: 'c-txt', type: 'symbol', source: 'dots', maxzoom: 8, layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 2, 11, 3.3, 12.5], 'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 1.15, 'text-justify': 'auto', 'text-max-width': 9 }, paint: { 'text-color': c.ink, 'text-halo-color': c.halo, 'text-halo-width': 1.8 } });
    tiltLayers();
  }
  function tiltLayers() { if (map.getLayer('build3')) map.setLayoutProperty('build3', 'visibility', S.tilt ? 'visible' : 'none'); }
  function set(id, data) { var s = map && map.getSource && map.getSource(id); if (s) s.setData(data); }
  function repaint() {
    if (!ready) return;
    set('routes', lines()); set('ticks', ticks()); set('taps', taps()); set('done', fc([]));
    if (S.route && map.getLayer('k-txt')) { map.setPaintProperty('k-txt', 'text-color', color(S.route.i)); map.setPaintProperty('k-dot', 'circle-stroke-color', color(S.route.i)); }
    var inCity = !!S.city;
    ['c-dot', 'c-num', 'c-txt'].forEach(function (l) { if (map.getLayer(l)) map.setLayoutProperty(l, 'visibility', inCity ? 'none' : 'visible'); });
    pins();
  }
  /* numbered stops of the selected route, or the shared starts of a city */
  function pins() {
    markers.forEach(function (m) { m.remove(); }); markers = [];
    if (!S.city) return;
    if (S.route) {
      S.route.stops.forEach(function (s, k) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'fr-pin' + (k ? '' : ' is-start'); b.style.setProperty('--c', color(S.route.i));
        b.textContent = k + 1; b.title = s.n; b.setAttribute('aria-label', 'Stop ' + (k + 1) + ', ' + s.n);
        b.addEventListener('click', function (e) { e.stopPropagation(); toStop(k, true); });
        markers.push(new maplibregl.Marker({ element: b }).setLngLat([s.ll[1], s.ll[0]]).addTo(map));
      });
      return;
    }
    var seen = {};
    shown().forEach(function (r) { var s = r.stops[0]; if (!s || seen[s.n]) return; seen[s.n] = 1;
      var d = document.createElement('div'); d.className = 'fr-start'; d.innerHTML = '<i></i><span>' + esc(s.n) + '</span>';
      markers.push(new maplibregl.Marker({ element: d, anchor: 'left', offset: [-7, 0] }).setLngLat(r.t.xy[0]).addTo(map)); });
  }
  function pad() {
    if (WB.handheld() && !S.city) return { top: 60, right: 46, bottom: 40, left: 26 };
    if (WB.handheld()) return { top: 30, right: 66, bottom: S.city ? 118 : 40, left: 30 };
    return { top: 100, right: S.city && !S.route ? 130 : 48, bottom: 84, left: 48 };
  }
  function move(b, o) {
    if (!map) return;
    o = o || {};
    var opt = { padding: pad(), duration: calm.matches || o.now ? 0 : o.ms || 1100, pitch: S.tilt && S.city ? 55 : 0, bearing: S.tilt && S.city ? map.getBearing() : 0, maxZoom: 15.5, essential: false };
    map.fitBounds([[b[0], b[1]], [b[2], b[3]]], opt);
  }
  function fit(o) {
    if (!S.city) return move([-124.5, 25.2, -68.5, 48.8], o);
    var pts = [];
    (S.route ? [S.route] : shown()).forEach(function (r) { pts = pts.concat(r.t.xy); });
    if (pts.length) move(G.bounds(pts), o);
  }

  function start() {
    if (!window.maplibregl) return fail('The map library did not load. Routes and GPX files still work.');
    try {
      map = new maplibregl.Map({ container: 'fr-map', style: window.FRStyle.make(dark()), bounds: [[-124.5, 25.2], [-68.5, 48.8]], fitBoundsOptions: { padding: 40 }, attributionControl: false, minZoom: 1, maxZoom: 18, dragRotate: true, cooperativeGestures: false });
    } catch (e) { map = null; return fail('This browser cannot draw the map (WebGL is off). Routes and GPX files still work.'); }
    window.FirstRanger.map = map;
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-left');
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 90, unit: S.unit === 'mi' ? 'imperial' : 'metric' }), 'bottom-left');
    map.on('style.load', function () { ready = true; overlay(); repaint(); });
    map.once('load', function () { document.body.dataset.map = 'on'; });
    map.on('error', function (e) { if (/openfreemap|Failed to fetch/i.test(String(e.error && e.error.message)) && !map.areTilesLoaded()) status('Base map is slow or offline. Routes are still drawn.'); });

    var tip = $('#fr-tip');
    function hot(e, html) { tip.innerHTML = html; tip.hidden = false; tip.style.transform = 'translate(' + Math.min(e.point.x + 14, map.getContainer().clientWidth - tip.offsetWidth - 8) + 'px,' + (e.point.y + 14) + 'px)'; }
    var last = null;
    map.on('mousemove', function (e) {
      if (S.fly) return;
      var f = map.getLayer('r-hit') && S.city ? map.queryRenderedFeatures(e.point, { layers: ['r-hit'] }).sort(function (a, b) { return b.properties.on - a.properties.on; })[0] : null;
      if (f) {
        var r = S.city.routes[f.properties.i]; map.getCanvas().style.cursor = 'pointer';
        if (S.route === r) { var n = G.nearest(r.t, [e.lngLat.lng, e.lngLat.lat], last); last = n.d; cursor(n.d); tip.hidden = true; }
        else hot(e, '<b style="color:' + color(r.i) + '">' + esc(r.name) + '</b><span>' + num(r.km) + '</span>');
        return;
      }
      if (last != null) { last = null; cursor(null); }
      var c = !S.city && map.getLayer('c-dot') ? map.queryRenderedFeatures(e.point, { layers: ['c-dot', 'c-txt'] })[0] : null;
      map.getCanvas().style.cursor = c ? 'pointer' : ''; tip.hidden = true;
      heat(c ? c.properties.id : null);
    });
    map.getCanvas().addEventListener('mouseleave', function () { tip.hidden = true; if (last != null) { last = null; cursor(null); } });
    map.on('click', function (e) {
      var p = e.point, box = [[p.x - 6, p.y - 6], [p.x + 6, p.y + 6]];
      if (!S.city) { var c = map.queryRenderedFeatures(box, { layers: ['c-dot', 'c-txt'] })[0]; if (c) go(c.properties.id); return; }
      var f = map.queryRenderedFeatures(box, { layers: ['r-hit'] }).filter(function (x) { return !S.route || x.properties.i !== S.route.i; })[0];
      if (f && !map.queryRenderedFeatures(p, { layers: ['r-hit'] }).some(function (x) { return S.route && x.properties.i === S.route.i; })) go(S.city.id, S.city.routes[f.properties.i].id);
    });
    ['dragstart', 'wheel', 'touchstart'].forEach(function (n) { map.on(n, function () { if (S.fly) flyStop(); }); });
    new MutationObserver(function () { if (!map) return; ready = false; map.setStyle(window.FRStyle.make(dark()), { diff: false }); render(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    var ro = new ResizeObserver(function () { map.resize(); }); ro.observe($('#fr-map'));
  }
  var warm = null;
  function heat(id) {
    if (warm === id || !ready) return;
    S.index.cities.forEach(function (c, i) { map.setFeatureState({ source: 'dots', id: i }, { hot: c.id === id }); }); warm = id;
  }
  function fail(t) { var p = $('#fr-fail'); p.textContent = t; p.hidden = false; }
  function status(t) { $('#fr-status').textContent = t || ''; }

  /* ---------- a point running along the selected route ---------- */
  function cursor(d) {
    if (chart) chart(d);
    if (!map) return;
    if (d == null || !S.route) { if (runner) { runner.remove(); runner = null; } return; }
    if (!runner) { var e = document.createElement('div'); e.className = 'fr-run'; runner = new maplibregl.Marker({ element: e }).setLngLat(G.at(S.route.t, d)).addTo(map); }
    runner.getElement().style.setProperty('--c', color(S.route.i));
    runner.setLngLat(G.at(S.route.t, d));
  }
  function fly() {
    if (S.fly) return flyStop();
    if (!map || !S.city) return;
    if (!S.route) { var r = shown()[0] || S.city.routes[0]; go(S.city.id, r.id); setTimeout(fly, calm.matches ? 50 : 1300); return; }
    if (WB.handheld()) WB.sheet('');
    var t = S.route.t, ms = Math.max(20, Math.min(48, t.len / 1000 * 2.6)) * 1000, t0 = null, said = -1;
    var brg = G.bearing(G.at(t, 0), G.at(t, 250)), run = ++flyId; S.fly = run;
    $('#fr-fly').textContent = 'Stop'; $('#fr-fly').setAttribute('aria-pressed', 'true');
    var c0 = calm.matches;
    if (!c0) map.easeTo({ center: G.at(t, 0), zoom: 15, pitch: 58, bearing: brg, duration: 1200, padding: { top: 0, right: 0, bottom: 0, left: 0 }, essential: true });
    setTimeout(function () {
      function step(now) {
        if (S.fly !== run) return;
        if (t0 == null) t0 = now;
        var d = Math.min(1, (now - t0) / ms) * t.len, p = G.at(t, d);
        cursor(d); set('done', fc([{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: G.upTo(t, Math.max(1, d)) } }]));
        if (!c0) { var want = G.bearing(p, G.at(t, Math.min(t.len, d + 260))), turn = ((want - brg + 540) % 360) - 180; if (t.len - d > 60) brg += turn * 0.022; map.jumpTo({ center: p, bearing: brg }); }
        var k = -1; S.route.stops.forEach(function (s, i) { if (s.km * 1000 <= d + 40) k = i; });
        if (k !== said) { said = k; mark(k); var s = S.route.stops[k]; if (s) sub(num(s.km) + ' · ' + s.n); }
        if (d < t.len) requestAnimationFrame(step); else setTimeout(function () { if (S.fly === run) flyStop(true); }, 900);
      }
      requestAnimationFrame(step);
    }, c0 ? 0 : 1250);
  }
  var flyId = 0;
  function flyStop(back) {
    if (!S.fly) return;
    S.fly = 0; $('#fr-fly').textContent = 'Fly'; $('#fr-fly').setAttribute('aria-pressed', 'false');
    cursor(null); set('done', fc([])); mark(-1); titles(); if (back) fit();
  }
  function mark(k) {
    markers.forEach(function (m, i) { m.getElement().classList.toggle('is-on', i === k); });
    document.querySelectorAll('.fr-stop').forEach(function (e, i) { e.classList.toggle('is-on', i === k); });
  }
  function toStop(k, fromMap) {
    var s = S.route.stops[k]; if (!s) return;
    flyStop(); mark(k); sub(num(s.km) + ' · ' + s.n); cursor(s.km * 1000);
    if (map && !fromMap) { if (WB.handheld()) WB.sheet(''); map.easeTo({ center: [s.ll[1], s.ll[0]], zoom: Math.max(15, map.getZoom()), duration: calm.matches ? 0 : 900, padding: { top: 0, right: 0, bottom: 0, left: 0 } }); }
    if (fromMap && !WB.handheld()) { WB.tab('stops'); var li = document.querySelectorAll('.fr-stop')[k]; if (li) li.scrollIntoView({ block: 'nearest' }); }
  }

  /* ---------- navigation ---------- */
  function hash() { return location.hash.replace(/^#/, '').split('/').filter(Boolean); }
  function go(city, route) {
    var h = city ? '#' + city + (route ? '/' + route : '') : ' ';
    if (location.hash === h.trim() || (!city && !location.hash)) return apply(true);
    history.pushState(null, '', city ? h : location.pathname + location.search); apply(true);
  }
  function load(id) {
    if (cache[id]) return Promise.resolve(cache[id]);
    return fetch('data/' + id + '.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
      var meta = S.index.cities.filter(function (c) { return c.id === id; })[0];
      var c = { id: id, name: meta.name, st: meta.st, hub: meta.hub, routes: d.routes.map(function (r, i) { r.i = i; r.t = G.track(G.decode(r.line)); return r; }) };
      return (cache[id] = c);
    });
  }
  var turn = 0;
  function apply(user) {
    var h = hash(), n = ++turn;
    flyStop(); cursor(null);
    var known = h[0] && S.index.cities.some(function (c) { return c.id === h[0]; });
    if (!known) { var had = S.city; if (h.length) history.replaceState(null, '', location.pathname + location.search); S.city = S.route = null; S.band = 0; render(); repaint(); fit({ now: !user && !had }); WB.tab('cities'); return; }
    status('Loading ' + h[0].replace(/-/g, ' '));
    load(h[0]).then(function (c) {
      if (n !== turn) return;
      var same = S.city === c, r = c.routes.filter(function (x) { return x.id === h[1]; })[0] || null, was = S.route;
      if (!same) S.band = 0;
      S.city = c; S.route = r; status('');
      render(); repaint(); fit({ ms: same ? 900 : 2200 });
      var tab = WB.current();
      if (r) { if (tab === 'cities') WB.tab('routes'); } else if (!same || tab !== 'routes') WB.tab('routes');
      if (r && was !== r) { var el = document.querySelector('.fr-card.is-on'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); }
    }).catch(function () { if (n === turn) status('Could not load this city. Check the connection and try again.'); });
  }

  /* ---------- panel ---------- */
  function sub(t) { $('#fr-sub').textContent = t; }
  function titles() {
    var a = S.index.cities, n = a.reduce(function (s, c) { return s + c.routes.length; }, 0);
    if (!S.city) { $('#fr-ttl').textContent = 'US running routes'; sub(a.length + ' cities · ' + n + ' routes'); document.title = 'First Ranger | Running routes for US cities'; return; }
    if (S.route) { $('#fr-ttl').textContent = S.route.name; sub(S.city.name + ' · ' + num(S.route.km) + ' · ' + high(S.route.gain) + ' climb'); document.title = S.route.name + ', ' + S.city.name + ' | First Ranger'; return; }
    var k = shown().map(function (r) { return r.km; });
    $('#fr-ttl').textContent = S.city.name;
    sub(k.length ? k.length + ' routes · ' + num(Math.min.apply(0, k), 1) + ' to ' + num(Math.max.apply(0, k)) : 'No route of this length');
    document.title = S.city.name + ' running routes | First Ranger';
  }
  function shape(r, i, w, h) { return '<svg class="fr-shape" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true"><path d="' + r + '" stroke="' + color(i) + '"/></svg>'; }

  function drawCities() {
    var q = S.q.trim().toLowerCase(), out = '';
    S.index.cities.forEach(function (c) {
      var hits = [];
      if (q && (c.name + ' ' + c.st).toLowerCase().indexOf(q) < 0) {
        c.routes.forEach(function (r) { if (r.name.toLowerCase().indexOf(q) >= 0) hits.push([r, r.name]); else r.stops.some(function (s) { if (s.toLowerCase().indexOf(q) >= 0) { hits.push([r, s]); return true; } return false; }); });
        if (!hits.length) return;
      }
      var k = c.routes.map(function (r) { return r.km; });
      out += '<div class="fr-city' + (S.city && S.city.id === c.id ? ' is-on' : '') + '"><button type="button" data-city="' + c.id + '"><span class="fr-shapes">' + c.routes.slice(0, 5).map(function (r, i) { return shape(r.shape, i, 34, 26); }).join('') + '</span><b>' + esc(c.name) + '</b><small>' + c.routes.length + ' routes · ' + num(Math.min.apply(0, k), 1) + ' to ' + num(Math.max.apply(0, k)) + '</small></button>' +
        hits.slice(0, 4).map(function (x) { return '<button type="button" class="fr-hit" data-city="' + c.id + '" data-route="' + x[0].id + '">' + esc(x[1]) + (x[1] !== x[0].name ? ' <small>' + esc(x[0].name) + '</small>' : '') + '</button>'; }).join('') + '</div>';
    });
    $('#fr-cities').innerHTML = out || '<p class="fr-none">No city or landmark matches.</p>';
  }
  function pick(msg) { return '<p class="fr-none">' + msg + '</p><button type="button" class="wb-btn" data-tabto="cities">Choose a city</button>'; }
  function facts(r) {
    var f = [['Climb', high(r.gain)], ['Time at ' + paceText(), G.time(r.km * S.pace)], ['Off the road', Math.round(r.off) + '%'], ['Paved', r.paved == null ? 'Not mapped' : Math.round(r.paved) + '%'], ['Water', r.wc.filter(function (w) { return w[0] === 'w'; }).length], ['Restrooms', r.wc.filter(function (w) { return w[0] === 't'; }).length]];
    var tip = { 'Off the road': 'Share on paths, sidewalks and pedestrian streets, from OpenStreetMap', 'Paved': 'Of the length with a mapped surface', 'Climb': 'Estimated from terrain data', 'Water': 'Mapped within 70 m of the route. Many are off in winter.', 'Restrooms': 'Mapped within 70 m of the route. Hours vary.' };
    return '<div class="wb-kpis fr-kpis">' + f.map(function (x) { return '<div class="wb-kpi"' + (tip[x[0]] ? ' title="' + tip[x[0]] + '"' : '') + '><span>' + x[0] + '</span><b>' + x[1] + '</b></div>'; }).join('') + '</div>';
  }
  function drawRoutes() {
    var el = $('#fr-routes');
    if (!S.city) { el.innerHTML = pick('Routes appear here once a city is open.'); return; }
    var list = shown();
    el.innerHTML = '<div class="fr-head"><h2>' + esc(S.city.name) + '</h2><label class="fr-pace" title="Used for the times below">Pace <select class="wb-select" id="fr-pace">' + paces() + '</select></label></div>' +
      '<div class="wb-seg fr-bands" role="group" aria-label="Distance">' + BANDS.map(function (b, i) { var n = S.city.routes.filter(function (r) { return r.km >= b[0] && r.km < b[1]; }).length; return '<button type="button" class="wb-btn" data-band="' + i + '" aria-pressed="' + (S.band === i) + '"' + (n ? '' : ' disabled') + '>' + b[S.unit === 'mi' ? 3 : 2] + '</button>'; }).join('') + '</div>' +
      list.map(function (r) {
        var on = S.route === r;
        return '<article class="fr-card' + (on ? ' is-on' : '') + '" style="--c:' + color(r.i) + '"><button type="button" class="fr-main" data-route="' + r.id + '" aria-expanded="' + on + '">' + shape(r.shape, r.i, 34, 26) +
          '<span><b>' + esc(r.name) + '</b><small>' + esc(r.tag) + '</small></span><strong>' + num(r.km, 1) + '<i>' + S.unit + '</i></strong></button>' +
          (on ? '<div class="fr-more">' + facts(r) + '<dl>' + [['Start', r.stops[0] ? r.stops[0].n + (r.get ? '. ' + r.get : '') : r.get], ['Best', r.best], ['Watch', r.note], ['Stairs', r.steps >= 20 ? (S.unit === 'mi' ? Math.round(r.steps * 0.328084) * 10 + ' ft' : Math.round(r.steps / 10) * 10 + ' m') + ' in all' : '']].filter(function (x) { return x[1]; }).map(function (x) { return '<dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd>'; }).join('') + '</dl><div class="fr-acts"><a class="wb-btn primary" href="' + gpx(r) + '" download="' + r.file + '">' + ICON.down + 'GPX</a><button type="button" class="wb-btn" data-tabto="stops">' + r.stops.length + ' stops</button><button type="button" class="wb-btn" data-tabto="export">Strava, Garmin</button><button type="button" class="wb-btn" data-all>All routes</button></div></div>' : '') + '</article>';
      }).join('');
  }
  function paces() { var o = ''; for (var p = 4; p <= 8.01; p += 0.5) { var keepP = S.pace; S.pace = p; o += '<option value="' + p + '"' + (Math.abs(keepP - p) < 0.01 ? ' selected' : '') + '>' + paceText() + '</option>'; S.pace = keepP; } return o; }

  function drawStops() {
    var el = $('#fr-stops'); chart = null;
    if (!S.city) { el.innerHTML = pick('Stops appear here once a route is open.'); return; }
    var bar = '<label class="fr-pick"><span class="wb-sr">Route</span><select class="wb-select" id="fr-pick">' + (S.route ? '' : '<option value="">Choose a route</option>') + S.city.routes.map(function (r) { return '<option value="' + r.id + '"' + (S.route === r ? ' selected' : '') + '>' + esc(r.name) + ', ' + num(r.km) + '</option>'; }).join('') + '</select></label>';
    if (!S.route) { el.innerHTML = bar; return; }
    var r = S.route;
    el.innerHTML = bar + '<div class="fr-prof" id="fr-prof"></div><ol class="fr-stoplist" style="--c:' + color(r.i) + '">' + r.stops.map(function (s, k) {
      return '<li class="fr-stop"><button type="button" data-stop="' + k + '"><i>' + (k + 1) + '</i><span><b>' + esc(s.n) + '</b>' + (s.b ? '<small>' + esc(s.b) + '</small>' : '') + '</span><em>' + num(s.km, 1) + '</em></button></li>';
    }).join('') + '</ol>';
    profile(r);
  }
  function profile(r) {
    var box = $('#fr-prof'), W = 360, H = 118, L = 6, B = 18, T = 16, zs = r.z, lo = Math.min.apply(0, zs), hi = Math.max.apply(0, zs);
    var span = Math.max(hi - lo, 30), x = function (d) { return L + d / r.t.len * (W - 2 * L); }, y = function (z) { return H - B - (z - lo) / span * (H - B - T); };
    var d = zs.map(function (z, i) { return (i ? 'L' : 'M') + x(i / (zs.length - 1) * r.t.len).toFixed(1) + ' ' + y(z).toFixed(1); }).join('');
    var unit = S.unit === 'mi' ? G.MI : 1000, big = r.t.len / unit, st = big > 14 ? 5 : big > 7 ? 2 : 1, tick = '';
    for (var k = st; k * unit < r.t.len - unit * st * 0.25; k += st) tick += '<line x1="' + x(k * unit) + '" x2="' + x(k * unit) + '" y1="' + (H - B) + '" y2="' + (H - B + 4) + '"/><text x="' + x(k * unit) + '" y="' + (H - 3) + '">' + k + '</text>';
    var el = function (m) { return S.unit === 'mi' ? Math.round(m * 3.28084) + ' ft' : Math.round(m) + ' m'; };
    box.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Elevation from ' + el(lo) + ' to ' + el(hi) + '"><path class="a" d="' + d + 'L' + (W - L) + ' ' + (H - B) + 'L' + L + ' ' + (H - B) + 'Z" fill="' + color(r.i) + '"/><path class="l" d="' + d + '" stroke="' + color(r.i) + '"/><g class="s">' + r.stops.map(function (s) { var X = x(Math.min(r.t.len, s.km * 1000)); return '<circle cx="' + X.toFixed(1) + '" cy="' + y(G.height(zs, r.t.len, s.km * 1000)).toFixed(1) + '" r="2.6" stroke="' + color(r.i) + '"/>'; }).join('') + '</g><g class="t">' + tick + '</g><g class="x" visibility="hidden"><line y1="' + T + '" y2="' + (H - B) + '"/><circle r="4" fill="' + color(r.i) + '"/></g></svg><p><span>' + el(lo) + ' to ' + el(hi) + '</span><b></b></p>';
    var svg = box.firstChild, X = svg.querySelector('.x'), out = box.querySelector('b');
    chart = function (at) {
      if (at == null) { X.setAttribute('visibility', 'hidden'); out.textContent = ''; return; }
      var h = G.height(zs, r.t.len, at); X.setAttribute('visibility', 'visible');
      X.firstChild.setAttribute('x1', x(at)); X.firstChild.setAttribute('x2', x(at)); X.lastChild.setAttribute('cx', x(at)); X.lastChild.setAttribute('cy', y(h));
      out.textContent = num(at / 1000) + ' · ' + el(h);
    };
    var over = function (e) { var b = svg.getBoundingClientRect(); if (S.fly) return; cursor(Math.max(0, Math.min(1, ((e.clientX - b.left) / b.width * W - L) / (W - 2 * L))) * r.t.len); };
    svg.addEventListener('pointermove', over); svg.addEventListener('pointerdown', over);
    svg.addEventListener('pointerleave', function () { if (!S.fly) cursor(null); });
  }
  function qr(text) {
    try {
      var q = window.QRCodeEngine.encode(text, { ecl: 'M' }), n = q.size, d = '';
      for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) if (q.get ? q.get(x, y) : q.modules[y][x]) d += 'M' + (x + 3) + ' ' + (y + 3) + 'h1v1h-1z';
      return '<svg class="fr-qr" viewBox="0 0 ' + (n + 6) + ' ' + (n + 6) + '" role="img" aria-label="QR code for this route"><rect width="100%" height="100%" fill="#fff"/><path d="' + d + '" fill="#17212b"/></svg>';
    } catch (e) { return ''; }
  }
  function drawExport() {
    var el = $('#fr-export');
    if (!S.city) { el.innerHTML = pick('Open a city to download its routes.'); return; }
    var r = S.route, link = SITE + '#' + S.city.id + (r ? '/' + r.id : '');
    el.innerHTML = '<h2>GPX files</h2><ul class="fr-files">' + S.city.routes.map(function (x) { return '<li' + (x === r ? ' class="is-on"' : '') + ' style="--c:' + color(x.i) + '"><i></i><span>' + esc(x.name) + '<small>' + num(x.km) + '</small></span><a class="wb-btn' + (x === r ? ' primary' : '') + '" href="' + gpx(x) + '" download="' + x.file + '" aria-label="Download GPX, ' + esc(x.name) + '">' + ICON.down + 'GPX</a></li>'; }).join('') + '</ul>' +
      '<h2>Strava</h2><ol class="fr-how"><li>On strava.com, open Dashboard, My Routes, Create New Route.</li><li>Click the upload button and choose the GPX file.</li><li>Set the sport to Run and save. It then shows in the app under saved routes.</li></ol><p class="fr-note">Needs a computer. Strava may ask for a subscription.</p>' +
      '<h2>Garmin Connect</h2><ol class="fr-how"><li>Phone: open the GPX file, then Share (iPhone) or Open with (Android), Garmin Connect.</li><li>Computer: Training &amp; Planning, Courses, Import.</li><li>Choose Running, save, then Send to Device.</li></ol>' +
      '<h2>Send to phone</h2><div class="fr-send">' + qr(link) + '<div><p>Scan to open ' + (r ? 'this route' : 'this city') + ' on a phone and download there.</p><button type="button" class="wb-btn" data-copy="' + link + '">Copy link</button></div></div>';
  }
  function drawStrip() {
    $('#fr-strip').innerHTML = !S.city ? '' : (S.route ? '<button type="button" class="fr-chip" data-all>All</button>' : '') + shown().map(function (r) {
      return '<span class="fr-chip' + (S.route === r ? ' is-on' : '') + '" style="--c:' + color(r.i) + '"><button type="button" data-route="' + r.id + '"><i></i><b>' + esc(r.name) + '</b><small>' + num(r.km) + '</small></button>' + (S.route === r ? '<a href="' + gpx(r) + '" download="' + r.file + '" aria-label="Download GPX">' + ICON.down + '</a>' : '') + '</span>';
    }).join('');
    var on = $('#fr-strip .is-on'); if (on) $('#fr-strip').scrollLeft = on.offsetLeft - 60;
  }
  function render() {
    titles(); drawCities(); drawRoutes(); drawStops(); drawExport(); drawStrip();
    document.querySelectorAll('#fr-unit [data-unit]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.unit === S.unit)); });
    ['#fr-fly', '#fr-3d', '#fr-wc'].forEach(function (s) { $(s).disabled = !S.city; });
  }

  /* ---------- controls ---------- */
  function tilt() { S.tilt = !S.tilt; $('#fr-3d').setAttribute('aria-pressed', String(S.tilt)); if (!map) return; tiltLayers(); map.easeTo({ pitch: S.tilt ? 55 : 0, bearing: S.tilt ? map.getBearing() || -18 : 0, duration: calm.matches ? 0 : 700 }); }
  function water() { S.wc = !S.wc; $('#fr-wc').setAttribute('aria-pressed', String(S.wc)); set('taps', taps()); }
  function units(u) {
    S.unit = u; keep(); render(); repaint();
    if (map) map._controls.forEach(function (c) { if (c.setUnit) c.setUnit(u === 'mi' ? 'imperial' : 'metric'); });
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-city],[data-route],[data-band],[data-stop],[data-tabto],[data-all],[data-unit],[data-copy]'); if (!t || t.closest('.wb-tabs')) return;
    var d = t.dataset;
    if (d.copy) { navigator.clipboard.writeText(d.copy).then(function () { t.textContent = 'Copied'; }, function () { t.textContent = d.copy; }); return; }
    if (d.unit) return units(d.unit);
    if (d.tabto) { WB.tab(d.tabto); if (WB.handheld()) WB.sheet('panel'); return; }
    if (d.band) { S.band = +d.band; if (S.route) return go(S.city.id); render(); repaint(); fit(); return; }
    if (d.stop) return toStop(+d.stop);
    if ('all' in d) return go(S.city.id);
    if (d.city) { go(d.city, d.route); return; }
    if (d.route) { if (S.route && S.route.id === d.route) { if (t.closest('.fr-strip')) { WB.tab('routes'); WB.sheet('panel'); } else go(S.city.id); } else go(S.city.id, d.route); }
  });
  document.addEventListener('change', function (e) {
    if (e.target.id === 'fr-pace') { S.pace = +e.target.value; keep(); drawRoutes(); }
    if (e.target.id === 'fr-pick' && e.target.value) go(S.city.id, e.target.value);
  });
  document.addEventListener('pointerover', function (e) { var t = e.target.closest && e.target.closest('#fr-cities [data-city]'); if (map && !S.city) heat(t ? t.dataset.city : null); });
  $('#fr-q').addEventListener('input', function (e) { S.q = e.target.value; drawCities(); });
  $('#fr-home').addEventListener('click', function () { go(null); });
  $('#fr-fit').addEventListener('click', function () { flyStop(); fit(); });
  $('#fr-3d').addEventListener('click', tilt);
  $('#fr-wc').addEventListener('click', water);
  $('#fr-fly').addEventListener('click', fly);
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    var k = e.key.toLowerCase();
    if (k === 'f') { flyStop(); fit(); } else if (k === '0') go(null); else if (k === 'escape' && S.fly) flyStop();
    else if (!S.city) return;
    else if (k === 'd') tilt(); else if (k === 'w') water();
    else if (k === ' ' && !/BUTTON|A/.test(e.target.tagName)) { e.preventDefault(); fly(); }
    else if (/^[1-9]$/.test(k)) { var r = S.city.routes[+k - 1]; if (r) go(S.city.id, r.id); }
  });
  window.addEventListener('popstate', function () { apply(true); });
  window.addEventListener('hashchange', function () { var h = hash(); if ((S.city ? S.city.id : undefined) !== h[0] || (S.route ? S.route.id : undefined) !== h[1]) apply(true); });

  window.FirstRanger = { state: S, go: go, map: null };
  fetch('data/cities.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
    S.index = d; start(); apply(false);
    var day = new Date(d.checked + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    $('#fr-checked').textContent = 'Checked on maps ' + day + ', not on foot. Follow local signs and closures.'; document.body.dataset.ready = '1';
  }).catch(function () { fail('The route list did not load. Check the connection and reload.'); });
})();
