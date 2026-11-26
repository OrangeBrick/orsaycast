/*
 * Настройки пользователя как scripts/settings/userSettings.js jellyfin-web 12.4.
 *  - серверные (enableOnServer, по умолчанию): DisplayPreferences id=usersettings client=emby → CustomPrefs
 *    (разделы главной homesection0..9, landing-<медиатека>, useEpisodeImagesInNextUpAndResume, skipForward/BackLength…) —
 *    общие с вебом и другими клиентами;
 *  - локальные (enableOnServer=false в вебе): хранилище ТВ (libraryPageSize, enableBackdrops, maxDaysForNextUp…);
 *  - конфигурация пользователя на сервере (/Users/Me → Configuration): языки аудио/субтитров, режим субтитров,
 *    HidePlayedInLatest, EnableNextEpisodeAutoPlay, LatestItemsExcludes…
 */
var UserSettings = {
	prefs: null,   // DisplayPreferences usersettings
	config: null,  // UserConfiguration
	_timer: null,

	load: function (me, cb) {
		var self = this;
		this.config = (me && me.Configuration) || {};
		this.policy = (me && me.Policy) || {};
		Api.get('/DisplayPreferences/usersettings', { userId: Api.userId, client: 'emby' }, function (err, p) {
			self.prefs = (!err && p) || { Id: 'usersettings', Client: 'emby', CustomPrefs: {} };
			if (!self.prefs.CustomPrefs) { self.prefs.CustomPrefs = {}; }
			if (cb) { cb(); }
		});
	},

	/* get(name, server): server=false — локально, как второй аргумент get() в вебе */
	get: function (name, server) {
		if (server !== false) {
			var c = this.prefs && this.prefs.CustomPrefs;
			return c ? c[name] : undefined;
		}
		// локальные — в общем хранилище виджета под тем же именем, что в вебе (enableBackdrops уже так хранится)
		var v = Platform.Storage.get(name, null);
		return v === null ? undefined : v;
	},

	set: function (name, value, server) {
		if (server !== false) {
			if (!this.prefs) { return; }
			this.prefs.CustomPrefs[name] = value === null || value === undefined ? null : String(value);
			this.saveServer();
		} else {
			Platform.Storage.set(name, value === undefined ? null : value);
		}
	},

	saveServer: function () {
		var self = this;
		if (this._timer) { clearTimeout(this._timer); }
		this._timer = setTimeout(function () {
			self._timer = null;
			Api.post('/DisplayPreferences/usersettings', { userId: Api.userId, client: 'emby' }, self.prefs, function (err) { if (err) { Ui.error(err); } });
		}, 400);
	},

	/* конфигурация пользователя: меняем поле и отправляем целиком (POST /Users/{id}/Configuration) */
	setConfig: function (name, value) {
		if (!this.config) { return; }
		this.config[name] = value;
		Api.post('/Users/' + Api.userId + '/Configuration', null, this.config, function (err) { if (err) { Ui.error(err); } });
	},

	bool: function (v, def) { return v === undefined || v === null || v === '' ? def : (v === true || v === 'true'); },

	/* ---------- аксессоры с умолчаниями веба ---------- */
	libraryPageSize: function () {
		var n = parseInt(this.get('libraryPageSize', false), 10);
		return n === 0 ? 0 : (n || 100);
	},
	enableBackdrops: function () { return this.bool(this.get('enableBackdrops', false), true); }, // ТВ-клиент: включены (решение владельца)
	displayMissingEpisodes: function () { return this.bool(this.get('displayMissingEpisodes', false), false); },
	maxDaysForNextUp: function () { var n = parseInt(this.get('maxDaysForNextUp', false), 10); return n === 0 ? 0 : (n || 365); },
	enableRewatchingInNextUp: function () { return this.bool(this.get('enableRewatchingInNextUp', false), false); },
	useEpisodeImagesInNextUpAndResume: function () { return this.bool(this.get('useEpisodeImagesInNextUpAndResume'), false); },
	enableNextVideoInfoOverlay: function () { return this.bool(this.get('enableNextVideoInfoOverlay', false), true); },
	skipForwardLength: function () { return parseInt(this.get('skipForwardLength') || '30000', 10); },
	skipBackLength: function () { return parseInt(this.get('skipBackLength') || '10000', 10); },
	allowedAudioChannels: function () { return this.get('allowedAudioChannels', false) || '-1'; },
	alwaysBurnInSubtitleWhenTranscoding: function () { return this.bool(this.get('alwaysBurnInSubtitleWhenTranscoding', false), false); },

	/* разделы главной: homesection0..9, умолчания как getDefaultSection в homesections веба */
	HOME_DEFAULTS: ['smalllibrarytiles', 'resume', 'resumeaudio', 'resumebook', 'livetv', 'nextup', 'latestmedia', 'none', 'none', 'none'],
	homeSection: function (i) { return this.get('homesection' + i) || this.HOME_DEFAULTS[i]; },

	/* экран медиатеки по умолчанию (landing-<id>) */
	landing: function (id) { return this.get('landing-' + id) || ''; },

	/* «Отображать в разделах главного экрана» — LatestItemsExcludes / MyMediaExcludes */
	includeInLatest: function (id) { return ((this.config && this.config.LatestItemsExcludes) || []).indexOf(id) < 0; }
};
