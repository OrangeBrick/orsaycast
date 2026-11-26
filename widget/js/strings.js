/*
 * Строки интерфейса. Переводы генерирует tools/build_strings.py из jellyfin-web (src/strings/*.json) в lang/<код>.js,
 * чтобы тексты совпадали с вебом. index.html грузит lang/index.js (список языков) и lang/en-us.js (запасной язык),
 * выбранный язык подгружается при старте: setLanguage(code, cb).
 * Цепочка как у FALLBACK_CULTURE в вебе, плюс базовый язык: es-do → es → en-us.
 */
var STRINGS = {};
function STRINGS_ADD(code, obj) { STRINGS[code] = obj; }

var S = {};
var Lang = {
	current: 'en-us',

	has: function (code) {
		for (var i = 0; i < LANGS.length; i++) { if (LANGS[i].code === code) { return true; } }
		return false;
	},

	/* 'auto' / 'ru-RU' / 'pt_BR' → код из LANGS (или en-us) */
	resolve: function (code) {
		if (!code || code === 'auto') { code = Lang.detect(); }
		code = String(code).toLowerCase().replace('_', '-');
		if (Lang.has(code)) { return code; }
		var base = code.split('-')[0];
		if (Lang.has(base)) { return base; }
		for (var i = 0; i < LANGS.length; i++) { if (LANGS[i].code.split('-')[0] === base) { return LANGS[i].code; } }
		return 'en-us';
	},

	/* язык ТВ: как getDefaultCulture() в вебе — navigator.language */
	detect: function () {
		return navigator.language || navigator.userLanguage || 'en-us';
	},

	chain: function (code) {
		var c = [code], base = code.split('-')[0];
		if (base !== code && Lang.has(base)) { c.push(base); }
		if (code !== 'en-us') { c.push('en-us'); }
		return c;
	},

	load: function (code, cb) {
		if (STRINGS[code]) { cb(); return; }
		var s = document.createElement('script'), done = false;
		var fin = function () { if (!done) { done = true; cb(); } };
		s.type = 'text/javascript';
		s.charset = 'utf-8';
		s.onload = fin;
		s.onerror = fin;
		s.src = 'lang/' + code + '.js?b=' + (window.LANGS_BUILD || '');
		document.getElementsByTagName('head')[0].appendChild(s);
		setTimeout(fin, 3000);
	}
};

function setLanguage(code, cb) {
	var lang = Lang.resolve(code), chain = Lang.chain(lang), i = 0;
	var next = function () {
		if (i < chain.length) { Lang.load(chain[i++], next); return; }
		var res = {}, k, j;
		for (j = chain.length - 1; j >= 0; j--) {
			var t = STRINGS[chain[j]] || {};
			for (k in t) { if (t.hasOwnProperty(k)) { res[k] = t[k]; } }
		}
		S = res;
		Lang.current = lang;
		try { document.documentElement.lang = lang; } catch (e) { }
		if (cb) { cb(); }
	};
	next();
}

function fmt(s) { var a = arguments; return String(s).replace(/\{(\d)\}/g, function (m, i) { return a[+i + 1] !== undefined ? a[+i + 1] : ''; }); }
