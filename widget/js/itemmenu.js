/*
 * «Ещё» на странице элемента — подмножество itemContextMenu jellyfin-web, имеющее смысл на ТВ:
 * О медиаданных, Добавить в плей-лист, Обновить метаданные (администратор), Удалить (если сервер разрешает).
 */
var ItemMenu = {
	show: function (item, onChanged) {
		var opts = [];
		if (item.MediaSources && item.MediaSources.length) { opts.push({ label: S.MoreMediaInfo, value: 'info' }); }
		if (item.MediaType === 'Video' || item.IsFolder) { opts.push({ label: S.AddToPlaylist, value: 'playlist' }); }
		if (UserSettings.policy && UserSettings.policy.IsAdministrator) { opts.push({ label: S.RefreshMetadata, value: 'refresh' }); }
		if (item.CanDelete) { opts.push({ label: S.Delete, value: 'delete' }); }
		Ui.menu('', opts, function (v) {
			if (v === 'info') { Ui.push(new MediaInfoScreen(), { item: item }); }
			else if (v === 'playlist') { ItemMenu.addToPlaylist(item); }
			else if (v === 'refresh') {
				Api.post('/Items/' + item.Id + '/Refresh', { metadataRefreshMode: 'Default', imageRefreshMode: 'Default', replaceAllMetadata: false, replaceAllImages: false }, {},
					function (err) { if (err) { Ui.error(err); } else { Ui.toast(S.RefreshQueued, 3000); } });
			} else if (v === 'delete') { ItemMenu.confirmDelete(item); }
		});
	},

	addToPlaylist: function (item) {
		Api.items({ includeItemTypes: 'Playlist', recursive: true, sortBy: 'SortName' }, function (err, r) {
			var opts = [{ label: S.NewPlaylist, value: '' }];
			((!err && r && r.Items) || []).forEach(function (p) { opts.push({ label: p.Name, value: p.Id }); });
			Ui.menu(S.HeaderAddToPlaylist, opts, function (pid) {
				if (pid) {
					Api.post('/Playlists/' + pid + '/Items', { ids: item.Id, userId: Api.userId }, {}, function (e) {
						if (e) { Ui.error(e); } else { Ui.toast(S.MessageItemsAdded, 3000); }
					});
					return;
				}
				// новый плей-лист: имя с экранной клавиатуры
				var name = { input: true, label: S.LabelName };
				Ui.push(new FormScreen(), { title: S.HeaderNewPlaylist, schema: function () {
					return [name, { button: true, label: S.ButtonOk || 'OK', fn: function () {
						if (!name.value) { return; }
						Api.post('/Playlists', null, { Name: name.value, Ids: [item.Id], UserId: Api.userId, MediaType: item.MediaType || 'Video' }, function (e) {
							if (e) { Ui.error(e); return; }
							Ui.pop();
							Ui.toast(S.MessageItemsAdded, 3000);
						});
					} }];
				} });
			});
		});
	},

	confirmDelete: function (item) {
		Ui.menu(S.HeaderDeleteItem, [{ label: S.Delete, value: 'yes' }, { label: S.ButtonCancel, value: '' }], function (v) {
			if (v !== 'yes') { return; }
			Api.request('DELETE', '/Items/' + item.Id, null, null, function (err) {
				if (err) { Ui.error(err); return; }
				App.dataVersion++;
				Ui.pop();
			});
		});
	}
};

/* «О медиаданных» (mediaInfo веба): по источнику — контейнер, путь, размер, битрейт; по потокам — кодек, профиль, разрешение… */
function MediaInfoScreen() { this.name = 'mediainfo'; }
MediaInfoScreen.prototype.create = function (root, params) {
	var it = params.item;
	this.page = new Page(root);
	this.header = Header.create(this.page.inner, { back: true, title: S.MoreMediaInfo });
	var box = U.el('div', 'prefsPage prefsForm mediaInfoPage');
	this.page.inner.appendChild(box);
	var line = function (parent, label, value) {
		if (value === undefined || value === null || value === '') { return; }
		var r = U.el('div', 'mediaInfoAttribute');
		r.appendChild(U.el('span', 'mediaInfoLabel', label + ': '));
		r.appendChild(U.el('span', 'mediaInfoValue', String(value)));
		parent.appendChild(r);
	};
	var size = function (b) { return b ? (b > 1073741824 ? (b / 1073741824).toFixed(2) + ' GB' : (b / 1048576).toFixed(1) + ' MB') : ''; };
	var kbps = function (b) { return b ? Math.round(b / 1000) + ' kbps' : ''; };
	(it.MediaSources || []).forEach(function (src) {
		var sec = U.el('div', 'verticalSection');
		sec.appendChild(U.el('h2', 'sectionTitle', src.Name || it.Name));
		line(sec, S.MediaInfoContainer, src.Container);
		line(sec, S.MediaInfoPath, src.Path);
		line(sec, S.MediaInfoSize, size(src.Size));
		line(sec, S.MediaInfoBitrate, kbps(src.Bitrate));
		(src.MediaStreams || []).forEach(function (s) {
			var t = { Video: S.Video, Audio: S.Audio, Subtitle: S.Subtitle }[s.Type];
			if (!t) { return; }
			var g = U.el('div', 'mediaInfoStream');
			g.appendChild(U.el('h3', 'mediaInfoStreamType', t));
			line(g, S.MediaInfoTitle, s.DisplayTitle);
			line(g, S.MediaInfoLanguage, s.Language);
			line(g, S.MediaInfoCodec, s.Codec ? String(s.Codec).toUpperCase() : '');
			line(g, S.MediaInfoCodecTag, s.CodecTag);
			line(g, S.MediaInfoProfile, s.Profile);
			line(g, S.MediaInfoLevel, s.Level);
			line(g, S.MediaInfoResolution, s.Width && s.Height ? s.Width + 'x' + s.Height : '');
			line(g, S.MediaInfoAspectRatio, s.AspectRatio);
			line(g, S.MediaInfoFramerate, s.RealFrameRate ? Math.round(s.RealFrameRate * 1000) / 1000 : '');
			line(g, S.MediaInfoBitDepth, s.BitDepth ? s.BitDepth + ' bit' : '');
			line(g, S.MediaInfoVideoRange, s.Type === 'Video' ? s.VideoRange : '');
			line(g, S.MediaInfoChannels, s.Channels);
			line(g, S.MediaInfoLayout, s.ChannelLayout);
			line(g, S.MediaInfoSampleRate, s.SampleRate ? s.SampleRate + ' Hz' : '');
			line(g, S.MediaInfoBitrate, kbps(s.BitRate));
			line(g, S.MediaInfoDefault, s.IsDefault ? S.Yes : '');
			line(g, S.MediaInfoForced, s.IsForced ? S.Yes : '');
			line(g, S.MediaInfoExternal, s.IsExternal ? S.Yes : '');
			sec.appendChild(g);
		});
		box.appendChild(sec);
	});
	this.y = 0;
};
/* прокрутка стрелками: длинный текст без фокусируемых элементов */
MediaInfoScreen.prototype.onKey = function (k) {
	if (k === 'BACK') { return false; }
	var max = Math.max(0, this.page.inner.offsetHeight - 680);
	if (k === 'DOWN') { this.y = Math.min(max, this.y + 200); this.page.scrollTo(this.y); }
	if (k === 'UP') { if (this.y === 0) { this.header.enter(); this.header.focus(true); this.nav = true; } this.y = Math.max(0, this.y - 200); this.page.scrollTo(this.y); }
	if (this.nav && (k === 'ENTER' || k === 'LEFT' || k === 'RIGHT')) { return this.header.onKey(k); }
	return true;
};
