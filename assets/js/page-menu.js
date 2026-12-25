/**
 * Side menu for Projects, News and E-Labs: group headings scroll the page,
 * names under them open the project, article or app.
 *
 * The <nav class="pub-toc"> becomes the left rail from 1281px (layout.css and
 * main.js) and is hidden below that. Blog has its own version with filters in
 * blog-enhancements.js.
 */
(function () {
	'use strict';

	var OFFSET = 24;

	/* ── The menu itself ── */

	function scrollToEl(el) {
		var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		window.scrollTo({
			top: el.getBoundingClientRect().top + window.pageYOffset - OFFSET,
			behavior: still ? 'auto' : 'smooth'
		});
	}

	function makeMarker(prefix, name) {
		var el = document.createElement('div');
		el.className = 'blog-year-marker';
		el.id = prefix + '-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
		el.innerHTML = '<span>' + name + '</span>';
		return el;
	}

	/**
	 * groups: [{ name, target, items: [{ name, url, newTab, locked, showCard }] }]
	 * target is the element a heading scrolls to. showCard: scroll to that card
	 * instead of opening the page (for pages that are not open yet).
	 */
	function buildMenu(nav, groups) {
		var list = nav.querySelector('ul');

		groups.forEach(function (group) {
			var li = group.li = document.createElement('li');
			li.className = 'toc-group';
			li.innerHTML = '<a href="#' + group.target.id + '">' + group.name +
				(group.items.length ? ' <span class="toc-count">' + group.items.length + '</span>' : '') + '</a>';
			li.firstChild.addEventListener('click', function (e) {
				e.preventDefault();
				// main.js also scrolls in-page links that exist when it starts (E-Labs)
				e.stopImmediatePropagation();
				scrollToEl(group.target);
			});
			list.appendChild(li);

			group.items.forEach(function (item) {
				var row = document.createElement('li');
				row.className = 'toc-item';
				row.innerHTML = '<a href="' + item.url + '">' + item.name +
					(item.locked ? ' <i class="fas fa-lock" title="Password required"></i>' : '') + '</a>';
				var a = row.firstChild;
				if (item.newTab) {
					a.target = '_blank';
					a.rel = 'noopener noreferrer';
				}
				if (item.showCard) {
					a.href = '#' + item.showCard.id;
					a.addEventListener('click', function (e) {
						e.preventDefault();
						scrollToEl(item.showCard);
						item.showCard.classList.add('is-target');
						setTimeout(function () { item.showCard.classList.remove('is-target'); }, 2000);
					});
				}
				list.appendChild(row);
			});
		});

		var ticking = false;
		function update() {
			var active = groups[0];
			groups.forEach(function (g) {
				if (g.target.getBoundingClientRect().top <= window.innerHeight * 0.4) active = g;
			});
			groups.forEach(function (g) { g.li.classList.toggle('active', g === active); });
			ticking = false;
		}
		window.addEventListener('scroll', function () {
			if (!ticking) { requestAnimationFrame(update); ticking = true; }
		}, { passive: true });
		update();
	}

	/* ── Cards that components.js renders from JSON ── */

	// The loading placeholders use the same classes: wait for real cards.
	function whenCardsReady(box, cardSel, cb) {
		function find() {
			var card = box.querySelector(cardSel + ':not(.is-skeleton)');
			return card && card.parentElement;
		}
		var grid = find();
		if (grid) return cb(grid);
		var obs = new MutationObserver(function () {
			grid = find();
			if (grid) { obs.disconnect(); cb(grid); }
		});
		obs.observe(box, { childList: true, subtree: true });
	}

	// Puts the cards under one heading per group, in the order groups first appear.
	// Three to a row: a card left alone on the last one takes the whole row.
	function widenLast(cards) {
		if (cards.length > 3 && cards.length % 3 === 1) cards[cards.length - 1].classList.add('is-wide');
	}

	function groupCards(grid, prefix, entries) {
		var groups = [];
		entries.forEach(function (entry) {
			var group = groups.find(function (g) { return g.name === entry.group; });
			if (!group) {
				groups.push(group = { name: entry.group, target: makeMarker(prefix, entry.group), items: [], cards: [] });
			}
			group.items.push(entry.item);
			group.cards.push(entry.card);
		});
		groups.forEach(function (group) {
			grid.appendChild(group.target);
			group.cards.forEach(function (card) { grid.appendChild(card); });
			widenLast(group.cards);
		});
		return groups;
	}

	function projects(nav) {
		whenCardsReady(document.querySelector('.projects-list'), '.project-card-modern', function (grid) {
			window.ComponentLoader.loadJSON('data/projects.json').then(function (data) {
				// Rendered in the order of projects.json
				var cards = Array.from(grid.querySelectorAll('.project-card-modern'));
				var entries = (data.projects || []).map(function (p, i) {
					var item = { name: p.shortTitle || p.title, url: p.url };
					// A project whose page is not open yet: show its card, which says so.
					if (cards[i].querySelector('.project-read-btn-disabled')) {
						cards[i].id = 'project-' + p.id;
						item.showCard = cards[i];
					}
					return { group: p.status || 'Other', card: cards[i], item: item };
				});
				entries.sort(function (a, b) { return (b.group === 'Active') - (a.group === 'Active'); });
				buildMenu(nav, groupCards(grid, 'projects', entries));
			});
		});
	}

	function news(nav) {
		whenCardsReady(document.querySelector('.news-list'), '.news-card-modern', function (grid) {
			window.ComponentLoader.loadJSON('data/news.json').then(function (data) {
				var cardByUrl = {};
				grid.querySelectorAll('.news-card-modern').forEach(function (card) {
					cardByUrl[card.querySelector('h3 a').getAttribute('href')] = card;
				});
				// Newest first, so the group with the latest news comes first
				var entries = (data.items || []).filter(function (n) { return cardByUrl[n.url]; })
					.sort(function (a, b) { return a.date < b.date ? 1 : -1; })
					.map(function (n) {
						return {
							group: n.group || 'Other',
							card: cardByUrl[n.url],
							item: { name: n.shortTitle || n.title, url: n.url, newTab: true }
						};
					});
				buildMenu(nav, groupCards(grid, 'news', entries));
			});
		});
	}

	/* ── E-Labs: headings and cards are written in the page ── */

	function eLabs(nav) {
		var groups = [];
		Array.from(document.querySelector('.apps-grid').children).forEach(function (el) {
			if (el.classList.contains('blog-year-marker')) {
				groups.push({ name: el.textContent.trim(), target: el, items: [], cards: [] });
			} else if (el.classList.contains('app-card') && groups.length) {
				var link = el.querySelector('.launch-btn');
				groups[groups.length - 1].cards.push(el);
				groups[groups.length - 1].items.push({
					name: el.querySelector('h3').textContent,
					url: link.getAttribute('href'),
					newTab: link.target === '_blank',
					locked: !!el.querySelector('.status-badge.private')
				});
			}
		});
		groups.forEach(function (group) { widenLast(group.cards); });
		var dashboard = document.getElementById('github-dashboard');
		if (dashboard) groups.push({ name: 'GitHub Activity', target: dashboard, items: [] });
		buildMenu(nav, groups);
	}

	[['projectsToc', projects], ['newsToc', news], ['elabsToc', eLabs]].forEach(function (page) {
		var nav = document.getElementById(page[0]);
		if (nav) page[1](nav);
	});
})();
