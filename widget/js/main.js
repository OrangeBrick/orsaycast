/* Точка входа и глобальное состояние приложения */
var App = {
	dataVersion: 0,
	_lastBack: 0,

	videoCallbacks: {
		onTime: function (t) { Player.onTime(t); },
		onEnd: function () { Player.onEnd(); },
		onError: function (m) { Player.onError(m); },
		onBuffering: function (b) { Player.onBuffering(b); },
		onReady: function () { Player.onReady(); }
	},

	start: function () {
		var st = Platform.Storage;
		st.load();
		// язык подгружается отдельным файлом lang/<код>.js — дальше стартуем в колбэке
		setLanguage(st.get('lang', 'auto'), App.afterLang);
	},

	afterLang: function () {
		Platform.init(App.onKey);
		Api.init();
		var fw = '';
		try { fw = U.$('pluginObjectNNavi').GetFirmware(); } catch (e) { }
		// номер языка меню ТВ (PL_TVMW_LANGUAGE) — таблица соответствий неизвестна, пока только пишем в лог
		var tvLang = '';
		try { tvLang = U.$('pluginObjectTVMW').GetLanguage(); } catch (e3) { }
		U.log('start', CONFIG.APP_VERSION, Platform.isOrsay ? 'orsay' : 'browser', Api.deviceName || '', fw || '', 'server=' + Api.server,
			'lang=' + Lang.current + ' (navigator ' + Lang.detect() + ', tvmw ' + tvLang + ')', 'ua=' + navigator.userAgent, 'screen=' + window.innerWidth + 'x' + window.innerHeight);
		Ui.hooks = { after: App.onScreenChange };
		if (!Api.server) { Ui.reset(new ConnectScreen()); return; }
		if (!Api.token) { Ui.reset(new LoginScreen()); return; }
		// проверяем, что токен живой
		Ui.spinner(true);
		Api.get('/Users/Me', null, function (err, me) {
			Ui.spinner(false);
			if (err && err.status === 401) { Ui.reset(new LoginScreen()); return; }
			if (err) { Ui.reset(new ConnectScreen(), { error: S.connectFailed + ' (' + err.message + ')' }); return; }
			Api.userImageTag = me && me.PrimaryImageTag;
			// настройки пользователя (сервер + ТВ) нужны главной и медиатекам — грузим до первого экрана
			UserSettings.load(me, function () { Ui.reset(new HomeScreen()); });
		});
	},

	onKey: function (k) {
		if (Ui.modal) { return Ui.modal.onKey(k); }
		if (Player.active) { return Player.onKey(k); }
		return Ui.onKey(k);
	},

	onLoggedIn: function () {
		Api.get('/Users/Me', null, function (err, me) {
			Api.userImageTag = !err && me && me.PrimaryImageTag;
			UserSettings.load(!err && me, function () { Ui.reset(new HomeScreen()); });
		});
	},

	onUnauthorized: function () {
		if (this._unauth) { return; }
		this._unauth = true;
		Player.stop(true);
		Api.token = '';
		Platform.Storage.set('token', null);
		Ui.reset(new LoginScreen());
		setTimeout(function () { App._unauth = false; }, 2000);
	},

	/* «Назад» на корневом экране: второе нажатие в течение 2 c — выход в Smart Hub */
	onRootBack: function () {
		var now = Date.now();
		if (now - this._lastBack < 2000) { Platform.exitToHub(); return 'exit'; }
		this._lastBack = now;
		Ui.toast(S.pressBackAgain, 2000);
		return true;
	},

	onExit: function () { if (Player.active) { Player.stop(true); } },

	openItem: function (item) {
		if (!item) { return; }
		if (item.Type === 'MusicAlbum' || (item.Type === 'Playlist' && item.MediaType === 'Audio')) { Ui.push(new MusicScreen(), { item: item }); return; }
		if (item.Type === 'MusicArtist') { Music.openArtist(item); return; }
		if (item.Type === 'Audio') { Music.play([item], 0); return; }
		switch (item.Type) {
			case 'Movie': case 'Episode': case 'Series': case 'Season': case 'Video': case 'MusicVideo': case 'Trailer':
				Ui.push(new DetailsScreen(), { item: item }); return;
			// человек / студия / жанр — страница элемента с фильмографией, как в вебе
			case 'Person': case 'Studio': case 'Genre':
				Ui.push(new DetailsScreen(), { item: item }); return;
			case 'CollectionFolder': case 'UserView': case 'Folder': case 'BoxSet': case 'Playlist':
				Ui.push(new LibraryScreen(), { item: item }); return;
		}
		Ui.toast(S.notSupported);
	},

	/*
	 * Задники как в jellyfin-web (components/backdrop + scripts/autoBackdrops) — фон под затемнением #101010 .86.
	 * Включены по умолчанию, как у ТВ-клиентов; выключаются в настройках («Задники»).
	 * Главная / медиатека — случайные задники (autoBackdrops: IsFavoriteOrLiked,Random, 20 шт., смена раз в 10 с),
	 * страница элемента — задник элемента, остальные экраны — без фона.
	 */
	backdropsEnabled: function () { return Platform.Storage.get('enableBackdrops', true) !== false; },
	_bdCache: {},
	_bdRotation: null,

	setBackdrop: function (item) {
		this.stopBackdropRotation();
		this.setBackdropImage(item && this.backdropsEnabled() ? Api.backdropUrl(item) : '');
	},

	clearBackdrop: function () { this.setBackdrop(null); },

	/* types — includeItemTypes (Movie,Series,Book / Movie / Series / MusicArtist), parentId — медиатека или пусто (глобально, до PG-13) */
	showAutoBackdrop: function (types, parentId) {
		if (!this.backdropsEnabled()) { this.clearBackdrop(); return; }
		var key = types + '|' + (parentId || ''), self = this;
		var go = function (urls) {
			if (key !== self._bdKey) { return; }
			self.stopBackdropRotation();
			if (!urls.length) { self.setBackdropImage(''); return; }
			var i = 0;
			self.setBackdropImage(urls[0]);
			if (urls.length > 1) {
				self._bdRotation = setInterval(function () {
					if (Player.active) { return; }
					i = (i + 1) % urls.length;
					self.setBackdropImage(urls[i]);
				}, 10000);
			}
		};
		if (key === this._bdKey && this._bdRotation) { return; }
		this._bdKey = key;
		if (this._bdCache[key]) { go(this._bdCache[key]); return; }
		var q = { sortBy: 'IsFavoriteOrLiked,Random', limit: 20, recursive: true, includeItemTypes: types, imageTypes: 'Backdrop',
			enableTotalRecordCount: false, fields: 'ParentId', enableImageTypes: 'Backdrop', imageTypeLimit: 1 };
		if (parentId) { q.parentId = parentId; } else { q.maxOfficialRating = 'PG-13'; }
		Api.items(q, function (err, r) {
			var urls = [];
			((!err && r && r.Items) || []).forEach(function (it) { var u = Api.backdropUrl(it); if (u) { urls.push(u); } });
			self._bdCache[key] = urls;
			go(urls);
		});
	},

	stopBackdropRotation: function () {
		if (this._bdRotation) { clearInterval(this._bdRotation); this._bdRotation = null; }
		this._bdKey = null;
	},

	/* новый слой поверх старого с плавным появлением; старые слои убираем после перехода */
	setBackdropImage: function (url) {
		var box = U.$('backdropImages');
		if (url === this._bd) { return; }
		this._bd = url;
		U.toggleClass(document.body, 'withBackdrop', !!url);
		if (!url) { U.clear(box); return; }
		var pre = new Image();
		pre.onload = function () {
			if (App._bd !== url) { return; }
			var el = U.el('div', 'backdropImage');
			el.style.backgroundImage = 'url("' + url + '")';
			box.appendChild(el);
			setTimeout(function () { U.addClass(el, 'loaded'); }, 30);
			setTimeout(function () { while (box.firstChild && box.firstChild !== el) { box.removeChild(box.firstChild); } }, 1000);
		};
		pre.src = url;
	},

	onScreenChange: function (screen) {
		U.log('screen', screen && screen.name, screen && screen.item ? screen.item.Name : '');
		if (screen && screen.name === 'details' && screen.item) { App.setBackdrop(screen.item); }
		else if (screen && screen.backdropTypes) { App.showAutoBackdrop(screen.backdropTypes, screen.backdropParentId); }
		else { App.clearBackdrop(); }
	},

	reloadUi: function () { Ui.reset(new HomeScreen()); }
};

/* Любая JS-ошибка видна прямо на экране (на ТВ/в эмуляторе иначе просто чёрный экран) и уходит в удалённый лог */
App.showFatal = function (text) {
	try {
		var d = document.getElementById('fatal');
		if (!d) {
			d = document.createElement('div');
			d.id = 'fatal';
			d.style.cssText = 'position:absolute;left:40px;right:40px;bottom:40px;z-index:999;background:#400;color:#fff;' +
				'font:18px sans-serif;padding:12px 16px;white-space:pre-wrap;';
			document.body.appendChild(d);
		}
		if (d.childNodes.length < 8) { d.appendChild(document.createTextNode(text + '\n')); }
	} catch (e) { }
};
window.onerror = function (msg, url, line) {
	var t = 'JS ERROR: ' + msg + ' @ ' + String(url || '').replace(/^.*\//, '') + ':' + line;
	U.log(t);
	App.showFatal(t);
};
App.boot = function () {
	if (App._booted) { return; }
	App._booted = true;
	try { App.start(); } catch (e) {
		var t = 'START ERROR: ' + (e && (e.message || e)) + (e && e.line ? ' line ' + e.line : '') + (e && e.sourceURL ? ' ' + String(e.sourceURL).replace(/^.*\//, '') : '');
		U.log(t);
		App.showFatal(t);
		// всё равно сообщаем ТВ, что приложение готово, иначе Smart Hub держит чёрный экран
		try { new Common.API.Widget().sendReadyEvent(); } catch (e2) { }
	}
};
window.onload = App.boot;
window.onunload = function () { App.onExit(); };
