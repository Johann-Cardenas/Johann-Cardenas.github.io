/**
 * Blog Enhancements — latest post, year groups, contents list, topic filter, sort, scroll progress
 */
(function () {
	'use strict';

	/* ── 0. Wait for components.js to populate the grid ── */
	// The loading placeholders use the same grid class: wait for real cards.
	function findGrid() {
		var card = document.querySelector('.blog-grid .blog-card-modern:not(.is-skeleton)');
		return card && card.closest('.blog-grid');
	}
	function waitForGrid(cb) {
		var grid = findGrid();
		if (grid) return cb(grid);
		var target = document.querySelector('.blog-article') || document.body;
		var obs = new MutationObserver(function () {
			grid = findGrid();
			if (grid) { obs.disconnect(); cb(grid); }
		});
		obs.observe(target, { childList: true, subtree: true });
	}

	waitForGrid(function (grid) {
		window.ComponentLoader.loadJSON('data/blog-posts.json').then(function (data) {
			var posts = data.posts || [];

			/* ── 1. Cards by year; the latest post gets the wide card ── */
			var postByUrl = {};
			posts.forEach(function (p) { postByUrl[p.url] = p; });

			function wideCard(p) {
				var el = document.createElement('div');
				el.className = 'blog-featured';
				el.innerHTML =
					'<div class="blog-featured-card">' +
						'<div class="blog-featured-image">' +
							'<a href="' + p.url + '"><img src="' + p.image + '" alt="" /></a>' +
							'<span class="blog-featured-badge"><i class="fas fa-fire"></i> Latest Post</span>' +
						'</div>' +
						'<div class="blog-featured-content">' +
							'<h3><a href="' + p.url + '">' + p.title + '</a></h3>' +
							'<p class="blog-meta">Posted on ' + p.dateDisplay +
								(p.readTime ? ' &middot; <i class="fas fa-clock"></i> ' + p.readTime + ' min read' : '') +
							'</p>' +
							'<p class="blog-featured-excerpt">' + p.excerpt + '</p>' +
							'<a href="' + p.url + '" class="blog-read-btn"><i class="fas fa-arrow-right"></i> Continue Reading</a>' +
						'</div>' +
					'</div>';
				return el;
			}

			// items: every post on the page, newest first
			var items = [];
			Array.from(grid.querySelectorAll('.blog-card-modern')).forEach(function (card) {
				var link = card.querySelector('a[href]');
				var post = link && postByUrl[link.getAttribute('href')];
				if (!post) return;
				var el = card;
				if (post === posts[0]) {
					el = wideCard(post);
					card.replaceWith(el);
				}
				items.push({ post: post, el: el, year: post.date.substring(0, 4) });
			});

			var years = [];
			items.forEach(function (item) {
				if (years.indexOf(item.year) === -1) years.push(item.year);
			});

			var markers = {};
			years.forEach(function (year) {
				var marker = document.createElement('div');
				marker.className = 'blog-year-marker';
				marker.id = 'blog-year-' + year;
				marker.innerHTML = '<span>' + year + '</span>';
				markers[year] = marker;
			});

			/* ── 2. Contents list: years scroll the page, names open the post ── */
			var yearNav = document.getElementById('blogYearNav');
			var navUl = yearNav.querySelector('ul');
			var yearLinks = {};
			years.forEach(function (year) {
				var li = document.createElement('li');
				li.className = 'toc-group';
				li.innerHTML = '<a href="#blog-year-' + year + '">' + year + ' <span class="toc-count"></span></a>';
				yearLinks[year] = li;
			});
			items.forEach(function (item) {
				item.nav = document.createElement('li');
				item.nav.className = 'toc-item';
				item.nav.innerHTML = '<a href="' + item.post.url + '">' + (item.post.shortTitle || item.post.title) + '</a>';
			});

			/* ── 3. Topic filter and sort order ── */
			var filterBar = document.getElementById('blogFilterBar');
			var topics = [];
			items.forEach(function (item) {
				if (item.post.topic && topics.indexOf(item.post.topic) === -1) topics.push(item.post.topic);
			});
			topics.sort();

			function pill(topic, label, count) {
				return '<button type="button" class="pub-filter-pill" data-filter="' + topic + '">' + label +
					' <span class="pill-count">(' + count + ')</span></button>';
			}
			filterBar.innerHTML = pill('all', 'All', items.length) +
				topics.map(function (topic) {
					return pill(topic, topic, items.filter(function (i) { return i.post.topic === topic; }).length);
				}).join('') +
				'<button type="button" class="pub-sort-toggle" id="blogSortBtn" title="Toggle sort order"></button>';

			var sortBtn = document.getElementById('blogSortBtn');
			var activeTopic = 'all';
			var ascending = false;

			function render() {
				var yearOrder = ascending ? years.slice().reverse() : years;
				yearOrder.forEach(function (year) {
					var group = items.filter(function (i) { return i.year === year; });
					if (ascending) group.reverse();
					var shown = 0;
					grid.appendChild(markers[year]);
					navUl.appendChild(yearLinks[year]);
					group.forEach(function (item) {
						var show = activeTopic === 'all' || item.post.topic === activeTopic;
						if (show) shown++;
						item.el.classList.toggle('blog-hidden', !show);
						item.nav.classList.toggle('blog-hidden', !show);
						grid.appendChild(item.el);
						navUl.appendChild(item.nav);
					});
					markers[year].classList.toggle('blog-hidden', !shown);
					yearLinks[year].classList.toggle('blog-hidden', !shown);
					yearLinks[year].querySelector('.toc-count').textContent = shown;
				});
				filterBar.querySelectorAll('.pub-filter-pill').forEach(function (b) {
					var on = b.getAttribute('data-filter') === activeTopic;
					b.classList.toggle('active', on);
					b.setAttribute('aria-pressed', on);
				});
				sortBtn.innerHTML = ascending
					? '<i class="fas fa-sort-amount-up"></i> Oldest'
					: '<i class="fas fa-sort-amount-down"></i> Newest';
				sortBtn.classList.toggle('asc', ascending);
			}
			render();

			filterBar.addEventListener('click', function (e) {
				var b = e.target.closest('.pub-filter-pill');
				if (b) activeTopic = b.getAttribute('data-filter');
				else if (e.target.closest('#blogSortBtn')) ascending = !ascending;
				else return;
				render();
				updateNav();
			});

			/* ── 4. Contents list behaviour ── */
			function smoothScrollTo(targetY) {
				var start = window.pageYOffset;
				var distance = targetY - start;
				var duration = Math.min(400, Math.max(200, Math.abs(distance) * 0.15));
				var startTime = null;
				function step(ts) {
					if (!startTime) startTime = ts;
					var t = Math.min((ts - startTime) / duration, 1);
					var ease = 1 - Math.pow(1 - t, 2.5);
					window.scrollTo(0, start + distance * ease);
					if (t < 1) requestAnimationFrame(step);
				}
				requestAnimationFrame(step);
			}

			years.forEach(function (year) {
				yearLinks[year].firstChild.addEventListener('click', function (e) {
					e.preventDefault();
					var offset = 24;
					if (window.innerWidth <= 1280 && yearNav.offsetHeight) {
						offset = yearNav.offsetHeight + 16;
					}
					smoothScrollTo(markers[year].getBoundingClientRect().top + window.pageYOffset - offset);
				});
			});

			// Active year; on small screens the list is a bar that shows once
			// the banner has scrolled away.
			var banner = document.querySelector('.blog-banner');
			var navTicking = false;
			function updateNav() {
				var small = window.innerWidth <= 1280;
				if (banner) yearNav.classList.toggle('visible', small && banner.getBoundingClientRect().bottom <= 0);

				var order = (ascending ? years.slice().reverse() : years).filter(function (year) {
					return !markers[year].classList.contains('blog-hidden');
				});
				var active = order[0];
				order.forEach(function (year) {
					if (markers[year].getBoundingClientRect().top <= 120) active = year;
				});
				var doc = document.documentElement;
				if (window.pageYOffset + window.innerHeight >= doc.scrollHeight - 2) active = order[order.length - 1];
				years.forEach(function (year) {
					var was = yearLinks[year].classList.contains('active');
					yearLinks[year].classList.toggle('active', year === active);
					if (small && year === active && !was && yearNav.offsetHeight) {
						yearLinks[year].firstChild.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
					}
				});
				navTicking = false;
			}
			window.addEventListener('scroll', function () {
				if (!navTicking) { requestAnimationFrame(updateNav); navTicking = true; }
			}, { passive: true });
			updateNav();

			/* ── 5. Scroll Progress Bar (JS fallback for browsers without scroll-driven animations) ── */
			if (!CSS.supports('animation-timeline', 'scroll()')) {
				var progressBar = document.getElementById('blogScrollProgress');
				var progTicking = false;
				function updateProgress() {
					var scrollTop = window.pageYOffset || document.documentElement.scrollTop;
					var docHeight = document.documentElement.scrollHeight - document.documentElement.clientHeight;
					var pct = docHeight > 0 ? (scrollTop / docHeight) * 100 : 0;
					progressBar.style.width = pct + '%';
					progTicking = false;
				}
				window.addEventListener('scroll', function () {
					if (!progTicking) { requestAnimationFrame(updateProgress); progTicking = true; }
				}, { passive: true });
				updateProgress();
			}

			/* ── 6. Scroll Reveal ── */
			var revealEls = document.querySelectorAll('.blog-featured, .blog-filter-bar');
			if ('IntersectionObserver' in window) {
				var revealObs = new IntersectionObserver(function (entries) {
					entries.forEach(function (entry) {
						if (entry.isIntersecting) {
							entry.target.classList.add('blog-visible');
							revealObs.unobserve(entry.target);
						}
					});
				}, { threshold: 0.1 });
				revealEls.forEach(function (el) { revealObs.observe(el); });
			} else {
				revealEls.forEach(function (el) { el.classList.add('blog-visible'); });
			}

			// Staggered card entrance
			var allCards = grid.querySelectorAll('.blog-card-modern');
			allCards.forEach(function (card, i) {
				card.classList.add('animate-on-scroll');
				card.style.transitionDelay = (i % 6) * 0.06 + 's';
			});
			if ('IntersectionObserver' in window) {
				var cardObs = new IntersectionObserver(function (entries) {
					entries.forEach(function (entry) {
						if (entry.isIntersecting) {
							entry.target.classList.add('blog-visible');
							cardObs.unobserve(entry.target);
						}
					});
				}, { threshold: 0.05, rootMargin: '0px 0px -40px 0px' });
				allCards.forEach(function (card) { cardObs.observe(card); });
			}
		});
	});
})();
