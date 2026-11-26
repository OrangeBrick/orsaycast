/*
 * Вход как loginPage jellyfin-web 12.4 (TV): шапка с логотипом, «Выполнить вход», карточки пользователей,
 * кнопки во всю ширину: «Войти вручную», «Использовать быстрое подключение», «Напомнить пароль» (+ «Выбрать сервер» —
 * у ТВ-клиента сервер не «свой», как у веба, поэтому выбор сервера тоже здесь).
 * Ручной вход — форма: Пользователь, Пароль, «Запомнить», «Войти» / «Отменить» / «Использовать быстрое подключение».
 */
function LoginScreen() { this.name = 'login'; this.qcTimer = null; this.fi = 0; }

LoginScreen.prototype.create = function (root, params) {
	var self = this;
	this.root = root;
	this.page = new Page(root);
	this.header = Header.create(this.page.inner, { bare: true });
	this.box = U.el('div', 'prefsPage standaloneForm');
	this.page.inner.appendChild(this.box);
	Ui.spinner(true);
	var pending = 2;
	this.users = []; this.qcEnabled = false;
	var done = function () {
		if (--pending) { return; }
		Ui.spinner(false);
		if (params && params.qc && self.qcEnabled) { self.showUsers(); self.showQc(); } else { self.showUsers(); }
	};
	Api.token = '';
	Api.publicUsers(function (err, list) { self.users = err ? [] : (list || []); done(); });
	Api.quickConnectEnabled(function (err, en) { self.qcEnabled = !err && (en === true || en === 'true'); done(); });
};

LoginScreen.prototype.showUsers = function () {
	var self = this, box = this.box;
	this.stopQc();
	this.mode = 'users';
	U.clear(box);
	box.appendChild(U.el('h1', 'sectionTitle formHeading', S.pleaseSignIn));
	this.focus = [];
	if (this.users.length) {
		var row = U.el('div', 'manualLoginForm-users');
		box.appendChild(row);
		this.users.forEach(function (u) {
			var c = Cards.make({ Id: u.Id, Name: u.Name, Type: 'Person' }, 'square', {
				noSecondary: true, cardW: 199,
				imageUrl: u.PrimaryImageTag ? Api.server + '/Users/' + u.Id + '/Images/Primary?fillHeight=164&fillWidth=164&quality=90&tag=' + u.PrimaryImageTag : ''
			});
			c.style.position = 'relative';
			c.style.display = 'inline-block';
			row.appendChild(c);
			Ui.loadImg(c._img);
			self.focus.push({ el: c, fn: function () { self.loginUser(u.Name); } });
		});
	}
	var addBtn = function (label, fn) {
		var b = U.el('div', 'raised emby-button block formButton', label);
		box.appendChild(b);
		self.focus.push({ el: b, fn: fn, btn: true });
	};
	addBtn(S.manualLogin, function () { self.showManual(''); });
	if (this.qcEnabled) { addBtn(S.ButtonUseQuickConnect, function () { self.showQc(); }); }
	addBtn(S.ButtonForgotPassword, function () { self.showForgot(); });
	addBtn(S.SelectServer, function () { Ui.replace(new ConnectScreen()); });
	this.fi = 0;
	this.paint();
};

LoginScreen.prototype.paint = function () {
	for (var i = 0; i < this.focus.length; i++) { U.toggleClass(this.focus[i].el, 'focused', i === this.fi); }
	if (this.focus[this.fi]) { this.page.reveal(this.focus[this.fi].el); }
};

LoginScreen.prototype.loginUser = function (name) {
	var self = this;
	Ui.spinner(true);
	// пользователь без пароля входит сразу, иначе — форма с подставленным именем
	Api.login(name, '', function (err) {
		Ui.spinner(false);
		if (!err) { App.onLoggedIn(); return; }
		self.showManual(name);
	});
};

/* Ручной вход — форма как manualLoginForm */
LoginScreen.prototype.showManual = function (name) {
	var self = this;
	this.stopQc();
	var user = { input: true, label: S.LabelUser, value: name || '' };
	var pass = { input: true, mask: true, label: S.LabelPassword };
	var remember = true;
	var submit = function () {
		if (!user.value) { return; }
		Ui.spinner(true);
		Api.login(user.value, pass.value, function (err) {
			Ui.spinner(false);
			if (err) { Ui.toast(err.status === 401 ? S.invalidUser : S.connectFailed, 4000); return; }
			App.onLoggedIn();
		}, remember);
	};
	pass.onDone = submit;
	var form = new FormScreen();
	Ui.replace(form, {
		bare: true, noBack: true, heading: S.pleaseSignIn,
		onBack: function () { Ui.replace(new LoginScreen()); },
		schema: function () {
			var list = [user, pass,
				{ check: true, label: S.RememberMe, get: function () { return remember; }, set: function (v) { remember = v; } },
				{ button: true, label: S.ButtonSignIn, fn: submit },
				{ button: true, secondary: true, label: S.ButtonCancel, fn: function () { Ui.replace(new LoginScreen()); } }];
			if (self.qcEnabled) { list.push({ button: true, secondary: true, label: S.ButtonUseQuickConnect, fn: function () { Ui.replace(new LoginScreen(), { qc: true }); } }); }
			list.push({ button: true, secondary: true, label: S.ButtonForgotPassword, fn: function () { new LoginScreen().forgot(); } });
			return list;
		}
	});
	// пароль сразу в фокусе, если имя уже известно
	if (name) { form.idx = 1; form.paint(); }
};

/* Быстрое подключение: «Введите код {0} для входа» + большой код, опрос раз в 3 с */
LoginScreen.prototype.showQc = function () {
	var self = this, box = this.box;
	this.mode = 'qc';
	U.clear(box);
	box.appendChild(U.el('h1', 'sectionTitle formHeading', S.QuickConnect));
	var hint = U.el('div', 'quickConnectHint', S.quickConnectHint);
	var code = U.el('div', 'quickConnectCode', '······');
	box.appendChild(code);
	box.appendChild(hint);
	this.focus = [];
	var b = U.el('div', 'raised emby-button block formButton', S.ButtonCancel);
	box.appendChild(b);
	this.focus.push({ el: b, fn: function () { self.showUsers(); }, btn: true });
	this.fi = 0; this.paint();
	Ui.spinner(true);
	Api.quickConnectInitiate(function (err, res) {
		Ui.spinner(false);
		if (err || !res || !res.Secret) { Ui.toast(S.quickConnectOff, 4000); self.showUsers(); return; }
		U.text(code, res.Code);
		U.text(hint, fmt(S.QuickConnectAuthorizeCode, res.Code));
		var poll = function () {
			Api.quickConnectCheck(res.Secret, function (e2, st) {
				if (self.mode !== 'qc') { return; }
				if (!e2 && st && st.Authenticated) {
					Api.quickConnectAuth(res.Secret, function (e3) {
						if (e3) { Ui.error(e3); self.showUsers(); return; }
						App.onLoggedIn();
					});
					return;
				}
				self.qcTimer = setTimeout(poll, 3000);
			});
		};
		self.qcTimer = setTimeout(poll, 3000);
	});
};

/* «Напомнить пароль» как forgotpassword веба: имя → сервер создаёт файл с PIN → ввод PIN → пароль сброшен на PIN */
LoginScreen.prototype.showForgot = function () { this.forgot(); };
LoginScreen.prototype.forgot = function () {
	var name = { input: true, label: S.LabelUser, help: S.LabelForgotPasswordUsernameHelp };
	Ui.replace(new FormScreen(), {
		bare: true, noBack: true, heading: S.ButtonForgotPassword,
		onBack: function () { Ui.replace(new LoginScreen()); },
		schema: function () {
			return [name,
				{ button: true, label: S.ButtonSubmit, fn: function () {
					Api.post('/Users/ForgotPassword', null, { EnteredUsername: name.value || '' }, function (err, r) {
						if (err) { Ui.error(err); return; }
						if (r && r.Action === 'PinCode') { LoginScreen.forgotPin(r.PinFile); return; }
						Ui.toast(r && r.Action === 'InNetworkRequired' ? S.MessageForgotPasswordInNetworkRequired : S.MessageContactAdminToResetPassword, 6000);
					});
				} },
				{ button: true, secondary: true, label: S.ButtonCancel, fn: function () { Ui.replace(new LoginScreen()); } }];
		}
	});
};
LoginScreen.forgotPin = function (file) {
	var pin = { input: true, label: S.LabelPasswordRecoveryPinCode, layouts: ['en'] };
	Ui.replace(new FormScreen(), {
		bare: true, noBack: true, heading: S.HeaderPasswordReset,
		onBack: function () { Ui.replace(new LoginScreen()); },
		schema: function () {
			return [{ text: S.MessageForgotPasswordFileCreated + ' ' + (file || '') }, pin,
				{ button: true, label: S.ButtonSubmit, fn: function () {
					Api.post('/Users/ForgotPassword/Pin', null, { Pin: pin.value || '' }, function (err, r) {
						if (err || !r || !r.Success) { Ui.toast(S.MessageInvalidForgotPasswordPin, 5000); return; }
						Ui.toast(S.MessagePasswordResetForUsers + ' ' + (r.UsersReset || []).join(', '), 8000);
						Ui.replace(new LoginScreen());
					});
				} },
				{ button: true, secondary: true, label: S.ButtonCancel, fn: function () { Ui.replace(new LoginScreen()); } }];
		}
	});
};

LoginScreen.prototype.stopQc = function () { if (this.qcTimer) { clearTimeout(this.qcTimer); this.qcTimer = null; } };
LoginScreen.prototype.destroy = function () { this.stopQc(); this.mode = 'gone'; };

LoginScreen.prototype.onKey = function (k) {
	if (!this.focus) { return k !== 'BACK'; }
	if (this.mode === 'qc' && k === 'BACK') { this.showUsers(); return true; }
	var cur = this.focus[this.fi];
	if (k === 'LEFT' && this.fi > 0 && !cur.btn) { this.fi--; }
	else if (k === 'RIGHT' && this.fi < this.focus.length - 1 && !cur.btn && !this.focus[this.fi + 1].btn) { this.fi++; }
	else if (k === 'DOWN' && this.fi < this.focus.length - 1) {
		if (!cur.btn) { while (this.fi < this.focus.length - 1 && !this.focus[this.fi].btn) { this.fi++; } } else { this.fi++; }
	}
	else if (k === 'UP' && this.fi > 0) {
		if (cur.btn && !this.focus[this.fi - 1].btn) { this.fi = 0; } else { this.fi--; }
	}
	else if (k === 'ENTER') { cur.fn(); return true; }
	else if (k === 'BACK') { return false; }
	this.paint();
	return true;
};
