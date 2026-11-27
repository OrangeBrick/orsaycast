/*
 * Платформенный слой: Orsay (Samsung 2011-2014) или обычный браузер (для отладки на ПК).
 * Всё, что зависит от железа телевизора, живёт здесь: пульт, хранилище, видеоплеер, скринсейвер.
 */
var Platform = (function () {
	var isOrsay = typeof Common !== 'undefined' && Common.API && typeof Common.API.Widget === 'function';
	var widgetAPI = null, tvKey = null, pluginAPI = null, nnavi = null;
	var keyHandler = null, keyMap = {};

	/* ---------- Пульт ---------- */
	function buildOrsayKeyMap() {
		var names = {
			LEFT: 'KEY_LEFT', RIGHT: 'KEY_RIGHT', UP: 'KEY_UP', DOWN: 'KEY_DOWN', ENTER: 'KEY_ENTER',
			BACK: 'KEY_RETURN', EXIT: 'KEY_EXIT', PLAY: 'KEY_PLAY', PAUSE: 'KEY_PAUSE', STOP: 'KEY_STOP',
			FF: 'KEY_FF', RW: 'KEY_RW', RED: 'KEY_RED', GREEN: 'KEY_GREEN', YELLOW: 'KEY_YELLOW', BLUE: 'KEY_BLUE',
			INFO: 'KEY_INFO', TOOLS: 'KEY_TOOLS', CH_UP: 'KEY_CH_UP', CH_DOWN: 'KEY_CH_DOWN',
			NEXT: 'KEY_FF_', PREV: 'KEY_REWIND_',
			VOL_UP: 'KEY_VOL_UP', VOL_DOWN: 'KEY_VOL_DOWN', MUTE: 'KEY_MUTE'
		};
		var k;
		for (k in names) {
			if (names.hasOwnProperty(k) && tvKey[names[k]] !== undefined) { keyMap[tvKey[names[k]]] = k; }
		}
		if (tvKey.KEY_PANEL_ENTER !== undefined) { keyMap[tvKey.KEY_PANEL_ENTER] = 'ENTER'; }
		if (tvKey.KEY_PANEL_RETURN !== undefined) { keyMap[tvKey.KEY_PANEL_RETURN] = 'BACK'; }
		if (tvKey.KEY_PANEL_CH_UP !== undefined) { keyMap[tvKey.KEY_PANEL_CH_UP] = 'CH_UP'; }
		if (tvKey.KEY_PANEL_CH_DOWN !== undefined) { keyMap[tvKey.KEY_PANEL_CH_DOWN] = 'CH_DOWN'; }
		for (k = 0; k <= 9; k++) {
			if (tvKey['KEY_' + k] !== undefined) { keyMap[tvKey['KEY_' + k]] = String(k); }
		}
	}

	function buildBrowserKeyMap() {
		keyMap = {
			37: 'LEFT', 39: 'RIGHT', 38: 'UP', 40: 'DOWN', 13: 'ENTER', 8: 'BACK', 27: 'BACK',
			// на ПК буквы уходят в экранную клавиатуру, поэтому медиакнопки — на F-клавишах
			119: 'PLAYPAUSE', 120: 'STOP', 121: 'RW', 122: 'FF',
			112: 'RED', 113: 'GREEN', 114: 'YELLOW', 115: 'BLUE', 118: 'INFO', 33: 'CH_UP', 34: 'CH_DOWN'
		};
		for (var i = 0; i <= 9; i++) { keyMap[48 + i] = String(i); keyMap[96 + i] = String(i); }
	}

	function onKeyDown(e) {
		e = e || window.event;
		var code = e.keyCode, name = keyMap[code];
		// В браузере текстовые клавиши для экранной клавиатуры
		if (!isOrsay && e.key && e.key.length === 1 && !/[0-9]/.test(e.key)) { name = e.key === ' ' ? 'SPACE' : 'CHAR:' + e.key; }
		if (!isOrsay && e.key === 'Backspace') { name = 'BACK'; }
		if (!name) { return; }
		// громкость обычно забирает сам ТВ; если кнопка всё же пришла к нам — меняем звук через аудиоплагин
		if (name === 'VOL_UP' || name === 'VOL_DOWN' || name === 'MUTE') { volumeKey(name); return; }
		var handled = keyHandler ? keyHandler(name, e) : false;
		if (name === 'EXIT') {
			// по гайдлайнам Samsung EXIT всегда закрывает приложение; как и старый клиент — явно через sendExitEvent
			App.onExit();
			if (isOrsay) { try { widgetAPI.blockNavigation(e); widgetAPI.sendExitEvent(); } catch (x) { } }
			return;
		}
		if (isOrsay) {
			if (name === 'BACK' && handled !== 'exit') { try { widgetAPI.blockNavigation(e); } catch (x) { } }
		} else if (e.preventDefault) { e.preventDefault(); }
	}

	/* ---------- Громкость ---------- */
	/*
	 * Громкость и «Без звука» отдаём телевизору (рисует свой OSD), как старый клиент: баннер громкости в NNavi +
	 * unregistKey. Видеоплагин при старте потока это сбрасывает, поэтому повторяем после запуска каждого видео.
	 */
	function volumeToTv() {
		if (!isOrsay) { return; }
		try { nnavi.SetBannerState(1); } catch (e) { } // PL_NNAVI_STATE_BANNER_VOL
		try {
			pluginAPI.unregistKey(tvKey.KEY_VOL_UP);
			pluginAPI.unregistKey(tvKey.KEY_VOL_DOWN);
			pluginAPI.unregistKey(tvKey.KEY_MUTE);
		} catch (e2) { U.log('unregist vol', e2); }
	}
	function showVolume(v) {
		Ui.toast(' ' + v, 1500);
		var t = U.$('toast');
		t.insertBefore(icon('volume_up'), t.firstChild);
	}
	function volumeKey(name) {
		var a = U.$('pluginObjectAudio');
		try {
			if (name === 'MUTE') {
				var m = a.GetUserMute();
				a.SetUserMute(m ? 0 : 1);
				showVolume(m ? a.GetVolume() : 0);
			} else {
				a.SetVolumeWithKey(name === 'VOL_UP' ? 0 : 1); // PL_AUDIO_VOLUME_KEY_UP / DOWN
				showVolume(a.GetVolume());
			}
		} catch (e) { U.log('volume err', e); }
	}

	/* ---------- Хранилище ---------- */
	var Storage = {
		_cache: null,
		_fs: null,
		_path: null,
		load: function () {
			var raw = null;
			if (isOrsay) {
				try {
					this._fs = new FileSystem();
					var dir = curWidget.id;
					if (!this._fs.isValidCommonPath(dir)) { this._fs.createCommonDir(dir); }
					this._path = dir + '/orsaycast.json';
					// прежние имена проекта хранили настройки в orsayfin.json / jellyfin.json — читаем его, если нового файла ещё нет
					var paths = [this._path, dir + '/orsayfin.json', dir + '/jellyfin.json'];
					for (var pi = 0; pi < paths.length && !raw; pi++) {
						var f = this._fs.openCommonFile(paths[pi], 'r');
						if (f) { raw = f.readAll(); this._fs.closeCommonFile(f); }
					}
				} catch (e) { U.log('fs load err', e); }
			}
			if (!raw) {
				try { raw = window.localStorage ? (localStorage.getItem('orsaycast') || localStorage.getItem('orsayfin') || localStorage.getItem('jellyfin-orsay')) : null; } catch (e2) { }
			}
			try { this._cache = raw ? JSON.parse(raw) : {}; } catch (e3) { this._cache = {}; }
			return this._cache;
		},
		get: function (k, def) {
			if (!this._cache) { this.load(); }
			return this._cache.hasOwnProperty(k) ? this._cache[k] : def;
		},
		set: function (k, v) {
			if (!this._cache) { this.load(); }
			if (v === undefined || v === null) { delete this._cache[k]; } else { this._cache[k] = v; }
			this.save();
		},
		save: function () {
			var raw = JSON.stringify(this._cache);
			if (isOrsay && this._fs) {
				try {
					var f = this._fs.openCommonFile(this._path, 'w');
					if (f) { f.writeAll(raw); this._fs.closeCommonFile(f); }
				} catch (e) { U.log('fs save err', e); }
			}
			try { if (window.localStorage) { localStorage.setItem('orsaycast', raw); } } catch (e2) { }
		}
	};

	/* ---------- Видео ---------- */
	/*
	 * Единый интерфейс: init(cb), play(url, startSec, isHls), pause(), resume(), stop(), jump(deltaSec), show(bool)
	 * cb: onTime(sec), onEnd(), onError(msg), onBuffering(bool), onReady()
	 */
	var OrsayVideo = {
		plugin: null, cb: null,
		init: function (cb) {
			this.cb = cb;
			this.plugin = U.$('pluginPlayer');
			var p = this.plugin;
			// Колбэки Orsay-плеера задаются строками с именами глобальных функций
			window.JFV_time = function (ms) { cb.onTime(ms / 1000); };
			window.JFV_end = function () { cb.onEnd(); };
			// коды OnRenderError (из старого клиента): 1 контейнер, 2 видеокодек, 3 аудиокодек, 4 разрешение, 6 битый поток
			var RENDER = { 1: 'unsupported container', 2: 'unsupported video codec', 3: 'unsupported audio codec', 4: 'unsupported resolution', 6: 'corrupt stream' };
			window.JFV_err = function (code) { U.log('OnRenderError', code); cb.onError('render error ' + (code || '') + (RENDER[code] ? ' (' + RENDER[code] + ')' : '')); };
			window.JFV_conn = function () { cb.onError('connection failed'); };
			window.JFV_net = function () { cb.onError('network disconnected'); };
			window.JFV_nf = function () { cb.onError('stream not found'); };
			window.JFV_bs = function () { cb.onBuffering(true); };
			window.JFV_bc = function () { volumeToTv(); cb.onBuffering(false); };
			window.JFV_info = function () { OrsayVideo.fitArea(); volumeToTv(); cb.onReady(); };
			try {
				p.OnCurrentPlayTime = 'JFV_time';
				p.OnRenderingComplete = 'JFV_end';
				p.OnRenderError = 'JFV_err';
				p.OnConnectionFailed = 'JFV_conn';
				p.OnNetworkDisconnected = 'JFV_net';
				p.OnStreamNotFound = 'JFV_nf';
				p.OnBufferingStart = 'JFV_bs';
				p.OnBufferingComplete = 'JFV_bc';
				p.OnStreamInfoReady = 'JFV_info';
				p.SetTotalBufferSize(40 * 1024 * 1024); // как в старом клиенте: ровнее по Wi-Fi
			} catch (e) { U.log('player cb err', e); }
		},
		fitArea: function () {
			// Плагин считает координаты в своей сетке: 960x540 (по умолчанию) или 1280x720 — переключается в настройках
			var base = Storage.get('videoArea', '960') === '1280' ? [1280, 720] : [960, 540];
			var W = base[0], H = base[1], x = 0, y = 0, w = W, h = H, res = [];
			try {
				// размеры кадра: из метаданных Jellyfin (как в старом клиенте), иначе спрашиваем плагин
				if (this.dims && this.dims[0] > 0) { res = [this.dims[0], this.dims[1], 'jf']; }
				else { res = String(this.plugin.GetVideoResolution() || '').split('|'); }
				var vw = parseInt(res[0], 10), vh = parseInt(res[1], 10);
				if (vw > 0 && vh > 0) {
					if (vw / vh > W / H) { h = Math.round(W * vh / vw); y = Math.round((H - h) / 2); }
					else { w = Math.round(H * vw / vh); x = Math.round((W - w) / 2); }
				}
			} catch (e) { }
			try { this.plugin.SetDisplayArea(x, y, w, h); } catch (e2) { U.log('SetDisplayArea err', e2); }
			U.log('video area', 'grid=' + W + 'x' + H, 'res=' + res.join('x'), 'rect=' + x + ',' + y + ' ' + w + 'x' + h);
		},
		dims: null,
		setDims: function (w, h) { this.dims = w && h ? [w, h] : null; },
		play: function (url, startSec, isHls) {
			var u = url + (isHls ? '|COMPONENT=HLS' : '');
			// Stop() вплотную перед Play() иногда оставляет плагин без картинки (время идёт, кадр застывший) —
			// останавливаем, только если ещё играет
			if (!this.stopped) { try { this.plugin.Stop(); } catch (e) { } }
			this.stopped = false;
			try { this.plugin.SetDisplayArea(0, 0, Storage.get('videoArea', '960') === '1280' ? 1280 : 960, Storage.get('videoArea', '960') === '1280' ? 720 : 540); } catch (e1) { }
			var ok;
			try {
				ok = startSec > 0 ? this.plugin.ResumePlay(u, Math.floor(startSec)) : this.plugin.Play(u);
			} catch (e2) { ok = false; U.log('Play exception', e2); }
			volumeToTv();
			U.log('plugin play', ok, 'start=' + startSec, u.replace(/ApiKey=[^&|]+/, 'ApiKey=***'));
			if (ok === false) { this.cb.onError('Play() returned false'); }
		},
		pause: function () { try { this.plugin.Pause(); } catch (e) { } },
		resume: function () { try { this.plugin.Resume(); } catch (e) { } },
		stopped: true,
		stop: function () { this.stopped = true; try { this.plugin.Stop(); } catch (e) { } },
		jump: function (d) {
			try { if (d > 0) { this.plugin.JumpForward(d); } else if (d < 0) { this.plugin.JumpBackward(-d); } } catch (e) { }
		},
		show: function () { }
	};

	var HtmlVideo = {
		v: null, cb: null, hls: null,
		init: function (cb) {
			this.cb = cb;
			var v = document.createElement('video');
			v.id = 'htmlVideo';
			U.$('playerLayer').appendChild(v);
			this.v = v;
			v.addEventListener('timeupdate', function () { cb.onTime(v.currentTime); });
			v.addEventListener('ended', function () { cb.onEnd(); });
			v.addEventListener('error', function () { cb.onError('html5 video error ' + (v.error ? v.error.code : '')); });
			v.addEventListener('waiting', function () { cb.onBuffering(true); });
			v.addEventListener('playing', function () { cb.onBuffering(false); });
			v.addEventListener('loadedmetadata', function () { cb.onReady(); });
		},
		play: function (url, startSec, isHls) {
			var self = this, v = this.v;
			this.stop();
			var start = function () {
				if (startSec > 0) {
					var once = function () { v.removeEventListener('loadedmetadata', once); try { v.currentTime = startSec; } catch (e) { } };
					v.addEventListener('loadedmetadata', once);
				}
				var p = v.play();
				if (p && p['catch']) { p['catch'](function (e) { U.log('play() rejected', e); }); }
			};
			if (isHls && !v.canPlayType('application/vnd.apple.mpegurl')) {
				HtmlVideo.loadHlsJs(function () {
					if (window.Hls && Hls.isSupported()) {
						self.hls = new Hls();
						self.hls.loadSource(url);
						self.hls.attachMedia(v);
					} else { v.src = url; }
					start();
				});
			} else { v.src = url; start(); }
		},
		loadHlsJs: function (cb) {
			if (window.Hls) { cb(); return; }
			var s = document.createElement('script');
			s.src = 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js';
			s.onload = cb; s.onerror = cb;
			document.body.appendChild(s);
		},
		pause: function () { this.v.pause(); },
		resume: function () { this.v.play(); },
		stop: function () {
			if (this.hls) { try { this.hls.destroy(); } catch (e) { } this.hls = null; }
			try { this.v.pause(); this.v.removeAttribute('src'); this.v.load(); } catch (e2) { }
		},
		jump: function (d) { try { this.v.currentTime = Math.max(0, this.v.currentTime + d); } catch (e) { } },
		setDims: function () { },
		show: function (on) { this.v.style.display = on ? 'block' : 'none'; }
	};

	return {
		isOrsay: isOrsay,
		Storage: Storage,
		Video: isOrsay ? OrsayVideo : HtmlVideo,

		init: function (onKey) {
			keyHandler = onKey;
			if (isOrsay) {
				widgetAPI = new Common.API.Widget();
				tvKey = new Common.API.TVKeyValue();
				try { pluginAPI = new Common.API.Plugin(); } catch (e) { }
				nnavi = U.$('pluginObjectNNavi');
				buildOrsayKeyMap();
				try {
					// TOOLS (и INFO) по умолчанию перехватывает ТВ — забираем себе, как старый клиент.
					pluginAPI.registKey(tvKey.KEY_TOOLS);
					pluginAPI.registKey(tvKey.KEY_INFO);
				} catch (e1) { U.log('regist keys', e1); }
				volumeToTv();
				var a = U.$('keyAnchor');
				a.onkeydown = onKeyDown;
				a.focus();
				widgetAPI.sendReadyEvent();
			} else {
				buildBrowserKeyMap();
				document.onkeydown = onKeyDown;
				U.addClass(document.body, 'desktop');
			}
			this.Video.init(App.videoCallbacks);
		},

		/* Имя и стабильный ID устройства от самого ТВ (как в старом клиенте: GetProductCode / GetDUID(MAC)) */
		deviceName: function () {
			if (!isOrsay) { return ''; }
			try { var pc = U.$('pluginObjectTV').GetProductCode(0); if (pc) { return 'Samsung ' + pc; } } catch (e) { }
			return '';
		},
		deviceUid: function () {
			if (!isOrsay) { return ''; }
			try {
				var net = U.$('pluginObjectNetwork'), mac = net.GetMAC(1) || net.GetMAC(0);
				var duid = mac ? U.$('pluginObjectNNavi').GetDUID(mac) : '';
				if (duid) { return 'orsay-' + String(duid).replace(/[^0-9A-Za-z]/g, ''); }
			} catch (e) { }
			return '';
		},

		/* На Orsay фокус обязан оставаться на якоре, иначе пульт «теряется» */
		refocus: function () { if (isOrsay) { try { U.$('keyAnchor').focus(); } catch (e) { } } },

		screenSaver: function (on) {
			if (!isOrsay || !pluginAPI) { return; }
			try { if (on) { pluginAPI.setOnScreenSaver(); } else { pluginAPI.setOffScreenSaver(); } } catch (e) { }
		},

		exitToHub: function () {
			if (isOrsay) { try { widgetAPI.sendReturnEvent(); } catch (e) { } }
			else { Ui.toast('exit (Smart Hub)'); }
		}
	};
})();
