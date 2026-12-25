/**
 * Home hero — "X-ray" lens. Moving over the portrait shows the finite element
 * mesh under it, shaded from the portrait itself, and fades behind the pointer.
 *
 * The mesh follows the portrait wherever CSS puts it: its place is read from
 * the .hero-image-layer background (size "auto 100%", any position).
 */
(function () {
	'use strict';

	var FADE_MS = 1100;     // how long a scanned spot stays visible
	var MASK_SCALE = 0.5;

	var banner = document.getElementById('banner');
	var layer = banner && banner.querySelector('.hero-image-layer');
	if (!layer) return;

	var canvas = document.createElement('canvas');
	canvas.setAttribute('aria-hidden', 'true');
	// Same fade at the top and bottom edges as the portrait has
	var edge = 'linear-gradient(to bottom, transparent, #000 12%, #000 88%, transparent)';
	canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;' +
		'-webkit-mask-image:' + edge + ';mask-image:' + edge + ';';
	layer.insertAdjacentElement('afterend', canvas);

	var ctx = canvas.getContext('2d');
	var mesh = document.createElement('canvas');   // the whole scanned portrait, drawn once
	var mask = document.createElement('canvas');   // where the lens has been
	var mctx = mask.getContext('2d');
	var still = window.matchMedia('(prefers-reduced-motion: reduce)');

	var img = new Image();
	var W = 0, H = 0, dpr = 1, radius = 60;
	var place = null;      // { x, w, h } of the picture inside the banner
	var alpha = null;      // portrait opacity, one byte per CSS pixel of the picture
	var trail = [];        // { x, y, t }
	var pointer = null;    // { x, y } while over the portrait
	var frame = 0;

	/* ── Where the portrait is ── */
	function locate() {
		var w = H * img.naturalWidth / img.naturalHeight;
		// Computed value: "50%", "120px" or "calc(50% + 120px)"
		var pos = getComputedStyle(layer).backgroundPositionX;
		var pct = /(-?[\d.]+)%/.exec(pos), px = /([+-]?)\s*(-?[\d.]+)px/.exec(pos);
		var x = (pct ? parseFloat(pct[1]) / 100 * (W - w) : 0) +
			(px ? (px[1] === '-' ? -1 : 1) * parseFloat(px[2]) : 0);
		return { x: x, w: w, h: H };
	}

	/* ── Shading: a dark film, so the mesh lines carry the picture ── */
	var RAMP = [[7, 15, 34], [11, 32, 64], [14, 58, 92], [18, 92, 114], [58, 150, 156]];
	function shade(v) {
		var s = Math.max(0, Math.min(0.9999, v)) * (RAMP.length - 1), i = Math.floor(s), f = s - i;
		return 'rgb(' + [0, 1, 2].map(function (k) {
			return Math.round(RAMP[i][k] + (RAMP[i + 1][k] - RAMP[i][k]) * f);
		}).join(',') + ')';
	}

	function buildMesh() {
		var pw = Math.round(place.w), ph = Math.round(place.h);
		var src = document.createElement('canvas');
		src.width = pw; src.height = ph;
		var sctx = src.getContext('2d', { willReadFrequently: true });
		sctx.drawImage(img, 0, 0, pw, ph);
		var data = sctx.getImageData(0, 0, pw, ph).data;

		alpha = new Uint8Array(pw * ph);
		var levels = [];
		for (var i = 0; i < alpha.length; i++) {
			alpha[i] = data[i * 4 + 3];
			if (alpha[i] > 200 && i % 37 === 0) levels.push(lum(i));
		}
		function lum(i) { return data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11; }
		levels.sort(function (a, b) { return a - b; });
		var lo = levels[Math.floor(levels.length * 0.04)] || 0;
		var hi = levels[Math.floor(levels.length * 0.96)] || 255;

		mesh.width = Math.round(pw * dpr); mesh.height = Math.round(ph * dpr);
		var g = mesh.getContext('2d');
		g.scale(dpr, dpr);

		var size = Math.max(8, ph / 40);
		var cols = Math.ceil(pw / size), rows = Math.ceil(ph / size);
		var seed = 7;
		function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; }
		var nodes = [];
		for (var r = 0; r <= rows; r++) {
			for (var c = 0; c <= cols; c++) {
				nodes.push([(c + rnd() * 0.45) * size, (r + rnd() * 0.45) * size]);
			}
		}
		function sample(x, y) {
			x = Math.round(x); y = Math.round(y);
			if (x < 0 || y < 0 || x >= pw || y >= ph) return -1;
			var i = y * pw + x;
			return alpha[i] > 60 ? Math.max(0, (lum(i) - lo) / (hi - lo)) : -1;
		}
		function tri(a, b, d) {
			var cx = (a[0] + b[0] + d[0]) / 3, cy = (a[1] + b[1] + d[1]) / 3;
			// Mean of the parts of the element that lie on the portrait
			var sum = 0, n = 0;
			[[cx, cy], a, b, d].forEach(function (p) {
				var v = sample((p[0] + cx) / 2, (p[1] + cy) / 2);
				if (v >= 0) { sum += v; n++; }
			});
			if (!n) return;
			g.beginPath();
			g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(d[0], d[1]); g.closePath();
			g.fillStyle = shade(sum / n);
			g.fill();
			g.stroke();
		}
		g.lineJoin = 'round';
		g.lineWidth = 0.7;
		g.strokeStyle = 'rgba(94, 234, 222, 0.6)';
		for (r = 0; r < rows; r++) {
			for (c = 0; c < cols; c++) {
				var k = r * (cols + 1) + c;
				var tl = nodes[k], tr = nodes[k + 1], bl = nodes[k + cols + 1], br = nodes[k + cols + 2];
				if ((r + c) % 2) { tri(tl, tr, br); tri(tl, br, bl); }
				else { tri(tl, tr, bl); tri(tr, br, bl); }
			}
		}
		// Cut the mesh to the outline of the portrait
		g.globalCompositeOperation = 'destination-in';
		g.drawImage(img, 0, 0, pw, ph);
	}

	function layout() {
		if (!img.naturalWidth) return;
		var w = banner.clientWidth, h = banner.clientHeight;
		if (!w || !h) return;
		W = w; H = h;
		var next = locate();
		var scale = Math.min(window.devicePixelRatio || 1, 2);
		var rebuild = !place || !alpha || Math.abs(next.h - place.h) > 0.5 || scale !== dpr;
		place = next;
		dpr = scale;
		radius = Math.max(52, Math.min(92, H * 0.18));
		canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
		mask.width = Math.ceil(W * MASK_SCALE); mask.height = Math.ceil(H * MASK_SCALE);
		if (rebuild) buildMesh();
		trail = []; pointer = null;
	}

	function onPortrait(x, y) {
		if (!alpha) return false;
		var pw = Math.round(place.w), ix = Math.round(x - place.x), iy = Math.round(y);
		return ix >= 0 && iy >= 0 && ix < pw && iy < Math.round(place.h) && alpha[iy * pw + ix] > 60;
	}

	/* ── Drawing: only while something is visible ── */
	function spot(x, y, strength) {
		var r = radius * MASK_SCALE;
		x *= MASK_SCALE; y *= MASK_SCALE;
		var grad = mctx.createRadialGradient(x, y, r * 0.72, x, y, r);
		grad.addColorStop(0, 'rgba(0,0,0,' + strength + ')');
		grad.addColorStop(1, 'rgba(0,0,0,0)');
		mctx.fillStyle = grad;
		mctx.fillRect(x - r, y - r, r * 2, r * 2);
	}

	function draw(now) {
		frame = 0;
		trail = trail.filter(function (p) { return now - p.t < FADE_MS; });
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		if (!pointer && !trail.length) return;

		// The mask is redrawn from scratch every frame, so nothing can linger.
		mctx.clearRect(0, 0, mask.width, mask.height);
		trail.forEach(function (p) {
			var left = 1 - (now - p.t) / FADE_MS;
			spot(p.x, p.y, 0.6 * left * left);
		});
		if (pointer) spot(pointer.x, pointer.y, 1);

		ctx.drawImage(mesh, place.x * dpr, 0, place.w * dpr, place.h * dpr);
		ctx.globalCompositeOperation = 'destination-in';
		ctx.drawImage(mask, 0, 0, canvas.width, canvas.height);
		ctx.globalCompositeOperation = 'source-over';

		if (trail.length) wake();
	}
	function wake() {
		if (!frame) frame = requestAnimationFrame(draw);
	}

	function leave() {
		if (!pointer) return;
		trail.push({ x: pointer.x, y: pointer.y, t: performance.now() });
		pointer = null;
		wake();
	}
	function move(e) {
		if (!alpha) return;
		var box = canvas.getBoundingClientRect();
		var x = e.clientX - box.left, y = e.clientY - box.top;
		if (!onPortrait(x, y)) return leave();
		var last = pointer;
		pointer = { x: x, y: y };
		if (last && !still.matches) {
			// Fill the gap a quick movement leaves between two events
			var gap = Math.hypot(x - last.x, y - last.y), steps = Math.min(24, Math.ceil(gap / (radius / 3)));
			var prev = trail[trail.length - 1];
			if (!prev || Math.hypot(x - prev.x, y - prev.y) > radius / 4) {
				for (var i = 0; i < steps; i++) {
					trail.push({ x: last.x + (x - last.x) * i / steps, y: last.y + (y - last.y) * i / steps, t: performance.now() });
				}
				if (trail.length > 160) trail = trail.slice(-160);
			}
		}
		wake();
	}

	banner.addEventListener('pointermove', move);
	banner.addEventListener('pointerdown', move);
	banner.addEventListener('pointerleave', leave);
	banner.addEventListener('pointercancel', leave);
	banner.addEventListener('pointerup', function (e) { if (e.pointerType !== 'mouse') leave(); });

	img.onload = function () {
		layout();
		// The banner changes size with the window, late fonts and breakpoints
		if ('ResizeObserver' in window) {
			var timer;
			new ResizeObserver(function () {
				clearTimeout(timer);
				timer = setTimeout(layout, 120);
			}).observe(banner);
		} else {
			window.addEventListener('resize', layout);
		}
	};
	// Same file as the CSS background and the preload: no second download
	img.src = 'images/Hero_Section.webp';
})();

/**
 * The same lens over the name: opens the white letters around the pointer onto
 * the solved model behind them (layout.css, .hero-name).
 */
(function () {
	'use strict';

	var name = document.querySelector('.hero-name');
	if (!name) return;

	function open(e) {
		var box = name.getBoundingClientRect();
		name.style.setProperty('--name-x', (e.clientX - box.left) + 'px');
		name.style.setProperty('--name-y', (e.clientY - box.top) + 'px');
		name.classList.add('is-scanned');
	}
	function close() {
		name.classList.remove('is-scanned');
	}

	name.addEventListener('pointermove', open);
	name.addEventListener('pointerdown', open);
	name.addEventListener('pointerleave', close);
	name.addEventListener('pointercancel', close);
})();
