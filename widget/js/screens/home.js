/* Шапка в стиле skinHeader TV-режима jellyfin-web + главная («Главная» / «Избранное») */
var Header = {
	/*
	 * skinHeader TV jellyfin-web 12.4: верхняя строка (headerTop, 77px) — [назад][домой] заголовок | поиск, пользователь, часы;
	 * на главной вместо заголовка логотип (pageTitleWithLogo). Вкладки (headerTabs, 71px) — отдельной строкой ниже.
	 * o: {title, tabs:[{label}], active, onTab(i), back (bool), onBack(), home (bool)}
	 * Фокус: две строки; LEFT/RIGHT внутри строки, UP/DOWN между ними. onKey → false, если фокус уходит из шапки.
	 */
	/* Часы шапки (current-time): один таймер на все экраны, отвалившиеся из DOM элементы выбрасываем */
	_clocks: [],
	_timer: null,
	timeText: function () {
		// как в вебе: 24 ч, для английского (США) — 12 ч с AM/PM
		var d = new Date(), h = d.getHours(), m = d.getMinutes(), mm = (m < 10 ? '0' : '') + m;
		return Lang.current === 'en-us' ? ((h % 12) || 12) + ':' + mm + ' ' + (h < 12 ? 'AM' : 'PM') : h + ':' + mm;
	},
	addClock: function (el) {
		U.text(el, Header.timeText());
		Header._clocks.push(el);
		if (Header._timer) { return; }
		Header._timer = setInterval(function () {
			var t = Header.timeText(), keep = [];
			for (var i = 0; i < Header._clocks.length; i++) {
				var e = Header._clocks[i];
				if (document.body.contains(e)) { U.text(e, t); keep.push(e); }
			}
			Header._clocks = keep;
		}, 15000);
	},

	create: function (root, o) {
		var bar = U.el('div', 'skinHeader' + (o.tabs && o.tabs.length ? ' withTabs' : '') + (o.transparent || o.bare ? ' transparent' : ''));
		var top = U.el('div', 'headerTop');
		var left = U.el('div', 'headerLeft');
		var rowTop = [], rowTabs = [];
		var btn = function (parent, ic, cls, fn) {
			var b = U.el('div', 'headerButton ' + (cls || ''));
			b.appendChild(icon(ic));
			parent.appendChild(b);
			rowTop.push({ el: b, fn: fn });
			return b;
		};
		// как headerBackButton в вебе: для Safari-подобных UA (Orsay тоже) — chevron_left
		if (o.back) { btn(left, 'chevron_left', 'headerBackButton', o.onBack || function () { Ui.pop(); }); }
		if ((o.back || o.home) && !o.bare) { btn(left, 'home', 'headerHomeButton', function () { Ui.reset(new HomeScreen()); }); }
		if (o.title) {
			left.appendChild(U.el('h3', 'pageTitle', o.title));
		} else if (!o.back || o.bare) {
			var logo = U.el('div', 'pageTitle pageTitleWithLogo');
			logo.style.backgroundImage = 'url(img/orsaycast-icon.png)';
			left.appendChild(logo);
		}
		top.appendChild(left);

		var right = U.el('div', 'headerRight');
		// o.bare — страницы входа/подключения: только логотип (как skinHeader веба без пользователя)
		if (!o.bare) {
		btn(right, 'search', 'headerSearchButton', function () { Ui.push(new SearchScreen()); });
		var ub = btn(right, 'person', 'headerUserButton', function () { Ui.push(new SettingsScreen()); });
		if (Api.userImageTag) {
			U.clear(ub);
			var ui = document.createElement('img');
			ui.src = Api.server + '/Users/' + Api.userId + '/Images/Primary?height=64&quality=90&tag=' + Api.userImageTag;
			ui.className = 'headerUserImage';
			ub.appendChild(ui);
		}
		var clock = U.el('div', 'current-time');
		right.appendChild(clock);
		Header.addClock(clock);
		}
		top.appendChild(right);
		bar.appendChild(top);

		var tabEls = [];
		if (o.tabs && o.tabs.length) {
			var tabsEl = U.el('div', 'headerTabs sectionTabs');
			o.tabs.forEach(function (t, i) {
				var e = U.el('div', 'emby-tab-button' + (i === o.active ? ' emby-tab-button-active' : ''), t.label);
				tabsEl.appendChild(e);
				tabEls.push(e);
				rowTabs.push({ el: e, fn: function () { if (o.onTab) { o.onTab(i); } } });
			});
			bar.appendChild(tabsEl);
		}
		root.appendChild(bar);

		var rows = rowTabs.length ? [rowTop, rowTabs] : [rowTop];
		var r = rowTabs.length ? 1 : 0, c = rowTabs.length ? (o.active || 0) : (o.back ? 0 : 0), active = false;
		var paint = function () {
			for (var a = 0; a < rows.length; a++) {
				for (var b = 0; b < rows[a].length; b++) { U.toggleClass(rows[a][b].el, 'focused', active && a === r && b === c); }
			}
		};
		return {
			el: bar,
			focus: function (on) { active = on; paint(); },
			setActiveTab: function (i) { for (var j = 0; j < tabEls.length; j++) { U.toggleClass(tabEls[j], 'emby-tab-button-active', j === i); } },
			/* войти в шапку снизу: на вкладки, если есть, иначе в верхнюю строку */
			enter: function () { r = rows.length - 1; if (c >= rows[r].length) { c = 0; } paint(); },
			destroy: function () { },
			onKey: function (k) {
				if (k === 'LEFT') { if (c > 0) { c--; paint(); } return true; }
				if (k === 'RIGHT') { if (c < rows[r].length - 1) { c++; paint(); } return true; }
				if (k === 'UP') { if (r > 0) { r--; c = Math.min(c, rows[r].length - 1); paint(); } return true; }
				if (k === 'DOWN') {
					if (r < rows.length - 1) { r++; c = r === 1 ? (o.active || 0) : c; paint(); return true; }
					return false;
				}
				if (k === 'ENTER') { if (rows[r][c]) { rows[r][c].fn(); } return true; }
				return false;
			}
		};
	}
};

function HomeScreen() { this.backdropTypes = 'Movie,Series,Book'; this.name = 'home'; this.zone = 'rows'; this.tab = 0; }

HomeScreen.prototype.create = function (root) {
	var self = this;
	this.page = new Page(root);
	this.header = Header.create(this.page.inner, {
		tabs: [{ label: S.home }, { label: S.favorites }], active: 0,
		onTab: function (i) { if (i !== self.tab) { self.tab = i; self.header.setActiveTab(i); self.load(); } }
	});
	this.content = U.el('div', 'homeSectionsContainer');
	this.page.inner.appendChild(this.content);
	this.load();
};

HomeScreen.prototype.load = function () {
	var self = this;
	App.homeDirty = false;
	this.version = App.dataVersion;
	var done = function (rows) { Ui.spinner(false); self.build(rows); };
	Ui.spinner(true);
	if (this.tab === 1) { this.loadFavorites(done); return; }
	Api.views(function (err, res) {
		if (err) { Ui.error(err); done([]); return; }
		var views = (res && res.Items) || [];
		self.views = views;
		var cfg = UserSettings.config || {};
		var myMedia = views.filter(function (v) { return (cfg.MyMediaExcludes || []).indexOf(v.Id) < 0; });
		var latestViews = views.filter(function (v) {
			var t = v.CollectionType;
			return t !== 'playlists' && t !== 'livetv' && t !== 'boxsets' && t !== 'books' && t !== 'photos' && t !== 'channels' &&
				(cfg.LatestItemsExcludes || []).indexOf(v.Id) < 0;
		});
		// картинки эпизодов в «Продолжить»/«Далее» — настройка useEpisodeImagesInNextUpAndResume (иначе эскиз сериала)
		var inherit = !UserSettings.useEpisodeImagesInNextUpAndResume();
		// разделы в порядке homesection0..9 пользователя (как homesections.js веба)
		var order = [];
		for (var n = 0; n < 10; n++) { var sec = UserSettings.homeSection(n); if (sec && sec !== 'none' && order.indexOf(sec) < 0) { order.push(sec); } }
		var data = {}, pending = 1;
		var fin = function () {
			if (--pending) { return; }
			var rows = [];
			order.forEach(function (sec) {
				if (sec === 'smalllibrarytiles' || sec === 'librarybuttons') {
					rows.push({ title: S.myMedia, items: myMedia, shape: 'backdrop', cardOpts: { noSecondary: true } });
				} else if (sec === 'resume') {
					rows.push({ title: S.continueWatching, items: data.resume || [], shape: 'backdrop', cardOpts: { inheritThumb: inherit } });
				} else if (sec === 'nextup') {
					rows.push({ title: S.nextUp, items: data.nextUp || [], shape: 'backdrop', cardOpts: { inheritThumb: inherit } });
				} else if (sec === 'latestmedia') {
					latestViews.forEach(function (v) {
						var t = v.CollectionType;
						rows.push({
							title: fmt(S.latestIn, v.Name), items: data['latest_' + v.Id] || [],
							shape: (t === 'movies' || t === 'tvshows') ? 'portrait' : (t === 'music' ? 'square' : 'backdrop'),
							cardOpts: { showParentTitle: t === 'tvshows' }
						});
					});
				}
				// resumeaudio, resumebook, livetv, activerecordings — появятся с музыкой/книгами/Live TV
			});
			done(rows);
		};
		if (order.indexOf('resume') >= 0) { pending++; Api.resume(function (e, r) { data.resume = e ? [] : (r.Items || []); fin(); }); }
		if (order.indexOf('nextup') >= 0) { pending++; Api.nextUp(null, function (e, r) { data.nextUp = e ? [] : (r.Items || []); fin(); }); }
		if (order.indexOf('latestmedia') >= 0) {
			latestViews.forEach(function (v) {
				pending++;
				Api.latest(v.Id, function (e, r) { data['latest_' + v.Id] = e ? [] : (r || []); fin(); });
			});
		}
		fin();
	});
};

HomeScreen.prototype.loadFavorites = function (done) {
	var defs = [
		{ title: S.movies, types: 'Movie', shape: 'portrait' },
		{ title: S.shows, types: 'Series', shape: 'portrait' },
		{ title: S.episodes, types: 'Episode', shape: 'backdrop' },
		{ title: S.collections, types: 'BoxSet', shape: 'portrait' },
		{ title: Music.t('albums'), types: 'MusicAlbum', shape: 'square' },
		{ title: Music.t('songs'), types: 'Audio', shape: 'square' }
	];
	var pending = defs.length;
	defs.forEach(function (d) {
		Api.items({ filters: 'IsFavorite', recursive: true, includeItemTypes: d.types, sortBy: 'SortName', limit: 30 }, function (e, r) {
			d.items = e ? [] : (r.Items || []);
			if (--pending === 0) { done(defs); }
		});
	});
	Api.get('/Persons', { userId: Api.userId, isFavorite: true, limit: 30 }, function (e, r) {
		if (!e && r && r.Items && r.Items.length) { defs.push({ title: S.people, items: r.Items, shape: 'portrait' }); }
	});
};

HomeScreen.prototype.build = function (rows) {
	var self = this;
	U.clear(this.content);
	this.rows = RowList.create(this.content, rows, {
		page: this.page,
		onSelect: function (item, row) { if (Music.isAudio(item)) { Music.play(row.items, row.items.indexOf(item)); } else { App.openItem(item); } }
	});
	if (this.rows.isEmpty()) { this.content.appendChild(U.el('div', 'noItemsMessage', S.noItems)); this.setZone('nav'); }
	else { this.setZone(this.zone === 'nav' ? 'nav' : 'rows'); }
};

HomeScreen.prototype.setZone = function (z) {
	var prevZone = this.zone;
	this.zone = z;
	if (this.header) { if (z === 'nav' && prevZone !== 'nav') { this.header.enter(); } this.header.focus(z === 'nav'); }
	if (this.rows) { this.rows.focus(z === 'rows'); }
	if (z === 'nav') { this.page.scrollTo(0); }
};

HomeScreen.prototype.show = function () { if (this.version !== App.dataVersion) { this.load(); } };

HomeScreen.prototype.onKey = function (k) {
	if (!this.rows) { return k !== 'BACK'; }
	if (this.zone === 'nav') {
		if (k === 'BACK') { return false; }
		if (this.header.onKey(k)) { return true; }
		if (k === 'DOWN' && !this.rows.isEmpty()) { this.setZone('rows'); }
		return true;
	}
	if (k === 'PLAY' || k === 'PLAYPAUSE') {
		var it = this.rows.current();
		if (it && Player.isPlayable(it)) { Player.playItem(it); }
		return true;
	}
	if (k === 'BACK') { this.setZone('nav'); return true; }
	if (this.rows.onKey(k)) { return true; }
	if (k === 'UP') { this.setZone('nav'); return true; }
	return true;
};
