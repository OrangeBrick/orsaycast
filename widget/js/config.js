/* Настройки по умолчанию. Можно вшить адрес сервера, чтобы другу не пришлось его вводить пультом. */
var CONFIG = {
	APP_NAME: 'OrsayCast',
	APP_VERSION: '1.0.0',
	DEVICE_NAME: 'Samsung Orsay TV',
	// Например: 'http://192.168.1.10:8096' или 'https://jf.example.com'. Пусто — спросит при первом запуске.
	DEFAULT_SERVER: '',
	// Максимальный битрейт (бит/с) для транскода. Wi-Fi у F-серии слабый, 10-15 Мбит — разумно.
	DEFAULT_MAX_BITRATE: 12000000,
	PAGE_SIZE: 60,
	PROGRESS_INTERVAL_MS: 10000,
	DEBUG: false,
	// Адрес приёмника логов (подставляет установщик): http://<IP компьютера>/log. Пусто — логи никуда не шлются.
	LOG_URL: ''
};
