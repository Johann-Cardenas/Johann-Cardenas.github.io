/**
 * The KOMs tab: Strava segments around Champaign-Urbana that Johann could win, best chance first.
 *
 * data/kom.json comes from tools/kom.mjs: record, estimate and own times per segment. app.js calls
 * FRKom(ctx) once and hands over the map, the units and the navigation; the address is #koms/<segment>
 * or #ride/koms/<segment>.
 */
(function () {
  'use strict';
  var G = window.FRGeo;
  // chance of one all-out attempt on a good day: [from, name, light, dark]
  var BANDS = [[0.5, 'Good chance', '#0a5c50', '#5eead4'], [0.25, 'Within reach', '#17907f', '#2bb3a1'], [0.1, 'Stretch', '#6fae9f', '#2a7d73'], [0, 'Long shot', '#8f9ca8', '#667380']];
  var WIND = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  var SHOW = 25;

  window.FRKom = function (c) {
    var S = c.state, esc = c.esc, all = null, open = null, view = { tried: '', at: '', sort: 'p', more: false };

    function load() { return all ? Promise.resolve(all) : fetch('data/kom.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) { d.segments.forEach(function (s) { s.t = G.track(G.decode(s.line)); }); return (all = d); }); }
    /** Segments of the sport, ranked: the rank stays the same whatever the filters show. */
    function sport() { return all ? all.segments.filter(function (s) { return s.sport === S.sport; }) : []; }
    function rank(s) { return sport().indexOf(s) + 1; }
    function shown() {
      var by = { p: null, m: function (a, b) { return a.m - b.m; }, gap: function (a, b) { return gap(a) - gap(b); } }[view.sort];
      var list = sport().filter(function (s) { return (!view.tried || !!s.pr === (view.tried === 'y')) && (!view.at || s.at === view.at); });
      return by ? list.slice().sort(by) : list;
    }
    function gap(s) { return s.pr ? s.pr[0] / s.kom[0] : 99; }
    function band(s) { return BANDS.filter(function (b) { return s.p >= b[0]; })[0]; }
    function tone(s) { return band(s)[c.dark() ? 3 : 2]; }
    function clock(v) { v = Math.round(v); var h = Math.floor(v / 3600), m = Math.floor(v % 3600 / 60), s = ('0' + v % 60).slice(-2); return h ? h + ':' + ('0' + m).slice(-2) + ':' + s : m + ':' + s; }
    /** Pace of a run or speed of a ride over a segment. */
    function rate(s, sec) {
      var u = S.unit === 'mi' ? G.MI : 1000;
      return s.sport === 'ride' ? (s.m / sec * 3600 / u).toFixed(1) + (S.unit === 'mi' ? ' mph' : ' km/h') : clock(sec / s.m * u) + ' /' + S.unit;
    }
    function far(m) { return S.unit === 'mi' ? (m < 400 ? Math.round(m * 3.28084 / 10) * 10 + ' ft' : (m / G.MI).toFixed(2) + ' mi') : m < 1000 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(2) + ' km'; }
    function up(m) { return S.unit === 'mi' ? Math.round(m * 3.28084) + ' ft' : m + ' m'; }
    function day(d) { return new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); }
    function month(d) { return new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' }); }
    function percent(s) { return s.p >= 0.95 ? '95%' : s.p < 0.05 ? 'Under 5%' : Math.round(s.p * 20) * 5 + '%'; }
    function mine(s) { return !!s.pr && s.pr[0] <= s.kom[0]; }

    /* ---------- panel ---------- */
    function kpis(list) { return '<div class="wb-kpis fr-kpis">' + list.map(function (x) { return '<div class="wb-kpi"' + (x[2] ? ' title="' + esc(x[2]) + '"' : '') + '><span>' + x[0] + '</span><b>' + x[1] + '</b></div>'; }).join('') + '</div>'; }
    /** Three bars on one scale of speed: the record, what he can hope for, and his best so far. */
    function bars(s) {
      var top = s.m / Math.min(s.kom[0], s.est, s.pr ? s.pr[0] : 1e9), row = function (name, sec, cls) { return '<div class="' + cls + '"><span>' + name + '</span><i><u style="width:' + (s.m / sec / top * 100).toFixed(1) + '%"></u></i><b>' + rate(s, sec) + '</b></div>'; };
      return '<div class="fr-bars" role="img" aria-label="Speeds compared">' + row('KOM', s.kom[0], 'k') + row('Estimate', s.est, 'e') + (s.pr ? row('My best', s.pr[0], 'm') : '') + '</div>';
    }
    function more(s) {
      var need = s.kom[0] - 1, cut = s.pr ? s.pr[0] - need : 0;
      var rows = [['Where', esc(s.by || s.at)], ['Profile', far(s.m) + ', ' + up(s.up) + ' climb, ' + (s.gr > 0 ? '+' : s.gr < 0 ? '−' : '') + Math.abs(s.gr).toFixed(1) + '% on average'],
        ['Wind', s.wind == null ? '' : 'Best from the ' + WIND[Math.round(s.wind / 45) % 8]],
        ['History', s.pr ? s.tries + (s.tries === 1 ? ' attempt' : ' attempts') + (s.last && s.last[1] !== s.pr[1] ? ', the latest ' + clock(s.last[0]) + ' on ' + day(s.last[1]) : '') : 'Not tried yet'],
        ['Field', s.n1 ? s.n1.toLocaleString('en-US') + ' athletes, ' + s.n2.toLocaleString('en-US') + ' attempts' : ''], ['Watch', s.note ? esc(s.note) : '']];
      var at = s.t.xy[0];
      return '<div class="fr-more">' + kpis([['Time to beat', clock(s.kom[0]), 'Fastest man on Strava'], [s.sport === 'ride' ? 'Speed needed' : 'Pace needed', rate(s, need), 'To finish in ' + clock(need)], ['KOM set', month(s.kom[1]), day(s.kom[1])],
        ['My best', s.pr ? clock(s.pr[0]) : 'None', s.pr ? 'On ' + day(s.pr[1]) : ''], ['To cut', s.pr ? (cut > 0 ? clock(cut) + ' (' + Math.max(1, Math.round(cut / s.pr[0] * 100)) + '%)' : 'Nothing') : 'No time yet', 'From my best to one second under the KOM'], ['Estimate', clock(s.est), 'All out on a good day']]) + bars(s) +
        '<dl>' + rows.filter(function (r) { return r[1]; }).map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>'; }).join('') + '</dl>' +
        '<div class="fr-acts"><a class="wb-btn" href="https://www.strava.com/segments/' + s.id + '" target="_blank" rel="noopener">' + c.icon.strava + 'Strava</a><a class="wb-btn" href="https://www.google.com/maps/dir/?api=1&amp;destination=' + at[1] + ',' + at[0] + '" target="_blank" rel="noopener">' + c.icon.go + 'Directions to the start</a></div></div>';
    }
    function row(s) {
      var on = s === open;
      return '<li class="fr-kom' + (on ? ' is-on' : '') + '" style="--c:' + tone(s) + '"><button type="button" data-kom="' + s.id + '" aria-expanded="' + on + '"><i>' + rank(s) + '</i><span><b>' + esc(s.n) + '</b><small>' + esc(s.at) + ' · ' + far(s.m) + (s.pr ? ' · my best ' + clock(s.pr[0]) : '') + '</small></span>' +
        '<span class="fr-need"><b>' + (mine(s) ? 'Held' : rate(s, s.kom[0] - 1)) + '</b><small>' + (mine(s) ? clock(s.pr[0]) : percent(s) + ' chance') + '</small></span></button>' + (on ? more(s) : '') + '</li>';
    }
    function pickOne(id, label, list, value) { return '<select class="wb-select" id="' + id + '" aria-label="' + label + '">' + list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === value ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>'; }
    function draw() {
      var el = document.querySelector('#fr-koms'); if (!S.koms || !all) return;
      var list = shown(), total = sport(), places = total.map(function (s) { return s.at; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(), keep = open && list.indexOf(open) >= SHOW;
      var part = view.more || keep ? list : list.slice(0, SHOW);
      el.innerHTML = '<div class="fr-head"><h2>KOM targets</h2><small>Best chance first</small></div>' +
        '<div class="fr-form" title="Best efforts the estimates start from">' + all.me[S.sport].map(function (m) { return '<span>' + esc(m[0]) + ' <b>' + esc(m[1]) + '</b></span>'; }).join('') + '</div>' +
        '<div class="fr-sift">' + pickOne('fr-kt', 'Tried or not', [['', 'All segments'], ['y', 'Tried'], ['n', 'Not tried']], view.tried) + pickOne('fr-ka', 'Place', [['', 'Everywhere']].concat(places.map(function (p) { return [p, p]; })), view.at) + pickOne('fr-ks', 'Order', [['p', 'By chance'], ['m', 'Shortest first'], ['gap', 'Closest to my best']], view.sort) + '</div>' +
        (list.length ? '<ol class="fr-komlist">' + part.map(row).join('') + '</ol>' : '<p class="fr-none">No segment matches. Change the filters above.</p>') +
        (part.length < list.length ? '<button type="button" class="wb-btn" data-komall>Show all ' + list.length + '</button>' : '') +
        '<details class="fr-rest"><summary>How the chance is worked out</summary><p class="fr-note">The estimate is an optimistic one for Johann: recent best efforts over each distance, adjusted for the climb' + (S.sport === 'ride' ? ', a helpful wind on straight segments and the corners. It assumes pavement and no stops' : '') + '. The chance compares it with the record; very short segments are less certain because GPS decides a second or two. Records from Strava on ' + day(all.checked) + '; they change. ' + all.read + ' segments have been read so far, so more targets will follow. Segments that Strava flags as hazardous are left out' + (S.sport === 'ride' ? ', and so are steep descents, gravel and private paths' : '') + '. Obey signals and give way.</p></details>';
    }
    function title() { return open ? [open.n, open.at + ' · ' + far(open.m) + ' · KOM ' + clock(open.kom[0])] : ['KOM targets', 'Champaign-Urbana · ' + sport().length + (S.sport === 'ride' ? ' cycling' : ' running') + ' segments']; }

    /* ---------- map ---------- */
    function lines() {
      if (!S.koms || !all) return c.fc([]);
      return c.fc(shown().map(function (s) { return { type: 'Feature', properties: { id: s.id, c: tone(s), on: open ? (s === open ? 2 : 0) : 1, k: -rank(s) }, geometry: { type: 'LineString', coordinates: s.t.xy } }; }).sort(function (a, b) { return a.properties.on - b.properties.on || a.properties.k - b.properties.k; }));
    }
    function starts() {
      if (!S.koms || !all) return c.fc([]);
      return c.fc(shown().map(function (s) { return { type: 'Feature', properties: { id: s.id, c: tone(s), n: String(rank(s)), on: open ? (s === open ? 2 : 0) : 1, k: rank(s) }, geometry: { type: 'Point', coordinates: s.t.xy[0] } }; }));
    }
    function layers(map, halo, before) {
      map.addSource('koms', { type: 'geojson', data: lines() }); map.addSource('kstart', { type: 'geojson', data: starts() });
      var join = { 'line-cap': 'round', 'line-join': 'round' }, on = function (a, b, d) { return ['match', ['get', 'on'], 2, a, 1, b, d]; };
      map.addLayer({ id: 'm-case', type: 'line', source: 'koms', layout: join, paint: { 'line-color': halo, 'line-opacity': on(1, 0.9, 0.3), 'line-width': ['interpolate', ['linear'], ['zoom'], 9, on(6, 3, 2), 14, on(12, 7, 5)] } }, before);
      map.addLayer({ id: 'm-line', type: 'line', source: 'koms', layout: join, paint: { 'line-color': ['get', 'c'], 'line-opacity': on(1, 0.95, 0.35), 'line-width': ['interpolate', ['linear'], ['zoom'], 9, on(4, 2, 1.4), 14, on(8, 4, 3)] } }, before);
      map.addLayer({ id: 'm-arrow', type: 'symbol', source: 'koms', filter: ['==', ['get', 'on'], 2], layout: { 'symbol-placement': 'line', 'symbol-spacing': 80, 'icon-image': 'arrow', 'icon-size': 0.7, 'icon-allow-overlap': true, 'icon-ignore-placement': true } }, before);
      map.addLayer({ id: 'm-hit', type: 'line', source: 'koms', layout: join, paint: { 'line-color': '#000', 'line-opacity': 0.001, 'line-width': 18 } });
      map.addLayer({ id: 'm-num', type: 'symbol', source: 'kstart', layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Bold'], 'text-size': on(15, 12, 11), 'symbol-sort-key': ['get', 'k'], 'text-variable-anchor': ['center', 'top', 'bottom', 'left', 'right'], 'text-radial-offset': 0.6 }, paint: { 'text-color': ['get', 'c'], 'text-halo-color': halo, 'text-halo-width': 2.4, 'text-opacity': on(1, 1, 0.4) } });
    }
    function bounds() {
      if (open) return G.bounds(open.t.xy);
      var pts = []; shown().forEach(function (s) { pts = pts.concat(s.t.xy); }); return pts.length ? G.bounds(pts) : null;
    }
    function byId(id) { return sport().filter(function (s) { return s.id === id; })[0] || null; }

    document.addEventListener('change', function (e) {
      var k = { 'fr-kt': 'tried', 'fr-ka': 'at', 'fr-ks': 'sort' }[e.target.id]; if (!k) return;
      view[k] = e.target.value; view.more = false; if (open && shown().indexOf(open) < 0) return c.go('koms');
      c.refresh(); var n = document.getElementById(e.target.id); if (n) n.focus();
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest) return; if (e.target.closest('[data-komall]')) { view.more = true; return draw(); }
      var b = e.target.closest('[data-kom]'); if (b) c.go('koms', open && open.id === b.dataset.kom ? null : b.dataset.kom);
    });

    return {
      load: load, draw: draw, title: title, layers: layers, bounds: bounds, lines: lines, starts: starts, name: function (id) { var s = byId(id); return s && { n: s.n, c: tone(s), t: rank(s) + ' · ' + percent(s) + ' chance' }; },
      open: function (id) { open = id ? byId(id) : null; return open; },
      sport: function () { view.at = ''; view.tried = ''; view.more = false; },
      legend: function () { var l = sport(); return BANDS.filter(function (b) { return l.some(function (s) { return band(s) === b; }); }).map(function (b) { return [b[1], b[c.dark() ? 3 : 2]]; }); }
    };
  };
})();
