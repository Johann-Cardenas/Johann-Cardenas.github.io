/**
 * LEAPS page shell, E-Labs workbench standard (../shared/README.md).
 *
 * The markup between the LEAPS:APP markers in index.html is copied by the
 * CEE 406 port, so it stays as it is and this script places its parts on the
 * standard: header, stage, panel, footer. It runs before app.js binds anything.
 * app.js finds every part by id inside #lp-root, so the parts only have to
 * stay inside it.
 */
(function () {
  'use strict';

  var root = document.getElementById('lp-root');
  if (!root) return;
  var $ = function (s) { return root.querySelector(s); };
  function el(html) { var t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; }
  function into(box, nodes) { nodes.forEach(function (n) { if (n) box.appendChild(n); }); return box; }
  function wrapOf(s) { var n = $(s); return n && n.parentNode; }

  /* icons this site's Font Awesome 5 does not have */
  var ICONS = { 'fa-arrow-rotate-right': 'fa-redo', 'fa-circle-dot': 'fa-dot-circle', 'fa-table-columns': 'fa-columns', 'fa-table-cells': 'fa-th', 'fa-gauge-high': 'fa-tachometer-alt' };
  Object.keys(ICONS).forEach(function (k) {
    Array.prototype.forEach.call(root.querySelectorAll('.' + k), function (i) { i.classList.replace(k, ICONS[k]); });
  });

  /* ---------- header ---------- */
  var top = el('<header class="wb-top has-many">' +
    '<nav class="wb-tabs" aria-label="Panel">' +
    '<button data-tab="structure" aria-selected="true">Structure</button>' +
    '<button data-tab="loads">Loads</button>' +
    '<button data-tab="points">Points</button>' +
    '<button data-tab="results" data-wide data-dock="points">Results</button>' +
    '<button data-tab="profiles" data-wide data-dock="profiles">Profiles</button>' +
    '<button data-tab="life" data-wide data-dock="performance">Life</button>' +
    '<button data-tab="study" data-wide data-dock="study">Study</button>' +
    '<button data-tab="export">Export</button></nav>' +
    '<a class="wb-brand" href="../../E-Labs.html" title="Back to E-Labs"><b>LEAPS</b><span>Layered elastic</span></a>' +
    '<div class="wb-tools"></div></header>');
  var tools = top.querySelector('.wb-tools');
  ['#lp-undo', '#lp-redo', '#lp-open', '#lp-save'].forEach(function (s) {
    var b = $(s); b.className = 'wb-ico'; b.setAttribute('data-fold', ''); b.setAttribute('aria-label', b.title);
    tools.appendChild(b);
  });
  into(tools, [$('#lp-file'), el('<span class="wb-sep wb-desk"></span>')]);
  var auto = wrapOf('#lp-autorun'), checks = $('.lp-checks'), run = $('#lp-run');
  auto.classList.add('wb-desk');
  run.className = 'wb-btn primary lp-run';
  into(tools, [auto, checks, run, el('<span class="wb-sep wb-desk"></span>')]);
  top.appendChild($('#lp-progress'));

  /* ---------- stage ---------- */
  var main = el('<main class="wb-main"></main>');
  into(root, [top, main]); // attached first: $ looks inside the root
  var stage = $('#lp-viewport');
  stage.classList.add('wb-stage');
  var name = $('#lp-project-name'), stats = $('#lp-stats');
  var title = el('<div class="wb-title"><b></b></div>');
  title.appendChild(stats);
  stage.appendChild(title);

  var views = el('<div class="wb-views" role="toolbar" aria-label="View and field"></div>');
  var mode = $('#lp-viewmode'); mode.classList.add('wb-seg');
  Array.prototype.forEach.call(mode.children, function (b) { b.classList.add('wb-btn'); });
  [['#lp-fit', 'Fit'], ['#lp-zin', '+'], ['#lp-zout', '\u2212']].forEach(function (p) { var b = $(p[0]); b.className = 'wb-btn'; b.setAttribute('aria-label', b.title); b.textContent = p[1]; });
  var units = $('#lp-units'); units.className = 'wb-select';
  units.options[0].textContent = 'SI'; units.options[1].textContent = 'English';
  var basin = wrapOf('#lp-show-basin'), contour = wrapOf('#lp-show-contour');
  into(views, [mode, $('#lp-fit'), $('#lp-zin'), $('#lp-zout'), el('<span class="wb-sep"></span>'),
    $('#lp-field'), contour, basin, wrapOf('#lp-local-scale'), el('<span class="wb-sep"></span>'), units]);
  [[contour, 'Contour'], [basin, 'Basin']].forEach(function (p) { p[0].replaceChild(document.createTextNode(' ' + p[1]), p[0].querySelector('i')); });
  stage.appendChild(views);

  /* ---------- panel ---------- */
  var panel = el('<aside class="wb-panel" aria-label="Model and results"><div class="wb-panelbody"></div></aside>');
  var body = panel.firstChild;
  into(main, [stage, panel]);
  function group(sel, tab) {
    var d = wrapOf(sel).closest('.lp-section');
    d.classList.add('wb-group'); d.open = true; d.setAttribute('data-wb', tab);
    return d;
  }
  function section(tab, heading, nodes) {
    var s = el('<section class="wb-sec" data-wb="' + tab + '">' + (heading ? '<h2>' + heading + '</h2>' : '') + '</section>');
    return into(s, nodes);
  }
  var tmpl = $('#lp-template');
  var first = section('structure', 'Analysis', [name, tmpl]);
  first.classList.add('lp-analysis');
  var loads = group('#lp-loads', 'loads');
  loads.querySelector('.lp-section-body').insertBefore($('#lp-kind'), loads.querySelector('.lp-section-body').firstChild);
  var cards = $('#lp-cards').closest('.lp-right-block'), exp = $('#lp-exp-analysis').closest('.lp-right-block');
  [cards, exp].forEach(function (b) { b.classList.add('wb-sec'); var h = b.querySelector('.lp-h4'); h.className = 'wb-h'; h.textContent = h.textContent.trim(); });
  cards.setAttribute('data-wb', 'structure loads points results'); exp.setAttribute('data-wb', 'export');
  var opacity = section('export', 'Drawing', [el('<label class="lp-field"><span>Contour opacity</span></label>')]);
  opacity.lastChild.appendChild($('#lp-alpha'));
  opacity.setAttribute('data-wb', 'export');

  /* the plan belongs with what it places: the loads and the evaluation points */
  var plan = $('#lp-plan-panel');
  plan.classList.add('wb-sec');
  plan.setAttribute('data-wb', 'loads points');
  $('.lp-plan-head').innerHTML = '<span>Plan view</span>';
  plan.appendChild(el('<button id="lp-plan-toggle" hidden></button>')); // app.js binds it

  into(body, [first, group('#lp-add-layer', 'structure'), group('#lp-interfaces > :first-child, #lp-interfaces', 'structure'), loads,
    group('#lp-points', 'points'), plan, group('#lp-tol', 'points'), cards, exp, opacity]);
  var dock = $('#lp-dock');
  dock.setAttribute('data-wb', 'results profiles life study');
  body.insertBefore(dock, body.firstChild);
  dock.querySelector('.lp-dock-tabs').hidden = true;
  /* the results table and the layer maxima read as one tab */
  var layerPane = $('[data-dpane="layers"]');
  layerPane.insertBefore(el('<h2 class="wb-h">Layer maxima</h2>'), layerPane.firstChild);

  /* ---------- footer ---------- */
  var foot = el('<footer class="wb-foot"><span></span><span></span></footer>');
  into(foot.firstChild, [$('#lp-engine'), $('.lp-conv')]);
  into(foot.lastChild, [$('#lp-coords'), el('<a href="documentation.html">Theory and validation</a>'), document.createTextNode(' \u00b7 v2.1')]);

  /* ---------- put it together ---------- */
  ['.lp-topbar', '.lp-body', '.lp-statusbar'].forEach(function (s) { var n = $(s); if (n) n.parentNode.removeChild(n); });
  root.classList.add('wb-app');
  root.appendChild(foot);

  /* the stage carries the name of the analysis */
  var head = title.querySelector('b'), last = null;
  function sync() { if (name.value !== last) { last = name.value; head.textContent = last || 'Untitled analysis'; } }
  name.addEventListener('input', sync); sync(); setInterval(sync, 700); // projects and templates set the field from script

  /* header tabs open the app's own result panes */
  document.addEventListener('wb:tab', function (e) {
    if (/loads|points/.test(e.detail.tab)) window.dispatchEvent(new Event('lp:plan'));
    var b = top.querySelector('[data-tab="' + e.detail.tab + '"]'), key = b && b.getAttribute('data-dock');
    if (!key) return;
    var t = dock.querySelector('[data-dtab="' + key + '"]');
    if (t) t.click();
    layerPane.classList.toggle('is-active', key === 'points');
  });
})();
