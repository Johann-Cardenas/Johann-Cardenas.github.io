/**
 * E-Labs cards: each picture is the first frame of a short loop of the same scene.
 * Hovering or focusing a card fetches the loop once, then fades it in over the still.
 * Touch screens and visitors who prefer reduced motion keep the still and download nothing.
 * Pictures and loops: scripts/banners/studio/.
 */
(function () {
	'use strict';

	if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
	var still = window.matchMedia('(prefers-reduced-motion: reduce)');

	function setup(card) {
		var stage = card.querySelector('.app-card__stage[data-loop]'), video = null, wanted = false, timer = 0;
		if (!stage) return;

		function load() {
			video = document.createElement('video');
			video.className = 'app-card__loop';
			video.muted = video.loop = video.playsInline = true;
			video.setAttribute('aria-hidden', 'true');
			video.tabIndex = -1;
			video.src = stage.dataset.loop + '.mp4';
			video.addEventListener('playing', function () { if (wanted) video.classList.add('is-on'); });
			stage.insertBefore(video, stage.querySelector('.app-card__plate'));
		}
		function start() {
			if (still.matches || wanted) return;
			wanted = true;
			clearTimeout(timer);
			if (!video) load();
			var p = video.play();
			if (p) p.catch(function () { /* the still stays */ });
		}
		function stop() {
			wanted = false;
			if (!video) return;
			video.classList.remove('is-on');
			timer = setTimeout(function () { video.pause(); video.currentTime = 0; }, 400);
		}
		card.addEventListener('pointerenter', start);
		card.addEventListener('pointerleave', function () { if (!card.contains(document.activeElement)) stop(); });
		card.addEventListener('focusin', start);
		card.addEventListener('focusout', function () { setTimeout(function () { if (!card.matches(':hover, :focus-within')) stop(); }); });
	}

	document.addEventListener('DOMContentLoaded', function () {
		Array.prototype.forEach.call(document.querySelectorAll('.app-card'), setup);
	});
})();
