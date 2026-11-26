/* Мелкие утилиты: DOM, классы, форматирование, HTTP. ES5 без синтаксиса ES6. */
var U = {
	$: function (id) { return document.getElementById(id); },

	el: function (tag, cls, text) {
		var e = document.createElement(tag);
		if (cls) { e.className = cls; }
		if (text !== undefined && text !== null) { e.appendChild(document.createTextNode(String(text))); }
		return e;
	},

	clear: function (e) { while (e && e.firstChild) { e.removeChild(e.firstChild); } },

	hasClass: function (e, c) { return (' ' + e.className + ' ').indexOf(' ' + c + ' ') >= 0; },
	addClass: function (e, c) { if (e && !U.hasClass(e, c)) { e.className = (e.className ? e.className + ' ' : '') + c; } },
	removeClass: function (e, c) {
		if (!e) { return; }
		e.className = (' ' + e.className + ' ').replace(' ' + c + ' ', ' ').replace(/^\s+|\s+$/g, '');
	},
	toggleClass: function (e, c, on) { if (on) { U.addClass(e, c); } else { U.removeClass(e, c); } },

	text: function (e, t) { U.clear(e); e.appendChild(document.createTextNode(t === undefined || t === null ? '' : String(t))); },

	extend: function (a, b) { for (var k in b) { if (b.hasOwnProperty(k)) { a[k] = b[k]; } } return a; },

	query: function (params) {
		var r = [], k, v;
		for (k in params) {
			if (params.hasOwnProperty(k)) {
				v = params[k];
				if (v === undefined || v === null || v === '') { continue; }
				r.push(encodeURIComponent(k) + '=' + encodeURIComponent(v));
			}
		}
		return r.join('&');
	},

	/* Заменить/добавить параметр в URL */
	setParam: function (url, name, value) {
		var re = new RegExp('([?&])' + name + '=[^&]*', 'i');
		var enc = encodeURIComponent(value);
		if (re.test(url)) { return url.replace(re, '$1' + name + '=' + enc); }
		return url + (url.indexOf('?') >= 0 ? '&' : '?') + name + '=' + enc;
	},
	removeParam: function (url, name) {
		return url.replace(new RegExp('([?&])' + name + '=[^&]*&?', 'i'), '$1').replace(/[?&]$/, '');
	},

	ticksToSec: function (t) { return t ? Math.floor(t / 10000000) : 0; },
	secToTicks: function (s) { return Math.floor(s * 10000000); },

	fmtTime: function (sec) {
		sec = Math.max(0, Math.floor(sec || 0));
		var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
		var mm = (h && m < 10 ? '0' : '') + m, ss = (s < 10 ? '0' : '') + s;
		return (h ? h + ':' : '') + mm + ':' + ss;
	},

	/* как datetime.getDisplayDuration в jellyfin-web: «1h 49m» без перевода, минимум 1m */
	fmtRuntime: function (ticks) {
		if (!ticks) { return ''; }
		var total = Math.round(ticks / 600000000) || 1;
		var h = Math.floor(total / 60), m = total % 60;
		return (h > 0 ? h + 'h ' : '') + m + 'm';
	},

	endsAt: function (remainingSec) {
		var d = new Date(Date.now() + remainingSec * 1000);
		var m = d.getMinutes();
		return d.getHours() + ':' + (m < 10 ? '0' : '') + m;
	},

	uuid: function () {
		var s = '', i, c = '0123456789abcdef';
		for (i = 0; i < 32; i++) { s += c.charAt(Math.floor(Math.random() * 16)); }
		return s;
	},

	/* HTTP-запрос. opts: {method, url, headers, body (object|string), timeout, json (bool, default true)} */
	http: function (opts, cb) {
		var xhr = new XMLHttpRequest(), done = false, timer = null, k;
		var finish = function (err, data, status) {
			if (done) { return; }
			done = true;
			if (timer) { clearTimeout(timer); }
			cb(err, data, status);
		};
		try {
			xhr.open(opts.method || 'GET', opts.url, true);
			if (opts.headers) {
				for (k in opts.headers) { if (opts.headers.hasOwnProperty(k)) { xhr.setRequestHeader(k, opts.headers[k]); } }
			}
			var body = null;
			if (opts.body !== undefined && opts.body !== null) {
				if (typeof opts.body === 'string') { body = opts.body; } else {
					body = JSON.stringify(opts.body);
					xhr.setRequestHeader('Content-Type', 'application/json');
				}
			}
			xhr.onreadystatechange = function () {
				if (xhr.readyState !== 4) { return; }
				var st = xhr.status, data = null;
				if (st >= 200 && st < 300) {
					if (opts.json !== false && xhr.responseText) {
						try { data = JSON.parse(xhr.responseText); } catch (e) { data = xhr.responseText; }
					} else { data = xhr.responseText; }
					finish(null, data, st);
				} else {
					finish({ status: st, message: 'HTTP ' + st + (xhr.responseText ? ': ' + String(xhr.responseText).substr(0, 200) : '') }, null, st);
				}
			};
			timer = setTimeout(function () {
				try { xhr.abort(); } catch (e) { }
				finish({ status: 0, message: 'timeout' }, null, 0);
			}, opts.timeout || 20000);
			xhr.send(body);
		} catch (e) {
			finish({ status: 0, message: String(e) }, null, 0);
		}
		return xhr;
	},

	_seq: 0,
	log: function () {
		var a = Array.prototype.slice.call(arguments).join(' ');
		U.remote(a);
		// На Orsay alert() — это штатный лог (виден в Logs эмулятора и в консоли SDK), окно не показывается — пишем всегда
		try { if (typeof alert === 'function' && window.Platform && Platform.isOrsay) { alert('[JF] ' + a); return; } } catch (e2) { }
		if (!CONFIG.DEBUG) { return; }
		try { if (window.console && console.log) { console.log('[JF] ' + a); } } catch (e) { }
	},
	/* Удалённый лог: строки улетают на компьютер с установщиком (GET-картинкой — работает на любом старом WebKit без CORS) */
	remote: function (msg) {
		if (!CONFIG.LOG_URL) { return; }
		try {
			var img = new Image();
			img.src = CONFIG.LOG_URL + '?n=' + (U._seq++) + '&m=' + encodeURIComponent(String(msg).substr(0, 1500));
		} catch (e) { }
	}
};
