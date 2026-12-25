/**
 * Gear3D page shell, E-Labs workbench standard.
 *
 * Kept out of main.js, which the CEE 406 port copies. Clicking an axle on the
 * stage brings up the tab that edits it, and the panel groups stay open: the
 * header tabs already decide what is on screen.
 */
(function () {
  'use strict';

  var W = window.Workbench;
  if (!W) return;

  var stage = document.getElementById('g3-canvas');
  var picked = document.getElementById('g3-status-sel');
  var clicked = 0;
  if (stage && picked) {
    stage.addEventListener('pointerup', function () { clicked = Date.now(); });
    new MutationObserver(function () {
      var fromStage = Date.now() - clicked < 600;
      if (fromStage && !W.handheld() && !/^no selection/i.test(picked.textContent.trim())) W.tab('structure');
    }).observe(picked, { childList: true, characterData: true, subtree: true });
  }
})();
