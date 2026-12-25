/**
 * E-Labs workbench standard: the behaviour behind workbench.css.
 *
 * Header tabs choose what the side panel shows. A section belongs to one or
 * more tabs through data-wb="layers export"; without it, it is always shown.
 * On handhelds the tabs become a menu and the panel a drawer, opened from the
 * icon rail, as in the Road Bike Project.
 *
 * Header icons marked data-fold move into the view tools on handhelds, where
 * the header only has room for the tab menu and the theme.
 *
 *   Workbench.tab('layers')            select a tab (opens a folded panel)
 *   Workbench.assign('#id', 'layers')  give an existing node to a tab
 *   document 'wb:tab'                  fired with detail.tab after each change
 */
(function () {
  'use strict';

  var body = document.body;
  if (!body || !body.classList.contains('wb')) return;

  var ICON = {
    chevron: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none"/></svg>',
    close: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none"/></svg>',
    panel: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="3" width="11" height="10" rx="1.5" fill="none"/><path d="M10 3v10" fill="none"/></svg>',
    sliders: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" fill="none"/><circle cx="5.5" cy="4.5" r="1.4"/><circle cx="10.5" cy="8" r="1.4"/><circle cx="7" cy="11.5" r="1.4"/></svg>',
    view: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8l5.5 3.1v6.2L8 14.2 2.5 11.1V4.9z M2.5 4.9L8 8l5.500-3.1M8 8v6.200" fill="none"/></svg>'
  };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function button(cls, label, icon) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = cls; b.title = label;
    b.setAttribute('aria-label', label); b.innerHTML = icon;
    return b;
  }

  var top = $('.wb-top'), nav = $('.wb-tabs'), tools = $('.wb-tools'), stage = $('.wb-stage'), panel = $('.wb-panel'), views = $('.wb-views');
  var tabs = nav ? $$('[data-tab]', nav) : [];
  var current = null, sheet = '';

  /* ---------- tabs ---------- */
  function show() {
    $$('[data-wb]').forEach(function (el) {
      el.classList.toggle('wb-off', el.getAttribute('data-wb').split(' ').indexOf(current) < 0);
    });
  }
  function resized() { requestAnimationFrame(function () { window.dispatchEvent(new Event('resize')); }); }
  function tab(name, opts) {
    var el = tabs.filter(function (t) { return t.dataset.tab === name; })[0];
    if (!el) return;
    var changed = name !== current;
    current = name; body.dataset.tab = name;
    var wide = el.hasAttribute('data-wide'), was = body.hasAttribute('data-wide');
    if (wide) body.dataset.wide = ''; else delete body.dataset.wide;
    tabs.forEach(function (t) {
      var on = t === el;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
    });
    var label = (el.dataset.label || el.textContent).trim();
    if (tabsBtn) tabsBtn.firstChild.textContent = label;
    if (sheetTitle) sheetTitle.textContent = label;
    show();
    if (wide !== was) resized();
    if (changed && panel) { var b = $('.wb-panelbody', panel); if (b) b.scrollTop = 0; }
    if (changed && el.scrollIntoView && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = el.offsetLeft - 40;
    if (changed) document.dispatchEvent(new CustomEvent('wb:tab', { detail: { tab: name, user: !!(opts && opts.user) } }));
  }

  /* ---------- sheets (handhelds) ---------- */
  var handheld = window.matchMedia('(max-width: 719.98px), (max-width: 1180px) and (pointer: coarse), (max-height: 500px) and (orientation: landscape)');
  function setSheet(name) {
    sheet = name || '';
    if (sheet) body.dataset.sheet = sheet; else delete body.dataset.sheet;
    if (tabsBtn) tabsBtn.setAttribute('aria-expanded', String(sheet === 'tabs'));
    if (railPanel) railPanel.setAttribute('aria-expanded', String(sheet === 'panel'));
    if (railTools) railTools.setAttribute('aria-expanded', String(sheet === 'tools'));
  }
  function togglePanel(on) {
    if (handheld.matches) { setSheet(on === false || (on === undefined && sheet === 'panel') ? '' : 'panel'); return; }
    var off = on === undefined ? body.dataset.panel !== 'off' : !on;
    if (off) body.dataset.panel = 'off'; else delete body.dataset.panel;
    if (panelBtn) panelBtn.setAttribute('aria-pressed', String(!off));
    resized();
  }

  /* ---------- chrome the script adds, so every app has the same ---------- */
  var tabsBtn = null, panelBtn = null, railPanel = null, railTools = null, sheetTitle = null;
  if (nav && tabs.length) {
    nav.setAttribute('role', 'tablist');
    tabs.forEach(function (t) { t.setAttribute('role', 'tab'); if (t.tagName === 'BUTTON') t.type = 'button'; });
    tabsBtn = button('wb-tabsbtn', 'Views', '<span></span>' + ICON.chevron);
    tabsBtn.setAttribute('aria-haspopup', 'true');
    top.insertBefore(tabsBtn, nav);
    tabsBtn.addEventListener('click', function () { setSheet(sheet === 'tabs' ? '' : 'tabs'); });
    nav.addEventListener('click', function (e) {
      var t = e.target.closest('[data-tab]');
      if (!t) return;
      tab(t.dataset.tab, { user: true });
      if (handheld.matches) setSheet(panel && !t.hasAttribute('data-stage') ? 'panel' : '');
      else if (panel && body.dataset.panel === 'off' && !t.hasAttribute('data-stage')) togglePanel(true);
    });
    nav.addEventListener('keydown', function (e) {
      var d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key], i = tabs.indexOf(document.activeElement);
      if (!d || i < 0) return;
      e.preventDefault();
      var n = tabs[(i + d + tabs.length) % tabs.length];
      n.focus(); tab(n.dataset.tab, { user: true });
    });
  }
  /* A nav marked data-plain keeps its own buttons or links (an app's filters, a
     course's modules); the script only gives it the menu handhelds need. */
  if (nav && !tabs.length && nav.hasAttribute('data-plain')) {
    tabsBtn = button('wb-tabsbtn', 'Views', '<span></span>' + ICON.chevron);
    tabsBtn.setAttribute('aria-haspopup', 'true');
    top.insertBefore(tabsBtn, nav);
    tabsBtn.addEventListener('click', function () { setSheet(sheet === 'tabs' ? '' : 'tabs'); });
    var name = function () {
      var on = $('[aria-pressed="true"], [aria-current="page"], [aria-selected="true"]', nav);
      tabsBtn.firstChild.textContent = on ? (on.dataset.label || on.textContent).trim() : nav.getAttribute('data-plain');
    };
    nav.addEventListener('click', function (e) { if (e.target.closest('button, a')) { setSheet(''); setTimeout(name); } });
    document.addEventListener('click', function (e) { if (sheet === 'tabs' && !top.contains(e.target)) setSheet(''); });
    new MutationObserver(name).observe(nav, { subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-current', 'aria-selected'] });
    name();
  }
  if (panel) {
    var head = document.createElement('header');
    head.className = 'wb-sheethead';
    head.innerHTML = '<b></b>';
    sheetTitle = head.firstChild;
    var close = button('wb-ico', 'Close panel', ICON.close);
    close.addEventListener('click', function () { setSheet(''); });
    head.appendChild(close);
    panel.insertBefore(head, panel.firstChild);
    var scrim = document.createElement('div');
    scrim.className = 'wb-scrim';
    scrim.addEventListener('click', function () { setSheet(''); });
    panel.parentNode.appendChild(scrim);
    if (tools) {
      panelBtn = button('wb-ico wb-panelbtn', 'Show or hide the panel', ICON.panel);
      panelBtn.setAttribute('aria-pressed', 'true');
      panelBtn.addEventListener('click', function () { togglePanel(); });
      tools.appendChild(panelBtn);
    }
  }
  if (stage && (panel || views)) {
    var rail = $('.wb-rail') || document.createElement('div');
    if (!rail.parentNode) { rail.className = 'wb-rail'; rail.setAttribute('role', 'toolbar'); rail.setAttribute('aria-label', 'Panels'); stage.appendChild(rail); }
    if (views) {
      railTools = button('wb-ico', 'View tools', ICON.view);
      railTools.addEventListener('click', function () { setSheet(sheet === 'tools' ? '' : 'tools'); });
      rail.insertBefore(railTools, rail.firstChild);
    }
    if (panel) {
      railPanel = button('wb-ico', 'Open panel', ICON.sliders);
      railPanel.addEventListener('click', function () { setSheet(sheet === 'panel' ? '' : 'panel'); });
      rail.insertBefore(railPanel, rail.firstChild);
    }
  }
  /* ---------- header icons that fold away on handhelds ---------- */
  var folds = tools ? $$('[data-fold]', tools) : [], foldBox = null, foldMark = null;
  function fold() {
    if (!folds.length || !views) return;
    if (!foldBox) {
      foldBox = document.createElement('div');
      foldBox.className = 'wb-fold';
      foldMark = document.createComment('folded tools');
      tools.insertBefore(foldMark, folds[0]);
    }
    if (handheld.matches) {
      folds.forEach(function (f) { foldBox.appendChild(f); });
      views.appendChild(foldBox);
    } else {
      folds.forEach(function (f) { tools.insertBefore(f, foldMark); });
      if (foldBox.parentNode) foldBox.parentNode.removeChild(foldBox);
    }
  }
  fold();
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sheet) setSheet(''); });
  handheld.addEventListener('change', function () { setSheet(''); fold(); resized(); });

  /* ---------- keep every tab in view: the wordmark gives way first ----------
     is-tight drops its second word, is-left moves it from the centre to the edge;
     is-scroll fades the row's end when it still has to scroll. */
  function fit() {
    if (!top || !nav || !$('.wb-brand', top)) return;
    top.classList.remove('is-tight', 'is-left', 'is-scroll');
    if (handheld.matches) return;
    var over = function () { return nav.scrollWidth > nav.clientWidth + 1 || (tools && tools.scrollWidth > tools.clientWidth + 1); };
    if (!over()) return;
    top.classList.add('is-tight');
    if (over()) top.classList.add('is-left');
    if (over()) top.classList.add('is-scroll');
  }
  window.addEventListener('resize', fit);
  window.addEventListener('load', fit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);

  /* The site's theme button does the switching; it only moves into the header. */
  function parkTheme() {
    var t = $('.theme-toggle');
    if (!t || !tools) return !!t;
    if (t.parentNode !== tools) tools.insertBefore(t, panelBtn);
    t.title = 'Light / dark';
    fit();
    return true;
  }
  if (!parkTheme()) {
    var mo = new MutationObserver(function () { if (parkTheme()) mo.disconnect(); });
    mo.observe(body, { childList: true });
  }

  window.Workbench = {
    tab: tab,
    current: function () { return current; },
    panel: togglePanel,
    sheet: setSheet,
    handheld: function () { return handheld.matches; },
    assign: function (sel, names) {
      (typeof sel === 'string' ? $$(sel) : [].concat(sel)).forEach(function (el) { el.setAttribute('data-wb', names); });
      if (current) show();
    }
  };
  if (tabs.length) tab((tabs.filter(function (t) { return t.getAttribute('aria-selected') === 'true'; })[0] || tabs[0]).dataset.tab);
  fit();
})();
