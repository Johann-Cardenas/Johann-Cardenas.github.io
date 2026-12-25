/*
	Dopetrope by HTML5 UP
	html5up.net | @ajlkn
	Free for personal and commercial use under the CCA 3.0 license (html5up.net/license)
*/

(function($) {

	var	$window = $(window),
		$body = $('body');

	// Breakpoints.
		breakpoints({
			xlarge:  [ '1281px',  '1680px' ],
			large:   [ '981px',   '1280px' ],
			medium:  [ '737px',   '980px'  ],
			small:   [ null,      '736px'  ]
		});

	// Enable animations once DOM is ready (no waiting for images/fonts).
		$(document).ready(function() {
			window.setTimeout(function() {
				$body.removeClass('is-preload');
			}, 10);
		});

	// Handle bfcache restoration (back/forward navigation).
		window.addEventListener('pageshow', function(e) {
			if (e.persisted) {
				$body.removeClass('is-preload');
				var pw = document.getElementById('page-wrapper');
				if (pw) pw.classList.remove('page-exit');
			}
		});

	// Dropdowns.
		$('#nav > ul').dropotron({
			mode: 'fade',
			noOpenerFade: true,
			alignment: 'center'
		});

		// Phase 8: announce submenu triggers to assistive tech and keep
		// aria-expanded in sync with dropotron's show/hide (which toggles
		// the sub-<ul> display property).
		$('#nav > ul > li').each(function() {
			var $li = $(this);
			var $sub = $li.children('ul');
			if (!$sub.length) return;
			var $trigger = $li.children('a').first();
			$trigger.attr('aria-haspopup', 'menu');
			$trigger.attr('aria-expanded', 'false');
			// Observe display changes on the sub-<ul> to toggle aria-expanded.
			if (window.MutationObserver) {
				new MutationObserver(function() {
					var isOpen = $sub.is(':visible');
					$trigger.attr('aria-expanded', isOpen ? 'true' : 'false');
				}).observe($sub[0], { attributes: true, attributeFilter: ['style', 'class'] });
			}
		});

	// Nav.

		// Title Bar.
			$(
				'<div id="titleBar">' +
					'<a href="#navPanel" class="toggle" aria-label="Open menu">' +
						'<span class="toggle-icon" aria-hidden="true">' +
							'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>' +
						'</span>' +
					'</a>' +
				'</div>'
			)
				.appendTo($body);

		// Panel.
			$(
				'<div id="navPanel">' +
					'<nav>' +
						$('#nav').navList() +
					'</nav>' +
				'</div>'
			)
				.appendTo($body)
				.panel({
					delay: 500,
					hideOnClick: true,
					hideOnSwipe: true,
					resetScroll: true,
					resetForms: true,
					side: 'left',
					target: $body,
					visibleClass: 'navPanel-visible'
				});

	// =====================================================
	// SCROLL ANIMATIONS & MICRO-INTERACTIONS
	// =====================================================

	// Check if user prefers reduced motion
	const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

	if (!prefersReducedMotion) {
		// Phase 9: tightened from threshold 0.01 + rootMargin 280px-below.
		// The old config fired when the element was still 280px out of view,
		// so cards would reveal before the user had a chance to see them
		// enter the viewport — reveal felt accidental rather than intentional.
		// New config: element must be ~15% intersecting AND 80px inside the
		// bottom edge before reveal fires. Pairs with the slower --dur-5
		// reveal timing (Phase 7) for a deliberate scroll feel.
		const observerOptions = {
			// Any part past the bottom margin counts. A share of the height (0.15)
			// can never be reached by an entry several phone screens tall.
			threshold: 0,
			rootMargin: '0px 0px -80px 0px'
		};

		const animationObserver = new IntersectionObserver((entries) => {
			entries.forEach((entry) => {
				if (entry.isIntersecting) {
					entry.target.classList.add('visible');
					animationObserver.unobserve(entry.target);
				}
			});
		}, observerOptions);

		// Initialize scroll animations on DOM ready
		$(document).ready(function() {
			// Elements to animate on scroll
			const animateElements = [
				'.box',
				'.project-card',
				'.blog-card',
				'#main section',
				'#intro section',
				'ul.dates li',
				'ul.divided li',
				'.row > [class*="col-"]',
				'.cv-block',
				'.cv-entry',
				'.app-card',
				'.news-card-modern',
				'.project-card-modern',
				'.blog-card-modern'
			].join(', ');

			$(animateElements).each(function(index) {
				const $el = $(this);
				// Don't animate elements that are already visible above the fold
				const rect = this.getBoundingClientRect();
				const isAboveFold = rect.top < window.innerHeight && rect.bottom > 0;
				
				if (!isAboveFold || rect.top > window.innerHeight * 0.5) {
					$el.addClass('animate-on-scroll');
					animationObserver.observe(this);
				}
			});
		});

		// Add hover sound effect class (visual feedback)
		$('.button, ul.social li a').on('mouseenter', function() {
			$(this).addClass('hover-active');
		}).on('mouseleave', function() {
			$(this).removeClass('hover-active');
		});

		// Smooth scroll for anchor links
		$('a[href^="#"]').on('click', function(e) {
			const target = $(this.getAttribute('href'));
			if (target.length) {
				e.preventDefault();
				$('html, body').animate({
					scrollTop: target.offset().top - 100
				}, 600, 'swing');
			}
		});

		// Add ripple effect to buttons
		$('.button, input[type="button"], input[type="submit"], button').on('click', function(e) {
			const $btn = $(this);
			
			// Remove any existing ripple
			$btn.find('.ripple').remove();
			
			// Create ripple element
			const $ripple = $('<span class="ripple"></span>');
			$btn.append($ripple);
			
			// Position the ripple
			const btnOffset = $btn.offset();
			const x = e.pageX - btnOffset.left - $ripple.width() / 2;
			const y = e.pageY - btnOffset.top - $ripple.height() / 2;
			
			$ripple.css({
				left: x + 'px',
				top: y + 'px'
			}).addClass('animate');
			
			// Remove ripple after animation
			setTimeout(function() {
				$ripple.remove();
			}, 600);
		});
	}

	// Counter animation for statistics (if any exist)
	function animateCounter($el, target, duration) {
		const start = 0;
		const increment = target / (duration / 16);
		let current = start;
		
		const timer = setInterval(function() {
			current += increment;
			if (current >= target) {
				$el.text(Math.round(target));
				clearInterval(timer);
			} else {
				$el.text(Math.round(current));
			}
		}, 16);
	}

	// Lazy loading for images with fade-in effect
	if ('IntersectionObserver' in window) {
		const imageObserver = new IntersectionObserver((entries) => {
			entries.forEach(entry => {
				if (entry.isIntersecting) {
					const img = entry.target;
					if (img.dataset.src) {
						img.src = img.dataset.src;
						img.classList.add('loaded');
						imageObserver.unobserve(img);
					}
				}
			});
		});

		$('img[data-src]').each(function() {
			imageObserver.observe(this);
		});
	}

	// Page transition: slide-out before navigating to internal links
	// Only use manual page-exit if View Transitions API not supported
	if (!document.startViewTransition && !CSS.supports('view-transition-name', 'none')) {
		$(document).on('click', 'a[href]', function(e) {
			var href = this.getAttribute('href');
			// Skip external links, anchors, javascript:, mailto:, tel:, and new-tab links
			if (!href
				|| href.charAt(0) === '#'
				|| href.indexOf('mailto:') === 0
				|| href.indexOf('tel:') === 0
				|| href.indexOf('javascript:') === 0
				|| this.hostname !== window.location.hostname
				|| this.target === '_blank'
				|| e.ctrlKey || e.metaKey || e.shiftKey) {
				return;
			}
			e.preventDefault();
			var dest = this.href;
			document.getElementById('page-wrapper').classList.add('page-exit');
			// 200ms matches --dur-3 in CSS so the fade finishes cleanly before
			// navigation, instead of flashing 80ms then cutting to the new page.
			setTimeout(function() {
				window.location.href = dest;
			}, 200);
		});
	}

	// Contents rail (Resume, Publications, Blog, Projects, News, E-Labs). The list is authored outside
	// #page-wrapper because it is position:fixed on small screens and the
	// wrapper's transform would trap it. From 1281px layout.css makes it a
	// sticky grid column instead, so it has to sit inside the page grid.
	(function() {
		var rail = document.querySelector('.page-rail'),
			toc = document.querySelector('#resumeToc, #pubToc, #blogYearNav, #projectsToc, #newsToc, #elabsToc');

		if (!rail || !toc)
			return;

		var home = document.createComment('contents list'),
			wide = window.matchMedia('(min-width: 1281px)');

		toc.parentNode.insertBefore(home, toc);

		function place() {
			if (wide.matches)
				rail.insertBefore(toc, rail.querySelector('article'));
			else
				home.parentNode.insertBefore(toc, home);
		}

		place();
		wide.addEventListener('change', place);
	})();

})(jQuery);