/**
 * Projects.html — groups the project cards by status and fills the contents
 * list (left rail from 1281px, see layout.css; hidden below that).
 */
(function () {
	'use strict';

	var OFFSET = 24;

	// The loading placeholders use the same grid class: wait for real cards.
	function whenCardsReady(cb) {
		function find() {
			var card = document.querySelector('.projects-list .project-card-modern:not(.is-skeleton)');
			return card && card.closest('.project-grid');
		}
		var grid = find();
		if (grid) return cb(grid);
		var obs = new MutationObserver(function () {
			grid = find();
			if (grid) { obs.disconnect(); cb(grid); }
		});
		obs.observe(document.querySelector('.projects-list'), { childList: true, subtree: true });
	}

	function scrollToEl(el) {
		var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		window.scrollTo({
			top: el.getBoundingClientRect().top + window.pageYOffset - OFFSET,
			behavior: still ? 'auto' : 'smooth'
		});
	}

	function build(grid, projects) {
		var list = document.querySelector('#projectsToc ul');
		// components.js renders the cards in the order of projects.json.
		var cards = Array.from(grid.querySelectorAll('.project-card-modern'));
		var groups = [];

		projects.forEach(function (project, i) {
			var name = project.status || 'Other';
			var group = groups.find(function (g) { return g.name === name; });
			if (!group) groups.push(group = { name: name, items: [] });
			group.items.push({ project: project, card: cards[i] });
		});
		groups.sort(function (a, b) { return (b.name === 'Active') - (a.name === 'Active'); });

		groups.forEach(function (group) {
			group.marker = document.createElement('div');
			group.marker.className = 'blog-year-marker';
			group.marker.id = 'projects-' + group.name.toLowerCase();
			group.marker.innerHTML = '<span>' + group.name + '</span>';
			grid.appendChild(group.marker);

			group.li = document.createElement('li');
			group.li.className = 'toc-group';
			group.li.innerHTML = '<a href="#' + group.marker.id + '">' + group.name +
				' <span class="toc-count">' + group.items.length + '</span></a>';
			group.li.firstChild.addEventListener('click', function (e) {
				e.preventDefault();
				scrollToEl(group.marker);
			});
			list.appendChild(group.li);

			group.items.forEach(function (item) {
				grid.appendChild(item.card);
				var li = document.createElement('li');
				li.className = 'toc-item';
				li.innerHTML = '<a href="' + item.project.url + '">' + (item.project.shortTitle || item.project.title) + '</a>';
				// A project whose page is not open yet: show its card, which says so.
				if (item.card.querySelector('.project-read-btn-disabled')) {
					item.card.id = 'project-' + item.project.id;
					li.firstChild.href = '#' + item.card.id;
					li.firstChild.addEventListener('click', function (e) {
						e.preventDefault();
						scrollToEl(item.card);
						item.card.classList.add('is-target');
						setTimeout(function () { item.card.classList.remove('is-target'); }, 2000);
					});
				}
				list.appendChild(li);
			});
		});

		var ticking = false;
		function update() {
			var active = groups[0];
			groups.forEach(function (g) {
				if (g.marker.getBoundingClientRect().top <= window.innerHeight * 0.4) active = g;
			});
			groups.forEach(function (g) { g.li.classList.toggle('active', g === active); });
			ticking = false;
		}
		window.addEventListener('scroll', function () {
			if (!ticking) { requestAnimationFrame(update); ticking = true; }
		}, { passive: true });
		update();
	}

	whenCardsReady(function (grid) {
		window.ComponentLoader.loadJSON('data/projects.json').then(function (data) {
			build(grid, data.projects || []);
		});
	});
})();
