/* «Соединение с сервером» как addServer jellyfin-web: «Узел» + подсказка, «Соединиться» / «Отменить» */
function ConnectScreen() { FormScreen.call(this); this.name = 'connect'; }
ConnectScreen.prototype = new FormScreen();
ConnectScreen.prototype.constructor = ConnectScreen;
ConnectScreen.prototype.create = function (root, params) {
	var self = this;
	params = params || {};
	var host = { input: true, label: S.LabelServerHost, help: S.LabelServerHostHelp, layouts: ['en'],
		value: Api.server || CONFIG.DEFAULT_SERVER || '', onDone: function () { self.tryConnect(host.value); } };
	FormScreen.prototype.create.call(this, root, {
		bare: true, noBack: !Api.server, heading: S.HeaderConnectToServer, headingLeft: true,
		schema: function () {
			return [host,
				{ button: true, label: S.Connect, fn: function () { self.tryConnect(host.value); } },
				{ button: true, secondary: true, label: S.ButtonCancel, fn: function () { if (Api.server) { Ui.replace(new LoginScreen()); } } }];
		}
	});
	if (params.error) { Ui.toast(params.error, 4000); }
};
ConnectScreen.prototype.tryConnect = function (v) {
	var server = Api.normalizeServer(v);
	if (!server) { return; }
	Ui.spinner(true);
	var raw = String(v).trim().replace(/\/+$/, '');
	if (!/^https?:\/\//i.test(raw)) { raw = 'http://' + raw; }
	var candidates = raw !== server ? [server, raw] : [server], i = 0;
	var next = function () {
		var s = candidates[i++];
		Api.publicInfo(s, function (err, info) {
			if (!err && info && info.Id) {
				Ui.spinner(false);
				Api.server = s;
				Platform.Storage.set('server', s);
				Platform.Storage.set('serverName', info.ServerName || '');
				Platform.Storage.set('serverVersion', info.Version || '');
				Ui.replace(new LoginScreen());
			} else if (i < candidates.length) { next(); }
			else { Ui.spinner(false); Ui.toast(S.connectFailed + ' (' + (err ? err.message : '?') + ')', 5000); }
		});
	};
	next();
};
