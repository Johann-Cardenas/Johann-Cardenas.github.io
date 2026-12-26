/**
 * First Ranger: the base map. Vector tiles from OpenFreeMap (OpenMapTiles schema,
 * OpenStreetMap data, no key), drawn in the workbench's own greys so the routes
 * carry the color. Paths and parks are stronger than on a road map.
 */
(function (root) {
  'use strict';
  var LIGHT = {
    bg: '#f1f2f3', park: '#d5e6d0', wood: '#c8dfc3', grass: '#dfeadb', sand: '#f1ead6', water: '#b9d7e6', waterline: '#a6cadc',
    build: '#e3e5e8', build3: '#dadde2', minor: '#ffffff', major: '#ffffff', motor: '#fbf4e4', casing: '#d3d8de', path: '#a9bfa6', rail: '#c5cbd2',
    ink: '#3d4a57', ink2: '#6b7886', halo: '#f7f8f9', parkink: '#3f6b46', waterink: '#3f7893', edge: '#c3c9d0', land: '#f1f2f3'
  };
  var DARK = {
    bg: '#14191e', park: '#1b2b22', wood: '#1a2f23', grass: '#19241f', sand: '#26241c', water: '#10293a', waterline: '#1b3d52',
    build: '#1e252c', build3: '#28313a', minor: '#27303a', major: '#313c47', motor: '#3b4551', casing: '#0f1317', path: '#3d5a47', rail: '#333d47',
    ink: '#c3ccd5', ink2: '#8693a0', halo: '#11161b', parkink: '#86b48f', waterink: '#7fb4cf', edge: '#36414c', land: '#14191e'
  };
  /** Building colour by height, a little lighter towards the top of the skyline. */
  function tall(dark) {
    var c = dark ? ['#29323b', '#313c47', '#3f4c59', '#52616f'] : ['#dcd9d3', '#e4e1dc', '#eeece8', '#f8f7f5'];
    return ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6], 4, c[0], 20, c[1], 70, c[2], 220, c[3]];
  }
  function z() { return ['interpolate', ['exponential', 1.5], ['zoom']].concat([].slice.call(arguments)); }
  var NAME = ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name']];

  function make(dark) {
    var c = dark ? DARK : LIGHT, L = [];
    function add(id, type, src, filter, paint, layout, min, max) {
      var l = { id: id, type: type, paint: paint || {}, layout: layout || {} };
      if (src) { l.source = 'osm'; l['source-layer'] = src; }
      if (filter) l.filter = filter;
      if (min != null) l.minzoom = min;
      if (max != null) l.maxzoom = max;
      L.push(l);
    }
    var cls = function (key, list) { return ['match', ['get', key], list, true, false]; };
    var round = { 'line-cap': 'round', 'line-join': 'round' };

    add('bg', 'background', null, null, { 'background-color': c.bg });
    add('wood', 'fill', 'landcover', cls('class', ['wood']), { 'fill-color': c.wood, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0.45, 11, 1] });
    add('grass', 'fill', 'landcover', cls('class', ['grass', 'wetland']), { 'fill-color': c.grass }, null, 9);
    add('sand', 'fill', 'landcover', cls('class', ['sand']), { 'fill-color': c.sand }, null, 9);
    add('green', 'fill', 'landuse', cls('class', ['cemetery', 'pitch', 'stadium', 'playground', 'zoo', 'track']), { 'fill-color': c.grass }, null, 11);
    add('park', 'fill', 'park', null, { 'fill-color': c.park, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 4, 0.25, 10, 1] });
    add('water', 'fill', 'water', ['!=', ['get', 'brunnel'], 'tunnel'], { 'fill-color': c.water });
    add('stream', 'line', 'waterway', ['!=', ['get', 'brunnel'], 'tunnel'], { 'line-color': c.waterline, 'line-width': z(9, 0.6, 16, 5) }, round, 9);
    add('aero', 'line', 'aeroway', cls('class', ['runway', 'taxiway']), { 'line-color': c.major, 'line-width': z(10, 1, 16, 24) }, null, 10);
    add('build', 'fill', 'building', null, { 'fill-color': c.build, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0, 14, 1] }, null, 13);

    var surface = ['!=', ['get', 'brunnel'], 'tunnel'];
    var minor = ['all', surface, cls('class', ['minor', 'service', 'tertiary'])], major = ['all', surface, cls('class', ['primary', 'secondary', 'trunk'])];
    var motor = ['all', surface, cls('class', ['motorway'])];
    add('path', 'line', 'transportation', ['all', surface, cls('class', ['path', 'track', 'pedestrian'])], { 'line-color': c.path, 'line-width': z(12, 0.5, 18, 4), 'line-dasharray': [2, 1.2] }, null, 12.5);
    add('minor-c', 'line', 'transportation', minor, { 'line-color': c.casing, 'line-width': z(12, 0.8, 18, 20) }, round, 12);
    add('major-c', 'line', 'transportation', major, { 'line-color': c.casing, 'line-width': z(8, 0.9, 18, 28) }, round, 8);
    add('motor-c', 'line', 'transportation', motor, { 'line-color': c.casing, 'line-width': z(5, 1, 18, 32) }, round, 5);
    add('minor', 'line', 'transportation', minor, { 'line-color': c.minor, 'line-width': z(12, 0.4, 18, 17) }, round, 12);
    add('major', 'line', 'transportation', major, { 'line-color': c.major, 'line-width': z(8, 0.4, 18, 24) }, round, 9);
    add('motor', 'line', 'transportation', motor, { 'line-color': c.motor, 'line-width': z(5, 0.4, 18, 28) }, round, 7);
    add('rail', 'line', 'transportation', ['all', surface, cls('class', ['rail', 'transit'])], { 'line-color': c.rail, 'line-width': z(11, 0.5, 18, 3) }, null, 11);
    add('state', 'line', 'boundary', ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]], { 'line-color': c.edge, 'line-width': 0.8, 'line-dasharray': [3, 2] }, null, 2, 11);
    add('nation', 'line', 'boundary', ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]], { 'line-color': c.edge, 'line-width': 1.4 }, null, 1, 11);
    add('build3', 'fill-extrusion', 'building', ['!=', ['get', 'hide_3d'], true], {
      'fill-extrusion-color': tall(dark), 'fill-extrusion-opacity': 0.92, 'fill-extrusion-vertical-gradient': true,
      'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13, 0, 13.8, ['coalesce', ['get', 'render_height'], 6]], 'fill-extrusion-base': ['interpolate', ['linear'], ['zoom'], 13, 0, 13.8, ['coalesce', ['get', 'render_min_height'], 0]]
    }, { visibility: 'none' }, 13);

    function text(id, src, filter, color, size, font, o, min, max) {
      var lay = { 'text-field': NAME, 'text-font': ['Noto Sans ' + (font || 'Regular')], 'text-size': size, 'text-max-width': 8 };
      for (var k in o || {}) lay[k] = o[k];
      add(id, 'symbol', src, filter, { 'text-color': color, 'text-halo-color': c.halo, 'text-halo-width': 1.4 }, lay, min, max);
    }
    text('t-water', 'water_name', null, c.waterink, 11, 'Italic', { 'text-letter-spacing': 0.06 }, 9);
    text('t-street', 'transportation_name', cls('class', ['primary', 'secondary', 'tertiary', 'minor', 'trunk', 'path']), c.ink2, z(13, 9.5, 18, 13), 'Regular', { 'symbol-placement': 'line', 'symbol-spacing': 340 }, 13.5);
    text('t-park', 'poi', cls('class', ['park', 'garden', 'golf', 'zoo']), c.parkink, 11, 'Italic', { 'text-padding': 6 }, 13);
    text('t-rail', 'poi', cls('class', ['railway']), c.ink2, 10.5, 'Regular', { 'text-offset': [0, 0.6], 'text-anchor': 'top' }, 14);
    text('t-hood', 'place', cls('class', ['suburb', 'neighbourhood', 'quarter']), c.ink2, z(11, 10, 15, 13), 'Regular', { 'text-transform': 'uppercase', 'text-letter-spacing': 0.1, 'text-max-width': 7 }, 11.5, 15.5);
    text('t-town', 'place', cls('class', ['city', 'town', 'village']), c.ink, z(6, 11, 12, 17), 'Regular', { 'symbol-sort-key': ['coalesce', ['get', 'rank'], 20] }, 6.5, 14);
    text('t-state', 'place', cls('class', ['state']), c.ink2, 10.5, 'Regular', { 'text-transform': 'uppercase', 'text-letter-spacing': 0.14 }, 3, 6.5);

    return {
      version: 8, name: 'First Ranger ' + (dark ? 'dark' : 'light'),
      glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources: { osm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet', attribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>' } },
      layers: L
    };
  }
  root.FRStyle = { make: make, tall: tall, LIGHT: LIGHT, DARK: DARK };
})(typeof self !== 'undefined' ? self : this);
