/*
 * Карточки в разметке jellyfin-web (cardBox → cardScalable → cardImageContainer + cardFooter)
 * и навигационные компоненты: RowList (горизонтальные ряды с центрированием фокуса, как emby-scroller
 * в TV-режиме) и Grid (вертикальная сетка библиотеки).
 *
 * Размеры — вычисленные стили jellyfin-web 12.4 в TV-раскладке на 1280×720 (html 20px, UA телевизора → show-focus):
 * itemsContainer-tv: overflowPortraitCard 200px, overflowBackdropCard 301px (23.5vw);
 * cardBox margin .6em по бокам / .4em сверху / 1.8em снизу (cardBox-bottompadded), рамка фокуса .5em (10px), подпись 30 + 22px.
 */
var Cards = {
	MX: 12, BORDER: 10, MT: 8, MB: 36, TEXT: 30, SUB: 22,
	WIDTH: { portrait: 200, backdrop: 301, square: 200 },
	// сетка библиотеки (vertical-wrap): portrait/square — 6 колонок (16.67%), backdrop — 4 (25%) от 1196px
	GRID_WIDTH: { portrait: 199, backdrop: 299, square: 199 },
	DEFAULT_BG: ['#00455c', '#44bae1', '#00a4db', '#1c4c5c', '#007ea8'],

	imgSize: function (shape, cardW) {
		var w = (cardW || Cards.WIDTH[shape]) - (Cards.MX + Cards.BORDER) * 2;
		var h = shape === 'portrait' ? Math.round(w * 1.5) : (shape === 'backdrop' ? Math.round(w * 9 / 16) : w);
		return [w, h];
	},
	/* полная высота карточки с подписью (2 строки) */
	height: function (shape, noSecondary, cardW) {
		return Cards.MT + Cards.imgSize(shape, cardW)[1] + Cards.BORDER * 2 + Cards.TEXT + (noSecondary ? 0 : Cards.SUB) + Cards.MB;
	},

	defaultIcon: function (item) {
		switch (item.Type) {
			case 'Movie': return 'movie';
			case 'Series': case 'Season': case 'Episode': return 'tv';
			case 'Person': return 'person';
			case 'BoxSet': return 'collections';
			case 'MusicAlbum': case 'Audio': case 'MusicArtist': return 'music_note';
			case 'Photo': case 'PhotoAlbum': return 'photo';
			case 'CollectionFolder': case 'UserView':
				if (item.CollectionType === 'movies') { return 'movie'; }
				if (item.CollectionType === 'tvshows') { return 'live_tv'; }
				if (item.CollectionType === 'music') { return 'music_note'; }
				return 'folder';
		}
		return 'folder';
	},

	hashColor: function (s) {
		var h = 0;
		for (var i = 0; i < (s || '').length; i++) { h = (h * 31 + s.charCodeAt(i)) % 997; }
		return Cards.DEFAULT_BG[h % Cards.DEFAULT_BG.length];
	},

	/* Тексты как в cardBuilder: для эпизодов в «Продолжить»/«Следующее» — сериал + SxEy */
	texts: function (item, opts) {
		var t = item.Name || '', s = '';
		if (item.Type === 'Episode') {
			if (opts.showParentTitle !== false && item.SeriesName) {
				t = item.SeriesName;
				s = (item.ParentIndexNumber !== undefined ? 'S' + item.ParentIndexNumber + ':' : '') +
					(item.IndexNumber !== undefined ? 'E' + item.IndexNumber + ' - ' : '') + (item.Name || '');
			} else {
				t = (item.IndexNumber !== undefined ? item.IndexNumber + '. ' : '') + (item.Name || '');
				s = U.fmtRuntime(item.RunTimeTicks);
			}
		} else if (item.Type === 'Series') {
			if (item.ProductionYear) {
				s = String(item.ProductionYear);
				if (item.Status === 'Continuing') { s = fmt(S.seriesPresent, s); }
				else if (item.EndDate && item.EndDate.substr(0, 4) !== s) { s += ' - ' + item.EndDate.substr(0, 4); }
			}
		} else if (item.Type === 'MusicAlbum') {
			s = item.AlbumArtist || '';
		} else if (item.Type === 'Audio') {
			s = Music.artist(item);
		} else if (item.Type === 'Season') {
			// как cardBuilder: с showParentTitle сначала сериал, потом сезон
			if (opts.showParentTitle === true && item.SeriesName) { t = item.SeriesName; s = item.Name || ''; }
			else { s = item.SeriesName || ''; }
		} else if (item.Type === 'Person') {
			s = item.Role || '';
		} else if (item.Type === 'CollectionFolder' || item.Type === 'UserView') {
			s = '';
		} else if (item.ProductionYear) {
			s = String(item.ProductionYear);
		}
		return { title: t, sub: s };
	},

	/* opts: {showParentTitle, noSecondary} */
	make: function (item, shape, opts) {
		opts = opts || {};
		var cw = opts.cardW || Cards.WIDTH[shape];
		var sz = Cards.imgSize(shape, cw);
		var c = U.el('div', 'card ' + shape + 'Card');
		c.style.width = cw + 'px';
		var box = U.el('div', 'cardBox');
		var sc = U.el('div', 'cardScalable');
		var ic = U.el('div', 'cardImageContainer');
		ic.style.width = sz[0] + 'px'; ic.style.height = sz[1] + 'px';
		ic.style.backgroundColor = Cards.hashColor(item.Name);
		// без картинки веб для студий/жанров пишет название на цветной карточке, для остальных — значок типа
		if (item.Type === 'Studio' || item.Type === 'Genre' || item.Type === 'MusicGenre') { ic.appendChild(U.el('div', 'cardImageText', item.Name)); }
		else { ic.appendChild(icon(Cards.defaultIcon(item), 'cardImageIcon')); }
		var src = opts.imageUrl !== undefined ? opts.imageUrl : Api.cardImage(item, shape === 'backdrop' ? 'thumb' : (shape === 'square' ? 'square' : 'poster'), sz[1], opts.inheritThumb);
		if (src) {
			var img = document.createElement('img');
			img.className = 'cardImage';
			img.setAttribute('data-src', src);
			img.style.width = sz[0] + 'px'; img.style.height = sz[1] + 'px';
			ic.appendChild(img);
			c._img = img;
		}
		sc.appendChild(ic);

		var ud = item.UserData || {};
		var ind = U.el('div', 'cardIndicators');
		if (ud.Played && item.Type !== 'Audio' && item.Type !== 'MusicAlbum' && item.Type !== 'MusicArtist' && item.Type !== 'CollectionFolder' && item.Type !== 'UserView') {
			var pi = U.el('div', 'indicator playedIndicator'); pi.appendChild(icon('check', 'indicatorIcon')); ind.appendChild(pi);
		} else if (ud.UnplayedItemCount && (item.Type === 'Series' || item.Type === 'Season' || item.Type === 'BoxSet')) {
			ind.appendChild(U.el('div', 'indicator countIndicator', String(ud.UnplayedItemCount)));
		}
		if (ind.firstChild) { sc.appendChild(ind); }

		if (ud.PlayedPercentage && ud.PlayedPercentage > 0 && ud.PlayedPercentage < 100) {
			var f = U.el('div', 'innerCardFooter');
			var pb = U.el('div', 'itemProgressBar'), fg = U.el('div', 'itemProgressBarForeground');
			fg.style.width = Math.round(ud.PlayedPercentage) + '%';
			pb.appendChild(fg); f.appendChild(pb); sc.appendChild(f);
		}
		box.appendChild(sc);

		var tx = Cards.texts(item, opts);
		var foot = U.el('div', 'cardFooter');
		foot.appendChild(U.el('div', 'cardText cardText-first', tx.title));
		if (!opts.noSecondary) { foot.appendChild(U.el('div', 'cardText cardText-secondary', tx.sub || ' ')); }
		box.appendChild(foot);
		c.appendChild(box);
		c._item = item;
		return c;
	}
};

/* Плавная прокрутка через смену left/top: transition в CSS (дёшево для старого WebKit) */

/*
 * Section: горизонтальный ряд с заголовком (verticalSection + emby-scroller с centerfocus).
 */
function Section(parent, def, viewW) {
	this.def = def;
	this.el = U.el('div', 'verticalSection');
	// def.left — ряд в правой колонке страницы (человек/студия: карточки с x=415, по 4 в ряд), def.noTitle — продолжение секции
	if (!def.noTitle) {
		var h = U.el('h2', 'sectionTitle sectionTitle-cards padded-left', def.title);
		if (def.left) { h.style.paddingLeft = def.left + 'px'; }
		// def.more — кнопка «Ещё» рядом с заголовком (как у секций на странице жанра в вебе)
		if (def.more) { this.moreBtn = U.el('span', 'raised emby-button sectionMoreButton', S.ButtonMore || S.more); h.appendChild(this.moreBtn); }
		this.el.appendChild(h);
	}
	this.btnFocus = false;
	var scroller = U.el('div', 'emby-scroller');
	this.slider = U.el('div', 'scrollSlider');
	scroller.appendChild(this.slider);
	scroller.style.height = Cards.height(def.shape, def.cardOpts && def.cardOpts.noSecondary) + 'px';
	this.el.appendChild(scroller);
	parent.appendChild(this.el);
	this.cards = [];
	this.idx = 0; this.scroll = 0;
	this.viewW = viewW || 1280;
	this.cardW = Cards.WIDTH[def.shape];
	for (var j = 0; j < def.items.length; j++) {
		var c = Cards.make(def.items[j], def.shape, def.cardOpts);
		c.style.left = (j * this.cardW) + 'px';
		this.slider.appendChild(c);
		this.cards.push(c);
	}
}
Section.prototype.paint = function (focused) {
	if (this.moreBtn) { U.toggleClass(this.moreBtn, 'focused', focused && this.btnFocus); }
	for (var b = 0; b < this.cards.length; b++) { U.toggleClass(this.cards[b], 'focused', focused && !this.btnFocus && b === this.idx); }
	// центрируем фокус, но не уезжаем за края (как scrollHelper.centerFocus в jellyfin-web)
	var padL = this.def.left || 42, total = this.cards.length * this.cardW + padL * 2;
	var target = padL + this.idx * this.cardW - (this.viewW - this.cardW) / 2;
	target = Math.max(0, Math.min(target, total - this.viewW));
	this.scroll = Math.round(target);
	this.slider.style.left = (padL - this.scroll) + 'px';
	var first = Math.max(0, Math.floor((this.scroll - padL) / this.cardW) - 1);
	var last = Math.min(this.cards.length - 1, first + Math.ceil(this.viewW / this.cardW) + 2);
	for (var i = first; i <= last; i++) { Ui.loadImg(this.cards[i]._img); }
};

/*
 * RowList: вертикальный набор Section внутри прокручиваемой страницы.
 * container — элемент внутри страницы; o.page — {scrollTo(y)} или null; o.onSelect, o.onFocus
 */
var RowList = {
	create: function (container, rows, o) {
		o = o || {};
		var R = [], i;
		for (i = 0; i < rows.length; i++) {
			if (rows[i] && rows[i].items && rows[i].items.length) { R.push(new Section(container, rows[i], o.viewW)); }
		}
		var r = 0, active = true;
		function paint() {
			for (var a = 0; a < R.length; a++) { R[a].paint(active && a === r); }
			if (active && R.length && o.page) { o.page.reveal(R[r].el); }
			if (o.onFocus && R.length && active) { o.onFocus(R[r].def.items[R[r].idx], R[r].def); }
		}
		paint();
		return {
			isEmpty: function () { return R.length === 0; },
			focus: function (on) { active = on; paint(); },
			current: function () { return R.length ? R[r].def.items[R[r].idx] : null; },
			currentRow: function () { return R.length ? R[r].def : null; },
			onKey: function (k) {
				if (!R.length) { return false; }
				var s = R[r];
				// кнопка «Ещё» секции: вверх из карточек — на неё, вниз с неё — к карточкам
				if (s.btnFocus) {
					if (k === 'DOWN') { s.btnFocus = false; paint(); return true; }
					if (k === 'UP') { s.btnFocus = false; if (r > 0) { r--; paint(); return true; } paint(); return false; }
					if (k === 'ENTER') { s.def.more(); return true; }
					return true;
				}
				switch (k) {
					case 'LEFT': if (s.idx > 0) { s.idx--; paint(); return true; } return false;
					case 'RIGHT': if (s.idx < s.cards.length - 1) { s.idx++; paint(); } return true;
					case 'UP':
						if (s.moreBtn) { s.btnFocus = true; paint(); return true; }
						if (r > 0) { r--; paint(); return true; } return false;
					case 'DOWN':
						if (r < R.length - 1) { r++; if (R[r].moreBtn) { R[r].btnFocus = true; } paint(); return true; } return false;
					case 'ENTER': if (o.onSelect) { o.onSelect(s.def.items[s.idx], s.def); } return true;
				}
				return false;
			}
		};
	}
};

/*
 * Page: вертикальная прокрутка страницы, держит фокусный элемент примерно по центру экрана.
 */
function Page(root) {
	this.view = U.el('div', 'pageView');
	this.inner = U.el('div', 'pageInner');
	this.view.appendChild(this.inner);
	root.appendChild(this.view);
	this.y = 0;
}
Page.prototype.reveal = function (el, top) {
	// смещение до корня страницы (элемент может лежать внутри позиционированных блоков)
	var y = 0, h = el.offsetHeight, e = el;
	while (e && e !== this.inner) { y += e.offsetTop; e = e.offsetParent; }
	var target = top ? y - 20 : y + h / 2 - 360;
	var max = Math.max(0, this.inner.offsetHeight - 720 + 40);
	target = Math.max(0, Math.min(target, max));
	this.scrollTo(target);
};
Page.prototype.scrollTo = function (y) {
	this.y = Math.round(y);
	this.inner.style.top = (-this.y) + 'px';
};

/*
 * Grid: вертикальная сетка (vertical-wrap) с постраничной подгрузкой.
 * o: {shape, loadPage(start, limit, cb(err, items, total)), onSelect(item), onFocus(item, idx, total), top, height}
 */
var Grid = {
	create: function (container, o) {
		// o.width — ширина области карточек (1196; с алфавитом справа — 1142), o.cols — число колонок (как % в card.scss)
		var width = o.width || 1196;
		var cols = o.cols || Math.floor(width / Cards.GRID_WIDTH[o.shape]);
		var cw = Math.floor(width / cols), ch = Cards.height(o.shape, o.cardOpts && o.cardOpts.noSecondary, cw);
		var side = 42;
		var viewH = o.height || 600;
		var wrap = U.el('div', 'gridView');
		wrap.style.height = viewH + 'px';
		var inner = U.el('div', 'gridInner');
		inner.style.left = side + 'px';
		wrap.appendChild(inner);
		container.appendChild(wrap);
		var cards = [], items = [], total = -1, loading = false, idx = 0, active = true, topRow = 0;
		var visRows = Math.max(1, Math.floor(viewH / ch));
		var emptyEl = null;

		function add(list) {
			for (var i = 0; i < list.length; i++) {
				var n = items.length;
				var c = Cards.make(list[i], o.shape, U.extend({ cardW: cw }, o.cardOpts || {}));
				c.style.left = ((n % cols) * cw) + 'px';
				c.style.top = (Math.floor(n / cols) * ch) + 'px';
				inner.appendChild(c);
				cards.push(c); items.push(list[i]);
			}
			inner.style.height = (Math.ceil(items.length / cols) * ch) + 'px';
		}

		function more() {
			if (loading || (total >= 0 && items.length >= total)) { return; }
			loading = true;
			Ui.spinner(true);
			o.loadPage(items.length, CONFIG.PAGE_SIZE, function (err, list, tot) {
				loading = false;
				Ui.spinner(false);
				if (err) { Ui.error(err); return; }
				total = tot;
				add(list || []);
				if (!items.length && !emptyEl) { emptyEl = U.el('div', 'noItemsMessage', S.noItems); wrap.appendChild(emptyEl); }
				paint();
			});
		}

		function paint() {
			var row = Math.floor(idx / cols);
			// держим фокусный ряд во втором ряду видимой области, как прокрутка в TV-режиме
			topRow = Math.max(0, Math.min(row - (visRows > 2 ? 1 : 0), Math.ceil(items.length / cols) - visRows));
			if (topRow < 0) { topRow = 0; }
			inner.style.top = (-topRow * ch) + 'px';
			for (var i = 0; i < cards.length; i++) {
				U.toggleClass(cards[i], 'focused', active && i === idx);
				var cr = Math.floor(i / cols);
				if (cr >= topRow - 1 && cr <= topRow + visRows + 1) { Ui.loadImg(cards[i]._img); }
				else if (cr < topRow - 6 || cr > topRow + visRows + 6) { Ui.unloadImg(cards[i]._img); }
			}
			if (items.length && row >= Math.floor((items.length - 1) / cols) - 2) { more(); }
			if (o.onFocus && items[idx]) { o.onFocus(items[idx], idx, total); }
		}

		more();

		return {
			focus: function (on) { active = on; paint(); },
			current: function () { return items[idx]; },
			total: function () { return total; },
			count: function () { return items.length; },
			items: function () { return items; },
			onKey: function (k) {
				if (!items.length) { return false; }
				switch (k) {
					case 'LEFT': if (idx % cols > 0) { idx--; paint(); return true; } return false;
					// у правого края отдаём фокус наружу (алфавит)
					case 'RIGHT': if (idx % cols < cols - 1 && idx < items.length - 1) { idx++; paint(); return true; } return false;
					case 'UP': if (idx >= cols) { idx -= cols; paint(); return true; } return false;
					case 'DOWN':
						if (idx + cols < items.length) { idx += cols; paint(); }
						else if (Math.floor(idx / cols) < Math.floor((items.length - 1) / cols)) { idx = items.length - 1; paint(); }
						return true;
					case 'CH_UP': idx = Math.max(0, idx - cols * visRows); paint(); return true;
					case 'CH_DOWN': idx = Math.min(items.length - 1, idx + cols * visRows); paint(); return true;
					case 'ENTER': if (o.onSelect) { o.onSelect(items[idx]); } return true;
				}
				return false;
			}
		};
	}
};
