/*
 * Медиатека как в jellyfin-web 12.4 (layout-tv): шапка с названием и вкладками, вкладка — «вид»:
 *   GridView    — панель (страницы по 100 «1-89 из 89», воспроизвести, перемешать, вид, сортировка, фильтр) + сетка + алфавит справа;
 *   RowsView    — ряды (Рекомендации, Ожидаемое);
 *   GenresView  — жанры: заголовок-ссылка «боевик ›» + ряд карточек.
 * Вкладки фильмов: Фильмы, Рекомендации, Избранное, Коллекции, Жанры (moviesrecommended);
 * сериалов: Сериалы, Рекомендации, Ожидаемое, Жанры, Телесети, Эпизоды (tvrecommended).
 * Вид: init(container, screen) + onKey(k) → false, если фокус уходит вверх (в шапку), focus(on), canFocus().
 */
function LibraryScreen() { this.name = 'library'; this.zone = 'view'; this.tab = 0; }

LibraryScreen.prototype.create = function (root, params) {
	var self = this;
	this.item = params.item || { Id: '', Name: params.title || '' };
	var it = this.item;
	var ct = it.CollectionType, t = it.Type;
	// backdropPage + data-backdroptype как у страниц медиатек jellyfin-web (movies / tvrecommended / music / livetv)
	this.backdropTypes = { movies: 'Movie', tvshows: 'Series', music: 'MusicArtist', livetv: 'Series,Movie' }[ct] || '';
	this.backdropParentId = ct === 'livetv' ? '' : it.Id;
	var pid = it.Id;
	var tabs;
	if (params.query) {
		tabs = [{ make: function () { var mus = Music.isMusicQuery(params.query);
			return new GridView({ id: 'q_' + (params.key || pid), query: params.query, shape: mus ? 'square' : params.shape || 'portrait', alpha: true, play: true, sort: true, filter: !mus, noView: mus, sorts: mus ? Music.SORTS : null }); } }];
	} else if (ct === 'movies') {
		tabs = [
			{ label: S.movies, make: function () { return new GridView({ id: pid, query: { parentId: pid, includeItemTypes: 'Movie', recursive: true }, alpha: true, play: true, sort: true, filter: true }); } },
			{ label: S.suggestions, make: function () { return new RowsView(LibraryScreen.movieSuggestions(pid)); } },
			{ label: S.favorites, make: function () { return new GridView({ id: pid + '_fav', query: { parentId: pid, includeItemTypes: 'Movie', recursive: true, filters: 'IsFavorite' } }); } },
			{ label: S.collections, make: function () {
				return new GridView({ id: pid + '_col', query: { parentId: pid, includeItemTypes: 'BoxSet', recursive: true }, alpha: true, sort: true,
					empty: [S.nothingHere, S.noCollections] });
			} },
			{ label: S.genres, make: function () { return new GenresView(pid, 'Movie'); } }
		];
	} else if (ct === 'tvshows') {
		tabs = [
			{ label: S.shows, make: function () { return new GridView({ id: pid, query: { parentId: pid, includeItemTypes: 'Series', recursive: true }, alpha: true, sort: true, filter: true }); } },
			{ label: S.suggestions, make: function () { return new RowsView(LibraryScreen.tvSuggestions(pid)); } },
			{ label: S.tabUpcoming, make: function () { return new RowsView(LibraryScreen.upcoming(pid), [S.nothingHere, S.ensureMetadata]); } },
			{ label: S.genres, make: function () { return new GenresView(pid, 'Series'); } },
			{ label: S.tabNetworks, make: function () {
				return new GridView({ id: pid + '_net', endpoint: '/Studios', query: { parentId: pid, includeItemTypes: 'Series', recursive: true }, shape: 'backdrop',
					noToolbar: true, cardOpts: { noSecondary: true },
					select: function (st) { LibraryScreen.openQuery(st.Name, { parentId: pid, studioIds: st.Id, includeItemTypes: 'Series', recursive: true }); } });
			} },
			{ label: S.episodes, make: function () {
				return new GridView({ id: pid + '_ep', query: { parentId: pid, includeItemTypes: 'Episode', recursive: true }, shape: 'backdrop', sort: true, filter: true,
					cardOpts: { showParentTitle: true, inheritThumb: false }, sorts: LibraryScreen.EPISODE_SORTS });
			} }
		];
	} else if (ct === 'music') {
		tabs = Music.tabs(pid);
	} else {
		// папки, коллекции, плейлисты, музыка/видео без своей разметки — одна сетка
		var q = { parentId: pid };
		var shape = ct === 'musicvideos' || ct === 'homevideos' ? 'backdrop' : 'portrait';
		tabs = [{ make: function () {
			return new GridView({ id: pid, query: q, shape: shape, sort: t !== 'Playlist', filter: t !== 'Playlist', play: t === 'BoxSet' || t === 'Playlist' || t === 'Folder' });
		} }];
	}
	this.tabs = tabs;
	var labels = [];
	if (tabs.length > 1) { tabs.forEach(function (x) { labels.push({ label: x.label }); }); }

	this.page = new Page(root);
	this.header = Header.create(this.page.inner, {
		back: true, title: params.title || it.Name, tabs: labels, active: 0,
		onTab: function (i) { self.showTab(i); }
	});
	this.content = U.el('div', 'libraryContent');
	this.page.inner.appendChild(this.content);
	// как в вебе — вкладка по умолчанию из настроек «Главная → Экран по умолчанию» (landing-<id>)
	var land = UserSettings.landing(pid), first = 0;
	var map = ct === 'movies' ? { suggestions: 1, favorites: 2, collections: 3, genres: 4 } :
		(ct === 'tvshows' ? { suggestions: 1, upcoming: 2, genres: 3, studios: 4, episodes: 5 } : {});
	if (map[land] !== undefined) { first = map[land]; }
	this.showTab(first);
};

LibraryScreen.prototype.showTab = function (i) {
	if (this.view && this.view.destroy) { this.view.destroy(); }
	this.tab = i;
	if (this.tabs.length > 1) { this.header.setActiveTab(i); }
	U.clear(this.content);
	this.page.scrollTo(0);
	this.view = this.tabs[i].make();
	this.view.init(this.content, this);
	// при открытии фокус — на содержимое (первая карточка), при переключении вкладки — остаётся на вкладке
	this.wantView = this.zone !== 'nav';
	this.setZone(this.wantView ? 'view' : 'nav');
};

LibraryScreen.prototype.headerHeight = function () { return this.tabs.length > 1 ? 148 : 77; };

/* вид сообщает, что данные пришли: если фокус был «в воздухе» — ставим на вид */
LibraryScreen.prototype.viewReady = function (v) {
	if (v !== this.view) { return; }
	if (this.wantView && v.canFocus()) { this.setZone('view'); }
};

LibraryScreen.prototype.setZone = function (z) {
	var prevZone = this.zone;
	if (z === 'view' && this.view && !this.view.canFocus()) { z = 'nav'; } else { this.wantView = false; }
	this.zone = z;
	if (z === 'nav' && prevZone !== 'nav') { this.header.enter(); }
	this.header.focus(z === 'nav');
	if (this.view) { this.view.focus(z === 'view'); }
	if (z === 'nav') { this.page.scrollTo(0); }
};

LibraryScreen.prototype.destroy = function () { if (this.view && this.view.destroy) { this.view.destroy(); } };
LibraryScreen.prototype.show = function () { if (this.view && this.view.show) { this.view.show(); } };

LibraryScreen.prototype.onKey = function (k) {
	if (k === 'BACK') { return false; }
	if (this.zone === 'nav') {
		if (this.header.onKey(k)) { return true; }
		if (k === 'DOWN' && this.view && this.view.canFocus()) { this.setZone('view'); }
		return true;
	}
	if (this.view.onKey(k)) { return true; }
	if (k === 'UP') { this.setZone('nav'); }
	return true;
};

/* Отдельная сетка по запросу (жанр, студия) */
LibraryScreen.openQuery = function (title, query, shape) {
	Ui.push(new LibraryScreen(), { title: title, query: query, shape: shape, key: (query.genreIds || query.studioIds || query.artistIds || title) });
};

/* ---------- сортировки (getSortMenuOptions веба) ---------- */
LibraryScreen.SORTS = [
	{ key: 'name', by: 'SortName' },
	{ key: 'random', by: 'Random' },
	{ key: 'communityRating', by: 'CommunityRating,SortName' },
	{ key: 'criticRating', by: 'CriticRating,SortName' },
	{ key: 'dateAdded', by: 'DateCreated,SortName' },
	{ key: 'datePlayed', by: 'DatePlayed,SortName' },
	{ key: 'parentalRating', by: 'OfficialRating,SortName' },
	{ key: 'playCount', by: 'PlayCount,SortName' },
	{ key: 'releaseDate', by: 'PremiereDate,ProductionYear,SortName' },
	{ key: 'runtime', by: 'Runtime,SortName' }
];
LibraryScreen.EPISODE_SORTS = [
	{ key: 'name', by: 'SeriesSortName,SortName' },
	{ key: 'communityRating', by: 'CommunityRating,SortName' },
	{ key: 'dateAdded', by: 'DateCreated,SortName' },
	{ key: 'airDate', by: 'PremiereDate,SortName' },
	{ key: 'datePlayed', by: 'DatePlayed,SortName' },
	{ key: 'parentalRating', by: 'OfficialRating,SortName' },
	{ key: 'playCount', by: 'PlayCount,SortName' },
	{ key: 'runtime', by: 'Runtime,SortName' }
];
/* фильтры (filterdialog веба), что имеет смысл на ТВ */
LibraryScreen.FILTERS = [
	{ header: 'filters' },
	{ key: 'played', f: 'IsPlayed' }, { key: 'unplayed', f: 'IsUnplayed' }, { key: 'resumable', f: 'IsResumable' }, { key: 'favorites', f: 'IsFavorite' },
	{ header: 'features' },
	{ key: 'subtitles', p: 'hasSubtitles' }, { key: 'trailers', p: 'hasTrailer' }, { key: 'specialFeatures', p: 'hasSpecialFeature' },
	{ header: 'videoType' },
	{ label: 'SD', p: 'isHd', v: false }, { label: 'HD', p: 'isHd', v: true }, { label: '4K', p: 'is4K', v: true }, { label: '3D', p: 'is3D', v: true }
];

/* ---------- источники рядов ---------- */
LibraryScreen.movieSuggestions = function (pid) {
	return function (cb) {
		var defs = [
			{ title: S.continueWatching, shape: 'backdrop', items: [] },
			{ title: S.latestMovies, shape: 'portrait', items: [] }
		];
		var pending = 3;
		var fin = function () { if (!--pending) { cb(defs); } };
		Api.get('/UserItems/Resume', { userId: Api.userId, parentId: pid, includeItemTypes: 'Movie', limit: 12, fields: Api.FIELDS, enableImageTypes: 'Primary,Backdrop,Thumb', imageTypeLimit: 1 },
			function (e, r) { defs[0].items = (!e && r && r.Items) || []; fin(); });
		Api.get('/Items/Latest', { userId: Api.userId, parentId: pid, includeItemTypes: 'Movie', limit: 18, fields: Api.FIELDS, enableImageTypes: 'Primary,Backdrop,Thumb', imageTypeLimit: 1 },
			function (e, r) { defs[1].items = (!e && r) || []; fin(); });
		Api.get('/Movies/Recommendations', { userId: Api.userId, parentId: pid, categoryLimit: 6, itemLimit: 8, fields: Api.FIELDS }, function (e, r) {
			((!e && r) || []).forEach(function (rec) {
				var key = { SimilarToRecentlyPlayed: 'becauseWatched', SimilarToLikedItem: 'becauseLike', HasDirectorFromRecentlyPlayed: 'directedBy',
					HasLikedDirector: 'directedBy', HasActorFromRecentlyPlayed: 'starring', HasLikedActor: 'starring' }[rec.RecommendationType] || 'becauseWatched';
				defs.push({ title: fmt(S[key], rec.BaselineItemName), shape: 'portrait', items: rec.Items || [] });
			});
			fin();
		});
	};
};

LibraryScreen.tvSuggestions = function (pid) {
	return function (cb) {
		var defs = [
			{ title: S.continueWatching, shape: 'backdrop', items: [], cardOpts: { inheritThumb: !UserSettings.useEpisodeImagesInNextUpAndResume() } },
			{ title: S.latestEpisodes, shape: 'backdrop', items: [], cardOpts: { showParentTitle: true } },
			{ title: S.nextUp, shape: 'backdrop', items: [], cardOpts: { inheritThumb: !UserSettings.useEpisodeImagesInNextUpAndResume() } }
		];
		var pending = 3;
		var fin = function () { if (!--pending) { cb(defs); } };
		Api.get('/UserItems/Resume', { userId: Api.userId, parentId: pid, includeItemTypes: 'Episode', limit: 12, fields: Api.FIELDS, enableImageTypes: 'Primary,Backdrop,Thumb', imageTypeLimit: 1 },
			function (e, r) { defs[0].items = (!e && r && r.Items) || []; fin(); });
		Api.get('/Items/Latest', { userId: Api.userId, parentId: pid, includeItemTypes: 'Episode', limit: 24, fields: Api.FIELDS, enableImageTypes: 'Primary,Backdrop,Thumb', imageTypeLimit: 1 },
			function (e, r) { defs[1].items = (!e && r) || []; fin(); });
		Api.nextUp(pid, function (e, r) { defs[2].items = (!e && r && r.Items) || []; fin(); });
	};
};

/* Ожидаемое: эпизоды /Shows/Upcoming, сгруппированные по дате выхода */
LibraryScreen.upcoming = function (pid) {
	return function (cb) {
		Api.get('/Shows/Upcoming', { userId: Api.userId, parentId: pid, limit: 48, fields: Api.FIELDS, enableImageTypes: 'Primary,Backdrop,Thumb', imageTypeLimit: 1 }, function (e, r) {
			var groups = [], byDate = {};
			((!e && r && r.Items) || []).forEach(function (ep) {
				var d = ep.PremiereDate ? new Date(ep.PremiereDate) : null;
				var key = d ? d.toLocaleDateString() : '';
				if (!byDate[key]) { byDate[key] = { title: key, shape: 'backdrop', items: [] }; groups.push(byDate[key]); }
				byDate[key].items.push(ep);
			});
			cb(groups);
		});
	};
};

/* ======================================================================== */
/* GridView: панель + сетка + алфавит                                          */
/* o: {id, query, endpoint, shape, alpha, play, sort, filter, sorts, cardOpts, empty:[заголовок, текст], select(item), noToolbar} */
function GridView(o) {
	this.o = o;
	// libraryPageSize: по умолчанию 100, 0 — без страниц
	this.PAGE = UserSettings.libraryPageSize() || 100000;
}

GridView.prototype.init = function (container, screen) {
	var self = this, o = this.o, st = Platform.Storage;
	this.screen = screen;
	this.root = container;
	this.sorts = o.sorts || LibraryScreen.SORTS;
	this.sort = st.get('sort_' + o.id, null) || { i: 0, desc: false };
	if (this.sort.i >= this.sorts.length) { this.sort = { i: 0, desc: false }; }
	this.filters = st.get('filter_' + o.id, null) || {};
	this.shape = st.get('view_' + o.id, o.shape || 'portrait');
	this.letter = '';
	this.start = 0;
	this.zone = 'grid';
	this.toolIdx = 0;
	this.alphaIdx = 0;

	// панель: flex align-items-center justify-content-center, padding 20px → 96px
	this.bar = U.el('div', 'libraryToolbar');
	if (o.noToolbar) { this.bar.className += ' empty'; }
	container.appendChild(this.bar);
	this.gridArea = U.el('div', 'libraryGrid');
	container.appendChild(this.gridArea);
	if (o.alpha) {
		this.alphaEl = U.el('div', 'alphaPicker alphaPicker-vertical');
		this.letters = [];
		'#ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach(function (ch) {
			var b = U.el('div', 'alphaPickerButton', ch);
			self.alphaEl.appendChild(b);
			self.letters.push({ el: b, ch: ch });
		});
		container.appendChild(this.alphaEl);
	}
	this.load();
};

GridView.prototype.buildToolbar = function (total) {
	var self = this, o = this.o;
	U.clear(this.bar);
	this.tools = [];
	if (o.noToolbar) { return; }
	var end = Math.min(this.start + this.PAGE, total);
	this.bar.appendChild(U.el('div', 'paging', fmt(S.listPaging, total ? this.start + 1 : 0, end, total)));
	var add = function (ic, cls, fn) {
		var b = U.el('div', 'paper-icon-button-light ' + cls);
		b.appendChild(icon(ic));
		self.bar.appendChild(b);
		self.tools.push({ el: b, fn: fn });
		return b;
	};
	if (total > this.PAGE) {
		var prev = add('arrow_back', 'btnPreviousPage', function () { if (self.start > 0) { self.start -= self.PAGE; self.load(); } });
		var next = add('arrow_forward', 'btnNextPage', function () { if (end < total) { self.start += self.PAGE; self.load(); } });
		U.toggleClass(prev, 'disabled', this.start === 0);
		U.toggleClass(next, 'disabled', end >= total);
	}
	if (o.play && total) {
		add('play_arrow', 'btnPlay', function () { self.playAll(false); });
		add('shuffle', 'btnShuffle', function () { self.playAll(true); });
	}
	if (!o.noView) { add('view_comfy', 'btnSelectView', function () { self.pickView(); }); }
	if (o.sort) { add('sort_by_alpha', 'btnSort', function () { self.pickSort(); }); }
	if (o.filter) {
		var f = add('filter_alt', 'btnFilter', function () { self.pickFilter(); });
		U.toggleClass(f, 'buttonActive', this.hasFilters());
	}
	if (this.toolIdx >= this.tools.length) { this.toolIdx = 0; }
};

GridView.prototype.hasFilters = function () { for (var k in this.filters) { if (this.filters.hasOwnProperty(k) && this.filters[k]) { return true; } } return false; };

GridView.prototype.query = function () {
	var o = this.o, q = U.extend({}, o.query), s = this.sorts[this.sort.i], f = [];
	if (!o.endpoint) {
		q.sortBy = s.by;
		q.sortOrder = this.sort.desc ? 'Descending' : 'Ascending';
	} else { q.sortBy = 'SortName'; }
	if (this.letter === '#') { q.nameLessThan = 'A'; } else if (this.letter) { q.nameStartsWith = this.letter; }
	if (q.filters) { f.push(q.filters); }
	var self = this;
	LibraryScreen.FILTERS.forEach(function (x) {
		var id = x.f || (x.p + ':' + x.v);
		if (x.header || !self.filters[id]) { return; }
		if (x.f) { f.push(x.f); } else { q[x.p] = x.v === undefined ? true : x.v; }
	});
	if (f.length) { q.filters = f.join(','); }
	return q;
};

GridView.prototype.fetchItems = function (q, cb) {
	if (this.o.endpoint) {
		Api.get(this.o.endpoint, U.extend({ userId: Api.userId, fields: Api.FIELDS, enableImageTypes: 'Primary,Backdrop,Thumb', imageTypeLimit: 1 }, q), cb);
	} else { Api.items(q, cb); }
};

GridView.prototype.load = function () {
	var self = this, o = this.o;
	U.clear(this.gridArea);
	this.buildToolbar(0);
	var alpha = !!o.alpha;
	var width = alpha ? 1142 : 1196; // itemsContainer: padding-right 96px при алфавите
	var cols = this.shape === 'backdrop' ? 4 : 6;
	var top = this.screen.headerHeight() + (o.noToolbar ? 20 : 96);
	this.gridArea.style.height = (720 - top) + 'px';
	var gotTotal = false;
	this.grid = Grid.create(this.gridArea, {
		shape: this.shape, width: width, cols: cols, height: 720 - top,
		cardOpts: U.extend({ showParentTitle: false }, o.cardOpts || {}),
		loadPage: function (start, limit, cb) {
			var q = self.query();
			var left = self.PAGE - start;
			if (left <= 0) { cb(null, [], self.grid ? Math.min(self.PAGE, self.total - self.start) : 0); return; }
			U.extend(q, { startIndex: self.start + start, limit: Math.min(limit, left) });
			self.fetchItems(q, function (err, res) {
				if (err) { cb(err); return; }
				self.total = res.TotalRecordCount || 0;
				if (!gotTotal) {
					gotTotal = true;
					self.buildToolbar(self.total);
					self.renderEmpty();
					self.screen.viewReady(self);
				}
				cb(null, res.Items || [], Math.min(self.PAGE, self.total - self.start));
			});
		},
		onSelect: function (it) { if (o.select) { o.select(it); } else if (Music.isAudio(it)) { var l = self.grid.items(); Music.play(l, l.indexOf(it)); } else { App.openItem(it); } },
		empty: o.empty ? ' ' : null
	});
	this.paint();
};

GridView.prototype.renderEmpty = function () {
	if (this.total || !this.o.empty) { return; }
	U.clear(this.gridArea);
	var m = U.el('div', 'noItemsMessage centerMessage');
	m.appendChild(U.el('h1', '', this.o.empty[0]));
	if (this.o.empty[1]) { m.appendChild(U.el('p', '', this.o.empty[1])); }
	this.gridArea.appendChild(m);
};

GridView.prototype.canFocus = function () { return !!(this.total || (this.tools && this.tools.length)); };

GridView.prototype.focus = function (on) {
	this.active = on;
	if (on && this.total === 0 && this.zone === 'grid') { this.zone = 'tools'; }
	this.paint();
};

GridView.prototype.paint = function () {
	var on = this.active, z = this.zone, i;
	for (i = 0; i < (this.tools || []).length; i++) { U.toggleClass(this.tools[i].el, 'focused', on && z === 'tools' && i === this.toolIdx); }
	if (this.grid) { this.grid.focus(on && z === 'grid'); }
	for (i = 0; i < (this.letters || []).length; i++) {
		U.toggleClass(this.letters[i].el, 'focused', on && z === 'alpha' && i === this.alphaIdx);
		U.toggleClass(this.letters[i].el, 'alphaPickerButton-selected', this.letters[i].ch === this.letter);
	}
};

GridView.prototype.onKey = function (k) {
	var z = this.zone;
	if (z === 'tools') {
		if (k === 'LEFT') { if (this.toolIdx > 0) { this.toolIdx--; this.paint(); } return true; }
		if (k === 'RIGHT') { if (this.toolIdx < this.tools.length - 1) { this.toolIdx++; this.paint(); } else if (this.letters) { this.zone = 'alpha'; this.paint(); } return true; }
		if (k === 'DOWN') { if (this.total) { this.zone = 'grid'; this.paint(); } return true; }
		if (k === 'ENTER') { var t = this.tools[this.toolIdx]; if (t && !U.hasClass(t.el, 'disabled')) { t.fn(); } return true; }
		return false; // UP → шапка
	}
	if (z === 'alpha') {
		if (k === 'UP') { if (this.alphaIdx > 0) { this.alphaIdx--; this.paint(); } return true; }
		if (k === 'DOWN') { if (this.alphaIdx < this.letters.length - 1) { this.alphaIdx++; this.paint(); } return true; }
		if (k === 'LEFT') { this.zone = this.total ? 'grid' : 'tools'; this.paint(); return true; }
		if (k === 'ENTER') {
			var ch = this.letters[this.alphaIdx].ch;
			this.letter = this.letter === ch ? '' : ch;
			this.start = 0;
			this.load();
			return true;
		}
		return true;
	}
	if (k === 'PLAY' || k === 'PLAYPAUSE') {
		var it = this.grid.current();
		if (Music.isAudio(it)) { var l = this.grid.items(); Music.play(l, l.indexOf(it)); }
		else if (it && Player.isPlayable(it)) { Player.playItem(it); }
		return true;
	}
	if (k === 'YELLOW' && this.o.sort) { this.pickSort(); return true; }
	if (this.grid.onKey(k)) { return true; }
	if (k === 'RIGHT' && this.letters) { this.zone = 'alpha'; this.paint(); return true; }
	if (k === 'UP' && this.tools.length) { this.zone = 'tools'; this.paint(); return true; }
	return k !== 'UP';
};

GridView.prototype.save = function () {
	var st = Platform.Storage, id = this.o.id;
	st.set('sort_' + id, this.sort); st.set('filter_' + id, this.filters); st.set('view_' + id, this.shape);
};

GridView.prototype.pickView = function () {
	var self = this;
	var opts = [{ label: S.viewPoster, value: 'portrait' }, { label: S.viewThumb, value: 'backdrop' }];
	Ui.menu(S.labelDisplayMode, opts.map(function (x) { return { label: x.label, value: x.value, selected: x.value === self.shape }; }), function (v) {
		self.shape = v; self.save(); self.load();
	});
};

GridView.prototype.pickSort = function () {
	var self = this, opts = [{ header: true, label: S.sortByHeader }];
	this.sorts.forEach(function (x, i) { opts.push({ label: S[x.key], value: 'b' + i, selected: i === self.sort.i }); });
	opts.push({ header: true, label: S.sortOrderHeader });
	opts.push({ label: S.ascending, value: 'asc', selected: !self.sort.desc });
	opts.push({ label: S.descending, value: 'desc', selected: !!self.sort.desc });
	Ui.menu(S.sortBy, opts, function (v) {
		if (v === 'asc' || v === 'desc') { self.sort.desc = v === 'desc'; }
		else { self.sort.i = +v.substr(1); }
		self.start = 0; self.save(); self.load();
	});
};

GridView.prototype.pickFilter = function () {
	var self = this, opts = [], changed = false;
	LibraryScreen.FILTERS.forEach(function (x) {
		if (x.header) { opts.push({ header: true, label: S[x.header] }); return; }
		var id = x.f || (x.p + ':' + x.v);
		opts.push({ label: x.label || S[x.key], value: id, selected: !!self.filters[id] });
	});
	Ui.menu(S.filters, opts, null, {
		multi: true,
		onToggle: function (id, on) {
			self.filters[id] = on;
			// взаимоисключающие пары, как в диалоге веба
			var pairs = { IsPlayed: 'IsUnplayed', IsUnplayed: 'IsPlayed', 'isHd:false': 'isHd:true', 'isHd:true': 'isHd:false' };
			if (on && pairs[id]) { self.filters[pairs[id]] = false; }
			changed = true;
		},
		onClose: function () { if (changed) { self.start = 0; self.save(); self.load(); } }
	});
};

/* воспроизвести / перемешать всё (btnPlay / btnShuffle) — очередь до 300 элементов текущей выборки */
GridView.prototype.playAll = function (shuffle) {
	var q = this.query(), music = Music.isMusicQuery(q);
	if (music) {
		// albums -> their songs in album order; the letter filter applies to song names, so drop it for albums
		if (q.includeItemTypes === 'MusicAlbum') { q.sortBy = 'Album,ParentIndexNumber,IndexNumber'; q.sortOrder = 'Ascending'; delete q.nameStartsWith; delete q.nameLessThan; }
		q.includeItemTypes = 'Audio';
	}
	if (shuffle) { q.sortBy = 'Random'; }
	U.extend(q, { recursive: true, mediaTypes: music ? 'Audio' : 'Video', isFolder: false, limit: 300 });
	if (q.includeItemTypes === 'Series' || q.includeItemTypes === 'BoxSet') { delete q.includeItemTypes; }
	Api.items(q, function (err, r) {
		var list = !err && r && r.Items;
		if (!list || !list.length) { Ui.error(err); return; }
		Player.playItem(list[0], { startTicks: 0, queue: list, queueIndex: 0 });
	});
};

/* ======================================================================== */
/* RowsView: ряды по загрузчику loader(cb(defs)); empty — [заголовок, текст], если пусто */
function RowsView(loader, empty) { this.loader = loader; this.emptyMsg = empty; }
RowsView.prototype.init = function (container, screen) {
	var self = this;
	this.screen = screen;
	this.rows = null;
	Ui.spinner(true);
	this.loader(function (defs) {
		Ui.spinner(false);
		if (screen.view !== self) { return; }
		self.rows = RowList.create(container, defs, { page: screen.page, onSelect: function (it) { App.openItem(it); } });
		if (self.rows.isEmpty()) {
			var m = U.el('div', 'noItemsMessage centerMessage');
			m.appendChild(U.el('h1', '', (self.emptyMsg || [S.nothingHere])[0]));
			if (self.emptyMsg && self.emptyMsg[1]) { m.appendChild(U.el('p', '', self.emptyMsg[1])); }
			container.appendChild(m);
		}
		self.rows.focus(!!self.active);
		screen.viewReady(self);
	});
};
RowsView.prototype.canFocus = function () { return !!(this.rows && !this.rows.isEmpty()); };
RowsView.prototype.focus = function (on) { this.active = on; if (this.rows) { this.rows.focus(on); } };
RowsView.prototype.onKey = function (k) {
	if (!this.rows) { return false; }
	if (k === 'PLAY' || k === 'PLAYPAUSE') { var it = this.rows.current(); if (it && Player.isPlayable(it)) { Player.playItem(it); } return true; }
	return this.rows.onKey(k);
};

/* ======================================================================== */
/* GenresView: «боевик ›» (ссылка на сетку жанра) + ряд до 12 элементов; ряды подгружаются по мере прокрутки */
function GenresView(pid, types) { this.pid = pid; this.types = types; }
GenresView.prototype.init = function (container, screen) {
	var self = this;
	this.screen = screen;
	this.container = container;
	this.entries = []; // {genre, titleEl, section}
	this.pos = 1; // чётные — заголовок жанра, нечётные — ряд
	Api.get('/Genres', { userId: Api.userId, parentId: this.pid, includeItemTypes: this.types, sortBy: 'SortName', sortOrder: 'Ascending', recursive: true }, function (e, r) {
		if (screen.view !== self) { return; }
		var genres = (!e && r && r.Items) || [];
		if (!genres.length) { container.appendChild(U.el('div', 'noItemsMessage centerMessage', S.nothingHere)); screen.viewReady(self); return; }
		genres.forEach(function (g) {
			var sec = U.el('div', 'verticalSection genreSection');
			var t = U.el('h2', 'sectionTitle sectionTitle-cards sectionTitleTextButton padded-left');
			t.appendChild(U.el('span', '', g.Name));
			t.appendChild(icon('chevron_right', 'sectionTitleIcon'));
			sec.appendChild(t);
			var body = U.el('div', 'genreRow');
			sec.appendChild(body);
			container.appendChild(sec);
			self.entries.push({ genre: g, el: sec, title: t, body: body, section: null, loading: false });
		});
		self.ensure(0); self.ensure(1);
		self.paint();
		screen.viewReady(self);
	});
};
GenresView.prototype.ensure = function (i) {
	var self = this, en = this.entries[i];
	if (!en || en.section || en.loading) { return; }
	en.loading = true;
	Api.items({ parentId: this.pid, genreIds: en.genre.Id, includeItemTypes: this.types, recursive: true, sortBy: 'Random', limit: 12 }, function (e, r) {
		var items = (!e && r && r.Items) || [];
		en.section = new Section(en.body, { title: '', shape: self.types === 'MusicAlbum' ? 'square' : 'portrait', items: items });
		var t = en.section.el.firstChild; if (t) { en.section.el.removeChild(t); } // заголовок уже есть (ссылка)
		self.paint();
	});
};
GenresView.prototype.canFocus = function () { return this.entries.length > 0; };
GenresView.prototype.focus = function (on) { this.active = on; this.paint(); };
GenresView.prototype.paint = function () {
	for (var i = 0; i < this.entries.length; i++) {
		var en = this.entries[i];
		U.toggleClass(en.title, 'focused', this.active && this.pos === i * 2);
		if (en.section) { en.section.paint(this.active && this.pos === i * 2 + 1); }
	}
	var cur = this.entries[Math.floor(this.pos / 2)];
	if (cur && this.active) { this.screen.page.reveal(cur.el); }
};
GenresView.prototype.onKey = function (k) {
	var i = Math.floor(this.pos / 2), en = this.entries[i], onRow = this.pos % 2 === 1;
	if (!en) { return false; }
	if (k === 'UP') { if (this.pos > 0) { this.pos--; this.ensure(Math.floor(this.pos / 2)); this.paint(); return true; } return false; }
	if (k === 'DOWN') {
		if (this.pos < this.entries.length * 2 - 1) { this.pos++; var j = Math.floor(this.pos / 2); this.ensure(j); this.ensure(j + 1); this.paint(); }
		return true;
	}
	if (onRow && en.section) {
		var s = en.section;
		if (k === 'LEFT' && s.idx > 0) { s.idx--; this.paint(); return true; }
		if (k === 'RIGHT' && s.idx < s.cards.length - 1) { s.idx++; this.paint(); return true; }
		if (k === 'ENTER' && s.def.items[s.idx]) { App.openItem(s.def.items[s.idx]); return true; }
		if ((k === 'PLAY' || k === 'PLAYPAUSE') && Player.isPlayable(s.def.items[s.idx])) { Player.playItem(s.def.items[s.idx]); return true; }
		return true;
	}
	if (!onRow && k === 'ENTER') {
		LibraryScreen.openQuery(en.genre.Name, { parentId: this.pid, genreIds: en.genre.Id, includeItemTypes: this.types, recursive: true });
		return true;
	}
	return true;
};
