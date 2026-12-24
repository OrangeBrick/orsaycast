/*
 * Воспроизведение + OSD в разметке videoOsd jellyfin-web.
 * Логика повторяет playbackmanager: PlaybackInfo → выбор DirectPlay/Transcode → отчёты Playing/Progress/Stopped,
 * перезапуск потока при смене дорожек, откат на транскод при ошибке прямого воспроизведения, «следующий эпизод».
 */
var Player = {
	active: false,
	OSD_TIMEOUT: 4000,
	// время перемотки — настройки «Время перемотки вперёд/назад» (как в вебе, мс → с)
	skipBack: function () { return UserSettings.skipBackLength() / 1000; },
	skipFwd: function () { return UserSettings.skipForwardLength() / 1000; },

	isPlayable: function (it) {
		return it && (it.Type === 'Movie' || it.Type === 'Episode' || it.Type === 'Video' || it.Type === 'MusicVideo' || it.Type === 'Trailer' || it.Type === 'Audio');
	},

	/* ---------- запуск ---------- */
	playItem: function (item, o) {
		o = o || {};
		var self = this;
		if (this.active) { this.stop(true); }
		var startTicks = o.startTicks !== undefined ? o.startTicks : ((item.UserData || {}).PlaybackPositionTicks || 0);
		this.item = item;
		this.isAudio = Music.isAudio(item);
		this.bi = this.isAudio ? 2 : 1;
		this.next = null;
		this.audioIndex = o.audioIndex;
		this.subIndex = o.subtitleIndex;
		this.forceTranscode = false;
		// Источник прошлого фильма не переносим: чужой MediaSourceId → сервер отвечает NoCompatibleStream
		this.mediaSourceId = null;
		this.source = null;
		this.playSessionId = null;
		// очередь (перемешать, плейлист): следующий — из неё; иначе для эпизода — следующая серия
		this.queue = o.queue || null;
		this.queueIndex = o.queue ? (o.queueIndex || 0) : 0;
		this.open(startTicks);
		if (this.queue) {
			this.next = this.queue[this.queueIndex + 1] || null;
		} else if (item.Type === 'Episode' && item.SeriesId) {
			Api.get('/Shows/' + item.SeriesId + '/Episodes', { userId: Api.userId, startItemId: item.Id, limit: 2, fields: Api.FIELDS }, function (e, r) {
				if (!e && r && r.Items && r.Items.length > 1 && self.item === item) { self.next = r.Items[1]; self.renderButtons(); }
			});
		}
	},

	open: function (startTicks) {
		var self = this, item = this.item, openId = this.openId = (this.openId || 0) + 1;
		Ui.spinner(true);
		Api.playbackInfo(item.Id, {
			startTicks: startTicks, audioIndex: this.audioIndex, subtitleIndex: this.subIndex,
			forceTranscode: this.forceTranscode, mediaSourceId: this.mediaSourceId
		}, function (err, info) {
			Ui.spinner(false);
			if (openId !== self.openId) { return; } // stopped or skipped meanwhile
			if (err || !info || !info.MediaSources || !info.MediaSources.length) {
				var why = err ? err.message : (info && info.ErrorCode) || '';
				U.log('PlaybackInfo failed', why);
				Ui.toast(S.playbackError + (why ? ': ' + why : ''), 5000);
				if (self.active) { self.stop(); }
				return;
			}
			if (info.ErrorCode) { Ui.toast(S.playbackError + ': ' + info.ErrorCode, 5000); if (self.active) { self.stop(); } return; }
			var src = info.MediaSources[0];
			var st = Api.streamUrl(item.Id, src, info.PlaySessionId, { startTicks: startTicks, audio: self.isAudio });
			if (!st.url) { Ui.toast(S.playbackError, 5000); if (self.active) { self.stop(); } return; }
			self.source = src;
			self.url = st.url;
			self.playSessionId = info.PlaySessionId;
			self.mediaSourceId = src.Id;
			self.method = st.method;
			self.isHls = st.isHls;
			if (self.audioIndex === undefined) { self.audioIndex = src.DefaultAudioStreamIndex; }
			if (self.subIndex === undefined) { self.subIndex = src.DefaultSubtitleStreamIndex === undefined ? -1 : src.DefaultSubtitleStreamIndex; }
			self.duration = U.ticksToSec(src.RunTimeTicks || item.RunTimeTicks);
			var startSec = U.ticksToSec(startTicks);
			// прогрессивный транскод начинается с нужной точки сам — время плеера считаем от неё
			self.offset = (self.method === 'Transcode' && !self.isHls) ? startSec : 0;
			self.pos = startSec;
			self.setPaused(false);
			self.buffering = false;
			self.lastReport = 0;
			self.watch();
			U.log('play', item.Name, self.method, (self.isHls ? 'hls ' : '') + st.url.replace(/ApiKey=[^&]+/, 'ApiKey=***'),
				'container=' + src.Container, 'audio=' + self.audioIndex, 'sub=' + self.subIndex);
			self.show();
			var vs = null;
			(src.MediaStreams || []).forEach(function (m) { if (!vs && m.Type === 'Video') { vs = m; } });
			Platform.Video.setDims(vs && vs.Width, vs && vs.Height);
			Platform.Video.play(st.url, self.offset ? 0 : startSec, self.isHls);
			self.applySubtitles();
			Api.reportStart(self.state());
		});
	},

	streamByIndex: function (idx) {
		var list = (this.source && this.source.MediaStreams) || [];
		for (var i = 0; i < list.length; i++) { if (list[i].Index === idx) { return list[i]; } }
		return null;
	},
	isTextSub: function (st) {
		if (!st) { return false; }
		if (st.IsTextSubtitleStream === true) { return true; }
		if (st.IsTextSubtitleStream === false) { return false; }
		return /^(srt|subrip|ass|ssa|vtt|webvtt|mov_text|sub|text)$/i.test(st.Codec || '');
	},
	/* текстовые — рисуем сами; графические сервер уже вжёг в поток */
	applySubtitles: function () {
		var st = this.subIndex >= 0 ? this.streamByIndex(this.subIndex) : null;
		if (st && this.isTextSub(st)) { Subtitles.load(Api.subtitleUrl(this.item.Id, this.mediaSourceId, st.Index)); }
		else { Subtitles.clear(); }
	},

	state: function (extra) {
		var s = {
			ItemId: this.item.Id, MediaSourceId: this.mediaSourceId, PlaySessionId: this.playSessionId,
			PositionTicks: U.secToTicks(this.pos || 0), IsPaused: !!this.paused, IsMuted: false, CanSeek: true,
			PlayMethod: this.method, AudioStreamIndex: this.audioIndex, SubtitleStreamIndex: this.subIndex,
			RepeatMode: 'RepeatNone', PlaybackOrder: 'Default'
		};
		if (extra) { U.extend(s, extra); }
		return s;
	},

	/* ---------- колбэки видео ---------- */
	onTime: function (t) {
		if (!this.active) { return; }
		if (t !== this.lastT) { this.lastT = t; this.progressAt = Date.now(); this.stallRetried = false; }
		if (this.seekTarget !== null && this.seekTarget !== undefined) { return; }
		this.pos = this.offset + t;
		Subtitles.update(this.pos);
		this.updateTime();
		var now = Date.now();
		if (now - this.lastReport > CONFIG.PROGRESS_INTERVAL_MS) { this.lastReport = now; Api.reportProgress(this.state({ EventName: 'TimeUpdate' })); }
	},
	onEnd: function () {
		if (!this.active) { return; }
		if (this.isAudio) {
			if (this.repeat === 'one') { this.switchTo(this.queueIndex); }
			else if (this.nextIndex() >= 0) { this.switchTo(this.nextIndex()); }
			else { this.pos = this.duration || this.pos; this.stop(); }
			return;
		}
		var next = this.next;
		// конец потока ≠ конец фильма (транскод мог оборваться) — следующий эпизод предлагаем только у самого конца
		var nearEnd = !this.duration || this.pos >= this.duration * 0.85;
		if (nearEnd) { this.pos = this.duration || this.pos; }
		this.stop();
		// «Воспроизводить последующий эпизод автоматически» (конфигурация пользователя) и
		// «Показывать сведения о следующем видео» (окно с отсчётом) — как в вебе
		var auto = !UserSettings.config || UserSettings.config.EnableNextEpisodeAutoPlay !== false;
		if (next && nearEnd && (auto || this.queue)) {
			if (UserSettings.enableNextVideoInfoOverlay()) { this.upNext(next); } else { this.playNext(next); }
		}
	},
	onError: function (msg) {
		if (!this.active) { return; }
		U.log('player error', msg, 'method=' + this.method, 'fallbackTried=' + this.forceTranscode);
		// плагин часто рвёт соединение сразу после перемотки — один раз переоткрываем поток с той же точки
		if (this.lastSeekAt && Date.now() - this.lastSeekAt < 20000 && !this.seekRetried) {
			this.seekRetried = true;
			U.log('reopen after seek at', this.pos);
			if (this.method === 'Transcode') { Api.stopEncoding(this.playSessionId); }
			Platform.Video.stop();
			this.open(U.secToTicks(this.pos || 0));
			return;
		}
		// как в jellyfin-web: при ошибке прямого воспроизведения пробуем через транскод
		if (this.method !== 'Transcode' && !this.forceTranscode) {
			this.forceTranscode = true;
			Platform.Video.stop();
			this.open(U.secToTicks(this.pos || 0));
			return;
		}
		Ui.toast(S.playbackError + ' (' + msg + ')', 6000);
		this.stop();
	},
	onBuffering: function (on) { if (this.active) { this.buffering = on; U.toggleClass(U.$('spinner'), 'buffering', on); } },
	onReady: function () { },

	/*
	 * Сторож: если сервер не отдал поток (например, ffmpeg упал), плагин Orsay часто молчит — чёрный экран без ошибки.
	 * Нет движения времени STALL_MS → один раз переоткрываем с той же точки, потом показываем ошибку.
	 */
	STALL_MS: 45000,
	watch: function () {
		var self = this;
		this.progressAt = Date.now();
		this.lastT = null;
		if (this.watchTimer) { return; }
		this.watchTimer = setInterval(function () {
			if (!self.active) { clearInterval(self.watchTimer); self.watchTimer = null; return; }
			if (self.paused || Date.now() - self.progressAt < self.STALL_MS) { return; }
			U.log('stall', 'pos=' + self.pos, 'method=' + self.method, 'retried=' + !!self.stallRetried);
			if (!self.stallRetried) {
				self.stallRetried = true;
				if (self.method === 'Transcode') { Api.stopEncoding(self.playSessionId); }
				Platform.Video.stop();
				self.open(U.secToTicks(self.pos || 0));
				self.progressAt = Date.now();
				return;
			}
			Ui.toast(S.playbackError + ' (no data from server)', 6000);
			self.stop();
		}, 5000);
	},

	/* ---------- OSD ---------- */
	show: function () {
		if (this.active) { this.renderInfo(); return; }
		this.active = true;
		U.toggleClass(document.body, 'playingAudio', this.isAudio);
		U.addClass(document.body, 'playing');
		Platform.Video.show(true);
		Platform.screenSaver(false);
		this.build();
		this.showOsd();
	},

	build: function () {
		var self = this, osd = U.$('osd');
		U.clear(osd);
		this.osd = osd;
		// верх: osdHeader
		// jellyfin-web 12.4: в шапке «Назад» + название («Фильм (год)» / «Сериал - S1:E2 - Серия»), справа часы
		var head = U.el('div', 'osdHeader');
		var back = U.el('div', 'headerButton headerBackButton'); back.appendChild(icon('chevron_left'));
		head.appendChild(back);
		this.titleEl = U.el('h3', 'pageTitle osdTitle');
		head.appendChild(this.titleEl);
		this.clockEl = U.el('div', 'osdClock');
		head.appendChild(this.clockEl);
		osd.appendChild(head);
		this.nowEl = null;
		if (this.isAudio) { this.nowEl = U.el('div', 'nowPlaying'); osd.appendChild(this.nowEl); }
		// низ: videoOsdBottom — позиция, полоса, оставшееся время; ниже кнопки
		var bottom = U.el('div', 'videoOsdBottom');
		var ctl = U.el('div', 'osdControls');
		var sl = U.el('div', 'osdSliderRow');
		this.startEl = U.el('div', 'osdTextContainer osdPositionText', '0:00');
		this.slider = U.el('div', 'osdPositionSlider');
		this.sliderBg = U.el('div', 'sliderBackground');
		this.sliderFill = U.el('div', 'sliderFill');
		this.sliderThumb = U.el('div', 'sliderThumb');
		this.sliderBubble = U.el('div', 'sliderBubble');
		this.slider.appendChild(this.sliderBg); this.slider.appendChild(this.sliderFill);
		this.slider.appendChild(this.sliderThumb); this.slider.appendChild(this.sliderBubble);
		this.endEl = U.el('div', 'osdTextContainer osdDurationText', '0:00');
		sl.appendChild(this.startEl); sl.appendChild(this.slider); sl.appendChild(this.endEl);
		ctl.appendChild(sl);
		this.btnRow = U.el('div', 'buttons');
		ctl.appendChild(this.btnRow);
		bottom.appendChild(ctl);
		osd.appendChild(bottom);
		this.zone = 'buttons';
		this.renderInfo();
		this.renderButtons();
		void self;
	},

	renderInfo: function () {
		var it = this.item;
		if (!this.titleEl) { return; }
		if (this.isAudio) { this.renderNow(); this.updateTime(); return; }
		var t = it.Name || '';
		if (it.Type === 'Episode') {
			t = (it.SeriesName ? it.SeriesName + ' - ' : '') + (it.ParentIndexNumber !== undefined ? 'S' + it.ParentIndexNumber + ':E' + it.IndexNumber + ' - ' : '') + it.Name;
		} else if (it.ProductionYear) { t += ' (' + it.ProductionYear + ')'; }
		U.text(this.titleEl, t);
		this.updateTime();
	},

	renderButtons: function () {
		var self = this;
		if (!this.btnRow) { return; }
		U.clear(this.btnRow);
		this.buttons = [];
		if (this.isAudio) { this.renderAudioButtons(); return; }
		var add = function (ic, fn, cls, parent) {
			var b = U.el('div', 'paper-icon-button-light' + (cls ? ' ' + cls : ''));
			var i = icon(ic);
			b.appendChild(i);
			(parent || left).appendChild(b);
			self.buttons.push({ el: b, fn: fn, ic: i });
			return b;
		};
		var left = U.el('div', 'osdButtonsLeft');
		this.btnRow.appendChild(left);
		add('fast_rewind', function () { self.seekBy(-self.skipBack()); });
		this.pauseBtn = add(this.paused ? 'play_arrow' : 'pause', function () { self.togglePause(); });
		add('fast_forward', function () { self.seekBy(self.skipFwd()); });
		if (this.next) { add('skip_next', function () { self.stop(true); self.playNext(); }); }
		this.endsEl = U.el('div', 'osdTimeText');
		this.btnRow.appendChild(this.endsEl);
		var right = U.el('div', 'osdButtonsRight');
		this.btnRow.appendChild(right);
		var hasSubs = false, audioCount = 0;
		((this.source && this.source.MediaStreams) || []).forEach(function (s) { if (s.Type === 'Subtitle') { hasSubs = true; } if (s.Type === 'Audio') { audioCount++; } });
		if (hasSubs) { add('closed_caption', function () { self.pickTrack('sub'); }, 'btnSubtitles', right); }
		if (audioCount > 1) { add('audiotrack', function () { self.pickTrack('audio'); }, 'btnAudio', right); }
		// btnUserRating (избранное), как в OSD веба
		var ud = this.item.UserData || (this.item.UserData = {});
		var fav = add('favorite', function () {
			var on = !ud.IsFavorite;
			Api.setFavorite(self.item.Id, on, function (err) { if (err) { Ui.error(err); return; } ud.IsFavorite = on; App.dataVersion++; U.toggleClass(fav, 'ratingbutton-icon-withrating', on); });
		}, 'btnUserRating' + (ud.IsFavorite ? ' ratingbutton-icon-withrating' : ''), right);
		add('settings', function () { self.settingsMenu(); }, 'btnVideoOsdSettings', right);
		if (this.bi === undefined || this.bi >= this.buttons.length) { this.bi = 1; }
		this.paintFocus();
		this.updateTime();
	},

	paintFocus: function () {
		for (var i = 0; i < this.buttons.length; i++) { U.toggleClass(this.buttons[i].el, 'focused', this.zone === 'buttons' && i === this.bi); }
		U.toggleClass(this.slider, 'focused', this.zone === 'slider');
	},

	updateTime: function () {
		if (!this.startEl) { return; }
		var pos = this.seekTarget !== null && this.seekTarget !== undefined ? this.seekTarget : (this.pos || 0);
		var dur = this.duration || 0;
		var pct = dur ? Math.max(0, Math.min(100, pos / dur * 100)) : 0;
		U.text(this.startEl, U.fmtTime(pos));
		// как enableVideoRemainingTime в вебе (по умолчанию): справа — оставшееся время со знаком минус
		U.text(this.endEl, dur ? '-' + U.fmtTime(Math.max(0, dur - pos)) : '');
		this.sliderFill.style.width = pct + '%';
		this.sliderThumb.style.left = pct + '%';
		this.sliderBubble.style.left = pct + '%';
		U.text(this.sliderBubble, U.fmtTime(pos));
		U.toggleClass(this.sliderBubble, 'visible', this.seekTarget !== null && this.seekTarget !== undefined);
		if (this.endsEl && dur) { U.text(this.endsEl, fmt(S.endsAt, U.endsAt(dur - pos))); }
		if (this.clockEl) { U.text(this.clockEl, Header.timeText()); }
	},

	showOsd: function () {
		var self = this;
		U.removeClass(this.osd, 'osd-hidden');
		U.addClass(U.$('subtitles'), 'raised');
		this.osdVisible = true;
		if (this.osdTimer) { clearTimeout(this.osdTimer); }
		this.osdTimer = setTimeout(function () { if (!self.paused && !Ui.modal) { self.hideOsd(); } }, this.OSD_TIMEOUT);
	},
	hideOsd: function () {
		if (!this.osd || this.isAudio) { return; }
		U.addClass(this.osd, 'osd-hidden');
		U.removeClass(U.$('subtitles'), 'raised');
		this.osdVisible = false;
		this.zone = 'buttons';
		this.paintFocus();
	},

	/* ---------- audio mode (music) ---------- */
	repeat: 'none',
	nextIndex: function () {
		var n = (this.queue || []).length;
		if (this.queueIndex + 1 < n) { return this.queueIndex + 1; }
		return this.repeat === 'all' && n ? 0 : -1;
	},
	/* change track without closing the player */
	switchTo: function (i) {
		var item = this.queue && this.queue[i];
		if (!item) { return; }
		Api.reportStop(this.state());
		if (this.method === 'Transcode') { Api.stopEncoding(this.playSessionId); }
		if (this.seekTimer) { clearTimeout(this.seekTimer); this.seekTimer = null; }
		this.seekTarget = null; this.lastSeekAt = 0; this.seekRetried = false; this.stallRetried = false;
		Platform.Video.stop();
		this.queueIndex = i; this.item = item; this.next = this.queue[i + 1] || null;
		this.audioIndex = undefined; this.subIndex = undefined; this.forceTranscode = false;
		this.mediaSourceId = null; this.source = null; this.playSessionId = null; this.method = null;
		this.pos = 0; this.offset = 0; this.duration = U.ticksToSec(item.RunTimeTicks);
		this.progressAt = Date.now();
		this.setPaused(false);
		this.renderInfo();
		this.renderButtons();
		this.open(0);
	},
	skip: function (d) {
		if (d < 0) {
			if ((this.pos || 0) > 5 || this.queueIndex === 0) { this.switchTo(this.queueIndex); } else { this.switchTo(this.queueIndex - 1); }
			return;
		}
		if (this.nextIndex() >= 0) { this.switchTo(this.nextIndex()); }
	},
	renderNow: function () {
		var it = this.item, box = this.nowEl, n = (this.queue || []).length;
		if (!box) { return; }
		U.text(this.titleEl, n > 1 ? fmt(Music.t('trackOf'), this.queueIndex + 1, n) : '');
		if (box._id === it.Id + '/' + this.queueIndex + this.repeat) { return; }
		box._id = it.Id + '/' + this.queueIndex + this.repeat;
		U.clear(box);
		var c = U.el('div', 'nowPlayingCover cardImageContainer');
		c.style.backgroundColor = Cards.hashColor(it.Album || it.Name);
		c.appendChild(icon('music_note', 'cardImageIcon'));
		var src = Api.cardImage(it, 'square', 340);
		if (src) {
			var im = document.createElement('img');
			im.className = 'cardImage'; im.style.width = '340px'; im.style.height = '340px';
			im.setAttribute('data-src', src);
			c.appendChild(im); Ui.loadImg(im);
		}
		box.appendChild(c);
		var t = U.el('div', 'nowPlayingText');
		t.appendChild(U.el('div', 'nowPlayingTitle', it.Name));
		t.appendChild(U.el('div', 'nowPlayingArtist', Music.artist(it)));
		t.appendChild(U.el('div', 'nowPlayingAlbum', (it.Album || '') + (it.ProductionYear ? ' (' + it.ProductionYear + ')' : '')));
		var nx = this.nextIndex();
		if (nx >= 0 && n > 1) { t.appendChild(U.el('div', 'nowPlayingNext', fmt(Music.t('upNext'), this.queue[nx].Name))); }
		box.appendChild(t);
	},
	renderAudioButtons: function () {
		var self = this, left = U.el('div', 'osdButtonsLeft'), right = U.el('div', 'osdButtonsRight');
		this.btnRow.appendChild(left); this.btnRow.appendChild(right);
		this.endsEl = null;
		var add = function (parent, ic, fn, cls) {
			var b = U.el('div', 'paper-icon-button-light' + (cls ? ' ' + cls : ''));
			b.appendChild(icon(ic));
			parent.appendChild(b);
			self.buttons.push({ el: b, fn: fn });
			return b;
		};
		add(left, 'skip_previous', function () { self.skip(-1); });
		add(left, 'fast_rewind', function () { self.seekBy(-self.skipBack()); });
		this.pauseBtn = add(left, this.paused ? 'play_arrow' : 'pause', function () { self.togglePause(); });
		add(left, 'fast_forward', function () { self.seekBy(self.skipFwd()); });
		add(left, 'skip_next', function () { self.skip(1); });
		var rp = add(right, 'autorenew', function () {
			self.repeat = { none: 'all', all: 'one', one: 'none' }[self.repeat];
			Ui.toast(Music.t({ none: 'repeatNone', all: 'repeatAll', one: 'repeatOne' }[self.repeat]), 1500);
			self.renderButtons(); self.renderInfo();
		}, this.repeat !== 'none' ? 'repeatOn' : '');
		if (this.repeat === 'one') { rp.appendChild(U.el('span', 'repeatMark', '1')); }
		var item = this.item, ud = item.UserData || (item.UserData = {});
		var fav = add(right, 'favorite', function () {
			var on = !ud.IsFavorite;
			Api.setFavorite(item.Id, on, function (err) {
				if (err) { Ui.error(err); return; }
				ud.IsFavorite = on; App.dataVersion++; U.toggleClass(fav, 'ratingbutton-icon-withrating', on);
			});
		}, ud.IsFavorite ? 'ratingbutton-icon-withrating' : '');
		if (this.bi >= this.buttons.length) { this.bi = 2; }
		this.paintFocus();
	},

	/* ---------- управление ---------- */
	setPaused: function (on) {
		this.paused = on;
		if (this.pauseBtn && this.pauseBtn.firstChild) { U.text(this.pauseBtn.firstChild, ICONS[on ? 'play_arrow' : 'pause']); }
	},
	togglePause: function () {
		this.setPaused(!this.paused);
		if (this.paused) { Platform.Video.pause(); } else { Platform.Video.resume(); }
		Api.reportProgress(this.state({ EventName: this.paused ? 'Pause' : 'Unpause' }));
		this.showOsd();
	},

	/* Перемотка копится, применяется через паузу (как многократное нажатие в TV-интерфейсе) */
	seekBy: function (d) {
		var self = this;
		var base = this.seekTarget !== null && this.seekTarget !== undefined ? this.seekTarget : this.pos;
		this.seekTarget = Math.max(0, Math.min((this.duration || 1e9) - 5, base + d));
		this.updateTime();
		this.showOsd();
		if (this.seekTimer) { clearTimeout(this.seekTimer); }
		this.seekTimer = setTimeout(function () { self.applySeek(); }, 1200);
	},
	applySeek: function () {
		var target = this.seekTarget;
		this.seekTimer = null;
		if (target === null || target === undefined) { return; }
		var delta = Math.round(target - this.pos), wasPaused = this.paused;
		this.lastSeekAt = Date.now();
		this.seekRetried = false;
		// после перемотки плагин играет сам — кнопка должна показывать «Пауза», а не «Воспроизвести»
		this.setPaused(false);
		if (this.method === 'Transcode' && !this.isHls) {
			// прогрессивный транскод не перематывается — перезапускаем поток с нужной точки
			Api.stopEncoding(this.playSessionId);
			Platform.Video.stop();
			this.seekTarget = null;
			this.pos = target;
			this.open(U.secToTicks(target));
			return;
		} else if (Math.abs(delta) <= 60 && !this.buffering) {
			// короткий шаг — JumpForward/Backward, как старый клиент
			Platform.Video.jump(delta);
			if (wasPaused) { Platform.Video.resume(); }
			this.pos = target;
			this.seekTarget = null;
		} else {
			// длинный прыжок ползунком (или во время буферизации) плагин переносит плохо — «connection failed».
			// Как старый клиент: останавливаем и запускаем тот же файл с нужной секунды (ResumePlay)
			Platform.Video.stop();
			this.pos = target;
			this.seekTarget = null;
			Platform.Video.play(this.url, target, this.isHls);
			Subtitles.update(target);
		}
		this.progressAt = Date.now();
		Api.reportProgress(this.state({ EventName: 'TimeUpdate' }));
		this.updateTime();
	},

	restartWithTracks: function () {
		var pos = this.pos || 0;
		// выбор не первой аудиодорожки сервер сам превратит в перепаковку (IsSecondaryAudio в профиле)
		if (this.method === 'Transcode') { Api.stopEncoding(this.playSessionId); }
		Platform.Video.stop();
		this.open(U.secToTicks(pos));
	},

	pickTrack: function (kind) {
		var self = this, opts = [], cur = kind === 'audio' ? this.audioIndex : this.subIndex;
		if (kind === 'sub') { opts.push({ label: S.off, value: -1, selected: cur === -1 }); }
		(this.source.MediaStreams || []).forEach(function (s) {
			if ((kind === 'audio' && s.Type === 'Audio') || (kind === 'sub' && s.Type === 'Subtitle')) {
				opts.push({ label: s.DisplayTitle || s.Language || ('#' + s.Index), value: s.Index, selected: s.Index === cur });
			}
		});
		Ui.menu(kind === 'audio' ? S.audio : S.subtitles, opts, function (v) {
			if (kind === 'audio') { self.setAudio(v); } else { self.setSubtitle(v); }
		});
	},

	setAudio: function (v) {
		if (v === this.audioIndex) { return; }
		this.audioIndex = v;
		this.restartWithTracks();
	},

	/* текстовые субтитры (и «выкл») переключаем без перезапуска потока, если сейчас ничего не вжигается */
	setSubtitle: function (v) {
		var cur = this.subIndex;
		if (v === cur) { return; }
		var was = cur >= 0 ? this.streamByIndex(cur) : null, now = v >= 0 ? this.streamByIndex(v) : null;
		var burnedNow = was && !this.isTextSub(was), needBurn = now && !this.isTextSub(now);
		this.subIndex = v;
		if (!burnedNow && !needBurn) {
			this.applySubtitles();
			Api.reportProgress(this.state({ EventName: 'SubtitleTrackChange' }));
		} else { this.restartWithTracks(); }
	},

	settingsMenu: function () {
		var self = this, st = Platform.Storage;
		var cur = Prefs.maxBitrate();
		var opts = Prefs.qualityOptions().map(function (b) { return { label: b.label, value: b.value, selected: b.value === cur }; });
		var m = this.method === 'Transcode' ? S.transcoding : (this.method === 'DirectStream' ? S.directStreaming : S.directPlaying);
		Ui.menu(S.quality + ' · ' + m, opts, function (v) {
			if (v === cur) { return; }
			st.set('maxBitrate', v);
			self.restartWithTracks();
		});
	},

	stop: function (silent) {
		this.openId = (this.openId || 0) + 1;
		if (!this.active) { return; }
		this.active = false;
		if (this.seekTimer) { clearTimeout(this.seekTimer); this.seekTimer = null; }
		this.seekTarget = null;
		if (this.osdTimer) { clearTimeout(this.osdTimer); }
		Platform.Video.stop();
		Platform.Video.show(false);
		Subtitles.clear();
		Api.reportStop(this.state());
		if (this.method === 'Transcode') { Api.stopEncoding(this.playSessionId); }
		Platform.screenSaver(true);
		U.removeClass(document.body, 'playing');
		U.removeClass(document.body, 'playingAudio');
		this.nowEl = null; this.endsEl = null;
		U.clear(U.$('osd'));
		U.removeClass(U.$('spinner'), 'buffering');
		this.osd = null; this.startEl = null; this.titleEl = null; this.btnRow = null;
		Ui.spinner(false);
		App.dataVersion++;
		if (!silent) { var cur = Ui.current(); if (cur && cur.show) { cur.show(); } }
		Platform.refocus();
	},

	/* следующий элемент: из очереди (с её продолжением) или следующая серия */
	playNext: function (next) {
		next = next || this.next;
		if (!next) { return; }
		if (this.queue) { this.playItem(next, { startTicks: 0, queue: this.queue, queueIndex: this.queueIndex + 1 }); }
		else { this.playItem(next, { startTicks: 0 }); }
	},

	/* «Следующий эпизод начнётся через N» (upNextDialog) */
	upNext: function (next) {
		var self = this, left = 10;
		var ov = U.$('overlay');
		U.clear(ov);
		var box = U.el('div', 'upNextDialog');
		var img = document.createElement('img');
		img.className = 'upNextDialog-poster';
		img.src = Api.cardImage(next, 'thumb', 160);
		box.appendChild(img);
		var info = U.el('div', 'upNextDialog-info');
		var title = U.el('h2', 'upNextDialog-nextVideoText');
		info.appendChild(title);
		info.appendChild(U.el('h3', 'upNextDialog-title', (next.ParentIndexNumber !== undefined ? 'S' + next.ParentIndexNumber + ':E' + next.IndexNumber + ' - ' : '') + next.Name));
		var btns = U.el('div', 'upNextDialog-buttons');
		var b1 = U.el('div', 'raised emby-button focused', S.playNext), b2 = U.el('div', 'raised emby-button', S.hide);
		btns.appendChild(b1); btns.appendChild(b2);
		info.appendChild(btns);
		box.appendChild(info);
		ov.appendChild(box);
		U.addClass(ov, 'on');
		var sel = 0, timer = null;
		var close = function () { if (timer) { clearInterval(timer); } U.removeClass(ov, 'on'); U.clear(ov); Ui.modal = null; };
		var go = function () { close(); self.playNext(next); };
		var tick = function () { U.text(title, fmt(S.nextEpisodeIn, left)); if (left-- <= 0) { go(); } };
		tick();
		timer = setInterval(tick, 1000);
		Ui.modal = {
			onKey: function (k) {
				if (k === 'LEFT' || k === 'RIGHT') { sel = 1 - sel; U.toggleClass(b1, 'focused', sel === 0); U.toggleClass(b2, 'focused', sel === 1); }
				else if (k === 'ENTER') { if (sel === 0) { go(); } else { close(); } }
				else if (k === 'BACK') { close(); }
				return true;
			}
		};
	},

	onKey: function (k) {
		if (!this.active) { return false; }
		if (this.isAudio) {
			if (k === 'NEXT' || k === 'CH_UP') { this.skip(1); return true; }
			if (k === 'PREV' || k === 'CH_DOWN') { this.skip(-1); return true; }
			if (k === 'BACK') { this.stop(); return true; }
			if (k === 'INFO') { return true; }
		}
		if (k === 'STOP') { this.stop(); return true; }
		if (k === 'PLAY') { if (this.paused) { this.togglePause(); } return true; }
		if (k === 'PAUSE') { if (!this.paused) { this.togglePause(); } return true; }
		if (k === 'PLAYPAUSE' || k === 'SPACE') { this.togglePause(); return true; }
		if (k === 'FF') { this.seekBy(this.skipFwd()); return true; }
		if (k === 'RW') { this.seekBy(-this.skipBack()); return true; }
		if (k === 'INFO') { if (this.osdVisible) { this.hideOsd(); } else { this.showOsd(); } return true; }
		if (k === 'BACK') {
			if (this.osdVisible) { this.hideOsd(); } else { this.stop(); }
			return true;
		}
		if (!this.osdVisible) {
			if (k === 'LEFT') { this.seekBy(-this.skipBack()); return true; }
			if (k === 'RIGHT') { this.seekBy(this.skipFwd()); return true; }
			if (k === 'ENTER') { this.togglePause(); return true; }
			this.showOsd();
			return true;
		}
		this.showOsd();
		if (this.zone === 'slider') {
			if (k === 'LEFT') { this.seekBy(-this.skipBack()); }
			else if (k === 'RIGHT') { this.seekBy(this.skipFwd()); }
			else if (k === 'DOWN') { this.zone = 'buttons'; this.paintFocus(); }
			else if (k === 'ENTER') { if (this.seekTimer) { clearTimeout(this.seekTimer); this.applySeek(); } else { this.togglePause(); } }
			return true;
		}
		if (k === 'LEFT' && this.bi > 0) { this.bi--; this.paintFocus(); }
		else if (k === 'RIGHT' && this.bi < this.buttons.length - 1) { this.bi++; this.paintFocus(); }
		else if (k === 'UP') { this.zone = 'slider'; this.paintFocus(); }
		else if (k === 'ENTER') { this.buttons[this.bi].fn(); }
		return true;
	}
};
