/* Роутер экранов, тосты, спиннер, всплывающие меню. */
var Ui = {
	stack: [],
	modal: null,
	_toastTimer: null,

	current: function () { return this.stack.length ? this.stack[this.stack.length - 1] : null; },

	/* screen — объект с методами: create(root, params), onKey(key), [show()], [hide()], [destroy()] */
	push: function (screen, params) {
		var cur = this.current();
		if (cur) { if (cur.hide) { cur.hide(); } cur.root.style.display = 'none'; }
		var root = U.el('div', 'screen screen-' + (screen.name || 'x'));
		U.$('screens').appendChild(root);
		screen.root = root;
		this.stack.push(screen);
		screen.create(root, params || {});
		Platform.refocus();
		if (this.hooks) { this.hooks.after(screen); }
	},

	/* Заменить весь стек (например, после входа) */
	reset: function (screen, params) {
		while (this.stack.length) { this._destroy(this.stack.pop()); }
		this.push(screen, params);
	},

	replace: function (screen, params) {
		var cur = this.stack.pop();
		if (cur) { this._destroy(cur); }
		this.push(screen, params);
	},

	pop: function () {
		if (this.stack.length <= 1) { return false; }
		this._destroy(this.stack.pop());
		var cur = this.current();
		cur.root.style.display = 'block';
		if (cur.show) { cur.show(); }
		Platform.refocus();
		if (this.hooks) { this.hooks.after(cur); }
		return true;
	},

	_destroy: function (s) {
		if (s.destroy) { try { s.destroy(); } catch (e) { U.log('destroy err', e); } }
		if (s.root && s.root.parentNode) { s.root.parentNode.removeChild(s.root); }
		s.root = null;
	},

	onKey: function (key) {
		if (this.modal) { return this.modal.onKey(key); }
		var cur = this.current();
		if (!cur) { return false; }
		var r = cur.onKey(key);
		if (!r && key === 'BACK') {
			if (!this.pop()) { return App.onRootBack(); }
			return true;
		}
		return r;
	},

	toast: function (msg, ms) {
		var t = U.$('toast');
		U.text(t, msg);
		U.addClass(t, 'on');
		if (this._toastTimer) { clearTimeout(this._toastTimer); }
		this._toastTimer = setTimeout(function () { U.removeClass(t, 'on'); }, ms || 3000);
	},

	_spin: 0,
	spinner: function (on) {
		this._spin += on ? 1 : -1;
		if (this._spin < 0) { this._spin = 0; }
		U.toggleClass(U.$('spinner'), 'on', this._spin > 0);
	},

	error: function (err) {
		U.log('ui error', err && err.status, err && err.message);
		var msg = err && err.status === 0 ? S.networkError : S.error + (err && err.message ? ': ' + err.message : '');
		this.toast(msg, 4000);
	},

	/*
	 * Всплывающий список выбора.
	 * options: [{label, value, selected, sub}], cb(value) — вызывается при выборе; Назад закрывает без выбора.
	 */
	menu: function (title, options, cb, mo) {
		// mo: {multi: true, onToggle(value, checked), onClose()} — флажки (фильтры), окно не закрывается по OK.
		// options[i].header — подпись раздела (не выбирается), как группы в диалогах сортировки/фильтров веба.
		mo = mo || {};
		var ov = U.$('overlay');
		U.clear(ov);
		var box = U.el('div', 'menu');
		if (title) { box.appendChild(U.el('div', 'menu-title', title)); }
		// список прокручивается внутри окна фиксированной высоты, не наезжая на заголовок
		var view = U.el('div', 'menu-viewport');
		var list = U.el('div', 'menu-list');
		view.appendChild(list);
		box.appendChild(view);
		var els = [], idx = -1, i;
		var setCheck = function (e, on) { var ck = e._ck; U.clear(ck); if (on) { ck.appendChild(icon('check')); } U.toggleClass(e, 'selected', on); };
		for (i = 0; i < options.length; i++) {
			var o = options[i];
			var e = U.el('div', o.header ? 'menu-item menu-header' : 'menu-item');
			var ck = U.el('span', 'menu-check'); e._ck = ck; e.appendChild(ck);
			e.appendChild(U.el('span', 'menu-label', o.label));
			if (o.sub) { e.appendChild(U.el('span', 'menu-sub', o.sub)); }
			if (!o.header) { setCheck(e, !!o.selected); }
			list.appendChild(e);
			els.push(e);
			if (o.selected && idx < 0 && !mo.multi) { idx = i; }
		}
		var step = function (from, d) {
			var j = from;
			for (var n = 0; n < els.length; n++) { j = (j + d + els.length) % els.length; if (!options[j].header) { return j; } }
			return from;
		};
		if (idx < 0) { idx = step(-1 + els.length, 1); }
		ov.appendChild(box);
		U.addClass(ov, 'on');
		var VISIBLE = 9, ITEM_H = 46;
		var paint = function () {
			for (var j = 0; j < els.length; j++) { U.toggleClass(els[j], 'focused', j === idx); }
			var top = Math.max(0, Math.min(idx - Math.floor(VISIBLE / 2), els.length - VISIBLE));
			list.style.top = (-top * ITEM_H) + 'px';
		};
		list.style.height = 'auto';
		view.style.height = (Math.min(options.length, VISIBLE) * ITEM_H) + 'px';
		box.style.height = (Math.min(options.length, VISIBLE) * ITEM_H + (title ? 56 : 0) + 20) + 'px';
		paint();
		var close = function () { U.removeClass(ov, 'on'); U.clear(ov); Ui.modal = null; };
		this.modal = {
			onKey: function (k) {
				if (k === 'UP') { idx = step(idx, -1); paint(); }
				else if (k === 'DOWN') { idx = step(idx, 1); paint(); }
				else if (k === 'ENTER') {
					if (mo.multi) {
						var opt = options[idx]; opt.selected = !opt.selected; setCheck(els[idx], opt.selected);
						if (mo.onToggle) { mo.onToggle(opt.value, opt.selected); }
					} else { close(); cb(options[idx].value); }
				}
				else if (k === 'BACK') { close(); if (mo.onClose) { mo.onClose(); } }
				return true;
			}
		};
	},

	/* Ленивая загрузка картинок: img с data-src */
	loadImg: function (img) {
		if (!img || img._loaded) { return; }
		var src = img.getAttribute('data-src');
		if (!src) { return; }
		img._loaded = true;
		img.onerror = function () { img.style.visibility = 'hidden'; };
		img.onload = function () { U.addClass(img, 'loaded'); };
		img.src = src;
	},
	unloadImg: function (img) {
		if (!img || !img._loaded) { return; }
		img._loaded = false;
		U.removeClass(img, 'loaded');
		img.removeAttribute('src');
	}
};
