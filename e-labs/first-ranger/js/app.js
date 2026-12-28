/**
 * First Ranger: running and cycling routes by US city on one interactive map.
 *
 * data/cities.json lists the cities of both sports and a summary of every route;
 * data/<city>.json and data/ride/<city>.json hold the lines, heights and stops, loaded
 * when a city opens. These, and gpx/, are written by tools/build.mjs. The address
 * (#city/route, #ride/city/route) is the whole view state. #koms is the KOMs tab (js/kom.js).
 */
(function () {
  'use strict';
  var G = window.FRGeo, K = window.FRSky, WB = window.Workbench;
  var $ = function (s) { return document.querySelector(s); };
  var LIGHT = ['#c8410b', '#1d56d8', '#04795a', '#7a35e0', '#be185d', '#8a6100'];
  var DARK = ['#ff8a4c', '#6ea2ff', '#35cf9b', '#b59bff', '#ff7ab2', '#e3b341'];
  // 8 and 13 km are close to 5 and 8 miles
  var BANDS = [[0, 99, 'All', 'All'], [0, 8.05, 'Under 8', 'Under 5'], [8.05, 12.9, '8 to 13', '5 to 8'], [12.9, 99, 'Over 13', 'Over 8']];
  var RIDES = [[0, 999, 'All', 'All'], [0, 28, 'Easy', 'Easy'], [28, 53, 'Medium', 'Medium'], [53, 999, 'Long', 'Long']];
  // road types along a route (p path, l bike lane, q quiet street, b busy road, f ferry) and grades, light and dark
  var ROAD = [['p', 'Path', '#04795a', '#35cf9b'], ['l', 'Bike lane', '#1d56d8', '#6ea2ff'], ['q', 'Quiet street', '#7d8894', '#95a1ad'], ['b', 'Busy road', '#d9480f', '#ff8a4c'], ['f', 'Ferry', '#b9c2cb', '#4d5964']];
  var STEEP = [-5, -2, 2, 5], GRADE = [['Down over 5%', '#1d56d8', '#6ea2ff'], ['Down', '#7fa8ec', '#3f66a8'], ['Flat', '#98a2ac', '#75818d'], ['Up', '#e0a100', '#e3b341'], ['Up over 5%', '#d9480f', '#ff8a4c']];
  var SITE = 'https://www.johanncardenas.com/e-labs/first-ranger/';
  var KEY = 'first-ranger';
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)');

  var S = { all: null, sun: null, leg: null, air: false, far: false, sport: 'run', color: 'route', kmh: 25, near: null, index: null, city: null, route: null, unit: 'km', pace: 6, band: 0, tilt: false, wc: false, q: '', fly: 0 };
  var cache = {}, map = null, ready = false, markers = [], runner = null, charts = [];
  try { var kept = JSON.parse(localStorage.getItem(KEY) || '{}'); if (kept.unit === 'mi') S.unit = 'mi'; if (kept.pace >= 3.5 && kept.pace <= 9) S.pace = kept.pace; if (kept.kmh >= 14 && kept.kmh <= 40) S.kmh = kept.kmh; if (kept.sport === 'ride') S.sport = 'ride'; } catch (e) { /* session only */ }
  function keep() { try { localStorage.setItem(KEY, JSON.stringify({ unit: S.unit, pace: S.pace, kmh: S.kmh, sport: S.sport })); } catch (e) { /* session only */ } }

  /* ---------- words and numbers ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function dark() { return document.documentElement.getAttribute('data-theme') === 'dark'; }
  function color(i) { return (dark() ? DARK : LIGHT)[i % 6]; }
  function num(km, unitless) { var v = S.unit === 'mi' ? km * 1000 / G.MI : km; return v.toFixed(1) + (unitless ? '' : ' ' + S.unit); }
  function high(m) { return S.unit === 'mi' ? Math.round(m * 3.28084 / 10) * 10 + ' ft' : Math.round(m / 5) * 5 + ' m'; }
  function paceText() { var p = S.unit === 'mi' ? S.pace * 1.609344 : S.pace, m = Math.floor(p), s = Math.round((p - m) * 60); if (s === 60) { m++; s = 0; } return m + ':' + (s < 10 ? '0' : '') + s + ' /' + S.unit; }
  function ride() { return S.sport === 'ride'; }
  function bands() { return ride() ? RIDES : BANDS; }
  function speedText(v) { return S.unit === 'mi' ? Math.round(v / 1.609344) + ' mph' : v + ' km/h'; }
  function minutes(r) { return ride() ? r.km / S.kmh * 60 : r.km * S.pace; }
  function pal(row) { return row[row.length - (dark() ? 1 : 2)]; }
  function shown() { var b = bands()[S.band] || bands()[0]; return S.city.routes.filter(function (r) { return r.km >= b[0] && r.km < b[1]; }); }
  function gpx(r) { return 'gpx/' + r.file; }

  /* ---------- the other way round ---------- */
  /** Names of the two ways round, as mapped first; null for a route that goes out and back on the same line. */
  function sides(r) { if (r.sides === undefined) r.sides = G.sides(r.t); return r.sides; }
  /** Swaps a route with itself in the other direction. Rides that would meet one-way streets have a line of their own (`back`). */
  var HALF = ['t', 'z', 'km', 'gain', 'way', 'wc', 'steep', 'stops', 'seg', 'file', 'made', 'climbs'];
  function flip(r) {
    var o = r.other, was = {}; sides(r);
    HALF.forEach(function (k) { was[k] = r[k]; });
    if (!o) {
      var b = r.back, t = b ? G.track(G.decode(b.line)) : G.track(r.t.xy.slice().reverse()), L = r.t.len / 1000, turned = function (v) { return +Math.max(0, L - v).toFixed(2); };
      o = b ? { t: t, z: b.z, km: b.km, gain: b.gain, way: b.way, wc: b.wc, steep: b.steep, file: b.file, stops: r.stops.map(function (s, i) { return Object.assign({}, s, { km: b.stops[i] }); }), seg: b.seg }
        : { t: t, z: r.z.slice().reverse(), km: r.km, gain: r.gain, steep: r.steep, file: r.file, made: true,
            way: r.way && r.way.map(function (w, i) { return [w[0], turned(i ? r.way[i - 1][1] : 0)]; }).reverse(),
            wc: r.wc.map(function (w) { return [w[0], w[1], w[2], turned(w[3])]; }).reverse(),
            stops: r.stops.map(function (s, i) { return Object.assign({}, s, { km: i ? turned(s.km) : 0 }); }),
            seg: (r.seg || []).map(function (g) { return Object.assign({}, g, { a: turned(g.b), b: turned(g.a), d: -g.d }); }) };
      o.stops.sort(function (a, b) { return a.km - b.km; });
    }
    HALF.forEach(function (k) { r[k] = o[k]; }); r.other = was; r.rev = !r.rev;
  }
  function face(r, rev) { if (r && !!r.rev !== !!rev && sides(r) && !r.only) flip(r); }
  function tail(r) { return r.rev ? sides(r)[1].toLowerCase() : ''; }
  function saved(r) { return r.made ? r.file.replace(/\.gpx$/, '_' + tail(r).replace(/ /g, '_') + '.gpx') : r.file; }
  function getFile(r, extra) { return '<a class="wb-btn' + (extra || '') + '" href="' + gpx(r) + '" download="' + saved(r) + '"' + (r.made ? ' data-turned="' + r.id + '"' : '') + ' aria-label="Download GPX, ' + esc(r.name) + '">' + ICON.down + 'GPX</a>'; }
  /** The file of the default direction, turned round here. */
  function turnFile(r) {
    return fetch(gpx(r)).then(function (x) { if (!x.ok) throw 0; return x.text(); }).then(function (t) {
      var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([G.reverseGpx(t, tail(r), r.t.len / 1000)], { type: 'application/gpx+xml' })); a.download = saved(r);
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 3e4);
    }).catch(function () { status('The file did not load. Check the connection and try again.'); });
  }
  function ways(r) {
    var n = sides(r), loop = n && /clockwise/i.test(n[0]);
    if (!n || r.only) return '<div class="fr-turn"><span>Direction</span><b>' + (n ? n[0] + ', one way' : 'Out and back') + '</b></div>';
    return '<div class="fr-turn"><span>Direction</span><div class="wb-seg" role="group" aria-label="Direction of the route and its GPX file">' + (n[0] === 'Counterclockwise' ? [1, 0] : [0, 1]).map(function (k) { var cw = n[k] === 'Clockwise'; return '<button type="button" class="wb-btn" data-turn="' + k + '" aria-pressed="' + (!!r.rev === !!k) + '"' + (loop ? ' title="' + (cw ? 'Mostly right turns' : 'Mostly left turns') + '"' : '') + '>' + (loop ? ICON[cw ? 'cw' : 'ccw'] : '') + n[k] + '</button>'; }).join('') + '</div></div>';
  }
  var ICON = {
    down: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.500v7.500M4.800 7L8 10.200 11.200 7M3 13h10" fill="none"/></svg>',
    strava: '<svg class="is-solid" viewBox="0 0 24 24" aria-hidden="true"><path d="M15.387 17.944l-2.089-4.116h-3.065L15.387 24l5.150-10.172h-3.066m-7.008-5.599l2.836 5.598h4.172L10.463 0l-7 13.828h4.169"/></svg>',
    go: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 13V8.500a2 2 0 0 1 2-2h6M9.200 3.500l3 3-3 3" fill="none"/></svg>',
    car: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 11.500V8.700l1.600-.700 1.400-3h6l1.400 3 1.600.700v2.800H2zM4.300 11.500v1.300M11.700 11.500v1.300M4 8h8" fill="none"/></svg>',
    cw: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8a5 5 0 1 0 1.700-3.750M4.700 1.500v2.900h2.900" fill="none" transform="matrix(-1 0 0 1 16 0)"/></svg>',
    ccw: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8a5 5 0 1 0 1.700-3.750M4.700 1.500v2.900h2.900" fill="none"/></svg>',
    back: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.500L5.500 8l4.500 4.500" fill="none"/></svg>'
  };

  /* ---------- the map ---------- */
  function fc(list) { return { type: 'FeatureCollection', features: list }; }
  /* routes of a city lie side by side where they share a street; the ones out of town need no room */
  function lane(r, list) { var t = list.filter(function (x) { return !x.drive; }); return r.drive ? 0 : (t.indexOf(r) - (t.length - 1) / 2) * 3.4; }
  function lines() {
    if (!S.city) return fc([]);
    var list = S.route ? S.city.routes : shown();
    return fc(list.map(function (r) {
      return { type: 'Feature', id: r.i, properties: { i: r.i, c: tinted(r) ? (dark() ? '#0d1115' : '#ffffff') : color(r.i), on: S.route ? (S.route === r ? 2 : 0) : 1, off: S.route ? 0 : lane(r, list) }, geometry: { type: 'LineString', coordinates: r.t.xy } };
    }).sort(function (a, b) { return a.properties.on - b.properties.on; }));
  }
  /* the same lines again, cut where the grade or the type of road changes. On a selected route
     they sit right of the centre, so the two ways of an out-and-back can be told apart. */
  function tinted(r) { return (S.color === 'grade' || (S.color === 'road' && r.way)) && (!S.route || S.route === r); }
  function parts(r) {
    if (S.color === 'grade') return G.slopes(r.z, r.t.len, STEEP).map(function (p) { return [pal(GRADE[p[0]]), p[1], p[2]]; });
    var from = 0; return r.way.map(function (w) { var a = from, b = Math.min(r.t.len, w[1] * 1000); from = b; return [pal(ROAD.filter(function (x) { return x[0] === w[0]; })[0]), a, b]; });
  }
  function tint() {
    if (!S.city || S.color === 'route') return fc([]);
    var out = [], list = S.route ? [S.route] : shown();
    list.forEach(function (r) {
      if (!tinted(r)) return;
      parts(r).forEach(function (p) { if (p[2] - p[1] > 1) out.push({ type: 'Feature', properties: { c: p[0], on: S.route ? 2 : 1, off: S.route ? 2.2 : lane(r, list) }, geometry: { type: 'LineString', coordinates: G.cut(r.t, p[1], p[2]) } }); });
    });
    return fc(out);
  }
  function ticks() {
    if (!S.route) return fc([]);
    var by = ride() ? 5 : 1, out = [], step = S.unit === 'mi' ? G.MI : 1000, n = Math.floor(S.route.t.len / step - 0.15);
    for (var k = by; k <= n; k += by) out.push({ type: 'Feature', properties: { t: String(k) }, geometry: { type: 'Point', coordinates: G.at(S.route.t, k * step) } });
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
    var src = { routes: lines(), tint: tint(), ticks: ticks(), taps: taps(), dots: dots(), done: fc([]), pick: fc([]) };
    Object.keys(src).forEach(function (k) { if (!map.getSource(k)) map.addSource(k, { type: 'geojson', data: src[k] }); });
    var join = { 'line-cap': 'round', 'line-join': 'round' };
    var wide = function (a, b, d) { return ['interpolate', ['linear'], ['zoom'], 9, a, 13, b, 17, d]; };
    var on = function (a, b, d) { return ['match', ['get', 'on'], 2, a, 1, b, d]; };
    var before = 't-water';
    // lines that share a street run side by side; closer together from far away, where bends would tear them apart
    var apart = ['interpolate', ['linear'], ['zoom'], 9, ['*', ['get', 'off'], 0.2], 12, ['get', 'off']];
    map.addLayer({ id: 'r-case', type: 'line', source: 'routes', layout: join, paint: { 'line-color': halo, 'line-offset': apart, 'line-opacity': on(1, 0.9, 0.35), 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 3.4, 13, on(9, 6, 4), 17, on(15, 10, 7)] } }, before);
    map.addLayer({ id: 'r-line', type: 'line', source: 'routes', layout: join, paint: { 'line-color': ['get', 'c'], 'line-offset': apart, 'line-opacity': on(1, 0.95, 0.32), 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 2, 13, on(5.5, 3.2, 2), 17, on(10, 6, 4)] } }, before);
    map.addLayer({ id: 'r-tint', type: 'line', source: 'tint', layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-offset': apart, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 2.2, 13, ['match', ['get', 'on'], 2, 4, 3.2], 17, ['match', ['get', 'on'], 2, 6.5, 6]] } }, before);
    map.addLayer({ id: 'r-done', type: 'line', source: 'done', layout: join, paint: { 'line-color': dark() ? '#ffffff' : '#17212b', 'line-opacity': 0.55, 'line-width': wide(1, 2, 4) } }, before);
    map.addSource('marks', { type: 'geojson', data: fc([]) }); markOf = '-';
    map.addLayer({ id: 'marks3', type: 'fill-extrusion', source: 'marks', minzoom: 13.8, paint: { 'fill-extrusion-color': '#888', 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-opacity': 0.95 } });
    map.addLayer({ id: 'r-pick-c', type: 'line', source: 'pick', layout: join, paint: { 'line-color': halo, 'line-width': wide(8, 13, 20) } }, before);
    map.addLayer({ id: 'r-pick', type: 'line', source: 'pick', layout: join, paint: { 'line-color': ['get', 'c'], 'line-width': wide(5, 8.5, 14) } }, before);
    map.addLayer({ id: 'r-arrow', type: 'symbol', source: 'routes', filter: ['==', ['get', 'on'], 2], minzoom: 11.5, layout: { 'symbol-placement': 'line', 'symbol-spacing': 92, 'icon-image': 'arrow', 'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.5, 16, 0.9], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-rotation-alignment': 'map' } }, before);
    Kom.layers(map, halo, before);
    map.addLayer({ id: 'r-hit', type: 'line', source: 'routes', layout: join, paint: { 'line-color': '#000', 'line-opacity': 0.001, 'line-offset': apart, 'line-width': 20 } });
    map.addLayer({ id: 'w-dot', type: 'circle', source: 'taps', minzoom: 11, paint: { 'circle-color': ['match', ['get', 'k'], 'W', dark() ? '#2f86b5' : '#2477a8', dark() ? '#5d6b7a' : '#5b6876'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 3, 14, 8], 'circle-stroke-color': halo, 'circle-stroke-width': 1.5 } });
    map.addLayer({ id: 'w-txt', type: 'symbol', source: 'taps', minzoom: 13.2, layout: { 'text-field': ['get', 'k'], 'text-font': ['Noto Sans Bold'], 'text-size': 8.5, 'text-allow-overlap': true }, paint: { 'text-color': '#fff' } });
    map.addLayer({ id: 'k-txt', type: 'symbol', source: 'ticks', minzoom: 10.5, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-offset': [0, -1.05], 'text-padding': 1 }, paint: { 'text-color': S.route ? color(S.route.i) : '#000', 'text-halo-color': halo, 'text-halo-width': 2 } });
    map.addLayer({ id: 'k-dot', type: 'circle', source: 'ticks', minzoom: 10.5, paint: { 'circle-radius': 2.6, 'circle-color': halo, 'circle-stroke-width': 1.2, 'circle-stroke-color': S.route ? color(S.route.i) : '#000' } });
    map.addLayer({ id: 'c-dot', type: 'circle', source: 'dots', maxzoom: 8, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, ['case', ['boolean', ['feature-state', 'hot'], false], 9, 7], 3.3, ['case', ['boolean', ['feature-state', 'hot'], false], 13, 10]], 'circle-color': dark() ? '#22d3d1' : '#0b7675', 'circle-stroke-color': halo, 'circle-stroke-width': 2.5 } });
    map.addLayer({ id: 'c-txt', type: 'symbol', source: 'dots', maxzoom: 8, layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 2, 11, 3.3, 12.5], 'symbol-sort-key': ['-', 0, ['get', 'n']], 'text-variable-anchor': ['left', 'right', 'top', 'bottom', 'top-left', 'bottom-left', 'top-right', 'bottom-right'], 'text-radial-offset': 1.15, 'text-justify': 'auto', 'text-max-width': 9 }, paint: { 'text-color': c.ink, 'text-halo-color': c.halo, 'text-halo-width': 1.8 } });
    map.addLayer({ id: 'c-num', type: 'symbol', source: 'dots', maxzoom: 8, layout: { 'text-field': ['to-string', ['get', 'n']], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 2, 8.5, 3.3, 11], 'text-allow-overlap': true, 'text-padding': 5 }, paint: { 'text-color': dark() ? '#06201f' : '#fff' } }); // above the names, so they are placed around the dots
    tiltLayers();
  }
  /* 3D: buildings, and the ground from open terrain tiles, loaded only when asked for */
  var DEM = { type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 13, tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], attribution: '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Terrain Tiles</a>' };
  /* aerial photos under the routes: USGS, public domain */
  var AIR = { type: 'raster', tileSize: 256, maxzoom: 16, tiles: ['https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}'], attribution: '<a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank" rel="noopener">USGS The National Map</a>' };
  function airLayer() {
    if (S.air && !map.getSource('air')) { map.addSource('air', AIR); map.addLayer({ id: 'air', type: 'raster', source: 'air', paint: { 'raster-fade-duration': 200, 'raster-brightness-max': dark() ? 0.8 : 1 } }, 'r-case'); }
    if (map.getLayer('air')) map.setLayoutProperty('air', 'visibility', S.air ? 'visible' : 'none');
  }
  function tiltLayers() {
    airLayer();
    if (map.getLayer('build3')) map.setLayoutProperty('build3', 'visibility', S.tilt && !S.air ? 'visible' : 'none');
    landmarks(); sunlight();
    if (S.tilt && !map.getSource('dem')) {
      map.addSource('dem', DEM); map.addSource('dem-shade', DEM);
      map.addLayer({ id: 'shade', type: 'hillshade', source: 'dem-shade', paint: { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': dark() ? '#000000' : '#5b6876', 'hillshade-highlight-color': dark() ? '#4a5663' : '#ffffff', 'hillshade-accent-color': dark() ? '#0d1115' : '#8693a0' } }, 'water');
    }
    if (map.getLayer('shade')) map.setLayoutProperty('shade', 'visibility', S.tilt ? 'visible' : 'none');
    map.setTerrain(S.tilt ? { source: 'dem', exaggeration: 1.4 } : null);
  }
  /* buildings next to a stop of the open route take its colour */
  var marked = {}, markOf = '';
  function landmarks(list) {
    if (!map.getSource('marks')) return;
    var id = S.tilt && !S.air && S.route ? S.sport + S.city.id + S.route.id : '';
    if (id !== markOf) { markOf = id; marked = {}; set('marks', fc([])); }
    if (!id || !list) return;
    var kx = 111320 * Math.cos(S.city.c[1] * Math.PI / 180), more = false;
    S.route.stops.forEach(function (s, i) {
      if (marked[i]) return;
      var best = null, near = 14, into = [];
      list.forEach(function (o) { o.rings.forEach(function (r) {
        if (Math.abs(r[0][0] - s.ll[1]) * kx > 400 || Math.abs(r[0][1] - s.ll[0]) * 111320 > 400) return;
        var inside = false, d = 1e9;
        for (var k = 0, q = r.length - 1; k < r.length; q = k++) {
          var ax = (r[q][0] - s.ll[1]) * kx, ay = (r[q][1] - s.ll[0]) * 111320, bx = (r[k][0] - s.ll[1]) * kx, by = (r[k][1] - s.ll[0]) * 111320, u = bx - ax, v = by - ay;
          if (ay > 0 !== by > 0 && 0 < (bx - ax) * -ay / (by - ay) + ax) inside = !inside;
          var f = Math.max(0, Math.min(1, -(ax * u + ay * v) / (u * u + v * v || 1))); d = Math.min(d, Math.hypot(ax + f * u, ay + f * v));
        }
        var one = { type: 'Feature', properties: { h: o.h + 0.6, b: o.b }, geometry: { type: 'Polygon', coordinates: [r] } };
        if (inside) into.push(one); else if (d < near) { near = d; best = one; }
      }); });
      if (into.length || best) { marked[i] = into.length ? into : [best]; more = true; }
    });
    if (more) { map.setPaintProperty('marks3', 'fill-extrusion-color', color(S.route.i)); set('marks', fc([].concat.apply([], Object.keys(marked).map(function (k) { return marked[k]; })))); }
  }
  /* the sun of today at the chosen hour lights the walls; the shadows are painted on a canvas under the routes */
  var shade = null, cast = '';
  function zone() { return S.city && S.city.tz || 'America/Chicago'; }
  var light = {};
  function hours() { // sunrise and sunset, to the quarter hour
    if (light[S.city.id]) return light[S.city.id];
    var c = S.city.c, up = 24, down = 0; for (var h = 3; h < 23; h += 0.25) if (K.sun(K.clock(zone(), h), c[1], c[0]).alt > 0) { up = Math.min(up, h); down = Math.max(down, h); }
    return (light[S.city.id] = [up, down]);
  }
  function sunHour() { if (S.sun != null) return S.sun; var h = hours(), n = K.hourNow(zone()); return n > h[0] + 0.5 && n < h[1] - 0.5 ? n : h[1] - 2.5; }
  function sunNow() { return K.sun(K.clock(zone(), sunHour()), S.city.c[1], S.city.c[0]); }
  function sunlight() {
    var box = $('#fr-sun'); box.hidden = !(S.tilt && S.city);
    if (box.hidden) { see('cast', false); return; }
    var h = hours(), now = sunHour(), s = sunNow(), low = s.alt < 12, inp = $('#fr-hour'), m = Math.round((now % 1) * 60), H = Math.floor(now) + (m === 60 ? 1 : 0);
    inp.min = h[0]; inp.max = h[1]; inp.value = now; $('#fr-hourout').textContent = (H % 12 || 12) + ':' + ('0' + m % 60).slice(-2) + (H % 24 < 12 ? ' am' : ' pm');
    inp.setAttribute('aria-valuetext', $('#fr-hourout').textContent);
    map.setLight({ anchor: 'map', position: [1.3, s.az, Math.max(15, 90 - s.alt)], color: low ? '#ffe8cf' : '#ffffff', intensity: dark() ? 0.28 : low ? 0.5 : 0.42 });
    if (map.setSky) map.setSky(dark() ? { 'sky-color': '#0b1218', 'horizon-color': '#1c2731', 'fog-color': '#14191e', 'fog-ground-blend': 0.7, 'sky-horizon-blend': 0.6 } : { 'sky-color': low ? '#a9c4dc' : '#b7d3e6', 'horizon-color': low ? '#f7dfc2' : '#eef3f6', 'fog-color': low ? '#f3e8da' : '#f1f2f3', 'fog-ground-blend': 0.7, 'sky-horizon-blend': 0.6 });
    shadows();
  }
  /* only when it changes: any setting repaints the map, and a repaint ends in `idle`, which asks again */
  function see(id, on) { if (map.getLayer(id) && (map.getLayoutProperty(id, 'visibility') !== 'none') !== on) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); }
  function shadows() {
    if (!ready || !S.city || !map.getLayer('build3')) return;
    var on = S.tilt && !S.air && map.getZoom() >= 13.8;
    see('cast', on); if (!on) return;
    var at = map.getCenter(), c = [at.lng, at.lat], half = Math.min(2600, Math.max(700, 1500 * Math.pow(2, 15 - map.getZoom()))), kx = 111320 * Math.cos(at.lat * Math.PI / 180), list = [];
    map.querySourceFeatures('osm', { sourceLayer: 'building' }).forEach(function (f) {
      var g = f.geometry, p = f.properties; if (p.hide_3d) return;
      var rings = (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []).map(function (x) { return x[0]; }).filter(function (r) { return Math.abs(r[0][0] - c[0]) * kx < half * 1.15 && Math.abs(r[0][1] - c[1]) * 111320 < half * 1.15; });
      if (rings.length) list.push({ h: p.render_height || 6, b: p.render_min_height || 0, rings: rings });
    });
    if (map.getZoom() >= 14.6) landmarks(list); // further out the tiles join whole blocks into one shape
    var key = [c[0].toFixed(4), c[1].toFixed(4), Math.round(half), sunHour().toFixed(2), list.length, dark()].join(); if (key === cast) return; cast = key;
    if (!shade) { shade = document.createElement('canvas'); shade.width = shade.height = WB.handheld() ? 1024 : 2048; }
    var corners = K.paint(shade, list, c, half, sunNow(), dark());
    if (!map.getSource('cast')) { map.addSource('cast', { type: 'canvas', canvas: shade, coordinates: corners, animate: false }); map.addLayer({ id: 'cast', type: 'raster', source: 'cast', paint: { 'raster-opacity': dark() ? 0.42 : 0.24, 'raster-fade-duration': 0 } }, 'build3'); }
    else { var src = map.getSource('cast'); src.setCoordinates(corners); src.play(); src.pause(); map.setPaintProperty('cast', 'raster-opacity', (dark() ? 0.42 : 0.24) + (list.length % 2) * 0.001); }
  }
  function set(id, data) { var s = map && map.getSource && map.getSource(id); if (s) s.setData(data); }
  function repaint() {
    if (!ready) return;
    set('koms', Kom.lines()); set('kstart', Kom.starts()); set('routes', lines()); set('tint', tint()); set('dots', dots()); set('ticks', ticks()); set('taps', taps()); set('done', fc([])); set('pick', fc([]));
    if (S.route && map.getLayer('k-txt')) { map.setPaintProperty('k-txt', 'text-color', color(S.route.i)); map.setPaintProperty('k-dot', 'circle-stroke-color', color(S.route.i)); }
    landmarks(); sunlight();
    var inCity = !!S.city || S.koms;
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
        markers.push(calmPin(new maplibregl.Marker({ element: b })).setLngLat([s.ll[1], s.ll[0]]).addTo(map));
      });
      return;
    }
    var seen = {};
    shown().forEach(function (r) { var s = r.stops[0]; if (!s || seen[s.n]) return; seen[s.n] = 1;
      var d = document.createElement('div'); d.className = 'fr-start'; d.innerHTML = '<i></i><span>' + esc(r.drive ? r.name + ', ' + r.drive + ' min' : s.n) + '</span>';
      markers.push(calmPin(new maplibregl.Marker({ element: d, anchor: 'left', offset: [-7, 0] })).setLngLat(r.t.xy[0]).addTo(map)); });
  }
  function pad() {
    if (WB.handheld() && !S.city) return { top: 60, right: 46, bottom: 40, left: 26 };
    if (WB.handheld()) return { top: 30, right: 66, bottom: S.city ? 118 : 40, left: 30 };
    return { top: 100, right: S.city && !S.route ? 130 : S.tilt ? 120 : 48, bottom: S.tilt ? 130 : 104, left: S.tilt ? 120 : 60 };
  }
  function move(b, o) {
    if (!map) return;
    o = o || {};
    var opt = { padding: pad(), duration: calm.matches || o.now ? 0 : o.ms || 1100, pitch: S.tilt && S.city ? 55 : 0, bearing: S.tilt && S.city ? map.getBearing() : 0, maxZoom: 15.5, essential: false };
    map.fitBounds([[b[0], b[1]], [b[2], b[3]]], opt);
  }
  function fit(o) {
    if (S.koms) { var kb = Kom.bounds(); if (kb) move(kb, o); return; }
    if (!S.city) return move([-126.8, 25.2, -68.5, 48.8], o);
    var pts = [];
    var list = shown(), town = list.filter(function (r) { return !r.drive; });
    (S.route ? [S.route] : S.far || !town.length ? list : town).forEach(function (r) { pts = pts.concat(r.t.xy); });
    if (pts.length) move(G.bounds(pts), o);
  }

  function start() {
    if (!window.maplibregl) return fail('The map library did not load. Routes and GPX files still work.');
    try {
      map = new maplibregl.Map({ container: 'fr-map', style: window.FRStyle.make(dark()), bounds: [[-126.8, 25.2], [-68.5, 48.8]], fitBoundsOptions: { padding: 40 }, attributionControl: false, minZoom: 1, maxZoom: 18, dragRotate: true, cooperativeGestures: false });
    } catch (e) { map = null; return fail('This browser cannot draw the map (WebGL is off). Routes and GPX files still work.'); }
    window.FirstRanger.map = map;
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-left');
    if (navigator.geolocation) map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true, showUserHeading: true, fitBoundsOptions: { maxZoom: 14 } }), 'top-left');
    var bar = new maplibregl.ScaleControl({ maxWidth: 90, unit: S.unit === 'mi' ? 'imperial' : 'metric' }), length = bar._onMove, read = 0;
    if (length) bar._onMove = function () { if (!S.fly || performance.now() - read > 1000) { read = performance.now(); length(); } }; // it reads the depth buffer too
    map.addControl(bar, 'bottom-left');
    map.on('idle', shadows);
    map.on('style.load', function () { ready = true; cast = ''; overlay(); repaint(); });
    map.once('load', function () { document.body.dataset.map = 'on'; });
    map.on('error', function (e) { if (/openfreemap|Failed to fetch/i.test(String(e.error && e.error.message)) && !map.areTilesLoaded()) status('Base map is slow or offline. Routes are still drawn.'); });

    var tip = $('#fr-tip');
    function hot(e, html) { tip.innerHTML = html; tip.hidden = false; tip.style.transform = 'translate(' + Math.min(e.point.x + 14, map.getContainer().clientWidth - tip.offsetWidth - 8) + 'px,' + (e.point.y + 14) + 'px)'; }
    var last = null;
    map.on('mousemove', function (e) {
      if (S.fly) return;
      if (S.koms) { var g = under(e.point, 5), k = g && Kom.name(g); map.getCanvas().style.cursor = k ? 'pointer' : ''; if (k) hot(e, '<b style="color:' + k.c + '">' + esc(k.n) + '</b><span>' + k.t + '</span>'); else tip.hidden = true; return; }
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
      if (S.koms) { var g = under(p, 8); if (g) go('koms', g); return; }
      if (!S.city) { var c = map.queryRenderedFeatures(box, { layers: ['c-dot', 'c-txt'] })[0]; if (c) go(c.properties.id); return; }
      var f = map.queryRenderedFeatures(box, { layers: ['r-hit'] }).filter(function (x) { return !S.route || x.properties.i !== S.route.i; })[0];
      if (f && !map.queryRenderedFeatures(p, { layers: ['r-hit'] }).some(function (x) { return S.route && x.properties.i === S.route.i; })) go(S.city.id, S.city.routes[f.properties.i].id);
    });
    ['dragstart', 'wheel', 'touchstart'].forEach(function (n) { map.on(n, function () { if (S.fly) flyStop(); }); });
    new MutationObserver(function () { if (!map) return; if (ready) map.setTerrain(null); ready = false; /* the map cannot draw the ground between two styles; overlay() raises it again */ map.setStyle(window.FRStyle.make(dark()), { diff: false }); render(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    var ro = new ResizeObserver(function () { map.resize(); }); ro.observe($('#fr-map'));
  }
  /* the KOM segment under a point: the best placed one where several share a street */
  function under(p, d) { var f = map.getLayer('m-hit') ? map.queryRenderedFeatures([[p.x - d, p.y - d], [p.x + d, p.y + d]], { layers: ['m-num', 'm-hit'] }) : []; f.sort(function (a, b) { return Math.abs(a.properties.k) - Math.abs(b.properties.k); }); return f[0] ? f[0].properties.id : null; }
  var warm = null;
  function heat(id) {
    if (warm === id || !ready) return;
    S.index.cities.forEach(function (c, i) { map.setFeatureState({ source: 'dots', id: i }, { hot: c.id === id }); }); warm = id;
  }
  function fail(t) { var p = $('#fr-fail'); p.textContent = t; p.hidden = false; }
  function status(t) { $('#fr-status').textContent = t || ''; }

  /* with terrain every marker reads the depth buffer as the map moves, which costs a third of the frames of a flight */
  function calmPin(m) { var u = m._updateOpacity; if (u) m._updateOpacity = function (now) { if (!S.fly) return u.call(m, now); m._element.style.opacity = '1'; }; return m; }

  /* ---------- a point running along the selected route ---------- */
  function cursor(d) {
    charts.forEach(function (f) { f(d); });
    if (!map) return;
    if (d == null || !S.route) { if (runner) { runner.remove(); runner = null; } return; }
    if (!runner) { var e = document.createElement('div'); e.className = 'fr-run'; runner = calmPin(new maplibregl.Marker({ element: e })).setLngLat(G.at(S.route.t, d)).addTo(map); }
    runner.getElement().style.setProperty('--c', color(S.route.i));
    runner.setLngLat(G.at(S.route.t, d));
  }
  /* the figure of the flight: a runner, or a rider on the Synapse (js/avatar.js, loaded with the first flight) */
  var figures = {}, rate = 1, RATES = [1, 2, 4];
  function figure() {
    var k = S.sport; if (figures[k]) return figures[k];
    return (figures[k] = import('./avatar.js').then(function (m) { return m.create({ ride: k === 'ride' }); }).catch(function () { figures[k] = null; return null; })); // without it the point flies
  }
  function setRate(v) { rate = v; $('#fr-rate').textContent = v + '×'; $('#fr-rate').setAttribute('aria-label', 'Flight speed ' + v + ' times'); }
  function fly() {
    if (S.fly) return flyStop();
    if (!map || !S.city) return;
    if (!S.route) { var r = shown()[0] || S.city.routes[0]; go(S.city.id, r.id); figure(); setTimeout(fly, calm.matches ? 50 : 1300); return; }
    if (WB.handheld()) WB.sheet('');
    var t = S.route.t, z = S.route.z, km = t.len / 1000, ms = 1000 * (ride() ? Math.max(30, Math.min(150, km * 3)) : Math.max(25, Math.min(75, km * 4.5)));
    var c0 = calm.matches, side = ride() ? 32 : 26, near = 60, run = ++flyId, d = 0, was = null, said = -1, man = null, pin = null, face = null, brg; S.fly = run; // `side`: the camera follows from behind and to the right
    var way = function (d) { return G.bearing(G.at(t, Math.max(0, d - near / 2)), G.at(t, Math.min(t.len, d + near))); }, turn = function (a, b) { return ((b - a + 540) % 360) - 180; }, slope = function (d) { var a = Math.max(0, d - 90), b = Math.min(t.len, d + 90); return (G.height(z, t.len, b) - G.height(z, t.len, a)) / Math.max(1, b - a); };
    brg = G.bearing(G.at(t, 0), G.at(t, 250)) - side;
    $('#fr-fly').textContent = 'Stop'; $('#fr-fly').setAttribute('aria-pressed', 'true'); $('#fr-rate').hidden = false;
    lent = !c0 && !S.tilt; if (lent) tilt(true);
    if (!c0) map.easeTo({ center: G.at(t, 0), zoom: 16.1, pitch: 60, bearing: brg, duration: 1200, padding: { top: 0, right: 0, bottom: 0, left: 0 }, essential: true });
    function stand(f) { // the figure takes the place of the point
      if (!f || S.fly !== run) return;
      cursor(null); man = f; f.paint(color(S.route.i)); f.canvas.className = 'fr-man'; f.canvas.setAttribute('aria-hidden', 'true');
      pin = flown = calmPin(new maplibregl.Marker({ element: f.canvas, offset: [0, -(f.base - 0.5) * f.size], subpixelPositioning: true })).setLngLat(G.at(t, d)).addTo(map); pose(0, true);
    }
    function pose(dt, still) {
      var h = way(d), by = face == null ? 0 : turn(face, h) * (1 - Math.exp(-dt * 7)); face = face == null ? h : face + by;
      man.draw({ heading: face, bearing: map.getBearing(), pitch: map.getPitch(), slope: slope(d), bend: dt ? by / dt : 0, dt: dt, still: still || c0, sun: S.tilt ? sunNow() : null, dark: dark() }); pin.setLngLat(G.at(t, d));
    }
    function step(now) {
      if (S.fly !== run) return;
      var dt = was == null ? 0 : Math.min(0.25, (now - was) / 1000); was = now; d = Math.min(t.len, d + t.len / ms * 1000 * dt * rate); var p = G.at(t, d);
      if (man) charts.forEach(function (f) { f(d); }); else cursor(d);
      set('done', fc([{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: G.upTo(t, Math.max(1, d)) } }]));
      if (!c0) { if (t.len - d > 60) brg += turn(brg, G.bearing(p, G.at(t, Math.min(t.len, d + 260))) - side) * (1 - Math.exp(-dt * 1.3 * Math.sqrt(rate))); map.jumpTo({ center: p, bearing: brg }); }
      if (man) pose(dt, d >= t.len);
      var k = -1; S.route.stops.forEach(function (s, i) { if (s.km * 1000 <= d + 40) k = i; });
      if (k !== said) { said = k; mark(k); var s = S.route.stops[k]; if (s) sub(num(s.km) + ' · ' + s.n); }
      if (d < t.len) requestAnimationFrame(step); else setTimeout(function () { if (S.fly === run) flyStop(true); }, 1400);
    }
    var ready = figure(), late = function (v) { return new Promise(function (ok) { setTimeout(ok, v); }); };
    ready.then(stand); cursor(0); late(c0 ? 0 : 1250).then(function () { return Promise.race([ready, late(4000)]); }).then(function () { requestAnimationFrame(step); });
  }
  var flyId = 0, lent = false, flown = null; // lent: 3D was switched on for the flight only
  function flyStop(back) {
    if (!S.fly) return;
    S.fly = 0; $('#fr-fly').textContent = 'Fly'; $('#fr-fly').setAttribute('aria-pressed', 'false'); $('#fr-rate').hidden = true; setRate(1);
    if (flown) { flown.remove(); flown = null; }
    cursor(null); set('done', fc([])); mark(-1); titles(); if (lent) { lent = false; tilt(true); if (!back) map.easeTo({ pitch: 0, bearing: 0, duration: calm.matches ? 0 : 500 }); } if (back) fit();
  }
  function mark(k) {
    markers.forEach(function (m, i) { m.getElement().classList.toggle('is-on', i === k); });
    document.querySelectorAll('.fr-stop').forEach(function (e, i) { e.classList.toggle('is-on', i === k); });
  }
  function toStop(k, fromMap) {
    var s = S.route.stops[k]; if (!s) return;
    flyStop(); mark(k); sub(num(s.km) + ' · ' + s.n); cursor(s.km * 1000);
    if (map && !fromMap) { if (WB.handheld()) WB.sheet(''); map.easeTo({ center: [s.ll[1], s.ll[0]], zoom: Math.max(S.tilt ? 16.2 : 15, map.getZoom()), pitch: S.tilt ? 62 : 0, duration: calm.matches ? 0 : S.tilt ? 1600 : 900, padding: { top: 0, right: 0, bottom: 0, left: 0 } }); }
    if (fromMap && !WB.handheld()) { WB.tab('stops'); var li = document.querySelectorAll('.fr-stop')[k]; if (li) li.scrollIntoView({ block: 'nearest' }); }
  }

  /* ---------- navigation ---------- */
  function has(sport, id) { return sets(sport).cities.some(function (c) { return c.id === id; }); }
  function sets(sport) { return sport === 'ride' ? S.all.ride : S.all; }
  /** #city/route is a run, #ride/city/route a ride. A city with rides only opens as a ride. */
  function hash() {
    var h = location.hash.replace(/^#/, '').split('/').filter(Boolean), sport = h[0] === 'ride' || h[0] === 'run' ? h.shift() : null;
    return { sport: sport || (h[0] ? (!has('run', h[0]) && has('ride', h[0]) ? 'ride' : 'run') : S.sport), city: h[0], route: h[1], rev: h[2] === 'reverse' };
  }
  function link(city, route, rev) { var p = (ride() ? ['ride'] : []).concat(city || [], route || [], route && rev ? 'reverse' : []); return p.length ? '#' + p.join('/') : ''; }
  function go(city, route, rev) {
    var h = link(city, route, rev);
    if (location.hash !== h) history.pushState(null, '', h || location.pathname + location.search);
    apply(true);
  }
  function setSport(sport) {
    if (S.sport === sport) return;
    var c = S.koms ? 'koms' : S.city && has(sport, S.city.id) ? S.city.id : null;
    S.sport = sport; keep(); Kom.sport(); go(c);
  }
  function load(id) {
    var key = S.sport + '/' + id, dir = ride() ? 'data/ride/' : 'data/', index = S.index;
    if (cache[key]) return Promise.resolve(cache[key]);
    return fetch(dir + id + '.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
      var meta = index.cities.filter(function (c) { return c.id === id; })[0];
      var c = { id: id, name: meta.name, st: meta.st, tz: S.all.zones[meta.st], hub: meta.hub, c: meta.c, routes: d.routes.map(function (r, i) { r.i = i; r.t = G.track(G.decode(r.line)); return r; }) };
      return (cache[key] = c);
    });
  }
  var turn = 0;
  function apply(user) {
    var h = hash(), n = ++turn;
    flyStop(); cursor(null);
    if (h.city === 'koms' && S.city) S.from = [S.city.id, S.route && S.route.id, S.route && S.route.rev];
    if (h.sport !== S.sport || S.index !== sets(h.sport)) { S.sport = h.sport; S.index = sets(h.sport); S.band = 0; S.city = S.route = null; warm = null; keep(); }
    document.body.dataset.sport = S.sport;
    if (h.city === 'koms') return hunt(h.route, n);
    S.koms = false;
    var known = h.city && has(S.sport, h.city);
    if (!known) { var had = S.city; if (h.city) history.replaceState(null, '', location.pathname + location.search); S.city = S.route = null; S.band = 0; render(); repaint(); fit({ now: !user && !had }); WB.tab('cities'); return; }
    status('Loading ' + h.city.replace(/-/g, ' '));
    load(h.city).then(function (c) {
      if (n !== turn) return;
      var same = S.city === c, r = c.routes.filter(function (x) { return x.id === h.route; })[0] || null, was = S.route;
      if (!same) { S.band = 0; S.far = false; }
      S.city = c; S.route = r; S.leg = null; status(''); face(r, h.rev);
      render(); repaint(); fit({ ms: same ? 900 : 2200 });
      var tab = WB.current();
      if (S.want) { WB.tab(S.want); S.want = null; } else if (r) { if (tab === 'cities') WB.tab('routes'); } else if (!same || tab !== 'routes') WB.tab('routes');
      if (r && was !== r) { var el = document.querySelector('.fr-card.is-on'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); }
    }).catch(function () { if (n === turn) status('Could not load this city. Check the connection and try again.'); });
  }

  /* ---------- the KOMs tab: segments instead of routes on the map ---------- */
  function hunt(id, n) {
    var fresh = !S.koms; S.city = S.route = null; S.koms = true; status('Loading KOM targets');
    if (WB.current() !== 'koms') WB.tab('koms');
    Kom.load().then(function () {
      if (n !== turn) return;
      if (id && !Kom.open(id)) history.replaceState(null, '', link('koms')); if (!id) Kom.open(null);
      status(''); render(); repaint(); fit({ ms: fresh ? 1800 : 800 });
      var el = document.querySelector('.fr-kom.is-on'); if (el) { if (WB.handheld() && !fresh) WB.sheet('panel'); el.scrollIntoView({ block: 'nearest' }); }
    }).catch(function () { if (n === turn) { status('Could not load the KOM targets. Check the connection and try again.'); } });
  }
  document.addEventListener('wb:tab', function (e) {
    var t = e.detail.tab; if (!e.detail.user || !S.all) return;
    if (t === 'koms') { if (!S.koms) go('koms'); return; }
    if (!S.koms) return;
    var f = S.from || (t === 'cities' ? [] : ['urbana-champaign']); S.want = f[0] ? t : null; go(f[0], f[1], f[2]);
  });

  /* ---------- panel ---------- */
  function sub(t) { $('#fr-sub').textContent = t; }
  function titles() {
    var a = S.index.cities, n = a.reduce(function (s, c) { return s + c.routes.length; }, 0);
    if (S.koms) { var k0 = Kom.title(); $('#fr-ttl').textContent = k0[0]; sub(k0[1]); document.title = k0[0] + ' | First Ranger'; return; }
    if (!S.city) { $('#fr-ttl').textContent = ride() ? 'US cycling routes' : 'US running routes'; sub(a.length + ' cities · ' + n + ' routes'); document.title = 'First Ranger | ' + (ride() ? 'Cycling' : 'Running') + ' routes for US cities'; return; }
    if (S.route) { $('#fr-ttl').textContent = S.route.name; sub(S.city.name + ' · ' + num(S.route.km) + ' · ' + high(S.route.gain) + ' climb'); document.title = S.route.name + ', ' + S.city.name + ' | First Ranger'; return; }
    var k = shown().map(function (r) { return r.km; });
    $('#fr-ttl').textContent = S.city.name;
    sub(k.length ? k.length + ' routes · ' + num(Math.min.apply(0, k), 1) + ' to ' + num(Math.max.apply(0, k)) : 'No route of this length');
    document.title = S.city.name + (ride() ? ' cycling' : ' running') + ' routes | First Ranger';
  }
  function shape(r, i, w, h) { return '<svg class="fr-shape" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true"><path d="' + r + '" stroke="' + color(i) + '"/></svg>'; }

  var REGION = { Midwest: 'IL IN IA KS MI MN MO NE ND OH SD WI', Northeast: 'CT DC DE MA MD ME NH NJ NY PA RI VT', South: 'AL AR FL GA KY LA MS NC OK SC TN TX VA WV', West: 'AK AZ CA CO HI ID MT NM NV OR UT WA WY' };
  function region(c) { return Object.keys(REGION).filter(function (k) { return REGION[k].split(' ').indexOf(c.st) >= 0; })[0]; }
  function drawCities() {
    var q = S.q.trim().toLowerCase(), out = '', part = null, list = S.index.cities.slice(), away = function (c) { return G.dist(S.near, c.c); }, by = !q && !S.near, order = Object.keys(REGION);
    if (S.near) list.sort(function (a, b) { return away(a) - away(b); });
    if (by) list.sort(function (a, b) { return order.indexOf(region(a)) - order.indexOf(region(b)) || a.name.localeCompare(b.name); });
    list.forEach(function (c) {
      if (by && region(c) !== part) { part = region(c); out += '<h3 class="fr-region">' + part + '</h3>'; }
      var hits = [];
      if (q && (c.name + ' ' + c.st).toLowerCase().indexOf(q) < 0) {
        c.routes.forEach(function (r) { if (r.name.toLowerCase().indexOf(q) >= 0) hits.push([r, r.name]); else r.stops.some(function (s) { if (s.toLowerCase().indexOf(q) >= 0) { hits.push([r, s]); return true; } return false; }); });
        if (!hits.length) return;
      }
      var k = c.routes.map(function (r) { return r.km; });
      out += '<div class="fr-city' + (S.city && S.city.id === c.id ? ' is-on' : '') + '"><button type="button" data-city="' + c.id + '"><span class="fr-shapes">' + c.routes.slice(0, 5).map(function (r, i) { return shape(r.shape, i, 34, 26); }).join('') + '</span><b>' + esc(c.name) + '</b><small>' + c.routes.length + ' routes · ' + num(Math.min.apply(0, k), 1) + ' to ' + num(Math.max.apply(0, k)) + (S.near ? ' · ' + far(away(c)) : '') + '</small></button>' +
        hits.slice(0, 4).map(function (x) { return '<button type="button" class="fr-hit" data-city="' + c.id + '" data-route="' + x[0].id + '">' + esc(x[1]) + (x[1] !== x[0].name ? ' <small>' + esc(x[0].name) + '</small>' : '') + '</button>'; }).join('') + '</div>';
    });
    $('#fr-cities').innerHTML = out || '<p class="fr-none">No city or landmark matches.</p>';
  }
  function far(m) { var v = S.unit === 'mi' ? m / G.MI : m / 1000; return (v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString('en-US')) + ' ' + S.unit + ' away'; }
  function near() {
    if (S.near) { S.near = null; $('#fr-near').setAttribute('aria-pressed', 'false'); return drawCities(); }
    status('Finding your location');
    navigator.geolocation.getCurrentPosition(function (p) { S.near = [p.coords.longitude, p.coords.latitude]; status(''); $('#fr-near').setAttribute('aria-pressed', 'true'); drawCities(); }, function () { status('Your location is not available. Allow it in the browser and try again.'); }, { maximumAge: 600000, timeout: 12000 });
  }
  function pick(msg) { return '<p class="fr-none">' + msg + '</p><button type="button" class="wb-btn" data-tabto="cities">Choose a city</button>'; }
  function count(r, k) { return r.wc.filter(function (w) { return w[0] === k; }).length; }
  function facts(r) {
    var f = [['Climb', high(r.gain)], ['Time at ' + (ride() ? speedText(S.kmh) : paceText()), G.time(minutes(r))], r.way ? ['Steepest', r.steep + '%'] : ['Off the road', Math.round(r.off) + '%'], ['Paved', r.paved == null ? 'Not mapped' : Math.round(r.paved) + '%'], ['Water', count(r, 'w')], ['Restrooms', count(r, 't')]];
    var tip = { 'Off the road': 'Share on paths, sidewalks and pedestrian streets, from OpenStreetMap', 'Steepest': 'Over 200 m, estimated from terrain data', 'Paved': 'Of the length with a mapped surface', 'Climb': 'Estimated from terrain data', 'Water': 'Mapped within 70 m of the route. Many are off in winter.', 'Restrooms': 'Mapped within 70 m of the route. Hours vary.' };
    return '<div class="wb-kpis fr-kpis">' + f.map(function (x) { return '<div class="wb-kpi"' + (tip[x[0]] ? ' title="' + tip[x[0]] + '"' : '') + '><span>' + x[0] + '</span><b>' + x[1] + '</b></div>'; }).join('') + '</div>' + roads(r);
  }
  /* how much of the route is on each type of road */
  function roads(r) {
    if (!r.way) return '';
    var sum = {}, from = 0; r.way.forEach(function (w) { sum[w[0]] = (sum[w[0]] || 0) + w[1] - from; from = w[1]; });
    var list = ROAD.filter(function (x) { return sum[x[0]] / r.km >= 0.005; }).map(function (x) { return [x[1] === 'Path' && !ride() ? 'Path or sidewalk' : x[1], pal(x), sum[x[0]] / r.km * 100]; });
    return '<div class="fr-roads" title="From OpenStreetMap. Busy: main roads without a mapped bike lane."><div>' + list.map(function (x) { return '<i style="flex:' + x[2].toFixed(1) + ';background:' + x[1] + '"></i>'; }).join('') + '</div><p>' + list.map(function (x) { return '<span><i style="background:' + x[1] + '"></i>' + x[0] + ' <b>' + Math.max(1, Math.round(x[2])) + '%</b></span>'; }).join('') + '</p></div>';
  }

  /* ---------- weather: Open-Meteo, no key ---------- */
  var wx = {}, SKY = [[0, 'clear'], [2, 'some clouds'], [3, 'cloudy'], [48, 'fog'], [57, 'drizzle'], [67, 'rain'], [77, 'snow'], [82, 'showers'], [86, 'snow showers'], [99, 'thunderstorms']];
  function deg(c) { return S.unit === 'mi' ? Math.round(c * 1.8 + 32) + '°F' : Math.round(c) + '°C'; }
  function wind(v) { return S.unit === 'mi' ? Math.round(v / 1.609344) + ' mph' : Math.round(v) + ' km/h'; }
  function hour(h) { return (h % 12 || 12) + (h % 24 < 12 ? ' am' : ' pm'); }
  function clock(t) { var h = +t.slice(11, 13); return (h % 12 || 12) + ':' + t.slice(14, 16) + (h < 12 ? ' am' : ' pm'); }
  function weather() {
    var c = S.city, w = wx[c.id];
    if (w && Date.now() - w.at < 9e5) return drawWeather();
    wx[c.id] = { at: Date.now() };
    fetch('https://api.open-meteo.com/v1/forecast?latitude=' + c.c[1].toFixed(2) + '&longitude=' + c.c[0].toFixed(2) + '&current=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m&hourly=apparent_temperature,precipitation_probability,wind_speed_10m&daily=sunrise,sunset&timezone=auto&forecast_days=2')
      .then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) { wx[c.id] = { at: Date.now(), d: d }; if (S.city === c) drawWeather(); }).catch(function () { delete wx[c.id]; });
  }
  /** The two daylight hours ahead that suit the sport best: mild, dry and with little wind. */
  function best(d) {
    var now = d.current.time.slice(0, 13), ideal = ride() ? 20 : 11, top = null, H = d.hourly;
    var cost = H.time.map(function (t, i) { return Math.abs(H.apparent_temperature[i] - ideal) + H.precipitation_probability[i] * 0.35 + H.wind_speed_10m[i] * (ride() ? 0.7 : 0.3); });
    H.time.forEach(function (t, i) {
      var day = t.slice(0, 10) === d.daily.time[0] ? 0 : 1;
      if (i + 1 >= cost.length || t.slice(0, 13) < now || t < d.daily.sunrise[day] || H.time[i + 1].slice(0, 13) >= d.daily.sunset[day].slice(0, 13)) return;
      var v = cost[i] + cost[i + 1]; if (!top || v < top.v - 1) top = { v: v, h: +t.slice(11, 13), day: day };
    });
    return top;
  }
  /** Wind along the last 40% of a route: positive pushes you home. */
  function homeWind(r, c) {
    var s = 0, n = 0; for (var d = r.t.len * 0.6; d < r.t.len - 300; d += 300) { s += Math.cos((G.bearing(G.at(r.t, d), G.at(r.t, d + 300)) - c.wind_direction_10m - 180) * Math.PI / 180); n++; }
    return n ? s / n * c.wind_speed_10m : 0;
  }
  function drawWeather() {
    var el = $('#fr-wx'), w = S.city && wx[S.city.id]; if (!el || !w || !w.d) return;
    var d = w.d, c = d.current, name = ''; SKY.some(function (x) { name = x[1]; return c.weather_code <= x[0]; });
    var b = best(d), late = c.time > d.daily.sunset[0], out = S.route && ride() && c.wind_speed_10m >= 12 ? homeWind(S.route, c) : 0;
    el.innerHTML = '<p><b>' + deg(c.temperature_2m) + '</b>, ' + name + '<span class="fr-wind" title="Wind from ' + ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(c.wind_direction_10m / 45) % 8] + '"><svg viewBox="0 0 16 16" aria-hidden="true" style="transform:rotate(' + Math.round(c.wind_direction_10m + 180) + 'deg)"><path d="M8 13.500V3M4.500 6.500L8 3l3.500 3.500" fill="none"/></svg>' + wind(c.wind_speed_10m) + '</span></p>' +
      '<p>' + (b ? 'Best ' + (b.day ? 'tomorrow' : 'today') + ', ' + hour(b.h) + ' to ' + hour(b.h + 2) + '. ' : '') + (late ? 'Sunrise ' + clock(d.daily.sunrise[1]) : 'Sunset ' + clock(d.daily.sunset[0])) + (Math.abs(out) >= 6 ? '. ' + (out > 0 ? 'Tailwind' : 'Headwind') + ' on the way home' : '') + '</p>' +
      '<a href="https://open-meteo.com/" target="_blank" rel="noopener" title="Weather data by Open-Meteo, CC BY 4.0">Open-Meteo</a>';
    el.hidden = false;
  }

  function drawRoutes() {
    var el = $('#fr-routes');
    if (!S.city) { el.innerHTML = pick('Routes appear here once a city is open.'); return; }
    var list = shown();
    el.innerHTML = '<div class="fr-head"><h2>' + esc(S.city.name) + '</h2><label class="fr-pace" title="Used for the times below">' + (ride() ? 'Speed' : 'Pace') + ' <select class="wb-select" id="fr-pace">' + paces() + '</select></label></div><div class="fr-wx" id="fr-wx" hidden></div>' +
      '<div class="wb-seg fr-bands" role="group" aria-label="Distance">' + bands().map(function (b, i) { var n = S.city.routes.filter(function (r) { return r.km >= b[0] && r.km < b[1]; }).length; return i > 2 && !n && ride() ? '' : '<button type="button" class="wb-btn" data-band="' + i + '" aria-pressed="' + (S.band === i) + '"' + (n ? '' : ' disabled') + '>' + b[S.unit === 'mi' ? 3 : 2] + '</button>'; }).join('') + '</div>' +
      list.map(function (r, k) {
        var on = S.route === r;
        return (r.drive && !(k && list[k - 1].drive) ? '<div class="fr-out"><h3>Worth the drive</h3><button type="button" class="wb-btn" data-far aria-pressed="' + S.far + '">Show all on the map</button></div>' : '') + '<article class="fr-card' + (on ? ' is-on' : '') + '" style="--c:' + color(r.i) + '"><button type="button" class="fr-main" data-route="' + r.id + '" aria-expanded="' + on + '">' + shape(r.shape, r.i, 34, 26) +
          '<span><b>' + esc(r.name) + '</b><small>' + esc(r.tag) + '</small>' + (r.drive ? '<em>' + ICON.car + r.drive + ' min from campus</em>' : '') + '</span><strong>' + num(r.km, 1) + '<i>' + S.unit + '</i></strong></button>' +
          (on ? '<div class="fr-more">' + facts(r) + '<div class="fr-prof" id="fr-prof-a"></div>' + ways(r) + legs(r) + '<dl>' + [['Start', r.stops[0] ? r.stops[0].n + (r.get ? '. ' + r.get : '') : r.get], ['Best', r.best], ['Watch', r.note], ['Stairs', r.steps >= 20 ? (S.unit === 'mi' ? Math.round(r.steps * 0.328084) * 10 + ' ft' : Math.round(r.steps / 10) * 10 + ' m') + ' in all' : '']].filter(function (x) { return x[1]; }).map(function (x) { return '<dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd>'; }).join('') + '</dl><div class="fr-acts">' + getFile(r, ' primary') + '<a class="wb-btn" href="https://www.google.com/maps/dir/?api=1&amp;destination=' + r.t.xy[0][1].toFixed(5) + ',' + r.t.xy[0][0].toFixed(5) + '" target="_blank" rel="noopener" title="Way to the start, in Google Maps">' + ICON.go + 'Directions</a><button type="button" class="wb-btn" data-tabto="stops">' + r.stops.length + ' stops</button>' + (r.strava ? '<a class="wb-btn" href="' + r.strava + '" target="_blank" rel="noopener">' + ICON.strava + 'Strava</a>' : '<button type="button" class="wb-btn" data-tabto="export">Strava, Garmin</button>') + '<button type="button" class="wb-btn" data-all>All routes</button></div></div>' : '') + '</article>';
      }).join('');
    if (S.route && list.indexOf(S.route) >= 0) profile(S.route, $('#fr-prof-a'));
    weather();
  }
  /* climbs, and the Strava segments that run the same way as the route */
  function rises(r) { return r.climbs || (r.climbs = G.climbs(r.z, r.t.len)); }
  function span(a, b) { var k = S.unit === 'mi' ? 1.609344 : 1; return S.unit + ' ' + (a / k).toFixed(1) + ' to ' + (b / k).toFixed(1); }
  /* six segments spread along the course come first; many of the rest cover the same stretch */
  function lead(seg, km) {
    var top = [];
    seg.filter(function (g) { return g.b - g.a <= Math.max(3, km * 0.3); }).sort(function (a, b) { return (b.b - b.a) - (a.b - a.a); }).forEach(function (g) {
      if (top.length < 6 && top.every(function (t) { return Math.min(t.b, g.b) - Math.max(t.a, g.a) < 0.2 * (g.b - g.a); })) top.push(g);
    });
    seg.forEach(function (g) { if (top.length < Math.min(6, seg.length) && top.indexOf(g) < 0) top.push(g); });
    return top.sort(function (a, b) { return a.a - b.a; });
  }
  function legs(r) {
    var up = rises(r), seg = (r.seg || []).filter(function (g) { return g.d > 0; }).sort(function (a, b) { return a.a - b.a; }), other = (r.seg || []).length - seg.length, top = lead(seg, r.km), b = G.bounds(r.t.xy);
    function row(a, z, c, name, note, id) { return '<li><button type="button" data-leg="' + a.toFixed(3) + ',' + z.toFixed(3) + ',' + c + '"><b>' + esc(name) + '</b><small>' + note + '</small></button>' + (id ? '<a href="https://www.strava.com/segments/' + id + '" target="_blank" rel="noopener" title="Open on Strava" aria-label="' + esc(name) + ' on Strava">' + ICON.strava + '</a>' : '') + '</li>'; }
    function list(gs) { return '<ul class="fr-legs is-seg">' + gs.map(function (g) { return row(g.a, g.b, 'S', g.n, num(g.b - g.a) + ', ' + span(g.a, g.b), g.id); }).join('') + '</ul>'; }
    var zoom = Math.max(9, Math.min(15, Math.log2(360 / Math.max(b[2] - b[0], (b[3] - b[1]) * 1.6, 0.01)) + 0.6)).toFixed(1), all = 'https://www.strava.com/maps/global-heatmap/segments?sport=' + (ride() ? 'Ride' : 'Run') + '#' + zoom + '/' + ((b[1] + b[3]) / 2).toFixed(4) + '/' + ((b[0] + b[2]) / 2).toFixed(4);
    return (up.length ? '<h4>Climbs</h4><ul class="fr-legs">' + up.map(function (c) { return row(c[0] / 1000, c[1] / 1000, c[2] >= 5 ? 4 : 3, num((c[1] - c[0]) / 1000) + ' at ' + c[2].toFixed(1) + '%', span(c[0] / 1000, c[1] / 1000)); }).join('') + '</ul>' : '') +
      '<h4>Strava segments</h4>' + (seg.length ? list(top) + (seg.length > 6 ? '<details class="fr-rest"><summary>' + (seg.length - 6) + ' more</summary>' + list(seg.filter(function (g) { return top.indexOf(g) < 0; })) + '</details>' : '') : '') +
      (other ? '<p class="fr-note">' + other + (seg.length ? ' more' : '') + ' the other way round.</p>' : '') +
      '<a class="fr-link" href="' + all + '" target="_blank" rel="noopener" title="Needs a free Strava account">' + ICON.strava + (seg.length || other ? 'All segments around this route' : 'See the segments on this route') + '</a>';
  }
  /* shows a climb or a segment on the map and on the profiles */
  function leg(v, zoom) {
    var p = v ? v.split(',') : null, c = p && (p[2] === 'S' ? '#fc4c02' : pal(GRADE[+p[2]])), xy = p && S.route ? G.cut(S.route.t, p[0] * 1000, Math.min(S.route.t.len, p[1] * 1000)) : null;
    set('pick', fc(xy ? [{ type: 'Feature', properties: { c: c }, geometry: { type: 'LineString', coordinates: xy } }] : []));
    charts.forEach(function (f) { f.band(p ? p[0] * 1000 : null, p ? p[1] * 1000 : 0, c); });
    if (zoom && xy) { if (WB.handheld()) WB.sheet(''); move(G.bounds(xy), { ms: 900 }); }
  }
  function paces() {
    if (ride()) return [16, 18, 20, 22, 25, 28, 30, 33].map(function (v) { return '<option value="' + v + '"' + (v === S.kmh ? ' selected' : '') + '>' + speedText(v) + '</option>'; }).join('');
    var o = ''; for (var p = 4; p <= 8.01; p += 0.5) { var keepP = S.pace; S.pace = p; o += '<option value="' + p + '"' + (Math.abs(keepP - p) < 0.01 ? ' selected' : '') + '>' + paceText() + '</option>'; S.pace = keepP; } return o; }

  function drawStops() {
    var el = $('#fr-stops');
    if (!S.city) { el.innerHTML = pick('Stops appear here once a route is open.'); return; }
    var bar = '<label class="fr-pick"><span class="wb-sr">Route</span><select class="wb-select" id="fr-pick">' + (S.route ? '' : '<option value="">Choose a route</option>') + S.city.routes.map(function (r) { return '<option value="' + r.id + '"' + (S.route === r ? ' selected' : '') + '>' + esc(r.name) + ', ' + num(r.km) + '</option>'; }).join('') + '</select></label>';
    if (!S.route) { el.innerHTML = bar; return; }
    var r = S.route;
    el.innerHTML = bar + '<div class="fr-prof" id="fr-prof"></div><ol class="fr-stoplist" style="--c:' + color(r.i) + '">' + r.stops.map(function (s, k) {
      return '<li class="fr-stop"><button type="button" data-stop="' + k + '"><i>' + (k + 1) + '</i><span><b>' + esc(s.n) + '</b>' + (s.b ? '<small>' + esc(s.b) + '</small>' : '') + '</span><em>' + num(s.km, 1) + '</em></button></li>';
    }).join('') + '</ol>';
    profile(r, $('#fr-prof'));
  }
  function profile(r, box) {
    var W = 360, L = 6, B = 18, T = 16, zs = r.z, lo = Math.min.apply(0, zs), hi = Math.max.apply(0, zs);
    var up = Math.max(26, Math.min(1, (hi - lo) / 30) * 84), H = B + T + up, span = up / 84 * 30 < 30 ? up / 84 * 30 : hi - lo; // under 30 m all courses share a scale: a flat one looks flat and takes less room
    var x = function (d) { return L + d / r.t.len * (W - 2 * L); }, y = function (z) { return H - B - (z - lo) / span * (H - B - T); };
    var d = zs.map(function (z, i) { return (i ? 'L' : 'M') + x(i / (zs.length - 1) * r.t.len).toFixed(1) + ' ' + y(z).toFixed(1); }).join('');
    var unit = S.unit === 'mi' ? G.MI : 1000, big = r.t.len / unit, st = big > 32 ? 10 : big > 14 ? 5 : big > 7 ? 2 : 1, tick = '';
    for (var k = st; k * unit < r.t.len - unit * st * 0.25; k += st) tick += '<line x1="' + x(k * unit) + '" x2="' + x(k * unit) + '" y1="' + (H - B) + '" y2="' + (H - B + 4) + '"/><text x="' + x(k * unit) + '" y="' + (H - 3) + '">' + k + '</text>';
    var el = function (m) { return S.unit === 'mi' ? Math.round(m * 3.28084) + ' ft' : Math.round(m) + ' m'; };
    box.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Elevation from ' + el(lo) + ' to ' + el(hi) + '"><g class="a">' + G.slopes(zs, r.t.len, STEEP).map(function (g) {
      var n = zs.length - 1, a = g[1], b = g[2], p = 'M' + x(a).toFixed(1) + ' ' + (H - B) + 'L' + x(a).toFixed(1) + ' ' + y(G.height(zs, r.t.len, a)).toFixed(1);
      for (var i = Math.ceil(a / r.t.len * n + 0.01); i < b / r.t.len * n - 0.01; i++) p += 'L' + x(i / n * r.t.len).toFixed(1) + ' ' + y(zs[i]).toFixed(1);
      return '<path d="' + p + 'L' + x(b).toFixed(1) + ' ' + y(G.height(zs, r.t.len, b)).toFixed(1) + 'L' + x(b).toFixed(1) + ' ' + (H - B) + 'Z" fill="' + pal(GRADE[g[0]]) + '"/>';
    }).join('') + '</g><rect class="b" y="' + (T - 8) + '" height="' + (H - B - T + 8) + '" width="0"/><path class="l" d="' + d + '" stroke="' + color(r.i) + '"/>' + (r.way ? '<g class="w">' + r.way.map(function (w, i) { var a = i ? r.way[i - 1][1] : 0; return '<rect x="' + x(a * 1000).toFixed(1) + '" y="' + (H - B) + '" width="' + Math.max(0.3, x(w[1] * 1000) - x(a * 1000)).toFixed(1) + '" height="4" fill="' + pal(ROAD.filter(function (k) { return k[0] === w[0]; })[0]) + '"/>'; }).join('') + '</g>' : '') + '<g class="s">' + r.stops.map(function (s) { var X = x(Math.min(r.t.len, s.km * 1000)); return '<circle cx="' + X.toFixed(1) + '" cy="' + y(G.height(zs, r.t.len, s.km * 1000)).toFixed(1) + '" r="2.6" stroke="' + color(r.i) + '"/>'; }).join('') + '</g><g class="t">' + tick + '</g><g class="x" visibility="hidden"><line y1="' + (T - 8) + '" y2="' + (H - B) + '"/><circle r="4" fill="' + color(r.i) + '"/></g></svg><p><span>' + el(lo) + ' to ' + el(hi) + ', ' + high(r.gain) + ' up</span><b></b></p>';
    var svg = box.firstChild, X = svg.querySelector('.x'), out = box.querySelector('b'), mark = svg.querySelector('.b');
    var draw = function (at) {
      if (at == null) { X.setAttribute('visibility', 'hidden'); out.textContent = ''; return; }
      var h = G.height(zs, r.t.len, at); X.setAttribute('visibility', 'visible');
      X.firstChild.setAttribute('x1', x(at)); X.firstChild.setAttribute('x2', x(at)); X.lastChild.setAttribute('cx', x(at)); X.lastChild.setAttribute('cy', y(h));
      var a = Math.max(0, at - 100), z = Math.min(r.t.len, at + 100), g = (G.height(zs, r.t.len, z) - G.height(zs, r.t.len, a)) / (z - a) * 100;
      out.textContent = num(at / 1000) + ' · ' + el(h) + ' · ' + (g < -0.05 ? '−' : '+') + Math.abs(g).toFixed(1) + '%';
    };
    draw.band = function (a, b, c) { mark.setAttribute('width', a == null ? 0 : Math.max(2, x(b) - x(a))); if (a != null) { mark.setAttribute('x', x(a)); mark.setAttribute('fill', c); } };
    charts = charts.filter(function (f) { return f.box !== box && document.contains(f.box); }); draw.box = box; charts.push(draw);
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
    var r = S.route, here = SITE + link(S.city.id, r && r.id, r && r.rev), sport = ride() ? 'Ride' : 'Run';
    el.innerHTML = '<h2>GPX files</h2>' + (r ? ways(r) : '') + '<ul class="fr-files">' + S.city.routes.map(function (x) { return '<li' + (x === r ? ' class="is-on"' : '') + ' style="--c:' + color(x.i) + '"><i></i><span>' + esc(x.name) + '<small>' + num(x.km) + '</small></span>' + getFile(x, x === r ? ' primary' : '') + '</li>'; }).join('') + '</ul>' +
      '<h2>Strava</h2>' + (r && r.strava ? '<p class="fr-open"><a class="wb-btn" href="' + r.strava + '" target="_blank" rel="noopener">' + ICON.strava + 'Open this route on Strava</a></p><p class="fr-note">Tap Save there and it joins your saved routes.' + (sides(r) ? ' There it runs ' + sides(r)[0].toLowerCase() + (r.rev ? '. For this direction, use the file.' : '.') : '') + '</p><details class="fr-rest"><summary>Use the GPX file instead</summary>' : '') + '<ol class="fr-how"><li>On strava.com, open Dashboard, My Routes, Create New Route.</li><li>Click the upload button and choose the GPX file.</li><li>Set the sport to ' + sport + ' and save. It then shows in the app under saved routes.</li></ol><p class="fr-note">Needs a computer. Strava may ask for a subscription.</p>' + (r && r.strava ? '</details>' : '') +
      '<h2>Garmin Connect</h2><ol class="fr-how"><li>Phone: open the GPX file, then Share (iPhone) or Open with (Android), Garmin Connect.</li><li>Computer: Training &amp; Planning, Courses, Import.</li><li>Choose ' + (ride() ? 'Road Cycling' : 'Running') + ', save, then Send to Device.</li></ol>' +
      '<h2>Send to phone</h2><div class="fr-send">' + qr(here) + '<div><p>Scan to open ' + (r ? 'this route' : 'this city') + ' on a phone and download there.</p><button type="button" class="wb-btn" data-copy="' + here + '">Copy link</button></div></div>';
  }
  function drawStrip() {
    $('#fr-strip').innerHTML = !S.city ? '' : (S.route ? '<button type="button" class="fr-chip" data-all>All</button>' : '') + shown().map(function (r) {
      return '<span class="fr-chip' + (S.route === r ? ' is-on' : '') + '" style="--c:' + color(r.i) + '"><button type="button" data-route="' + r.id + '"><i></i><b>' + esc(r.name) + '</b><small>' + num(r.km) + '</small></button>' + (S.route === r ? '<a href="' + gpx(r) + '" download="' + saved(r) + '"' + (r.made ? ' data-turned="' + r.id + '"' : '') + ' aria-label="Download GPX">' + ICON.down + '</a>' : '') + '</span>';
    }).join('');
    var on = $('#fr-strip .is-on'); if (on) $('#fr-strip').scrollLeft = on.offsetLeft - 60;
  }
  function render() {
    titles(); drawCities(); drawRoutes(); drawStops(); drawExport(); drawStrip(); Kom.draw();
    document.querySelectorAll('#fr-unit [data-unit]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.unit === S.unit)); });
    document.querySelectorAll('[data-sport][type]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.sport === S.sport)); });
    legend();
    ['#fr-fly', '#fr-3d', '#fr-wc', '#fr-color'].forEach(function (s) { $(s).disabled = !S.city; });
  }

  function legend() {
    var el = $('#fr-legend'), way = S.city && (S.route ? [S.route] : shown()).some(function (r) { return r.way; });
    $('#fr-color').value = S.color; $('#fr-color').options[2].disabled = !!S.city && !way;
    var rows = S.koms ? Kom.legend() : !S.city || S.color === 'route' ? [] : S.color === 'grade' ? GRADE.map(function (g) { return [g[0], pal(g)]; }) : way ? ROAD.slice(0, 4).map(function (x) { return [x[1], pal(x)]; }) : [];
    el.hidden = !rows.length; el.innerHTML = rows.map(function (x) { return '<span><i style="background:' + x[1] + '"></i>' + x[0] + '</span>'; }).join('');
  }
  function paintBy(v) { S.color = v; legend(); set('routes', lines()); set('tint', tint()); }

  /* ---------- controls ---------- */
  function tilt(still) { S.tilt = !S.tilt; $('#fr-3d').setAttribute('aria-pressed', String(S.tilt)); if (!map) return; tiltLayers(); if (still !== true) map.easeTo({ pitch: S.tilt ? 55 : 0, bearing: S.tilt ? map.getBearing() || -18 : 0, duration: calm.matches ? 0 : 700 }); }
  function air() { S.air = !S.air; $('#fr-air').setAttribute('aria-pressed', String(S.air)); if (map && ready) tiltLayers(); }
  function water() { S.wc = !S.wc; $('#fr-wc').setAttribute('aria-pressed', String(S.wc)); set('taps', taps()); }
  function units(u) {
    S.unit = u; keep(); render(); repaint();
    if (map) map._controls.forEach(function (c) { if (c.setUnit) c.setUnit(u === 'mi' ? 'imperial' : 'metric'); });
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-city],[data-route],[data-band],[data-stop],[data-tabto],[data-all],[data-unit],[data-copy],[data-sport],[data-far],[data-turn],[data-turned],[data-leg]'); if (!t || t.closest('.wb-tabs')) return;
    var d = t.dataset;
    if (d.copy) { navigator.clipboard.writeText(d.copy).then(function () { t.textContent = 'Copied'; }, function () { t.textContent = d.copy; }); return; }
    if (d.turned) { e.preventDefault(); var tr = S.city.routes.filter(function (r) { return r.id === d.turned; })[0]; return void turnFile(tr); }
    if (d.turn) { if (!!S.route.rev !== (d.turn === '1')) go(S.city.id, S.route.id, !S.route.rev); return; }
    if (d.leg) { S.leg = S.leg === d.leg ? null : d.leg; document.querySelectorAll('.fr-legs li').forEach(function (li) { li.classList.toggle('is-on', !!S.leg && li.contains(t)); }); leg(S.leg, true); if (!S.leg) fit(); return; }
    if (d.unit) return units(d.unit);
    if (d.sport) return setSport(d.sport);
    if (d.far != null) { S.far = !S.far; if (S.route) return go(S.city.id); drawRoutes(); return fit(); }
    if (d.tabto) { WB.tab(d.tabto); if (WB.handheld()) WB.sheet('panel'); return; }
    if (d.band) { S.band = +d.band; if (S.route) return go(S.city.id); render(); repaint(); fit(); return; }
    if (d.stop) return toStop(+d.stop);
    if ('all' in d) return go(S.city.id);
    if (d.city) { go(d.city, d.route); return; }
    if (d.route) { if (S.route && S.route.id === d.route) { if (t.closest('.fr-strip')) { WB.tab('routes'); WB.sheet('panel'); } else go(S.city.id); } else go(S.city.id, d.route); }
  });
  document.addEventListener('change', function (e) {
    if (e.target.id === 'fr-pace') { if (ride()) S.kmh = +e.target.value; else S.pace = +e.target.value; keep(); drawRoutes(); }
    if (e.target.id === 'fr-color') paintBy(e.target.value);
    if (e.target.id === 'fr-pick' && e.target.value) go(S.city.id, e.target.value);
  });
  document.addEventListener('pointerover', function (e) { var t = e.target.closest && e.target.closest('#fr-cities [data-city]'); if (map && !S.city) heat(t ? t.dataset.city : null); });
  ['pointerover', 'focusin'].forEach(function (n) { document.addEventListener(n, function (e) { var t = e.target.closest && e.target.closest('[data-leg]'); if (t && !S.fly && e.pointerType !== 'touch') leg(t.dataset.leg); }); });
  ['pointerout', 'focusout'].forEach(function (n) { document.addEventListener(n, function (e) { if (!S.fly && e.target.closest && e.target.closest('[data-leg]')) leg(S.leg); }); });
  $('#fr-q').addEventListener('input', function (e) { S.q = e.target.value; drawCities(); });
  if (navigator.geolocation) $('#fr-near').addEventListener('click', near); else $('#fr-near').hidden = true;
  $('#fr-home').addEventListener('click', function () { go(null); });
  $('#fr-fit').addEventListener('click', function () { flyStop(); fit(); });
  $('#fr-3d').addEventListener('click', function () { flyStop(); tilt(); });
  $('#fr-hour').addEventListener('input', function (e) { S.sun = +e.target.value; if (map && ready) sunlight(); });
  $('#fr-wc').addEventListener('click', water);
  $('#fr-air').addEventListener('click', air);
  $('#fr-fly').addEventListener('click', fly);
  ['pointerenter', 'focus'].forEach(function (n) { $('#fr-fly').addEventListener(n, function () { if (map && S.city) figure(); }); });
  $('#fr-rate').addEventListener('click', function () { setRate(RATES[(RATES.indexOf(rate) + 1) % RATES.length]); });
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    var k = e.key.toLowerCase();
    if (k === 's') setSport(ride() ? 'run' : 'ride');
    else if (k === 'f') { flyStop(); fit(); } else if (k === '0') go(null); else if (k === 'escape' && S.fly) flyStop();
    else if (!S.city) return;
    else if (k === 'd') { flyStop(); tilt(); } else if (k === 'w') water(); else if (k === 'a') air(); else if (k === 'c') { var o = $('#fr-color').options, n = (S.color === 'route' ? 1 : S.color === 'grade' && !o[2].disabled ? 2 : 0); paintBy(o[n].value); }
    else if (k === ' ' && !/BUTTON|A/.test(e.target.tagName)) { e.preventDefault(); fly(); }
    else if (/^[1-9]$/.test(k)) { var r = S.city.routes[+k - 1]; if (r) go(S.city.id, r.id); }
  });
  window.addEventListener('popstate', function () { apply(true); });
  window.addEventListener('hashchange', function () { var h = hash(); if (S.sport !== h.sport || (S.koms ? 'koms' : S.city ? S.city.id : undefined) !== h.city || S.koms || (S.route ? S.route.id : undefined) !== h.route || (S.route && !!S.route.rev !== h.rev && sides(S.route))) apply(true); });

  var Kom = window.FRKom({ state: S, esc: esc, dark: dark, icon: ICON, fc: fc, go: go, refresh: function () { render(); repaint(); fit(); } });
  window.FirstRanger = { state: S, go: go, map: null };
  fetch('data/cities.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
    S.all = d; S.index = d; S.index = sets(hash().sport); start(); apply(false);
    var day = new Date(d.checked + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    $('#fr-checked').textContent = 'Checked on maps ' + day + ', not on foot. Follow local signs and closures.'; document.body.dataset.ready = '1';
  }).catch(function () { fail('The route list did not load. Check the connection and reload.'); });
})();
