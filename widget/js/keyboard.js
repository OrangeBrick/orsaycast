/*
 * Экранная клавиатура для пульта. Цифры можно вводить кнопками пульта, на ПК — с клавиатуры.
 * Keyboard.create(container, {value, mask, layout, noField, onChange, onDone}) -> {onKey(k): bool, value(), setValue(v), refit()}
 * onKey возвращает false, если фокус надо отдать наружу (UP с верхнего ряда).
 */
var Keyboard = {
	// Каждая раскладка — прямоугольник (все ряды одной длины), иначе ряды центрируются «лесенкой»
	LAYOUTS: {
		en: ['1234567890', 'qwertyuiop', 'asdfghjkl-', 'zxcvbnm_.@'],
		ru: ['1234567890-_', 'йцукенгшщзхъ', 'фывапролджэё', 'ячсмитьбю.,@'],
		uk: ['1234567890-_', 'йцукенгшщзхї', 'фівапролджєґ', "ячсмитьбю'.@"],
		el: ['1234567890-_', 'ςερτυθιοπάέή', 'ασδφγηξκλίόύ', 'ζχψωβνμώϊϋ.@'],
		// латиница с диакритикой: немецкий, польский, чешский, венгерский, балтийские, турецкий, румынский, скандинавские…
		acc: ['àáâäãåāăąæçć', 'čďđèéêëēėęěğ', 'ìíîïīįıķļľłñ', 'ńňņòóôöõøőœģ', 'řśšşșťțùúûüū', 'ůűųýÿźżžßþðŵ'],
		// кириллица других языков: белорусский, сербский, македонский, казахский
		cyx: ['1234567890-_', 'ёъіїєґўђјљњћ', 'џѓѕќәғқңөұүһ'],
		sym: ['1234567890', ':/.-_@#?&=', '!$%*()+,;~', '\'"[]{}<>|^']
	},
	// подпись кнопки переключения — какая раскладка будет следующей
	NAMES: { en: 'ABC', ru: 'АБВ', uk: 'АБВ', el: 'ΑΒΓ', acc: 'ÀÉÎ', cyx: 'ЂЉЋ' },

	/* Набор раскладок под язык интерфейса (первая — основная) */
	layoutsFor: function (lang) {
		var b = String(lang || 'en-us').split('-')[0];
		if (b === 'ru' || b === 'bg') { return ['ru', 'en']; }
		if (b === 'uk') { return ['uk', 'en']; }
		if (b === 'be' || b === 'sr' || b === 'mk' || b === 'kk') { return ['ru', 'cyx', 'en']; }
		if (b === 'el') { return ['el', 'en']; }
		if (b === 'en' || b === 'pr' || b === 'vi' || b === 'id' || b === 'ms' || b === 'fil') { return ['en']; }
		return ['en', 'acc'];
	},

	create: function (container, o) {
		o = o || {};
		// o.layouts — свой набор раскладок (адрес сервера — только латиница), иначе по языку интерфейса
		var cycle = o.layouts || Keyboard.layoutsFor(window.Lang && Lang.current);
		var value = o.value || '', layout = o.layout && Keyboard.LAYOUTS[o.layout] ? o.layout : cycle[0], shift = false;
		var root = U.el('div', 'kb');
		var field = U.el('div', 'kb-field');
		var fieldText = U.el('span', 'kb-text');
		var caret = U.el('span', 'kb-caret');
		field.appendChild(fieldText); field.appendChild(caret);
		// noField: текст показывает сама страница (поиск — поле как в jellyfin-web, клавиатура — панелью снизу)
		if (!o.noField) { root.appendChild(field); }
		var keysEl = U.el('div', 'kb-keys');
		root.appendChild(keysEl);
		container.appendChild(root);

		var rows = [], r = 1, c = 0, lastLayout = layout;
		function nextLayout() {
			var cur = layout === 'sym' ? lastLayout : layout;
			for (var q = 0; q < cycle.length; q++) { if (cycle[q] === cur) { return cycle[(q + 1) % cycle.length]; } }
			return cycle[0];
		}

		var ACTIONS = [
			{ id: 'shift', icon: 'keyboard_capslock' }, { id: 'lang', label: '' }, { id: 'sym', label: '123/#' },
			{ id: 'space', label: S.kbSpace, wide: true }, { id: 'bs', icon: 'backspace' }, { id: 'clear', label: S.kbClear },
			{ id: 'done', label: o.doneLabel || S.kbDone, accent: true }
		];

		function paintField() {
			var shown = o.mask ? new Array(value.length + 1).join('•') : value;
			U.text(fieldText, shown || '');
			U.toggleClass(field, 'placeholder', !value);
			if (!value && o.placeholder) { U.text(fieldText, o.placeholder); }
		}

		function build() {
			U.clear(keysEl);
			rows = [];
			var lines = Keyboard.LAYOUTS[layout], i, j, row, k;
			for (i = 0; i < lines.length; i++) {
				row = U.el('div', 'kb-row');
				var keys = [];
				for (j = 0; j < lines[i].length; j++) {
					var ch = lines[i].charAt(j);
					if (shift) { ch = ch.toUpperCase(); }
					k = U.el('div', 'kb-key', ch);
					k._ch = ch;
					row.appendChild(k); keys.push(k);
				}
				keysEl.appendChild(row);
				rows.push(keys);
			}
			row = U.el('div', 'kb-row kb-actions');
			var acts = [];
			for (i = 0; i < ACTIONS.length; i++) {
				var a = ACTIONS[i];
				if (a.id === 'lang') {
					if (cycle.length < 2) { continue; }
					a.label = Keyboard.NAMES[nextLayout()] || 'ABC';
				}
				if (a.id === 'sym') { a.label = layout === 'sym' ? (Keyboard.NAMES[lastLayout] || 'ABC') : '123/#'; }
				// символы ⇧/⌫ есть не во всех шрифтах ТВ — рисуем иконками Material
				k = U.el('div', 'kb-key kb-act' + (a.wide ? ' wide' : '') + (a.accent ? ' accent' : '') + (a.id === 'shift' && shift ? ' on' : ''), a.icon ? null : a.label);
				if (a.icon) { k.appendChild(icon(a.icon, 'kb-icon')); }
				k._act = a.id;
				row.appendChild(k); acts.push(k);
			}
			keysEl.appendChild(row);
			rows.push(acts);
			fitActions(rows[1], acts);
			if (r >= rows.length) { r = rows.length - 1; }
			if (c >= rows[r].length) { c = rows[r].length - 1; }
			paint();
		}

		// Ряд действий растягиваем/сжимаем за счёт «Пробела», чтобы он был ровно шириной буквенной сетки.
		// Пока экран скрыт (offsetWidth = 0), ширины не трогаем.
		function rowWidth(keys) {
			if (!keys.length) { return 0; }
			var a = keys[0], b = keys[keys.length - 1];
			return b.offsetLeft + b.offsetWidth - a.offsetLeft;
		}
		function fitActions(gridKeys, acts) {
			var space = null, i;
			for (i = 0; i < acts.length; i++) { if (acts[i]._act === 'space') { space = acts[i]; } }
			var full = rowWidth(gridKeys), cur = rowWidth(acts);
			if (!space || !full || !cur) { return; }
			var w = space.offsetWidth + (full - cur);
			space.style.minWidth = '0';
			space.style.width = Math.max(80, w - 24) + 'px'; // 24 = padding .kb-act (12 + 12)
		}

		var focused = true;
		function paint() {
			for (var i = 0; i < rows.length; i++) {
				for (var j = 0; j < rows[i].length; j++) { U.toggleClass(rows[i][j], 'focused', focused && i === r && j === c); }
			}
			U.toggleClass(field, 'active', focused);
		}

		function nearest(fromRow, toRow) {
			var src = rows[fromRow][c];
			var x = src.offsetLeft + src.offsetWidth / 2, best = 0, bd = 1e9;
			for (var j = 0; j < rows[toRow].length; j++) {
				var e = rows[toRow][j], d = Math.abs(e.offsetLeft + e.offsetWidth / 2 - x);
				if (d < bd) { bd = d; best = j; }
			}
			return best;
		}

		function type(ch) {
			if (o.maxLength && value.length >= o.maxLength) { return; }
			value += ch;
			if (shift) { shift = false; build(); }
			paintField();
			if (o.onChange) { o.onChange(value); }
		}

		function press() {
			var k = rows[r][c];
			if (k._ch !== undefined) { type(k._ch); return; }
			switch (k._act) {
				case 'shift': shift = !shift; build(); break;
				case 'lang': layout = nextLayout(); lastLayout = layout; build(); break;
				case 'sym':
					if (layout === 'sym') { layout = lastLayout; } else { lastLayout = layout; layout = 'sym'; }
					build(); break;
				case 'space': type(' '); break;
				case 'bs': value = value.substr(0, value.length - 1); paintField(); if (o.onChange) { o.onChange(value); } break;
				case 'clear': value = ''; paintField(); if (o.onChange) { o.onChange(value); } break;
				case 'done': if (o.onDone) { o.onDone(value); } break;
			}
		}

		build();
		paintField();

		return {
			root: root,
			value: function () { return value; },
			setValue: function (v) { value = v || ''; paintField(); },
			focus: function (on) { focused = on; paint(); },
			// пересчитать ширину ряда действий (если клавиатура строилась скрытой)
			refit: function () { fitActions(rows[1], rows[rows.length - 1]); },
			onKey: function (key) {
				if (key.indexOf('CHAR:') === 0) { type(key.substr(5)); return true; }
				if (key === 'SPACE') { type(' '); return true; }
				if (/^[0-9]$/.test(key)) { type(key); return true; }
				switch (key) {
					case 'LEFT': c = (c - 1 + rows[r].length) % rows[r].length; paint(); return true;
					case 'RIGHT': c = (c + 1) % rows[r].length; paint(); return true;
					case 'UP':
						if (r === 0) { return false; }
						c = nearest(r, r - 1); r--; paint(); return true;
					case 'DOWN':
						if (r === rows.length - 1) { return false; }
						c = nearest(r, r + 1); r++; paint(); return true;
					case 'ENTER': press(); return true;
					case 'RED': value = value.substr(0, value.length - 1); paintField(); if (o.onChange) { o.onChange(value); } return true;
					case 'GREEN': if (o.onDone) { o.onDone(value); } return true;
				}
				return false;
			}
		};
	}
};
