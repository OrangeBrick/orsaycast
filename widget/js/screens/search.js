/*
 * Поиск как в jellyfin-web 12.4 (apps/legacy/routes/search.tsx):
 *   - сверху по центру поле с иконкой лупы (SearchFields, .searchFieldsInner max-width 60em);
 *   - пустой запрос → «Рекомендации» (SearchSuggestions): названия ссылками по центру;
 *   - есть запрос → ряды результатов (SearchResults) в порядке SEARCH_SECTIONS_SORT_ORDER,
 *     ничего не нашлось → centerMessage «По запросу "…" ничего не нашлось».
 * На телевизоре у jellyfin-web своей клавиатуры на странице нет — поднимается системная поверх экрана.
 * Здесь вместо неё наша экранная клавиатура панелью у нижнего края; OK на поле открывает её, «Готово»/«Назад» — прячет.
 */
function SearchScreen() {
	this.name = 'search'; this.zone = 'field'; this.timer = null; this.reqId = 0;
	this.query = ''; this.rows = null; this.sugg = []; this.suggIdx = 0;
}

SearchScreen.prototype.create = function (root) {
	var self = this;
	this.page = new Page(root);
	this.header = Header.create(this.page.inner, { back: true, title: S.search });

	// SearchFields
	var fields = U.el('div', 'searchFields padded-left padded-right');
	var inner = U.el('div', 'searchFieldsInner');
	inner.appendChild(icon('search', 'searchfields-icon'));
	this.input = U.el('div', 'emby-input searchfields-txtSearch');
	this.inputText = U.el('span', 'searchfields-text');
	this.caret = U.el('span', 'kb-caret');
	this.input.appendChild(this.inputText); this.input.appendChild(this.caret);
	inner.appendChild(this.input);
	fields.appendChild(inner);
	this.page.inner.appendChild(fields);

	this.content = U.el('div', 'searchContent');
	this.page.inner.appendChild(this.content);

	// Клавиатура — панель поверх страницы у нижнего края (вне pageInner, чтобы не прокручивалась)
	this.kbPanel = U.el('div', 'searchKeyboardPanel');
	root.appendChild(this.kbPanel);
	this.kb = Keyboard.create(this.kbPanel, {
		noField: true, doneLabel: S.kbDone,
		onChange: function (v) {
			self.query = v; self.paintInput();
			if (self.timer) { clearTimeout(self.timer); }
			// как useDebounceValue(query, 500) в вебе
			self.timer = setTimeout(function () { self.update(); }, 500);
		},
		onDone: function () {
			if (self.timer) { clearTimeout(self.timer); self.timer = null; }
			self.update(true);
		}
	});

	this.paintInput();
	this.update();
	// autoFocus поля, как в вебе; клавиатура (у веба — системная ТВ) открывается по OK
	this.setZone('field');
};

SearchScreen.prototype.paintInput = function () {
	U.text(this.inputText, this.query || S.search);
	U.toggleClass(this.input, 'placeholder', !this.query);
};

/* Пустой запрос — рекомендации, иначе результаты */
SearchScreen.prototype.update = function (focusResults) {
	var q = (this.query || '').trim();
	if (q === this.shown) {
		if (focusResults) { this.setZone(this.rows ? 'rows' : (this.sugg.length ? 'sugg' : 'field')); }
		return;
	}
	this.shown = q;
	if (!q) { this.showSuggestions(focusResults); } else { this.search(q, focusResults); }
};

SearchScreen.prototype.showSuggestions = function (focusResults) {
	var self = this, id = ++this.reqId;
	U.clear(this.content);
	this.rows = null; this.sugg = []; this.suggIdx = 0;
	// useSearchSuggestions: избранное/случайные фильмы, сериалы, исполнители, 20 шт., без картинок
	Api.items({
		sortBy: 'IsFavoriteOrLiked,Random', includeItemTypes: 'Movie,Series,MusicArtist', limit: 20, recursive: true,
		imageTypeLimit: 0, enableImages: false, enableTotalRecordCount: false
	}, function (e, r) {
		if (id !== self.reqId) { return; }
		var items = e ? [] : (r.Items || []);
		var box = U.el('div', 'verticalSection searchSuggestions');
		box.appendChild(U.el('h2', 'sectionTitle padded-left padded-right', S.suggestions));
		var list = U.el('div', 'searchSuggestionsList padded-left padded-right');
		items.forEach(function (it) {
			var row = U.el('div');
			var a = U.el('div', 'button-link searchSuggestion', it.Name);
			a._item = it;
			row.appendChild(a); list.appendChild(row);
			self.sugg.push(a);
		});
		box.appendChild(list);
		self.content.appendChild(box);
		if (focusResults) { self.setZone(self.sugg.length ? 'sugg' : 'field'); } else { self.paintFocus(); }
	});
};

SearchScreen.prototype.search = function (q, focusResults) {
	var self = this, id = ++this.reqId;
	U.clear(this.content);
	this.rows = null; this.sugg = [];
	Ui.spinner(true);
	// порядок секций — SEARCH_SECTIONS_SORT_ORDER из jellyfin-web (поддерживаемые здесь типы)
	var defs = [
		{ title: S.movies, types: 'Movie', shape: 'portrait' },
		{ title: S.shows, types: 'Series', shape: 'portrait' },
		{ title: S.episodes, types: 'Episode', shape: 'backdrop' },
		{ title: S.people, items: [], shape: 'portrait', people: true },
		{ title: S.collections, types: 'BoxSet', shape: 'portrait' },
		{ title: Music.t('artists'), types: 'MusicArtist', shape: 'square', cardOpts: { noSecondary: true } },
		{ title: Music.t('albums'), types: 'MusicAlbum', shape: 'square' },
		{ title: Music.t('songs'), types: 'Audio', shape: 'square' }
	];
	var pending = defs.length;
	var fin = function () {
		if (--pending) { return; }
		if (id !== self.reqId) { return; }
		Ui.spinner(false);
		var box = U.el('div', 'searchResults padded-top');
		self.content.appendChild(box);
		self.rows = RowList.create(box, defs, { page: self.page, onSelect: function (it, row) { if (Music.isAudio(it)) { Music.play(row.items, row.items.indexOf(it)); } else { App.openItem(it); } } });
		self.rows.focus(false);
		if (self.rows.isEmpty()) {
			self.rows = null;
			self.content.removeChild(box);
			self.content.appendChild(U.el('div', 'noItemsMessage centerMessage', fmt(S.searchResultsEmpty, q)));
		}
		if (focusResults) { self.setZone(self.rows ? 'rows' : 'field'); } else { self.paintFocus(); }
	};
	defs.forEach(function (d) {
		if (d.people) {
			Api.get('/Persons', { userId: Api.userId, searchTerm: q, limit: 24 }, function (e, r) { d.items = e ? [] : ((r && r.Items) || []); fin(); });
			return;
		}
		Api.items({ searchTerm: q, recursive: true, includeItemTypes: d.types, limit: 24 }, function (e, r) { d.items = e ? [] : (r.Items || []); fin(); });
	});
};

SearchScreen.prototype.openKeyboard = function () {
	this.kbOpen = true;
	U.addClass(this.kbPanel, 'open');
	this.kb.refit();
	this.setZone('kb');
};

SearchScreen.prototype.closeKeyboard = function () {
	this.kbOpen = false;
	U.removeClass(this.kbPanel, 'open');
};

SearchScreen.prototype.setZone = function (z) {
	if (z !== 'kb' && this.kbOpen) { this.closeKeyboard(); }
	if (z === 'nav' && this.zone !== 'nav') { this.header.enter(); }
	this.zone = z;
	this.paintFocus();
};

SearchScreen.prototype.paintFocus = function () {
	var z = this.zone, i;
	this.header.focus(z === 'nav');
	this.kb.focus(z === 'kb');
	U.toggleClass(this.input, 'focused', z === 'field' || z === 'kb');
	U.toggleClass(this.caret, 'hide', z !== 'kb');
	if (this.rows) { this.rows.focus(z === 'rows'); }
	for (i = 0; i < this.sugg.length; i++) { U.toggleClass(this.sugg[i], 'focused', z === 'sugg' && i === this.suggIdx); }
	if (z === 'sugg' && this.sugg[this.suggIdx]) { this.page.reveal(this.sugg[this.suggIdx]); }
	if (z === 'field' || z === 'kb' || z === 'nav') { this.page.scrollTo(0); }
};

SearchScreen.prototype.hasResults = function () { return !!(this.rows || this.sugg.length); };

SearchScreen.prototype.destroy = function () { if (this.timer) { clearTimeout(this.timer); } };

SearchScreen.prototype.onKey = function (k) {
	var z = this.zone;
	if (z === 'kb') {
		if (k === 'BACK') { this.setZone('field'); return true; }
		if (this.kb.onKey(k)) { return true; }
		// вниз с ряда действий — к результатам (клавиатура закрывается)
		if (k === 'DOWN' && this.hasResults()) { this.setZone(this.rows ? 'rows' : 'sugg'); }
		return true;
	}
	if (k === 'BACK') {
		if (z === 'rows' || z === 'sugg') { this.setZone('field'); return true; }
		return false;
	}
	if (z === 'nav') {
		if (this.header.onKey(k)) { return true; }
		if (k === 'DOWN') { this.setZone('field'); }
		return true;
	}
	if (z === 'field') {
		if (k === 'ENTER') { this.openKeyboard(); return true; }
		if (k === 'UP') { this.setZone('nav'); return true; }
		if (k === 'DOWN' && this.hasResults()) { this.setZone(this.rows ? 'rows' : 'sugg'); return true; }
		// цифры/буквы с пульта или ПК сразу в поле
		if (k.indexOf('CHAR:') === 0 || /^[0-9]$/.test(k) || k === 'RED') { this.openKeyboard(); this.kb.onKey(k); return true; }
		return true;
	}
	if (z === 'sugg') {
		if (k === 'UP') { if (this.suggIdx > 0) { this.suggIdx--; this.paintFocus(); } else { this.setZone('field'); } return true; }
		if (k === 'DOWN') { if (this.suggIdx < this.sugg.length - 1) { this.suggIdx++; this.paintFocus(); } return true; }
		if (k === 'ENTER') { App.openItem(this.sugg[this.suggIdx]._item); return true; }
		return true;
	}
	if (this.rows.onKey(k)) { return true; }
	if (k === 'UP') { this.setZone('field'); }
	return true;
};
