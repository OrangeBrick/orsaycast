/*
 * Music support: strings, library tabs and the album / playlist page.
 * Playback itself is Player (player.js) in audio mode. ES5 only.
 */
var Music = {
	STR: {
		en: { albums: 'Albums', artists: 'Artists', songs: 'Songs', upNext: 'Next: {0}', repeatNone: 'Repeat off', repeatAll: 'Repeat all', repeatOne: 'Repeat one', trackOf: '{0} of {1}' },
		de: { albums: 'Alben', artists: 'Interpreten', songs: 'Titel', upNext: 'Danach: {0}', repeatNone: 'Wiederholen aus', repeatAll: 'Alle wiederholen', repeatOne: 'Titel wiederholen', trackOf: '{0} von {1}' }
	},
	t: function (k) { return (Music.STR[String(Lang.current).split('-')[0]] || Music.STR.en)[k]; },

	isAudio: function (it) { return !!it && it.Type === 'Audio'; },
	isMusicQuery: function (q) { return /^(MusicAlbum|Audio)$/.test((q && q.includeItemTypes) || ''); },
	artist: function (it) { return (it.Artists && it.Artists.length ? it.Artists.join(', ') : '') || it.AlbumArtist || ''; },

	/* play list[i], the whole list is the queue */
	play: function (list, i) {
		var q = [], start = 0;
		for (var n = 0; n < list.length; n++) {
			if (!Music.isAudio(list[n])) { continue; }
			if (n === i) { start = q.length; }
			q.push(list[n]);
		}
		if (q.length) { Player.playItem(q[start], { startTicks: 0, queue: q, queueIndex: start }); }
	},

	openArtist: function (it) {
		LibraryScreen.openQuery(it.Name, { artistIds: it.Id, includeItemTypes: 'MusicAlbum', recursive: true }, 'square');
	},

	SORTS: [
		{ key: 'name', by: 'SortName' },
		{ key: 'random', by: 'Random' },
		{ key: 'dateAdded', by: 'DateCreated,SortName' },
		{ key: 'releaseDate', by: 'PremiereDate,ProductionYear,SortName' }
	],

	tabs: function (pid) {
		var grid = function (id, o) { return new GridView(U.extend({ id: pid + id, shape: 'square', noView: true, sorts: Music.SORTS }, o)); };
		return [
			{ label: Music.t('albums'), make: function () { return grid('_alb', { query: { parentId: pid, includeItemTypes: 'MusicAlbum', recursive: true }, alpha: true, play: true, sort: true }); } },
			{ label: Music.t('artists'), make: function () { return grid('_art', { endpoint: '/Artists/AlbumArtists', query: { parentId: pid }, alpha: true, cardOpts: { noSecondary: true } }); } },
			{ label: Music.t('songs'), make: function () { return grid('_song', { query: { parentId: pid, includeItemTypes: 'Audio', recursive: true }, alpha: true, play: true, sort: true }); } },
			{ label: S.favorites, make: function () { return grid('_favs', { query: { parentId: pid, includeItemTypes: 'Audio', recursive: true, filters: 'IsFavorite' }, play: true, empty: [S.nothingHere] }); } },
			{ label: S.genres, make: function () { return new GenresView(pid, 'MusicAlbum'); } }
		];
	}
};

/* ---------- album / playlist page ---------- */
function MusicScreen() { this.name = 'music'; this.zone = 'buttons'; this.bi = 0; this.ti = 0; this.tracks = []; this.buttons = []; this.backdropTypes = ''; }

MusicScreen.prototype.create = function (root, params) {
	var self = this, id = params.item.Id, item = null, tracks = null, failed = false;
	this.root = root;
	var fin = function (err) {
		Ui.spinner(false);
		if (failed || !self.root) { return; }
		if (err) { failed = true; Ui.error(err); return; }
		if (item && tracks) { self.item = item; self.tracks = tracks; self.render(); }
	};
	Ui.spinner(true); Ui.spinner(true);
	Api.item(id, function (err, r) { item = r; fin(err); });
	var cb = function (err, r) {
		tracks = ((r && r.Items) || []).filter(Music.isAudio);
		fin(err);
	};
	if (params.item.Type === 'Playlist') { Api.get('/Playlists/' + id + '/Items', { userId: Api.userId, limit: 500, enableImageTypes: 'Primary', imageTypeLimit: 1 }, cb); }
	else { Api.items({ parentId: id, recursive: true, includeItemTypes: 'Audio', sortBy: 'ParentIndexNumber,IndexNumber,SortName', limit: 500 }, cb); }
};

MusicScreen.prototype.render = function () {
	var self = this, it = this.item, album = it.Type === 'MusicAlbum';
	U.clear(this.root);
	this.page = new Page(this.root);
	this.header = Header.create(this.page.inner, { back: true });
	var side = U.el('div', 'musicCover cardImageContainer');
	side.style.backgroundColor = Cards.hashColor(it.Name);
	side.appendChild(icon('album', 'cardImageIcon'));
	var src = Api.cardImage(it, 'square', 280);
	if (src) {
		var im = document.createElement('img');
		im.className = 'cardImage'; im.style.width = '280px'; im.style.height = '280px';
		im.setAttribute('data-src', src);
		side.appendChild(im); Ui.loadImg(im);
	}
	this.page.inner.appendChild(side);

	var main = U.el('div', 'musicMain');
	main.appendChild(U.el('h1', 'itemName', it.Name));
	var info = [];
	if (album && it.AlbumArtist) { info.push(it.AlbumArtist); }
	if (album && it.ProductionYear) { info.push(it.ProductionYear); }
	info.push(this.tracks.length + ' ' + Music.t('songs'));
	if (it.RunTimeTicks) { info.push(U.fmtRuntime(it.RunTimeTicks)); }
	main.appendChild(U.el('div', 'musicInfo', info.join('  \u00B7  ')));

	this.btnRow = U.el('div', 'mainDetailButtons');
	main.appendChild(this.btnRow);
	this.buildButtons();

	this.rows = [];
	var lastDisc = null, multi = false, i;
	for (i = 1; i < this.tracks.length; i++) { if (this.tracks[i].ParentIndexNumber !== this.tracks[0].ParentIndexNumber) { multi = true; } }
	this.tracks.forEach(function (t, n) {
		if (album && multi && t.ParentIndexNumber !== lastDisc) {
			lastDisc = t.ParentIndexNumber;
			main.appendChild(U.el('div', 'musicDisc', 'CD ' + (lastDisc || '?')));
		}
		var r = U.el('div', 'musicTrack');
		r.appendChild(U.el('span', 'musicNo', album && t.IndexNumber ? t.IndexNumber : n + 1));
		var a = Music.artist(t), nm = U.el('span', 'musicName', t.Name);
		if (a && (!album || a !== it.AlbumArtist)) { nm.appendChild(U.el('span', 'musicSub', '  ' + a)); }
		r.appendChild(nm);
		r.appendChild(U.el('span', 'musicLen', t.RunTimeTicks ? U.fmtTime(U.ticksToSec(t.RunTimeTicks)) : ''));
		main.appendChild(r);
		self.rows.push(r);
	});
	if (!this.tracks.length) { main.appendChild(U.el('div', 'noItemsMessage', S.noItems)); }
	this.page.inner.appendChild(main);
	this.setZone('buttons');
};

MusicScreen.prototype.buildButtons = function () {
	var self = this, it = this.item, ud = it.UserData || (it.UserData = {});
	U.clear(this.btnRow);
	this.buttons = [];
	var add = function (ic, fn, cls) {
		var b = U.el('div', 'detailButton' + (cls ? ' ' + cls : ''));
		b.appendChild(icon(ic, 'detailButton-icon'));
		self.btnRow.appendChild(b);
		self.buttons.push({ el: b, fn: fn });
	};
	if (this.tracks.length) {
		add('play_arrow', function () { Music.play(self.tracks, 0); });
		add('shuffle', function () {
			var a = self.tracks.slice(0), i, j, x;
			for (i = a.length - 1; i > 0; i--) { j = Math.floor(Math.random() * (i + 1)); x = a[i]; a[i] = a[j]; a[j] = x; }
			Music.play(a, 0);
		});
	}
	add('favorite', function () {
		var on = !ud.IsFavorite;
		Api.setFavorite(it.Id, on, function (err) {
			if (err) { Ui.error(err); return; }
			ud.IsFavorite = on; App.dataVersion++;
			if (self.root) { self.buildButtons(); self.setZone(self.zone); }
		});
	}, ud.IsFavorite ? 'ratingbutton-icon-withrating' : '');
	if (it.Type === 'MusicAlbum' && it.AlbumArtists && it.AlbumArtists.length) { add('person', function () { Music.openArtist(it.AlbumArtists[0]); }); }
};

MusicScreen.prototype.setZone = function (z) {
	var prev = this.zone, i;
	this.zone = z;
	if (z === 'nav' && prev !== 'nav') { this.header.enter(); }
	this.header.focus(z === 'nav');
	for (i = 0; i < this.buttons.length; i++) { U.toggleClass(this.buttons[i].el, 'focused', z === 'buttons' && i === this.bi); }
	if (this.focusRow) { U.removeClass(this.focusRow, 'focused'); this.focusRow = null; }
	if (z === 'tracks') {
		this.focusRow = this.rows[this.ti];
		U.addClass(this.focusRow, 'focused');
		this.page.reveal(this.focusRow);
	} else { this.page.scrollTo(0); }
};

MusicScreen.prototype.onKey = function (k) {
	if (k === 'BACK') { return false; }
	if (!this.page) { return true; }
	var n = this.tracks.length;
	if (this.zone === 'nav') {
		if (this.header.onKey(k)) { return true; }
		if (k === 'DOWN') { this.setZone('buttons'); }
		return true;
	}
	if (this.zone === 'buttons') {
		if (k === 'LEFT' && this.bi > 0) { this.bi--; this.setZone('buttons'); }
		else if (k === 'RIGHT' && this.bi < this.buttons.length - 1) { this.bi++; this.setZone('buttons'); }
		else if (k === 'UP') { this.setZone('nav'); }
		else if (k === 'DOWN' && n) { this.ti = 0; this.setZone('tracks'); }
		else if (k === 'ENTER') { this.buttons[this.bi].fn(); }
		else if ((k === 'PLAY' || k === 'PLAYPAUSE') && n) { Music.play(this.tracks, 0); }
		return true;
	}
	if (k === 'UP') { if (this.ti > 0) { this.ti--; this.setZone('tracks'); } else { this.setZone('buttons'); } }
	else if (k === 'DOWN') { if (this.ti < n - 1) { this.ti++; this.setZone('tracks'); } }
	else if (k === 'CH_UP') { this.ti = Math.max(0, this.ti - 8); this.setZone('tracks'); }
	else if (k === 'CH_DOWN') { this.ti = Math.min(n - 1, this.ti + 8); this.setZone('tracks'); }
	else if (k === 'ENTER' || k === 'PLAY' || k === 'PLAYPAUSE') { Music.play(this.tracks, this.ti); }
	return true;
};
