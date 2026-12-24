/*
 * Клиент Jellyfin 12.x.
 * Важно для 12.x: только заголовок "Authorization: MediaBrowser ..." или параметр ApiKey.
 * Легаси X-Emby-*, api_key и префиксы /emby, /mediabrowser удалены — именно на них умер старый виджет.
 */
var Api = {
	server: '', token: '', userId: '', userName: '', deviceId: '',

	init: function () {
		var st = Platform.Storage;
		this.deviceId = st.get('deviceId');
		if (!this.deviceId) { this.deviceId = Platform.deviceUid() || ('orsay-' + U.uuid()); st.set('deviceId', this.deviceId); }
		this.deviceName = Platform.deviceName() || CONFIG.DEVICE_NAME;
		this.server = st.get('server', CONFIG.DEFAULT_SERVER ? Api.normalizeServer(CONFIG.DEFAULT_SERVER) : '');
		this.token = st.get('token', '');
		this.userId = st.get('userId', '');
		this.userName = st.get('userName', '');
	},

	normalizeServer: function (s) {
		s = String(s || '').trim().replace(/\/+$/, '');
		if (!s) { return ''; }
		if (!/^https?:\/\//i.test(s)) { s = 'http://' + s; }
		if (!/:\d+$/.test(s.replace(/^https?:\/\//i, '').split('/')[0]) && /^http:/i.test(s)) {
			// без порта по http — скорее всего стандартный 8096
			var p = s.replace(/^http:\/\//i, '').split('/');
			p[0] = p[0] + ':8096';
			s = 'http://' + p.join('/');
		}
		return s;
	},

	authHeader: function () {
		var h = 'MediaBrowser Client="' + CONFIG.APP_NAME + '", Device="' + (this.deviceName || CONFIG.DEVICE_NAME) +
			'", DeviceId="' + this.deviceId + '", Version="' + CONFIG.APP_VERSION + '"';
		if (this.token) { h += ', Token="' + this.token + '"'; }
		return h;
	},

	request: function (method, path, params, body, cb, opts) {
		var url = this.server + path + (params ? '?' + U.query(params) : '');
		var o = { method: method, url: url, headers: { 'Authorization': this.authHeader(), 'Accept': 'application/json' }, body: body };
		if (opts) { U.extend(o, opts); }
		U.http(o, function (err, data, status) {
			if (err && err.status === 401 && Api.token) { App.onUnauthorized(); }
			cb(err, data, status);
		});
	},
	get: function (path, params, cb) { this.request('GET', path, params, null, cb); },
	post: function (path, params, body, cb) { this.request('POST', path, params, body || {}, cb || function () { }); },
	del: function (path, params, cb) { this.request('DELETE', path, params, null, cb || function () { }); },

	/* ---------- Сервер и вход ---------- */
	publicInfo: function (server, cb) {
		U.http({ url: server + '/System/Info/Public', timeout: 8000 }, cb);
	},
	publicUsers: function (cb) { this.get('/Users/Public', null, cb); },

	/* remember=false («Запомнить» снят) — токен только в памяти до выхода из приложения */
	saveSession: function (res, remember) {
		this.token = res.AccessToken;
		this.userId = res.User.Id;
		this.userName = res.User.Name;
		this.userImageTag = res.User.PrimaryImageTag;
		var st = Platform.Storage;
		st.set('token', remember === false ? null : this.token); st.set('userId', this.userId); st.set('userName', this.userName);
	},
	login: function (user, pw, cb, remember) {
		this.token = '';
		this.post('/Users/AuthenticateByName', null, { Username: user, Pw: pw || '' }, function (err, res) {
			if (!err && res && res.AccessToken) { Api.saveSession(res, remember); }
			cb(err, res);
		});
	},
	quickConnectEnabled: function (cb) { this.get('/QuickConnect/Enabled', null, cb); },
	quickConnectInitiate: function (cb) { this.token = ''; this.post('/QuickConnect/Initiate', null, {}, cb); },
	quickConnectCheck: function (secret, cb) { this.get('/QuickConnect/Connect', { Secret: secret }, cb); },
	quickConnectAuth: function (secret, cb) {
		this.post('/Users/AuthenticateWithQuickConnect', null, { Secret: secret }, function (err, res) {
			if (!err && res && res.AccessToken) { Api.saveSession(res); }
			cb(err, res);
		});
	},
	logout: function (cb) {
		var done = function () {
			Api.token = ''; Api.userId = ''; Api.userName = '';
			var st = Platform.Storage; st.set('token', null); st.set('userId', null); st.set('userName', null);
			if (cb) { cb(); }
		};
		if (this.token) { this.post('/Sessions/Logout', null, {}, done); } else { done(); }
	},

	/* ---------- Каталог ---------- */
	FIELDS: 'PrimaryImageAspectRatio,Overview,ProductionYear,OfficialRating,CommunityRating,RunTimeTicks,ChildCount,ParentId,SeriesInfo',

	views: function (cb) { this.get('/UserViews', { userId: this.userId }, cb); },
	resume: function (cb) {
		this.get('/UserItems/Resume', { userId: this.userId, limit: 16, mediaTypes: 'Video', fields: this.FIELDS, enableImageTypes: 'Primary,Backdrop,Thumb', imageTypeLimit: 1 }, cb);
	},
	/* «Далее»: как getNextUp веба — nextUpDateCutoff по «Максимум дней», enableRewatching */
	nextUp: function (parentId, cb) {
		var p = { userId: this.userId, limit: 24, fields: this.FIELDS, enableImageTypes: 'Primary,Backdrop,Thumb', imageTypeLimit: 1,
			enableResumable: false, enableRewatching: UserSettings.enableRewatchingInNextUp(), disableFirstEpisode: false };
		var days = UserSettings.maxDaysForNextUp();
		if (days) { p.nextUpDateCutoff = new Date(Date.now() - days * 86400000).toISOString(); }
		if (parentId) { p.parentId = parentId; }
		this.get('/Shows/NextUp', p, cb);
	},
	latest: function (parentId, cb) {
		this.get('/Items/Latest', { userId: this.userId, parentId: parentId, limit: 16, fields: this.FIELDS, enableImageTypes: 'Primary,Backdrop,Thumb', imageTypeLimit: 1, groupItems: true }, cb);
	},
	items: function (params, cb) {
		var p = U.extend({ userId: this.userId, fields: this.FIELDS, enableImageTypes: 'Primary,Backdrop,Thumb', imageTypeLimit: 1 }, params || {});
		this.get('/Items', p, cb);
	},
	item: function (id, cb) { this.get('/Items/' + id, { userId: this.userId }, cb); },
	seasons: function (seriesId, cb) { this.get('/Shows/' + seriesId + '/Seasons', { userId: this.userId, fields: 'ChildCount' }, cb); },
	episodes: function (seriesId, seasonId, cb) {
		var p = { userId: this.userId, seasonId: seasonId, fields: 'Overview,PrimaryImageAspectRatio,RunTimeTicks' };
		// «Отображать отсутствующие эпизоды» выключено → isMissing=false, как в вебе
		if (!UserSettings.displayMissingEpisodes()) { p.isMissing = false; }
		this.get('/Shows/' + seriesId + '/Episodes', p, cb);
	},
	setPlayed: function (id, played, cb) {
		if (played) { this.post('/UserPlayedItems/' + id, { userId: this.userId }, {}, cb); }
		else { this.del('/UserPlayedItems/' + id, { userId: this.userId }, cb); }
	},
	setFavorite: function (id, fav, cb) {
		if (fav) { this.post('/UserFavoriteItems/' + id, { userId: this.userId }, {}, cb); }
		else { this.del('/UserFavoriteItems/' + id, { userId: this.userId }, cb); }
	},

	/* ---------- Картинки (без авторизации, с ресайзом на сервере — экономим память ТВ) ---------- */
	imageUrl: function (itemId, type, opts) {
		if (!itemId) { return ''; }
		var p = { quality: 80 };
		if (opts) { U.extend(p, opts); }
		return this.server + '/Items/' + itemId + '/Images/' + type + '?' + U.query(p);
	},
	/* Подобрать лучшую картинку для карточки: shape = 'poster' | 'thumb' | 'square' */
	/* порядок как getCardImageUrl в cardBuilder веба (preferThumb); inherit = inheritThumb (эскиз сериала/родителя для эпизодов) */
	cardImage: function (item, shape, height, inherit) {
		var tags = item.ImageTags || {};
		var w = shape === 'thumb' ? Math.round(height * 16 / 9) : (shape === 'square' ? height : Math.round(height * 2 / 3));
		var o = { fillHeight: height, fillWidth: w };
		if (shape === 'thumb') {
			inherit = inherit !== false;
			if (tags.Thumb) { return this.imageUrl(item.Id, 'Thumb', U.extend(o, { tag: tags.Thumb })); }
			if (inherit && item.SeriesThumbImageTag && item.SeriesId) { return this.imageUrl(item.SeriesId, 'Thumb', U.extend(o, { tag: item.SeriesThumbImageTag })); }
			if (inherit && item.ParentThumbItemId && item.ParentThumbImageTag) { return this.imageUrl(item.ParentThumbItemId, 'Thumb', U.extend(o, { tag: item.ParentThumbImageTag })); }
			if (item.BackdropImageTags && item.BackdropImageTags.length) { return this.imageUrl(item.Id, 'Backdrop', U.extend(o, { tag: item.BackdropImageTags[0] })); }
			if (inherit && item.Type === 'Episode' && item.ParentBackdropItemId && item.ParentBackdropImageTags && item.ParentBackdropImageTags.length) {
				return this.imageUrl(item.ParentBackdropItemId, 'Backdrop', U.extend(o, { tag: item.ParentBackdropImageTags[0] }));
			}
		}
		if (tags.Primary) { return this.imageUrl(item.Id, 'Primary', U.extend(o, { tag: tags.Primary })); }
		// нет постера (студии, некоторые папки) — эскиз, как запасной вариант cardBuilder веба
		if (tags.Thumb) { return this.imageUrl(item.Id, 'Thumb', U.extend(o, { tag: tags.Thumb })); }
		if (item.SeriesPrimaryImageTag && item.SeriesId) { return this.imageUrl(item.SeriesId, 'Primary', o); }
		if (item.AlbumId && item.AlbumPrimaryImageTag) { return this.imageUrl(item.AlbumId, 'Primary', o); }
		return '';
	},
	backdropUrl: function (item) {
		if (item.BackdropImageTags && item.BackdropImageTags.length) {
			return this.imageUrl(item.Id, 'Backdrop', { maxWidth: 1280, tag: item.BackdropImageTags[0], quality: 70 });
		}
		if (item.ParentBackdropItemId && item.ParentBackdropImageTags && item.ParentBackdropImageTags.length) {
			return this.imageUrl(item.ParentBackdropItemId, 'Backdrop', { maxWidth: 1280, tag: item.ParentBackdropImageTags[0], quality: 70 });
		}
		if (item.SeriesId) { return this.imageUrl(item.SeriesId, 'Backdrop', { maxWidth: 1280, quality: 70 }); }
		return '';
	},
	logoUrl: function (item) {
		var tags = item.ImageTags || {};
		if (tags.Logo) { return this.imageUrl(item.Id, 'Logo', { maxWidth: 500, maxHeight: 160, tag: tags.Logo }); }
		if (item.ParentLogoItemId) { return this.imageUrl(item.ParentLogoItemId, 'Logo', { maxWidth: 500, maxHeight: 160, tag: item.ParentLogoImageTag }); }
		return '';
	},

	/* ---------- Воспроизведение ---------- */
	/* Профиль возможностей телевизора F-серии (2013): H.264 до 1080p/L4.1 8 бит, AAC/MP3/AC3. HEVC/10-бит — в транскод. */
	deviceProfile: function (protocol, maxBitrate, forceTranscode) {
		// «Максимальное число разрешённых аудиоканалов»: Авто = до 5.1 и напрямую, и при транскоде
		var ch = String(UserSettings.allowedAudioChannels());
		var direct = forceTranscode ? [] : [
			// По мануалу F-серии 2013: H.264 BP/MP/HP L4.1, MPEG-4 ASP/Xvid, MPEG-2, VC-1, VP8;
			// аудио AC3, E-AC3(DD+), AAC/HE-AAC, MP3, DTS Core, WMA, LPCM, Vorbis. HEVC/10-бит/FLAC/Opus/TrueHD — нет.
			{ Container: 'mp4,m4v,mov', Type: 'Video', VideoCodec: 'h264,mpeg4', AudioCodec: 'aac,mp3,ac3,eac3' },
			{ Container: 'mkv', Type: 'Video', VideoCodec: 'h264,mpeg4,mpeg2video,vc1', AudioCodec: 'aac,mp3,ac3,eac3,dts,vorbis' },
			{ Container: 'ts,mpegts,m2ts', Type: 'Video', VideoCodec: 'h264,mpeg2video,vc1', AudioCodec: 'aac,mp3,ac3,eac3,dts' },
			{ Container: 'avi', Type: 'Video', VideoCodec: 'mpeg4,h264', AudioCodec: 'mp3,ac3,dts' },
			{ Container: 'webm', Type: 'Video', VideoCodec: 'vp8', AudioCodec: 'vorbis' },
			{ Container: 'mp3', Type: 'Audio', AudioCodec: 'mp3' }
		];
		return {
			Name: 'Samsung Orsay',
			MaxStreamingBitrate: maxBitrate,
			MaxStaticBitrate: maxBitrate,
			MusicStreamingTranscodingBitrate: 320000,
			DirectPlayProfiles: direct,
			TranscodingProfiles: [
				// music: everything except MP3 (FLAC, Opus, AAC ...) becomes MP3 320k over plain HTTP
				{ Container: 'mp3', Type: 'Audio', AudioCodec: 'mp3', Protocol: 'http', Context: 'Streaming', MaxAudioChannels: '2' },
				{
					Container: 'ts', Type: 'Video', Protocol: protocol, Context: 'Streaming',
					// Звук стараемся оставить оригинальным: AC3/E-AC3/DTS/AAC до 5.1 сервер копирует как есть (DTS-HD — тоже, ТВ
					// играет его DTS-ядро). Остальное (TrueHD, 7.1, FLAC, Opus) — в первый из списка, AC3 5.1: по оптике уходит на ресивер.
					VideoCodec: 'h264', AudioCodec: 'ac3,eac3,dts,aac,mp3', MaxAudioChannels: ch === '-1' ? '6' : ch,
					BreakOnNonKeyFrames: false, CopyTimestamps: false, EnableSubtitlesInManifest: false
				}
			],
			ContainerProfiles: [],
			CodecProfiles: [
				{
					Type: 'Video', Codec: 'h264',
					Conditions: [
						{ Condition: 'LessThanEqual', Property: 'Width', Value: '1920', IsRequired: true },
						{ Condition: 'LessThanEqual', Property: 'Height', Value: '1080', IsRequired: true },
						{ Condition: 'LessThanEqual', Property: 'VideoLevel', Value: '41', IsRequired: false },
						{ Condition: 'LessThanEqual', Property: 'VideoBitrate', Value: '25000000', IsRequired: false }, // Player Specification Samsung
						{ Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: '8', IsRequired: false },
						{ Condition: 'EqualsAny', Property: 'VideoProfile', Value: 'high|main|baseline|constrained baseline', IsRequired: false },
						{ Condition: 'NotEquals', Property: 'IsAnamorphic', Value: 'true', IsRequired: false }
					]
				},
				{
					// Прогрессивное выше 30 к/с (1080p50/60) декодер не тянет — в транскод. Чересстрочное (эфирное 1080i50,
					// Jellyfin считает его частотой полей = 50) ТВ декодирует сам, поэтому условие только для прогрессивного.
					Type: 'Video', Codec: 'h264',
					ApplyConditions: [{ Condition: 'NotEquals', Property: 'IsInterlaced', Value: 'true', IsRequired: false }],
					Conditions: [{ Condition: 'LessThanEqual', Property: 'VideoFramerate', Value: '30', IsRequired: false }]
				},
				{
					Type: 'Video', Codec: 'mpeg4',
					Conditions: [{ Condition: 'LessThanEqual', Property: 'VideoBitrate', Value: '8000000', IsRequired: false }]
				},
				{
					// Плеер Orsay при прямом воспроизведении всегда играет ПЕРВУЮ аудиодорожку —
					// так сервер сам переупакует поток (видео copy) с нужной дорожкой, как jellyfin-web для webOS/Tizen
					Type: 'VideoAudio',
					Conditions: [
						{ Condition: 'LessThanEqual', Property: 'AudioChannels', Value: ch === '-1' ? '6' : ch, IsRequired: false },
						{ Condition: 'Equals', Property: 'IsSecondaryAudio', Value: 'false', IsRequired: false }
					]
				}
			],
			// Текстовые субтитры забираем отдельно и рисуем сами (subtitles.js), графические — вжигает сервер
			SubtitleProfiles: [
				{ Format: 'srt', Method: 'External' }, { Format: 'subrip', Method: 'External' }, { Format: 'ass', Method: 'External' },
				{ Format: 'ssa', Method: 'External' }, { Format: 'vtt', Method: 'External' }, { Format: 'webvtt', Method: 'External' },
				{ Format: 'mov_text', Method: 'External' }, { Format: 'sub', Method: 'External' },
				{ Format: 'pgssub', Method: 'Encode' }, { Format: 'dvdsub', Method: 'Encode' }, { Format: 'dvbsub', Method: 'Encode' }
			],
			ResponseProfiles: []
		};
	},

	/*
	 * «Авто» как apiClient.detectBitrate jellyfin-web: качаем /Playback/BitrateTest (1 МБ, при быстрой сети ещё 4 МБ),
	 * берём 70% от скорости. Результат держим час.
	 */
	autoBitrate: 0, autoBitrateAt: 0,
	detectBitrate: function (cb) {
		var self = this;
		if (this.autoBitrate && Date.now() - this.autoBitrateAt < 3600000) { cb(this.autoBitrate); return; }
		var test = function (size, next) {
			var t0 = Date.now();
			self.request('GET', '/Playback/BitrateTest', { Size: size }, null, function (err, data) {
				var ms = Math.max(1, Date.now() - t0);
				if (err) { next(0, ms); return; }
				next(size * 8 * 1000 / ms, ms);
			}, { json: false, timeout: 15000 });
		};
		var done = function (bps) {
			var br = bps ? Math.round(bps * 0.7) : 0;
			U.log('bitrate test', bps ? Math.round(bps / 1000) + ' kbps' : 'failed', '-> ' + br);
			if (br) { self.autoBitrate = br; self.autoBitrateAt = Date.now(); }
			cb(br);
		};
		test(1000000, function (bps, ms) {
			if (bps && ms < 1500) { test(4000000, function (b2) { done(b2 || bps); }); } else { done(bps); }
		});
	},

	playbackInfo: function (itemId, o, cb) {
		var self = this;
		Prefs.resolveBitrate(function (br) { self.playbackInfoWith(itemId, o, br, cb); });
	},
	playbackInfoWith: function (itemId, o, maxBr, cb) {
		var st = Platform.Storage;
		var proto = Platform.isOrsay ? st.get('protocol', 'http') : 'hls'; // в браузере TS играет только hls.js
		var body = {
			UserId: this.userId,
			DeviceProfile: this.deviceProfile(proto, maxBr, st.get('forceTranscode', false) || o.forceTranscode),
			MaxStreamingBitrate: maxBr,
			StartTimeTicks: o.startTicks || 0,
			AudioStreamIndex: o.audioIndex,
			SubtitleStreamIndex: o.subtitleIndex,
			MediaSourceId: o.mediaSourceId,
			EnableDirectPlay: !o.forceTranscode,
			EnableDirectStream: !o.forceTranscode,
			EnableTranscoding: true,
			AllowVideoStreamCopy: true,
			AllowAudioStreamCopy: true,
			AutoOpenLiveStream: true,
			AlwaysBurnInSubtitleWhenTranscoding: UserSettings.alwaysBurnInSubtitleWhenTranscoding()
		};
		this.post('/Items/' + itemId + '/PlaybackInfo', { userId: this.userId }, body, cb);
	},

	/* Собрать итоговый URL: прямой поток или транскод */
	streamUrl: function (itemId, source, playSessionId, o) {
		var url, method, isHls = false;
		if (source.SupportsDirectPlay || source.SupportsDirectStream) {
			method = source.SupportsDirectPlay ? 'DirectPlay' : 'DirectStream';
			url = this.server + (o.audio ? '/Audio/' : '/Videos/') + itemId + '/stream?' + U.query({
				Static: 'true', MediaSourceId: source.Id, PlaySessionId: playSessionId, DeviceId: this.deviceId,
				Tag: source.ETag, ApiKey: this.token
			});
			// Orsay-плеер определяет формат по расширению
			var c = (source.Container || '').toLowerCase(), ext = c.split(',')[0];
			if (/mp4|m4v|mov/.test(c)) { ext = 'mp4'; } else if (/matroska|mkv/.test(c)) { ext = 'mkv'; } else if (/mpegts|m2ts|\bts\b/.test(c)) { ext = 'ts'; }
			if (ext) { url = url.replace('/stream?', '/stream.' + ext + '?'); }
		} else if (source.TranscodingUrl) {
			method = 'Transcode';
			url = this.server + source.TranscodingUrl;
			url = U.removeParam(url, 'api_key');
			url = U.setParam(url, 'ApiKey', this.token);
			isHls = (source.TranscodingSubProtocol === 'hls') || /\.m3u8/i.test(url);
			// Для прогрессивного TS старт задаём сами — тогда время плеера = время от точки старта
			if (!isHls) { url = U.setParam(url, 'StartTimeTicks', String(o.startTicks || 0)); }
			else { url = U.removeParam(url, 'StartTimeTicks'); }
		}
		return { url: url, method: method, isHls: isHls };
	},

	subtitleUrl: function (itemId, mediaSourceId, index) {
		return this.server + '/Videos/' + itemId + '/' + mediaSourceId + '/Subtitles/' + index + '/Stream.srt?ApiKey=' + this.token;
	},

	reportStart: function (s) { this.post('/Sessions/Playing', null, s); },
	reportProgress: function (s) { this.post('/Sessions/Playing/Progress', null, s); },
	reportStop: function (s) { this.post('/Sessions/Playing/Stopped', null, s); },
	stopEncoding: function (playSessionId) {
		this.del('/Videos/ActiveEncodings', { deviceId: this.deviceId, playSessionId: playSessionId });
	}
};
