/*
 * Настройки как mypreferencesmenu jellyfin-web 12.4: меню (Профиль, Быстрое подключение, Отображение, Главная,
 * Воспроизведение, Субтитры; раздел «Пользователь» — выход, смена сервера) и страницы-формы.
 * Значения — там же, где их хранит веб (UserSettings: сервер / ТВ / конфигурация пользователя), поэтому
 * настройки, сделанные в вебе, действуют и здесь. В отличие от веба изменения сохраняются сразу (без «Сохранить»).
 * «Управление» (геймпад, плавная прокрутка), темы, свой CSS, Google Cast, fMP4-HLS, TrueHD/Hi10P — на Orsay не применимы.
 */
function L(key) { return S[key] || key; }

function SettingsScreen() { this.name = 'settings'; this.idx = 0; }

SettingsScreen.prototype.create = function (root) {
	var self = this;
	this.page = new Page(root);
	this.header = Header.create(this.page.inner, { back: true, title: S.Settings || S.settings });
	var box = U.el('div', 'prefsPage');
	this.page.inner.appendChild(box);
	var items = [
		{ title: Api.userName },
		{ ic: 'person', label: S.Profile, fn: function () { Ui.push(new ProfileScreen()); } },
		{ ic: 'phonelink_lock', label: S.QuickConnect, fn: function () { Ui.push(new FormScreen(), { title: S.QuickConnect, schema: Prefs.quickConnect }); } },
		{ ic: 'desktop_windows', label: S.Display, fn: function () { Ui.push(new FormScreen(), { title: S.Display, schema: Prefs.display }); } },
		{ ic: 'home', label: S.Home, fn: function () { Ui.push(new FormScreen(), { title: S.Home, schema: Prefs.home }); } },
		{ ic: 'play_circle', label: S.TitlePlayback, fn: function () { Ui.push(new FormScreen(), { title: S.TitlePlayback, schema: Prefs.playback }); } },
		{ ic: 'closed_caption', label: S.Subtitles, fn: function () { Ui.push(new FormScreen(), { title: S.Subtitles, schema: Prefs.subtitles }); } },
		{ title: S.HeaderUser },
		{ ic: 'devices', label: S.SelectServer, fn: function () { Api.logout(function () { Ui.reset(new ConnectScreen()); }); } },
		{ ic: 'logout', label: S.ButtonSignOut, fn: function () { Api.logout(function () { Ui.reset(new LoginScreen()); }); } }
	];
	this.rows = [];
	items.forEach(function (it) {
		if (it.title !== undefined) { box.appendChild(U.el('h2', 'sectionTitle prefsMenuTitle', it.title)); return; }
		var r = U.el('div', 'listItem listItem-border');
		r.appendChild(icon(it.ic, 'listItemIcon'));
		r.appendChild(U.el('div', 'listItemBody', it.label));
		box.appendChild(r);
		self.rows.push({ el: r, fn: it.fn });
	});
	box.appendChild(U.el('div', 'prefsVersion', CONFIG.APP_NAME + ' ' + CONFIG.APP_VERSION + ' · ' + Api.server));
	this.paint();
};
SettingsScreen.prototype.paint = function () {
	for (var i = 0; i < this.rows.length; i++) { U.toggleClass(this.rows[i].el, 'focused', !this.nav && i === this.idx); }
	this.header.focus(!!this.nav);
	if (!this.nav) { this.page.reveal(this.rows[this.idx].el); } else { this.page.scrollTo(0); }
};
SettingsScreen.prototype.onKey = function (k) {
	if (k === 'BACK') { return false; }
	if (this.nav) {
		if (this.header.onKey(k)) { return true; }
		if (k === 'DOWN') { this.nav = false; this.paint(); }
		return true;
	}
	if (k === 'UP') { if (this.idx > 0) { this.idx--; } else { this.nav = true; this.header.enter(); } this.paint(); return true; }
	if (k === 'DOWN') { if (this.idx < this.rows.length - 1) { this.idx++; this.paint(); } return true; }
	if (k === 'ENTER') { this.rows[this.idx].fn(); return true; }
	return true;
};

/* ======================================================================== */
/*
 * FormScreen: страница настроек по схеме. Поле:
 *   {section: 'Заголовок'} | {select, label, help, get(), set(v), options: [{label, value}] | load(cb(options))}
 *   | {check, label, help, get(), set(v)} | {input, label, mask, value} | {button, label, fn(form)} | {text}
 * params: {title, schema: function(form) → [поля]}
 */
function FormScreen() { this.name = 'prefs'; this.idx = 0; }

FormScreen.prototype.create = function (root, params) {
	this.root = root;
	this.params = params;
	this.page = new Page(root);
	// bare — вход/подключение: шапка с одним логотипом и крупный заголовок страницы (h1), как loginPage/addServerPage веба
	this.header = Header.create(this.page.inner, { back: !params.noBack, bare: params.bare, title: params.bare ? '' : params.title,
		onBack: params.onBack });
	this.box = U.el('div', 'prefsPage prefsForm' + (params.bare ? ' standaloneForm' : ''));
	this.page.inner.appendChild(this.box);
	this.build();
};

FormScreen.prototype.build = function () {
	var self = this;
	U.clear(this.box);
	this.fields = [];
	var sec = null;
	if (this.params.heading) { this.box.appendChild(U.el('h1', 'sectionTitle formHeading' + (this.params.headingLeft ? ' left' : ''), this.params.heading)); }
	(this.params.schema(this) || []).forEach(function (f) {
		if (f.section !== undefined) {
			sec = U.el('div', 'verticalSection');
			sec.appendChild(U.el('h2', 'sectionTitle', f.section));
			self.box.appendChild(sec);
			return;
		}
		if (!sec) { sec = U.el('div', 'verticalSection'); self.box.appendChild(sec); }
		var el;
		if (f.text !== undefined) { sec.appendChild(U.el('div', 'fieldDescription prefsText', f.text)); return; }
		if (f.select) {
			el = U.el('div', 'selectContainer');
			f.labelEl = U.el('div', 'selectLabel', f.label);
			el.appendChild(f.labelEl);
			f.valueEl = U.el('div', 'emby-select');
			f.valueEl.appendChild(U.el('span', 'emby-select-text', ''));
			f.valueEl.appendChild(icon('expand_more', 'selectArrowIcon'));
			el.appendChild(f.valueEl);
			self.paintSelect(f);
		} else if (f.check) {
			el = U.el('div', 'checkboxContainer');
			f.box = U.el('span', 'checkboxOutline');
			el.appendChild(f.box);
			el.appendChild(U.el('span', 'checkboxLabel', f.label));
			self.paintCheck(f);
		} else if (f.input) {
			el = U.el('div', 'inputContainer');
			f.labelEl = U.el('div', 'inputLabel', f.label);
			el.appendChild(f.labelEl);
			f.valueEl = U.el('div', 'emby-input formInput');
			el.appendChild(f.valueEl);
			f.value = f.value || '';
			self.paintInput(f);
		} else if (f.button) {
			// основная кнопка (button-submit) — синяя, остальные — raised серые; обе во всю ширину
			el = U.el('div', 'raised emby-button block formButton' + (f.secondary ? '' : ' button-submit'), f.label);
		}
		if (f.help) { el.appendChild(U.el('div', 'fieldDescription', f.help)); }
		sec.appendChild(el);
		f.el = el;
		self.fields.push(f);
	});
	if (this.idx >= this.fields.length) { this.idx = 0; }
	this.paint();
};

FormScreen.prototype.paintSelect = function (f) {
	var v = f.get(), label = '';
	var opts = f.options || f._loaded || [];
	for (var i = 0; i < opts.length; i++) { if (String(opts[i].value) === String(v)) { label = opts[i].label; } }
	if (!label && f.load && !f._loaded) {
		f.load(function (o) { f._loaded = o; FormScreen.prototype.paintSelect(f); });
	}
	// значение не из списка (например, 12 Мбит/с по умолчанию у ТВ) — показываем по-человечески
	if (!label && typeof v === 'number' && v >= 100000) { label = v >= 1000000 ? (v / 1000000) + ' Mbps' : (v / 1000) + ' kbps'; }
	U.text(f.valueEl.firstChild, label || (v === undefined || v === null ? '' : String(v)));
};
FormScreen.prototype.paintCheck = function (f) {
	var on = !!f.get();
	U.toggleClass(f.box, 'checked', on);
	U.clear(f.box);
	if (on) { f.box.appendChild(icon('check', 'checkboxIcon')); }
};
FormScreen.prototype.paintInput = function (f) {
	var t = f.mask ? new Array(f.value.length + 1).join('•') : f.value;
	U.text(f.valueEl, t);
};

FormScreen.prototype.paint = function () {
	for (var i = 0; i < this.fields.length; i++) {
		var f = this.fields[i], on = !this.nav && i === this.idx;
		U.toggleClass(f.el, 'focused', on);
	}
	this.header.focus(!!this.nav);
	if (this.nav || !this.fields.length) { this.page.scrollTo(0); } else { this.page.reveal(this.fields[this.idx].el); }
};

FormScreen.prototype.activate = function (f) {
	var self = this;
	if (f.select) {
		var go = function (opts) {
			var cur = String(f.get());
			Ui.menu(f.label, opts.map(function (o) { return { label: o.label, value: o.value, selected: String(o.value) === cur }; }), function (v) {
				f.set(v); self.paintSelect(f);
				if (f.after) { f.after(v); }
			});
		};
		if (f.options) { go(f.options); }
		else if (f._loaded) { go(f._loaded); }
		else { f.load(function (o) { f._loaded = o; go(o); }); }
	} else if (f.check) {
		f.set(!f.get()); this.paintCheck(f);
	} else if (f.input) {
		FormScreen.editText(this.root, f.value, { mask: f.mask, layouts: f.layouts }, function (v) { f.value = v; self.paintInput(f); },
			function () { if (f.onDone) { f.onDone(self); } });
	} else if (f.button) {
		f.fn(this);
	}
};

FormScreen.prototype.onKey = function (k) {
	if (k === 'BACK') { if (this.params.onBack) { this.params.onBack(); return true; } return false; }
	if (this.nav) {
		if (this.header.onKey(k)) { return true; }
		if (k === 'DOWN' && this.fields.length) { this.nav = false; this.paint(); }
		return true;
	}
	if (k === 'UP') { if (this.idx > 0) { this.idx--; } else { this.nav = true; this.header.enter(); } this.paint(); return true; }
	if (k === 'DOWN') { if (this.idx < this.fields.length - 1) { this.idx++; this.paint(); } return true; }
	if (k === 'ENTER') { if (this.fields[this.idx]) { this.activate(this.fields[this.idx]); } return true; }
	return true;
};

/* Ввод текста: экранная клавиатура панелью снизу (как системная у веба на ТВ), «Готово»/«Назад» закрывают */
FormScreen.editText = function (root, value, o, onChange, onDone) {
	var panel = U.el('div', 'searchKeyboardPanel open');
	root.appendChild(panel);
	var close = function () { if (panel.parentNode) { panel.parentNode.removeChild(panel); } Ui.modal = null; };
	var kb = Keyboard.create(panel, {
		noField: true, value: value, mask: o.mask, layouts: o.layouts,
		onChange: function (v) { onChange(v); },
		onDone: function (v) { onChange(v); close(); if (onDone) { onDone(v); } }
	});
	kb.refit();
	Ui.modal = { onKey: function (k) { if (k === 'BACK') { close(); return true; } kb.onKey(k); return true; } };
};

/* ======================================================================== */
/* Профиль: аватар/имя + смена пароля (userprofile веба) */
function ProfileScreen() { FormScreen.call(this); this.name = 'profile'; }
ProfileScreen.prototype = new FormScreen();
ProfileScreen.prototype.constructor = ProfileScreen;
ProfileScreen.prototype.create = function (root) {
	FormScreen.prototype.create.call(this, root, { title: Api.userName, schema: Prefs.profile });
	var head = U.el('div', 'profileHeader');
	var img = U.el('div', 'profileImage');
	if (Api.userImageTag) { img.style.backgroundImage = 'url(' + Api.server + '/Users/' + Api.userId + '/Images/Primary?height=160&quality=90&tag=' + Api.userImageTag + ')'; }
	else { img.appendChild(icon('person', 'profileImageIcon')); }
	head.appendChild(img);
	head.appendChild(U.el('h2', 'profileName', Api.userName));
	this.box.insertBefore(head, this.box.firstChild);
};

/* ======================================================================== */
/* Схемы страниц */
var Prefs = {
	// «Качество в домашней сети» / выбор качества в плеере — значения как в вебе
	/*
	 * Качество как в вебе («Авто», «1080p - 20 Mbps»), но в пределах железа Orsay: по спецификации плеера Samsung
	 * (Player Specification, SDK 4.5) H.264 BP/MP/HP — 1920x1080, до 30 к/с, до 25 Мбит/с, Level 4.1.
	 * Сеть ТВ — Ethernet 100 Мбит или USB Wi-Fi n. Значения выше 25 (от прежних версий) приводятся к 25.
	 */
	BITRATES: [[25, '1080p'], [20, '1080p'], [15, '1080p'], [12, '1080p'], [10, '1080p'], [8, '720p'], [6, '720p'],
		[4, '720p'], [3, '480p'], [1.5, '480p']].map(function (r) { return { label: r[1] + ' - ' + r[0] + ' Mbps', value: r[0] * 1000000 }; })
		.concat([{ label: '480p - 720 kbps', value: 720000 }, { label: '360p - 420 kbps', value: 420000 }]),
	MAX_BITRATE: 25000000,
	/* выбранное значение: 0 — «Авто» */
	maxBitrate: function () {
		var v = Platform.Storage.get('maxBitrate', CONFIG.DEFAULT_MAX_BITRATE), list = Prefs.BITRATES;
		if (!(v > 0)) { return 0; }
		for (var i = 0; i < list.length; i++) { if (list[i].value <= v) { return list[i].value; } }
		return list[list.length - 1].value;
	},
	/* «Авто (N Mbps)» + список; N — последний замер */
	qualityOptions: function () {
		var a = Api.autoBitrate && Math.min(Api.autoBitrate, Prefs.MAX_BITRATE);
		return [{ label: S.Auto + (a ? ' (' + Math.round(a / 100000) / 10 + ' Mbps)' : ''), value: 0 }].concat(Prefs.BITRATES);
	},
	/* битрейт для запроса: выбранный или, при «Авто», замеренный */
	resolveBitrate: function (cb) {
		var v = Prefs.maxBitrate();
		if (v) { cb(v); return; }
		Api.detectBitrate(function (br) { cb(Math.min(br || CONFIG.FALLBACK_BITRATE, Prefs.MAX_BITRATE)); });
	},
	yn: function (getter, setter) { return { get: getter, set: setter }; },
	local: function (name, def) {
		return { get: function () { var v = UserSettings.get(name, false); return v === undefined ? def : v; }, set: function (v) { UserSettings.set(name, v, false); } };
	},
	server: function (name, def) {
		return { get: function () { var v = UserSettings.get(name); return v === undefined || v === null ? def : v; }, set: function (v) { UserSettings.set(name, v); } };
	},
	config: function (name, def) {
		return { get: function () { var c = UserSettings.config || {}; return c[name] === undefined ? def : c[name]; }, set: function (v) { UserSettings.setConfig(name, v); } };
	},
	bool: function (acc) { return { get: function () { return UserSettings.bool(acc.get(), false); }, set: function (v) { acc.set(v); } }; },
	f: function (base, extra) { return U.extend(U.extend({}, base), extra); },

	/* языки из /Localization/Cultures (как в вебе), extra — первые пункты */
	cultures: function (extra) {
		return function (cb) {
			Api.get('/Localization/Cultures', null, function (e, list) {
				var o = extra.slice(0);
				((!e && list) || []).sort(function (a, b) { return a.DisplayName < b.DisplayName ? -1 : 1; }).forEach(function (c) {
					if (c.ThreeLetterISOLanguageName) { o.push({ label: c.DisplayName, value: c.ThreeLetterISOLanguageName }); }
				});
				cb(o);
			});
		};
	},

	profile: function () {
		var cur = { input: true, mask: true, label: S.LabelCurrentPassword };
		var nw = { input: true, mask: true, label: S.LabelNewPassword };
		var cf = { input: true, mask: true, label: S.LabelNewPasswordConfirm };
		return [cur, nw, cf, { button: true, label: S.Save, fn: function (form) {
			if (nw.value !== cf.value) { Ui.toast(S.PasswordMatchError, 4000); return; }
			Api.post('/Users/' + Api.userId + '/Password', null, { CurrentPw: cur.value, NewPw: nw.value }, function (err) {
				if (err) { Ui.error(err); return; }
				cur.value = nw.value = cf.value = '';
				form.build();
				Ui.toast(S.PasswordSaved, 3000);
			});
		} }];
	},

	quickConnect: function () {
		var code = { input: true, label: S.LabelQuickConnectCode, layouts: ['en'] };
		return [code, { button: true, label: S.Authorize, fn: function () {
			var c = String(code.value || '').replace(/\s+/g, '');
			if (!c) { return; }
			Api.post('/QuickConnect/Authorize', { code: c, userId: Api.userId }, {}, function (err, ok) {
				Ui.toast(!err && ok !== false ? S.QuickConnectAuthorizeSuccess : S.QuickConnectAuthorizeFail, 4000);
			});
		} }];
	},

	display: function () {
		var langs = [{ label: S.Auto, value: 'auto' }].concat(LANGS.map(function (l) { return { label: l.name, value: l.code }; }));
		var pageSizes = [0, 20, 40, 60, 80, 100, 150, 200, 300].map(function (n) { return { label: String(n), value: n }; });
		var days = [7, 14, 30, 60, 90, 180, 365].map(function (n) { return { label: String(n), value: n }; });
		return [
			{ section: S.Localization },
			{ select: true, label: S.LabelDisplayLanguage, help: S.LabelDisplayLanguageHelp, options: langs,
				get: function () { return Platform.Storage.get('lang', 'auto'); }, set: function (v) { Platform.Storage.set('lang', v); },
				after: function (v) { setLanguage(v, function () { App.reloadUi(); }); } },
			{ section: S.HeaderLibraries },
			Prefs.f({ get: function () { return UserSettings.libraryPageSize(); }, set: function (v) { UserSettings.set('libraryPageSize', v, false); } },
				{ select: true, label: S.LabelLibraryPageSize, help: S.LabelLibraryPageSizeHelp, options: pageSizes }),
			Prefs.f({ get: function () { return UserSettings.enableBackdrops(); }, set: function (v) { UserSettings.set('enableBackdrops', v, false); App.setBackdrop(null); } },
				{ check: true, label: S.Backdrops, help: S.EnableBackdropsHelp }),
			Prefs.f({ get: function () { return UserSettings.displayMissingEpisodes(); }, set: function (v) { UserSettings.set('displayMissingEpisodes', v, false); } },
				{ check: true, label: S.DisplayMissingEpisodesWithinSeasons, help: S.DisplayMissingEpisodesWithinSeasonsHelp }),
			{ section: S.NextUp },
			Prefs.f({ get: function () { return UserSettings.maxDaysForNextUp(); }, set: function (v) { UserSettings.set('maxDaysForNextUp', v, false); } },
				{ select: true, label: S.LabelMaxDaysForNextUp, help: S.LabelMaxDaysForNextUpHelp, options: days }),
			Prefs.f({ get: function () { return UserSettings.enableRewatchingInNextUp(); }, set: function (v) { UserSettings.set('enableRewatchingInNextUp', v, false); } },
				{ check: true, label: S.EnableRewatchingNextUp, help: S.EnableRewatchingNextUpHelp }),
			Prefs.f({ get: function () { return UserSettings.useEpisodeImagesInNextUpAndResume(); }, set: function (v) { UserSettings.set('useEpisodeImagesInNextUpAndResume', v); } },
				{ check: true, label: S.UseEpisodeImagesInNextUp, help: S.UseEpisodeImagesInNextUpHelp })
		];
	},

	HOME_OPTIONS: function () {
		return [
			{ label: S.HeaderMyMedia, value: 'smalllibrarytiles' }, { label: S.HeaderMyMediaSmall, value: 'librarybuttons' },
			{ label: S.HeaderActiveRecordings, value: 'activerecordings' }, { label: S.HeaderContinueWatching, value: 'resume' },
			{ label: S.HeaderContinueListening, value: 'resumeaudio' }, { label: S.HeaderContinueReading, value: 'resumebook' },
			{ label: S.HeaderLatestMedia, value: 'latestmedia' }, { label: S.NextUp, value: 'nextup' }, { label: S.LiveTV, value: 'livetv' },
			{ label: S.None, value: 'none' }
		];
	},

	home: function (form) {
		var out = [
			{ section: S.Home },
			Prefs.f(Prefs.config('HidePlayedInLatest', true), { check: true, label: S.HideWatchedContentFromLatestMedia })
		];
		for (var i = 0; i < 10; i++) {
			(function (n) {
				out.push({ select: true, label: fmt(S.LabelHomeScreenSectionValue, n + 1), options: Prefs.HOME_OPTIONS(),
					get: function () { return UserSettings.homeSection(n); }, set: function (v) { UserSettings.set('homesection' + n, v); } });
			})(i);
		}
		// по медиатеке: «Отображать в разделах главного экрана» и «Экран по умолчанию»
		if (!form._views) {
			Api.views(function (e, r) { form._views = (!e && r && r.Items) || []; form.build(); });
		} else {
			form._views.forEach(function (v) {
				out.push({ section: v.Name });
				out.push({ check: true, label: S.DisplayInOtherHomeScreenSections,
					get: function () { return UserSettings.includeInLatest(v.Id); },
					set: function (on) {
						var ex = ((UserSettings.config && UserSettings.config.LatestItemsExcludes) || []).filter(function (x) { return x !== v.Id; });
						if (!on) { ex.push(v.Id); }
						UserSettings.setConfig('LatestItemsExcludes', ex);
					} });
				var land = Prefs.landingOptions(v.CollectionType);
				if (land) {
					out.push({ select: true, label: S.LabelDefaultScreen, options: land,
						get: function () { return UserSettings.landing(v.Id); }, set: function (x) { UserSettings.set('landing-' + v.Id, x); } });
				}
			});
		}
		return out;
	},

	/* экраны по умолчанию, которые у нас есть (значения landing-* как в вебе) */
	landingOptions: function (ct) {
		if (ct === 'movies') {
			return [{ label: S.Movies, value: '' }, { label: S.Suggestions, value: 'suggestions' }, { label: S.Favorites, value: 'favorites' },
				{ label: S.Collections, value: 'collections' }, { label: S.Genres, value: 'genres' }];
		}
		if (ct === 'tvshows') {
			return [{ label: S.Shows, value: '' }, { label: S.Suggestions, value: 'suggestions' }, { label: S.TabUpcoming, value: 'upcoming' },
				{ label: S.Genres, value: 'genres' }, { label: S.Studios, value: 'studios' }, { label: S.Episodes, value: 'episodes' }];
		}
		return null;
	},

	playback: function () {
		var channels = [{ label: S.Auto, value: '-1' }, { label: S.LabelSelectMono, value: '1' }, { label: S.LabelSelectStereo, value: '2' },
			{ label: '5.1', value: '6' }, { label: '7.1', value: '8' }];
		var secs = [5, 10, 15, 20, 25, 30].map(function (n) { return { label: fmt(S.ValueSeconds, n), value: String(n * 1000) }; });
		var proto = [{ label: 'HTTP (TS)', value: 'http' }, { label: 'HLS', value: 'hls' }];
		var area = [{ label: '960 × 540', value: '960' }, { label: '1280 × 720', value: '1280' }];
		return [
			{ section: S.HeaderAudioSettings },
			Prefs.f(Prefs.local('allowedAudioChannels', '-1'), { select: true, label: S.LabelAllowedAudioChannels, options: channels }),
			Prefs.f(Prefs.config('AudioLanguagePreference', ''), { select: true, label: S.LabelAudioLanguagePreference,
				load: Prefs.cultures([{ label: S.AnyLanguage, value: '' }, { label: S.OriginalLanguage, value: 'OriginalLanguage' }]) }),
			Prefs.f(Prefs.config('PlayDefaultAudioTrack', true), { check: true, label: S.LabelPlayDefaultAudioTrack }),
			{ section: S.HeaderVideoQuality },
			Prefs.f({ get: function () { return Prefs.maxBitrate(); }, set: function (v) { Platform.Storage.set('maxBitrate', v); } },
				{ select: true, label: S.LabelHomeNetworkQuality, options: Prefs.qualityOptions() }),
			{ section: S.TabAdvanced },
			Prefs.f(Prefs.config('EnableNextEpisodeAutoPlay', true), { check: true, label: S.PlayNextEpisodeAutomatically }),
			Prefs.f({ get: function () { return UserSettings.enableNextVideoInfoOverlay(); }, set: function (v) { UserSettings.set('enableNextVideoInfoOverlay', v, false); } },
				{ check: true, label: S.EnableNextVideoInfoOverlay, help: S.EnableNextVideoInfoOverlayHelp }),
			Prefs.f({ get: function () { return String(UserSettings.skipForwardLength()); }, set: function (v) { UserSettings.set('skipForwardLength', v); } },
				{ select: true, label: S.LabelSkipForwardLength, options: secs }),
			Prefs.f({ get: function () { return String(UserSettings.skipBackLength()); }, set: function (v) { UserSettings.set('skipBackLength', v); } },
				{ select: true, label: S.LabelSkipBackLength, options: secs }),
			// свои настройки телевизора (у веба их нет): протокол транскода, принудительный транскод, сетка области видео
			{ section: S.TV },
			Prefs.f(Prefs.local('protocol', 'http'), { select: true, label: S.transcodeProtocol, options: proto }),
			Prefs.f({ get: function () { return Platform.Storage.get('forceTranscode', false) === true; }, set: function (v) { Platform.Storage.set('forceTranscode', v); } },
				{ check: true, label: S.forceTranscode }),
			Prefs.f(Prefs.local('videoArea', '960'), { select: true, label: S.videoArea, options: area })
		];
	},

	subtitles: function () {
		var modes = [{ label: S.Default, value: 'Default' }, { label: S.Smart, value: 'Smart' }, { label: S.OnlyForcedSubtitles, value: 'OnlyForced' },
			{ label: S.AlwaysPlaySubtitles, value: 'Always' }, { label: S.None, value: 'None' }];
		return [
			{ section: S.Subtitles },
			Prefs.f(Prefs.config('SubtitleLanguagePreference', ''), { select: true, label: S.LabelPreferredSubtitleLanguage,
				load: Prefs.cultures([{ label: S.AnyLanguage, value: '' }]) }),
			Prefs.f(Prefs.config('SubtitleMode', 'Default'), { select: true, label: S.LabelSubtitlePlaybackMode, help: S.DefaultSubtitlesHelp, options: modes }),
			Prefs.f({ get: function () { return UserSettings.alwaysBurnInSubtitleWhenTranscoding(); }, set: function (v) { UserSettings.set('alwaysBurnInSubtitleWhenTranscoding', v, false); } },
				{ check: true, label: S.AlwaysBurnInSubtitleWhenTranscoding, help: S.AlwaysBurnInSubtitleWhenTranscodingHelp })
		];
	}
};
