/*
 * Текстовые субтитры поверх видео (идея из старого Orsay-клиента Emby/Jellyfin: ChessDragon136, srt-parser).
 * Сервер отдаёт любую текстовую дорожку (SRT/ASS/VTT, встроенную или внешнюю) как SRT:
 *   /Videos/{itemId}/{mediaSourceId}/Subtitles/{index}/Stream.srt
 * Плеер Orsay мягкие субтитры из потока не показывает, поэтому рисуем их сами по OnCurrentPlayTime.
 * Графические (PGS/VobSub/DVB) по-прежнему вжигаются сервером.
 */
var Subtitles = {
	cues: null, idx: 0, el: null, shown: '', reqId: 0,

	parseTime: function (s) {
		var m = /(\d+):(\d+):(\d+)[,.](\d+)/.exec(s);
		if (!m) { return 0; }
		return (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / Math.pow(10, m[4].length);
	},

	parse: function (srt) {
		var blocks = String(srt).replace(/\r/g, '').replace(/^﻿/, '').split(/\n\s*\n/), out = [], i;
		for (i = 0; i < blocks.length; i++) {
			var lines = blocks[i].split('\n'), t = -1, j;
			for (j = 0; j < lines.length; j++) { if (lines[j].indexOf('-->') >= 0) { t = j; break; } }
			if (t < 0) { continue; }
			var parts = lines[t].split('-->');
			var text = lines.slice(t + 1).join('\n')
				.replace(/\{\\[^}]*\}/g, '')           // остатки ASS-тегов
				.replace(/<(?!\/?(i|b|u)>)[^>]*>/g, '') // оставляем только i/b/u
				.trim();
			if (!text) { continue; }
			out.push({ start: this.parseTime(parts[0]), end: this.parseTime(parts[1]), text: text });
		}
		out.sort(function (a, b) { return a.start - b.start; });
		return out;
	},

	/* url — абсолютный адрес SRT; cb(ok) */
	load: function (url, cb) {
		var self = this;
		this.clear();
		var id = this.reqId;
		U.http({ url: url, json: false, timeout: 30000, headers: { 'Authorization': Api.authHeader() } }, function (err, data) {
			if (id !== self.reqId) { return; }
			if (err || !data) { if (cb) { cb(false); } return; }
			self.cues = self.parse(data);
			self.idx = 0;
			if (cb) { cb(true); }
		});
	},

	clear: function () {
		this.reqId++;
		this.cues = null; this.idx = 0; this.shown = '';
		var el = U.$('subtitles');
		if (el) { el.innerHTML = ''; el.style.display = 'none'; }
	},

	/* вызывается на каждом тике времени плеера (сек) */
	update: function (t) {
		var c = this.cues;
		if (!c || !c.length) { return; }
		// после перемотки назад — ищем заново
		if (this.idx >= c.length || (this.idx > 0 && c[this.idx - 1] && t < c[this.idx - 1].start)) { this.idx = 0; }
		while (this.idx < c.length && c[this.idx].end < t) { this.idx++; }
		var cur = this.idx < c.length && c[this.idx].start <= t && t <= c[this.idx].end ? c[this.idx].text : '';
		if (cur === this.shown) { return; }
		this.shown = cur;
		var el = U.$('subtitles');
		if (!cur) { el.innerHTML = ''; el.style.display = 'none'; return; }
		// экранируем всё, кроме разрешённых i/b/u
		var safe = cur.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
			.replace(/&lt;(\/?)(i|b|u)&gt;/g, '<$1$2>').replace(/\n/g, '<br>');
		el.innerHTML = '<span>' + safe + '</span>';
		el.style.display = 'block';
	}
};
