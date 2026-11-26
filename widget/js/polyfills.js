/* Полифиллы для WebKit ~534 (Orsay 2012-2014). Только ES3/ES5-синтаксис во всём проекте. */
if (!Function.prototype.bind) {
	Function.prototype.bind = function (ctx) {
		var fn = this, args = Array.prototype.slice.call(arguments, 1);
		return function () {
			return fn.apply(ctx, args.concat(Array.prototype.slice.call(arguments)));
		};
	};
}
if (!Date.now) { Date.now = function () { return new Date().getTime(); }; }
if (!Array.isArray) { Array.isArray = function (a) { return Object.prototype.toString.call(a) === '[object Array]'; }; }
if (!Array.prototype.forEach) {
	Array.prototype.forEach = function (cb, ctx) { for (var i = 0; i < this.length; i++) { cb.call(ctx, this[i], i, this); } };
}
if (!Array.prototype.map) {
	Array.prototype.map = function (cb, ctx) { var r = []; for (var i = 0; i < this.length; i++) { r.push(cb.call(ctx, this[i], i, this)); } return r; };
}
if (!Array.prototype.filter) {
	Array.prototype.filter = function (cb, ctx) { var r = []; for (var i = 0; i < this.length; i++) { if (cb.call(ctx, this[i], i, this)) { r.push(this[i]); } } return r; };
}
if (!Array.prototype.indexOf) {
	Array.prototype.indexOf = function (v) { for (var i = 0; i < this.length; i++) { if (this[i] === v) { return i; } } return -1; };
}
if (!String.prototype.trim) { String.prototype.trim = function () { return this.replace(/^\s+|\s+$/g, ''); }; }
if (typeof JSON === 'undefined') {
	window.JSON = {
		parse: function (s) { /* jshint evil:true */ return eval('(' + s + ')'); },
		stringify: function (o) {
			var t = typeof o, i, r;
			if (o === null || t === 'undefined') { return 'null'; }
			if (t === 'number' || t === 'boolean') { return String(o); }
			if (t === 'string') { return '"' + o.replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n').replace(/\r/g, '\\r') + '"'; }
			if (Array.isArray(o)) { r = []; for (i = 0; i < o.length; i++) { r.push(JSON.stringify(o[i])); } return '[' + r.join(',') + ']'; }
			r = []; for (i in o) { if (o.hasOwnProperty(i) && typeof o[i] !== 'function' && typeof o[i] !== 'undefined') { r.push(JSON.stringify(i) + ':' + JSON.stringify(o[i])); } }
			return '{' + r.join(',') + '}';
		}
	};
}
