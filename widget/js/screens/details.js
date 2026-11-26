/* Страница элемента в раскладке itemDetailPage (layout-tv) jellyfin-web */
function DetailsScreen() { this.name = 'details'; this.zone = 'buttons'; this.bi = 0; this.ti = 0; }

DetailsScreen.prototype.create = function (root, params) {
	this.itemId = params.item.Id;
	this.root = root;
	App.setBackdrop(params.item);
	this.load();
};

DetailsScreen.prototype.load = function () {
	var self = this;
	this.version = App.dataVersion;
	Ui.spinner(true);
	Api.item(this.itemId, function (err, item) {
		if (err) { Ui.spinner(false); Ui.error(err); return; }
		self.item = item;
		App.setBackdrop(item);
		var sections = [], pending = 1;
		var fin = function () { if (--pending === 0) { Ui.spinner(false); self.render(sections); } };
		var add = function (order, def) { def.order = order; sections.push(def); };
		if (item.Type === 'Series') {
			pending += 2;
			Api.get('/Shows/NextUp', { userId: Api.userId, seriesId: item.Id, limit: 1, fields: Api.FIELDS, enableResumable: true }, function (e, r) {
				self.nextUp = !e && r && r.Items && r.Items.length ? r.Items[0] : null;
				if (self.nextUp) { add(1, { title: S.nextUp, items: [self.nextUp], shape: 'backdrop' }); }
				fin();
			});
			Api.seasons(item.Id, function (e, r) { add(2, { title: S.seasons, items: e ? [] : (r.Items || []), shape: 'portrait', cardOpts: { noSecondary: true } }); fin(); });
		} else if (item.Type === 'Season') {
			pending += 1;
			Api.episodes(item.SeriesId, item.Id, function (e, r) {
				self.episodes = e ? [] : (r.Items || []);
				add(1, { title: S.episodes, items: self.episodes, shape: 'backdrop', cardOpts: { showParentTitle: false, inheritThumb: false } });
				fin();
			});
		} else if (item.Type === 'Episode' && item.SeasonId) {
			pending += 1;
			Api.episodes(item.SeriesId, item.SeasonId, function (e, r) {
				var eps = e ? [] : (r.Items || []);
				add(3, { title: item.SeasonName || S.season, items: eps, shape: 'backdrop', cardOpts: { showParentTitle: false, inheritThumb: false }, startId: item.Id });
				fin();
			});
		}
		// человек / студия / жанр: секции по типам (renderMoreFromSections веба), карточки по 4 в ряд в правой колонке
		if (item.Type === 'Person' || item.Type === 'Studio' || item.Type === 'Genre') {
			var key = item.Type === 'Person' ? 'personIds' : (item.Type === 'Studio' ? 'studioIds' : 'genreIds');
			[{ t: 'Movie', title: S.Movies, o: 1 }, { t: 'Series', title: S.Shows, o: 2 }, { t: 'Episode', title: S.Episodes, o: 3, shape: 'backdrop' },
				{ t: 'MusicVideo', title: S.MusicVideos, o: 4, shape: 'backdrop' }, { t: 'Video', title: S.HeaderVideos, o: 5, shape: 'backdrop' }].forEach(function (x) {
				pending++;
				// у человека — вся фильмография; у жанра/студии — первые 12 и «Ещё» → полная сетка (как в вебе)
				var lim = item.Type === 'Person' ? 100 : 12;
				var q = { recursive: true, includeItemTypes: x.t, sortBy: 'PremiereDate,ProductionYear,SortName', sortOrder: 'Descending', limit: lim };
				q[key] = item.Id;
				Api.items(q, function (e, r) {
					var list = (!e && r && r.Items) || [], per = x.shape === 'backdrop' ? 2 : 4;
					var more = r && r.TotalRecordCount > list.length ? function () {
						var full = { recursive: true, includeItemTypes: x.t };
						full[key] = item.Id;
						LibraryScreen.openQuery(item.Name + ' · ' + x.title, full, x.shape);
					} : null;
					for (var i = 0; i < list.length; i += per) {
						add(x.o + i / 10000, { title: x.title, noTitle: i > 0, left: 415, items: list.slice(i, i + per), shape: x.shape || 'portrait',
							cardOpts: { showParentTitle: x.t === 'Episode' }, more: i === 0 ? more : null });
					}
					fin();
				});
			});
		}
		var people = (item.People || []).slice(0, 30).map(function (p) {
			return { Id: p.Id, Name: p.Name, Type: 'Person', Role: p.Role || (p.Type === 'Director' ? S.directors : (p.Type === 'Writer' ? S.writers : '')), ImageTags: p.PrimaryImageTag ? { Primary: p.PrimaryImageTag } : {} };
		});
		if (people.length) { add(4, { title: S.castAndCrew, items: people, shape: 'portrait', people: true }); }
		if (item.Type === 'Movie' || item.Type === 'Series') {
			pending += 1;
			Api.get('/Items/' + item.Id + '/Similar', { userId: Api.userId, limit: 12, fields: Api.FIELDS }, function (e, r) {
				add(5, { title: S.moreLikeThis, items: e ? [] : (r.Items || []), shape: 'portrait' }); fin();
			});
		}
		fin();
	});
};

DetailsScreen.prototype.render = function (sections) {
	var self = this, it = this.item, ud = it.UserData || {};
	U.clear(this.root);
	sections.sort(function (a, b) { return a.order - b.order; });
	this.page = new Page(this.root);
	this.header = Header.create(this.page.inner, { back: true, transparent: true });

	// человек/студия/жанр: секции идут сразу под описанием в правой колонке (без отступа под высоту постера)
	var meta = it.Type === 'Person' || it.Type === 'Studio' || it.Type === 'Genre';
	var primary = U.el('div', 'detailPagePrimaryContainer' + (meta ? ' metaPrimary' : ''));
	this.page.inner.appendChild(primary);

	// постер слева (detailImageContainer: left 5%, width 25vw)
	var pc = U.el('div', 'detailImageContainer');
	var posterItem = it.Type === 'Episode' ? it : it;
	var shape = it.Type === 'Episode' || it.Type === 'Video' ? 'backdrop' : (it.Type === 'Studio' || it.Type === 'Genre' ? 'square' : 'portrait');
	var pw = 320, ph = shape === 'portrait' ? 480 : (shape === 'square' ? 320 : 180);
	var pimg = U.el('div', 'cardImageContainer detailImage');
	pimg.style.width = pw + 'px'; pimg.style.height = ph + 'px';
	pimg.style.backgroundColor = Cards.hashColor(it.Name);
	pimg.appendChild(icon(Cards.defaultIcon(it), 'cardImageIcon'));
	var psrc = Api.cardImage(posterItem, shape === 'backdrop' ? 'thumb' : (shape === 'square' ? 'square' : 'poster'), ph);
	if (psrc) { var im = document.createElement('img'); im.className = 'cardImage'; im.setAttribute('data-src', psrc); im.style.width = pw + 'px'; im.style.height = ph + 'px'; pimg.appendChild(im); Ui.loadImg(im); }
	if (ud.PlayedPercentage > 0 && ud.PlayedPercentage < 100) {
		var pb = U.el('div', 'itemProgressBar detailImageProgress'), fg = U.el('div', 'itemProgressBarForeground');
		fg.style.width = Math.round(ud.PlayedPercentage) + '%'; pb.appendChild(fg); pimg.appendChild(pb);
	}
	pc.appendChild(pimg);
	primary.appendChild(pc);

	// лента с названием, инфо и кнопками
	var ribbon = U.el('div', 'detailRibbon');
	var name = U.el('div', 'nameContainer');
	if (it.Type === 'Episode' || it.Type === 'Season') {
		name.appendChild(U.el('h1', 'parentName', it.SeriesName || ''));
		var en = it.Type === 'Episode'
			? (it.ParentIndexNumber !== undefined ? 'S' + it.ParentIndexNumber + ':E' + it.IndexNumber + ' - ' : '') + it.Name
			: it.Name;
		name.appendChild(U.el('h3', 'itemName infoText subtitle', en));
	} else {
		name.appendChild(U.el('h1', 'itemName infoText', it.Name));
		if (it.OriginalTitle && it.OriginalTitle !== it.Name) { name.appendChild(U.el('h4', 'itemName originalTitle', it.OriginalTitle)); }
	}
	ribbon.appendChild(name);
	if (it.Type !== 'Person' && it.Type !== 'Studio' && it.Type !== 'Genre') { ribbon.appendChild(this.miscInfo(it)); }

	this.btnRow = U.el('div', 'mainDetailButtons');
	ribbon.appendChild(this.btnRow);
	primary.appendChild(ribbon);

	// дорожки, жанры, описание
	var content = U.el('div', 'detailPagePrimaryContent');
	this.tracksEl = U.el('div', 'trackSelections');
	content.appendChild(this.tracksEl);
	if (it.Taglines && it.Taglines.length) { content.appendChild(U.el('h3', 'tagline', it.Taglines[0])); }
	this.moreBtn = null;
	if (it.Overview) {
		// detail-clamp-text: 6 строк, при переполнении — кнопка «Показать больше» (как в jellyfin-web)
		// в описаниях с TMDB бывают BOM/невидимые символы в начале — в шрифте ТВ они рисуются квадратиком
		var ov = U.el('div', 'overview detail-clamp-text', String(it.Overview).replace(/^[\uFEFF\u200B-\u200F\u2060\uFFFC\uFFFD\s]+/, ''));
		content.appendChild(ov);
		var mb = U.el('div', 'overview-expand button-flat hide', S.showMore);
		content.appendChild(mb);
		var self2 = this;
		setTimeout(function () {
			if (ov.scrollHeight > ov.clientHeight + 2) {
				U.removeClass(mb, 'hide');
				self2.moreBtn = { el: mb, fn: function () {
					var open = !U.hasClass(ov, 'expanded');
					U.toggleClass(ov, 'expanded', open);
					U.text(mb, open ? S.showLess : S.showMore);
				} };
			}
		}, 0);
	}
	// itemDetailsGroup веба: строки-ссылки (жанр/студия/тег → список, режиссёр/сценарист → страница человека)
	var self3 = this;
	this.links = [];
	var groups = U.el('div', 'itemDetailsGroup');
	var listType = it.Type === 'Series' || it.Type === 'Season' || it.Type === 'Episode' ? 'Series' : 'Movie';
	var linkRow = function (parent, items) {
		var row = [];
		items.forEach(function (x, i) {
			if (i) { parent.appendChild(document.createTextNode(', ')); }
			var a = U.el('span', 'textlink', x.name);
			parent.appendChild(a);
			row.push({ el: a, fn: x.fn });
		});
		if (row.length) { self3.links.push(row); }
	};
	var addGroup = function (label, items) {
		if (!items || !items.length) { return; }
		var g = U.el('div', 'detailsGroupItem');
		g.appendChild(U.el('div', 'label', label));
		var c = U.el('div', 'content');
		g.appendChild(c);
		groups.appendChild(g);
		linkRow(c, items);
	};
	var byQuery = function (name, q) { return function () { LibraryScreen.openQuery(name, U.extend({ recursive: true, includeItemTypes: listType }, q)); }; };
	var person = function (p) { return { name: p.Name, fn: function () { App.openItem({ Id: p.Id, Name: p.Name, Type: 'Person' }); } }; };
	// itemTags: «Теги: a, b, c»
	if (it.Tags && it.Tags.length) {
		var tg = U.el('div', 'itemTags');
		var parts = fmt(S.tagsValue, '\u0000').split('\u0000');
		tg.appendChild(document.createTextNode(parts[0] || ''));
		var tl = U.el('span', 'itemTagsList');
		tg.appendChild(tl);
		if (parts[1]) { tg.appendChild(document.createTextNode(parts[1])); }
		content.appendChild(tg);
		linkRow(tl, it.Tags.map(function (t) { return { name: t, fn: byQuery(t, { tags: t }) }; }));
	}
	// человек: «Дата рождения: … (в возрасте N лет)», «Дата смерти», «Место рождения» (itemBirthLocation веба)
	if (it.Type === 'Person') {
		var dstr = function (iso) { var d = new Date(iso); return (d.getDate() < 10 ? '0' : '') + d.getDate() + '.' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1) + '.' + d.getFullYear(); };
		var age = function (from, to) { var a = new Date(from), b = to ? new Date(to) : new Date(), y = b.getFullYear() - a.getFullYear(); if (b.getMonth() < a.getMonth() || (b.getMonth() === a.getMonth() && b.getDate() < a.getDate())) { y--; } return y; };
		if (it.PremiereDate) { content.appendChild(U.el('p', 'itemBirthInfo', fmt(S.BirthDateValue, dstr(it.PremiereDate)) + (it.EndDate ? '' : ' ' + fmt(S.AgeValue, age(it.PremiereDate))))); }
		if (it.EndDate) { content.appendChild(U.el('p', 'itemBirthInfo', fmt(S.DeathDateValue, dstr(it.EndDate)) + ' ' + fmt(S.AgeValue, age(it.PremiereDate, it.EndDate)))); }
		if (it.ProductionLocations && it.ProductionLocations.length) { content.appendChild(U.el('p', 'itemBirthInfo', fmt(S.BirthPlaceValue, it.ProductionLocations[0]))); }
	}
	addGroup(S.genres, (it.GenreItems || []).map(function (g) { return { name: g.Name, fn: byQuery(g.Name, { genreIds: g.Id }) }; }));
	addGroup(S.directors, (it.People || []).filter(function (p) { return p.Type === 'Director'; }).map(person));
	addGroup(S.writers, (it.People || []).filter(function (p) { return p.Type === 'Writer'; }).map(person));
	addGroup(S.studios, (it.Studios || []).map(function (st) { return { name: st.Name, fn: byQuery(st.Name, { studioIds: st.Id }) }; }));
	this.li = 0; this.lj = 0;
	content.appendChild(groups);
	primary.appendChild(content);

	this.initStreams();
	this.buildButtons();
	this.buildTracks();

	var secondary = U.el('div', 'detailPageSecondaryContainer');
	this.page.inner.appendChild(secondary);
	var defs = sections.filter(function (s) { return s.items && s.items.length; });
	this.rows = RowList.create(secondary, defs, {
		page: this.page,
		onSelect: function (item, row) {
			App.openItem(item);
		}
	});
	if (this.zone === 'rows' && this.rows.isEmpty()) { this.zone = 'buttons'; }
	this.setZone(this.zone);
};

DetailsScreen.prototype.miscInfo = function (it) {
	var m = U.el('div', 'itemMiscInfo itemMiscInfo-primary');
	var add = function (t, cls) { if (t) { var e = U.el('div', 'mediaInfoItem' + (cls ? ' ' + cls : ''), t); m.appendChild(e); return e; } };
	if (it.Type === 'Series' && it.ProductionYear) {
		add(it.Status === 'Continuing' ? fmt(S.seriesPresent, it.ProductionYear) : String(it.ProductionYear) + (it.EndDate ? ' - ' + it.EndDate.substr(0, 4) : ''));
	} else if (it.Type === 'Episode' && it.PremiereDate) {
		var d = new Date(it.PremiereDate); add(d.getDate() + '.' + (d.getMonth() + 1 < 10 ? '0' : '') + (d.getMonth() + 1) + '.' + d.getFullYear());
	} else if (it.ProductionYear) { add(String(it.ProductionYear)); }
	if (it.RunTimeTicks && it.Type !== 'Series' && it.Type !== 'Season') { add(U.fmtRuntime(it.RunTimeTicks)); }
	if (it.OfficialRating) { add(it.OfficialRating, 'mediaInfoOfficialRating'); }
	if (it.CommunityRating) {
		var r = U.el('div', 'mediaInfoItem starRatingContainer');
		r.appendChild(icon('star', 'starIcon'));
		r.appendChild(document.createTextNode(String(Math.round(it.CommunityRating * 10) / 10)));
		m.appendChild(r);
	}
	if (it.CriticRating) {
		// как mediainfo.js: значок «свежий» от 60, иначе «гнилой», рядом число без %
		var cr = U.el('div', 'mediaInfoItem mediaInfoCriticRating');
		cr.appendChild(U.el('span', 'mediaInfoCriticRatingImage ' + (it.CriticRating >= 60 ? 'mediaInfoCriticRatingFresh' : 'mediaInfoCriticRatingRotten')));
		cr.appendChild(document.createTextNode(String(it.CriticRating)));
		m.appendChild(cr);
	}
	if (it.RunTimeTicks && (it.Type === 'Movie' || it.Type === 'Episode' || it.Type === 'Video')) {
		var pos = U.ticksToSec((it.UserData || {}).PlaybackPositionTicks);
		add(fmt(S.endsAt, U.endsAt(U.ticksToSec(it.RunTimeTicks) - pos)), 'endsAt');
	}
	return m;
};

DetailsScreen.prototype.initStreams = function () {
	var self = this, src = this.item.MediaSources && this.item.MediaSources[0];
	this.audioStreams = []; this.subStreams = []; this.videoStream = null;
	if (src && src.MediaStreams) {
		src.MediaStreams.forEach(function (s) {
			if (s.Type === 'Audio') { self.audioStreams.push(s); }
			if (s.Type === 'Subtitle') { self.subStreams.push(s); }
			if (s.Type === 'Video' && !self.videoStream) { self.videoStream = s; }
		});
		if (this.audioIndex === undefined) { this.audioIndex = src.DefaultAudioStreamIndex; }
		if (this.subIndex === undefined) { this.subIndex = src.DefaultSubtitleStreamIndex === undefined ? -1 : src.DefaultSubtitleStreamIndex; }
	}
};

DetailsScreen.prototype.isPlayable = function () { return Player.isPlayable(this.item); };

DetailsScreen.prototype.buildButtons = function () {
	var self = this, it = this.item, ud = it.UserData || {};
	U.clear(this.btnRow);
	this.buttons = [];
	var add = function (ic, fn, cls) {
		var b = U.el('div', 'detailButton' + (cls ? ' ' + cls : ''));
		b.appendChild(icon(ic, 'detailButton-icon'));
		self.btnRow.appendChild(b);
		self.buttons.push({ el: b, fn: fn });
	};
	// человек / студия / жанр — только «Избранное», как в вебе
	var meta = it.Type === 'Person' || it.Type === 'Studio' || it.Type === 'Genre';
	if (meta) {
		add('favorite', function () {
			Api.setFavorite(it.Id, !ud.IsFavorite, function (err) {
				if (err) { Ui.error(err); return; }
				ud.IsFavorite = !ud.IsFavorite; App.dataVersion++; self.version = App.dataVersion; self.buildButtons(); self.setZone('buttons');
			});
		}, ud.IsFavorite ? 'ratingbutton-icon-withrating' : '');
		if (this.bi >= this.buttons.length) { this.bi = 0; }
		return;
	}
	if (this.isPlayable()) {
		var pos = ud.PlaybackPositionTicks || 0;
		add('play_arrow', function () { self.play(pos); });
		if (pos > 0) { add('replay', function () { self.play(0); }); }
	} else if (it.Type === 'Series' || it.Type === 'Season') {
		add('play_arrow', function () {
			var target = it.Type === 'Series' ? self.nextUp : self.firstUnplayed();
			if (target) { Player.playItem(target, { startTicks: (target.UserData || {}).PlaybackPositionTicks || 0 }); }
		});
	}
	// btnShuffle: сериал / сезон / коллекция — случайная очередь
	if (it.Type === 'Series' || it.Type === 'Season' || it.Type === 'BoxSet') {
		add('shuffle', function () {
			Api.items({ parentId: it.Id, recursive: true, includeItemTypes: it.Type === 'BoxSet' ? 'Movie,Episode,Video' : 'Episode',
				mediaTypes: 'Video', isMissing: false, sortBy: 'Random', limit: 300 }, function (err, r) {
				var list = !err && r && r.Items;
				if (!list || !list.length) { Ui.error(err); return; }
				Player.playItem(list[0], { startTicks: 0, queue: list, queueIndex: 0 });
			});
		});
	}
	// btnPlayTrailer: только локальные трейлеры — YouTube (RemoteTrailers) телевизор 2013 года не воспроизведёт
	if (it.LocalTrailerCount) {
		add('theaters', function () {
			Api.get('/Items/' + it.Id + '/LocalTrailers', { userId: Api.userId }, function (err, list) {
				if (err || !list || !list.length) { Ui.error(err); return; }
				Player.playItem(list[0], { startTicks: 0 });
			});
		});
	}
	add('check', function () {
		Api.setPlayed(it.Id, !ud.Played, function (err) { if (err) { Ui.error(err); return; } App.dataVersion++; self.load(); });
	}, ud.Played ? 'playstatebutton-icon-played' : '');
	add('favorite', function () {
		Api.setFavorite(it.Id, !ud.IsFavorite, function (err) {
			if (err) { Ui.error(err); return; }
			ud.IsFavorite = !ud.IsFavorite; App.dataVersion++; self.version = App.dataVersion; self.buildButtons(); self.setZone('buttons');
		});
	}, ud.IsFavorite ? 'ratingbutton-icon-withrating' : '');
	// «Ещё» (itemContextMenu веба) — действия, доступные на ТВ
	add('more_vert', function () { ItemMenu.show(it, function () { App.dataVersion++; self.load(); }); });
	if (this.bi >= this.buttons.length) { this.bi = 0; }
};

DetailsScreen.prototype.streamTitle = function (list, idx) {
	if (idx === -1 || idx === undefined || idx === null) { return S.off; }
	for (var i = 0; i < list.length; i++) { if (list[i].Index === idx) { return list[i].DisplayTitle || list[i].Language || ('#' + idx); } }
	return S.off;
};

/* trackSelections: Видео / Аудио / Субтитры как в jellyfin-web (там это select'ы) */
DetailsScreen.prototype.buildTracks = function () {
	var self = this;
	U.clear(this.tracksEl);
	this.tracks = [];
	if (!this.isPlayable()) { return; }
	var add = function (label, value, fn) {
		var row = U.el('div', 'selectContainer');
		row.appendChild(U.el('div', 'selectLabel', label));
		var sel = U.el('div', 'detailTrackSelect' + (fn ? '' : ' readonly'));
		sel.appendChild(U.el('span', 'selectText', value));
		if (fn) { sel.appendChild(icon('arrow_drop_down', 'selectArrow')); }
		row.appendChild(sel);
		self.tracksEl.appendChild(row);
		if (fn) { self.tracks.push({ el: sel, fn: fn }); }
	};
	if (this.videoStream) { add(S.videoLabel || 'Видео', this.videoStream.DisplayTitle || this.videoStream.Codec, null); }
	if (this.audioStreams.length) {
		add(S.audio, this.streamTitle(this.audioStreams, this.audioIndex), this.audioStreams.length > 1 ? function () { self.pickStream('audio'); } : null);
	}
	if (this.subStreams.length) { add(S.subtitles, this.streamTitle(this.subStreams, this.subIndex), function () { self.pickStream('sub'); }); }
	if (this.ti >= this.tracks.length) { this.ti = 0; }
};

DetailsScreen.prototype.firstUnplayed = function () {
	var e = this.episodes || [], i;
	for (i = 0; i < e.length; i++) { if (!(e[i].UserData || {}).Played) { return e[i]; } }
	return e[0] || null;
};

DetailsScreen.prototype.pickStream = function (kind) {
	var self = this, list = kind === 'audio' ? this.audioStreams : this.subStreams;
	var cur = kind === 'audio' ? this.audioIndex : this.subIndex;
	var opts = [];
	if (kind === 'sub') { opts.push({ label: S.off, value: -1, selected: cur === -1 }); }
	list.forEach(function (s) { opts.push({ label: s.DisplayTitle || s.Language || ('#' + s.Index), value: s.Index, selected: s.Index === cur }); });
	Ui.menu(kind === 'audio' ? S.audio : S.subtitles, opts, function (v) {
		if (kind === 'audio') { self.audioIndex = v; } else { self.subIndex = v; }
		self.buildTracks(); self.setZone('tracks');
	});
};

DetailsScreen.prototype.play = function (startTicks) {
	Player.playItem(this.item, { startTicks: startTicks, audioIndex: this.audioIndex, subtitleIndex: this.subIndex });
};

DetailsScreen.prototype.setZone = function (z) {
	var prevZone = this.zone;
	this.zone = z;
	var i;
	if (z === 'nav' && prevZone !== 'nav') { this.header.enter(); }
	this.header.focus(z === 'nav');
	for (i = 0; i < this.buttons.length; i++) { U.toggleClass(this.buttons[i].el, 'focused', z === 'buttons' && i === this.bi); }
	for (i = 0; i < this.tracks.length; i++) { U.toggleClass(this.tracks[i].el, 'focused', z === 'tracks' && i === this.ti); }
	if (this.moreBtn) { U.toggleClass(this.moreBtn.el, 'focused', z === 'more'); if (z === 'more') { this.page.reveal(this.moreBtn.el); } }
	for (i = 0; i < (this.links || []).length; i++) {
		for (var j = 0; j < this.links[i].length; j++) { U.toggleClass(this.links[i][j].el, 'focused', z === 'links' && i === this.li && j === this.lj); }
	}
	if (z === 'links') { this.page.reveal(this.links[this.li][this.lj].el); }
	if (this.rows) { this.rows.focus(z === 'rows'); }
	if (z === 'nav' || z === 'buttons') { this.page.scrollTo(0); }
	else if (z === 'tracks') { this.page.reveal(this.tracks[this.ti].el); }
};

/* вниз из верхних зон: «Показать больше» → ссылки → ряды (from — с какой зоны начинать поиск) */
DetailsScreen.prototype.downFromTop = function (from) {
	if (from === 'more' && this.moreBtn) { this.setZone('more'); return; }
	if (this.links && this.links.length) { this.li = 0; this.lj = 0; this.setZone('links'); return; }
	if (!this.rows.isEmpty()) { this.setZone('rows'); }
};

DetailsScreen.prototype.show = function () { if (this.version !== App.dataVersion) { this.load(); } };

DetailsScreen.prototype.onKey = function (k) {
	if (!this.buttons) { return k !== 'BACK'; }
	if (k === 'BACK') { return false; }
	if (this.zone === 'nav') {
		if (this.header.onKey(k)) { return true; }
		if (k === 'DOWN') { this.setZone('buttons'); }
		return true;
	}
	if (this.zone === 'buttons') {
		if (k === 'LEFT' && this.bi > 0) { this.bi--; this.setZone('buttons'); }
		else if (k === 'RIGHT' && this.bi < this.buttons.length - 1) { this.bi++; this.setZone('buttons'); }
		else if (k === 'UP') { this.setZone('nav'); }
		else if (k === 'DOWN') { if (this.tracks.length) { this.ti = 0; this.setZone('tracks'); } else { this.downFromTop('more'); } }
		else if (k === 'ENTER') { this.buttons[this.bi].fn(); }
		else if (k === 'PLAY' || k === 'PLAYPAUSE') { this.buttons[0].fn(); }
		return true;
	}
	if (this.zone === 'tracks') {
		if (k === 'UP') { if (this.ti > 0) { this.ti--; this.setZone('tracks'); } else { this.setZone('buttons'); } }
		else if (k === 'DOWN') { if (this.ti < this.tracks.length - 1) { this.ti++; this.setZone('tracks'); } else { this.downFromTop('more'); } }
		else if (k === 'ENTER') { this.tracks[this.ti].fn(); }
		return true;
	}
	if (this.zone === 'more') {
		if (k === 'UP') { if (this.tracks.length) { this.ti = this.tracks.length - 1; this.setZone('tracks'); } else { this.setZone('buttons'); } }
		else if (k === 'DOWN') { this.downFromTop('links'); }
		else if (k === 'ENTER') { this.moreBtn.fn(); }
		return true;
	}
	if (this.zone === 'links') {
		var row = this.links[this.li];
		if (k === 'LEFT') { if (this.lj > 0) { this.lj--; this.setZone('links'); } }
		else if (k === 'RIGHT') { if (this.lj < row.length - 1) { this.lj++; this.setZone('links'); } }
		else if (k === 'UP') {
			if (this.li > 0) { this.li--; this.lj = Math.min(this.lj, this.links[this.li].length - 1); this.setZone('links'); }
			else if (this.moreBtn) { this.setZone('more'); }
			else if (this.tracks.length) { this.ti = this.tracks.length - 1; this.setZone('tracks'); } else { this.setZone('buttons'); }
		}
		else if (k === 'DOWN') {
			if (this.li < this.links.length - 1) { this.li++; this.lj = Math.min(this.lj, this.links[this.li].length - 1); this.setZone('links'); }
			else if (!this.rows.isEmpty()) { this.setZone('rows'); }
		}
		else if (k === 'ENTER') { row[this.lj].fn(); }
		return true;
	}
	if (k === 'PLAY' || k === 'PLAYPAUSE') {
		var it = this.rows.current();
		if (it && Player.isPlayable(it)) { Player.playItem(it); }
		return true;
	}
	if (this.rows.onKey(k)) { return true; }
	if (k === 'UP') {
		if (this.links && this.links.length) { this.li = this.links.length - 1; this.lj = 0; this.setZone('links'); }
		else if (this.moreBtn) { this.setZone('more'); }
		else if (this.tracks.length) { this.ti = this.tracks.length - 1; this.setZone('tracks'); } else { this.setZone('buttons'); }
	}
	return true;
};
