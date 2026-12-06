// Установщик Jellyfin для Samsung Orsay: один исполняемый файл без зависимостей.
//
// Открывает в браузере мастер (http://127.0.0.1:8780): адрес Jellyfin → сетевой интерфейс →
// инструкция для серии ТВ → «магазин» на порту 80, откуда телевизор под пользователем develop
// забирает widgetlist.xml и архив виджета. Виджет вшит в бинарник (go:embed), адрес сервера
// подставляется в config.js на лету.
package main

import (
	"archive/zip"
	"bytes"
	"context"
	"embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"
)

//go:embed all:widget
var widgetFS embed.FS

//go:embed ui.html
var uiHTML []byte

var appVersion = "1.0.4"

// ---------- состояние ----------

type Event struct {
	Time   string `json:"time"`
	Client string `json:"client"`
	Path   string `json:"path"`
	Kind   string `json:"kind"`
	Bytes  int    `json:"bytes,omitempty"`
}

type State struct {
	mu            sync.Mutex
	Running       bool    `json:"running"`
	IP            string  `json:"ip"`
	Port          int     `json:"port"`
	JellyfinURL   string  `json:"jellyfinUrl"`
	WidgetVersion string  `json:"widgetVersion"`
	ZipName       string  `json:"zipName"`
	ZipSize       int     `json:"zipSize"`
	ListRequested bool    `json:"listRequested"`
	ZipDownloaded bool    `json:"zipDownloaded"`
	Events        []Event `json:"events"`
	Logs          []Event `json:"logs"`
	StartError    string  `json:"startError,omitempty"`
	StartHint     string  `json:"startHint,omitempty"`
	srv           *http.Server
	logURL        string
	zip           []byte
	zipFor        string
}

var st = &State{Port: 80}

func (s *State) addEvent(e Event) {
	s.mu.Lock()
	defer s.mu.Unlock()
	e.Time = time.Now().Format("15:04:05")
	s.Events = append(s.Events, e)
	if len(s.Events) > 200 {
		s.Events = s.Events[len(s.Events)-200:]
	}
}

func (s *State) addLog(client, msg string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.Logs = append(s.Logs, Event{Time: time.Now().Format("15:04:05"), Client: client, Path: msg, Kind: "log"})
	if len(s.Logs) > 1000 {
		s.Logs = s.Logs[len(s.Logs)-1000:]
	}
}

func logHandler(w http.ResponseWriter, r *http.Request) {
	st.addLog(clientIP(r), r.URL.Query().Get("m"))
	// 1x1 gif
	w.Header().Set("Content-Type", "image/gif")
	w.Header().Set("Cache-Control", "no-store")
	w.Write([]byte("GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;"))
}

// ---------- сборка архива виджета ----------

var reVer = regexp.MustCompile(`<ver>([^<]+)</ver>`)
var reDefServer = regexp.MustCompile(`DEFAULT_SERVER: '[^']*'`)
var reLogURL = regexp.MustCompile(`LOG_URL: '[^']*'`)

func widgetVersion() string {
	b, err := widgetFS.ReadFile("widget/config.xml")
	if err != nil {
		return "0"
	}
	if m := reVer.FindSubmatch(b); m != nil {
		return string(m[1])
	}
	return "0"
}

func patchConfig(data []byte, jellyfinURL, logURL string) []byte {
	clean := func(v string) string { return strings.ReplaceAll(strings.TrimRight(v, "/"), "'", "") }
	if jellyfinURL != "" {
		data = reDefServer.ReplaceAll(data, []byte("DEFAULT_SERVER: '"+clean(jellyfinURL)+"'"))
	}
	if logURL != "" {
		data = reLogURL.ReplaceAll(data, []byte("LOG_URL: '"+clean(logURL)+"'"))
	}
	return data
}

func buildZip(jellyfinURL, logURL string) ([]byte, error) {
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	var files []string
	err := fs.WalkDir(widgetFS, "widget", func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !d.IsDir() {
			files = append(files, p)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	sort.Strings(files)
	for _, p := range files {
		data, err := widgetFS.ReadFile(p)
		if err != nil {
			return nil, err
		}
		rel := strings.TrimPrefix(p, "widget/")
		if rel == "js/config.js" {
			data = patchConfig(data, jellyfinURL, logURL)
		}
		w, err := zw.CreateHeader(&zip.FileHeader{Name: rel, Method: zip.Deflate, Modified: time.Now()})
		if err != nil {
			return nil, err
		}
		if _, err := w.Write(data); err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// ---------- сервер для телевизора (порт 80) ----------

func clientIP(r *http.Request) string {
	h, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return h
}

/* zip с текущим адресом Jellyfin (адрес можно менять, пока раздача работает) */
func currentZip() ([]byte, string) {
	st.mu.Lock()
	url, logURL, cached, cachedFor := st.JellyfinURL, st.logURL, st.zip, st.zipFor
	st.mu.Unlock()
	if cached != nil && cachedFor == url {
		return cached, "OrsayCast_" + widgetVersion() + ".zip"
	}
	data, err := buildZip(url, logURL)
	if err != nil {
		log.Println("zip:", err)
		return nil, ""
	}
	st.mu.Lock()
	st.zip, st.zipFor, st.ZipSize = data, url, len(data)
	st.mu.Unlock()
	return data, "OrsayCast_" + widgetVersion() + ".zip"
}

func tvHandler(w http.ResponseWriter, r *http.Request) {
	path := r.URL.Path
	zipData, zipName := currentZip()
	st.mu.Lock()
	ip, port := st.IP, st.Port
	st.mu.Unlock()
	switch {
	case path == "/log":
		logHandler(w, r)
		return
	case strings.EqualFold(path, "/widgetlist.xml"):
		host := r.Host
		if host == "" {
			host = ip
			if port != 80 {
				host = fmt.Sprintf("%s:%d", ip, port)
			}
		}
		body := fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8"?>
<rsp stat="ok">
<list>
<widget id="OrsayCast">
<title>OrsayCast</title>
<compression size="%d" type="zip"/>
<description>Jellyfin client for Samsung Orsay</description>
<download>http://%s/Widget/%s</download>
</widget>
</list>
</rsp>
`, len(zipData), host, zipName)
		w.Header().Set("Content-Type", "text/xml; charset=utf-8")
		io.WriteString(w, body)
		st.mu.Lock()
		st.ListRequested = true
		st.mu.Unlock()
		st.addEvent(Event{Client: clientIP(r), Path: path, Kind: "list"})
	case path == "/Widget/"+zipName:
		w.Header().Set("Content-Type", "application/zip")
		w.Header().Set("Content-Length", fmt.Sprint(len(zipData)))
		n, _ := w.Write(zipData)
		if n == len(zipData) {
			st.mu.Lock()
			st.ZipDownloaded = true
			st.mu.Unlock()
		}
		st.addEvent(Event{Client: clientIP(r), Path: path, Kind: "zip", Bytes: n})
	default:
		st.addEvent(Event{Client: clientIP(r), Path: path, Kind: "other"})
		http.NotFound(w, r)
	}
}

func startTV(ip, jellyfinURL string, port int, remoteLog bool) error {
	stopTV()
	logURL := ""
	if remoteLog {
		logURL = fmt.Sprintf("http://%s/log", ip)
		if port != 80 {
			logURL = fmt.Sprintf("http://%s:%d/log", ip, port)
		}
	}
	ln, err := net.Listen("tcp", fmt.Sprintf(":%d", port))
	if err != nil {
		return err
	}
	srv := &http.Server{Handler: http.HandlerFunc(tvHandler), ReadHeaderTimeout: 15 * time.Second}
	st.mu.Lock()
	st.Running, st.IP, st.Port, st.JellyfinURL, st.logURL = true, ip, port, jellyfinURL, logURL
	st.WidgetVersion, st.ZipName = widgetVersion(), "OrsayCast_"+widgetVersion()+".zip"
	st.ListRequested, st.ZipDownloaded, st.Events, st.zip = false, false, nil, nil
	st.StartError, st.StartHint = "", ""
	st.srv = srv
	st.mu.Unlock()
	go func() {
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Println("tv server:", err)
		}
	}()
	log.Printf("Serving the app for the TV: http://%s:%d/widgetlist.xml", ip, port)
	return nil
}

/* ошибка открытия порта → подсказка для интерфейса */
func startHint(err error) string {
	msg := err.Error()
	if strings.Contains(msg, "permission") || strings.Contains(msg, "access") {
		return "perm"
	}
	if strings.Contains(msg, "in use") || strings.Contains(msg, "Only one usage") {
		return "busy"
	}
	return ""
}

/* запуск раздачи в режиме мастера: ошибку не роняем, а показываем на странице */
func autoStart(ip string, port int) {
	if err := startTV(ip, "", port, false); err != nil {
		st.mu.Lock()
		st.StartError, st.StartHint, st.IP, st.Port = err.Error(), startHint(err), ip, port
		st.mu.Unlock()
		log.Println("port", port, ":", err)
	}
}

func stopTV() {
	st.mu.Lock()
	srv := st.srv
	st.srv = nil
	st.Running = false
	st.mu.Unlock()
	if srv != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		srv.Shutdown(ctx)
	}
}

// ---------- сеть ----------

type Iface struct {
	Name string `json:"name"`
	IP   string `json:"ip"`
}

func interfaces() []Iface {
	var out []Iface
	ifs, _ := net.Interfaces()
	for _, i := range ifs {
		if i.Flags&net.FlagUp == 0 || i.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, _ := i.Addrs()
		for _, a := range addrs {
			ipn, ok := a.(*net.IPNet)
			if !ok || ipn.IP.To4() == nil || ipn.IP.IsLinkLocalUnicast() {
				continue
			}
			out = append(out, Iface{Name: i.Name, IP: ipn.IP.String()})
		}
	}
	// приватные сети вперёд
	sort.SliceStable(out, func(a, b int) bool {
		return net.ParseIP(out[a].IP).IsPrivate() && !net.ParseIP(out[b].IP).IsPrivate()
	})
	return out
}

// ---------- проверка Jellyfin ----------

type ServerInfo struct {
	OK      bool   `json:"ok"`
	URL     string `json:"url"`
	Name    string `json:"name"`
	Version string `json:"version"`
	Error   string `json:"error,omitempty"`
	Warning string `json:"warning,omitempty"`
}

func normalizeURL(s string) []string {
	s = strings.TrimRight(strings.TrimSpace(s), "/")
	if s == "" {
		return nil
	}
	if !strings.HasPrefix(strings.ToLower(s), "http://") && !strings.HasPrefix(strings.ToLower(s), "https://") {
		host := s
		if !strings.Contains(strings.SplitN(host, "/", 2)[0], ":") {
			return []string{"http://" + s + ":8096", "http://" + s}
		}
		return []string{"http://" + s}
	}
	return []string{s}
}

func checkServer(raw string) ServerInfo {
	cands := normalizeURL(raw)
	if len(cands) == 0 {
		return ServerInfo{Error: "empty"}
	}
	client := &http.Client{Timeout: 6 * time.Second}
	var lastErr string
	for _, u := range cands {
		resp, err := client.Get(u + "/System/Info/Public")
		if err != nil {
			if lastErr == "" {
				lastErr = err.Error() // показываем ошибку самого вероятного варианта (порт 8096)
			}
			continue
		}
		var info struct {
			ServerName string
			Version    string
			Id         string
		}
		err = json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&info)
		resp.Body.Close()
		if err != nil || info.Id == "" {
			if lastErr == "" {
				lastErr = fmt.Sprintf("notjellyfin:HTTP %d", resp.StatusCode)
			}
			continue
		}
		si := ServerInfo{OK: true, URL: u, Name: info.ServerName, Version: info.Version}
		if strings.HasPrefix(strings.ToLower(u), "https://") {
			si.Warning = "https"
		}
		if !strings.HasPrefix(info.Version, "12.") && !strings.HasPrefix(info.Version, "13.") {
			si.Warning = "version"
		}
		return si
	}
	return ServerInfo{Error: lastErr}
}

// ---------- UI-сервер (127.0.0.1) ----------

func writeJSON(w http.ResponseWriter, v interface{}) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	json.NewEncoder(w).Encode(v)
}

func onlyLocal(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ip := net.ParseIP(clientIP(r))
		if ip == nil || !ip.IsLoopback() {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		h(w, r)
	}
}

func uiMux() *http.ServeMux {
	m := http.NewServeMux()
	m.HandleFunc("/", onlyLocal(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Write(uiHTML)
	}))
	m.HandleFunc("/logo.png", func(w http.ResponseWriter, r *http.Request) {
		b, _ := widgetFS.ReadFile("widget/img/orsaycast-banner.png")
		w.Header().Set("Content-Type", "image/png")
		w.Write(b)
	})
	m.HandleFunc("/api/info", onlyLocal(func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, map[string]interface{}{
			"version": appVersion, "widgetVersion": widgetVersion(), "os": runtime.GOOS,
			"interfaces": interfaces(), "port": st.Port,
		})
	}))
	m.HandleFunc("/api/check", onlyLocal(func(w http.ResponseWriter, r *http.Request) {
		var req struct{ URL string }
		json.NewDecoder(r.Body).Decode(&req)
		writeJSON(w, checkServer(req.URL))
	}))
	// адрес Jellyfin / IP меняются на лету: zip пересоберётся при следующем запросе телевизора
	m.HandleFunc("/api/config", onlyLocal(func(w http.ResponseWriter, r *http.Request) {
		var req struct{ IP, URL string }
		json.NewDecoder(r.Body).Decode(&req)
		st.mu.Lock()
		st.JellyfinURL = req.URL
		if req.IP != "" {
			st.IP = req.IP
		}
		st.mu.Unlock()
		writeJSON(w, map[string]bool{"ok": true})
	}))
	// повторить запуск раздачи (порт был занят / не хватало прав)
	m.HandleFunc("/api/retry", onlyLocal(func(w http.ResponseWriter, r *http.Request) {
		st.mu.Lock()
		ip, port, url := st.IP, st.Port, st.JellyfinURL
		st.mu.Unlock()
		autoStart(ip, port)
		st.mu.Lock()
		st.JellyfinURL = url
		st.mu.Unlock()
		writeJSON(w, map[string]bool{"ok": true})
	}))
	m.HandleFunc("/api/status", onlyLocal(func(w http.ResponseWriter, r *http.Request) {
		st.mu.Lock()
		defer st.mu.Unlock()
		writeJSON(w, st)
	}))
	m.HandleFunc("/api/scan", onlyLocal(func(w http.ResponseWriter, r *http.Request) {
		var req struct{ IP string }
		json.NewDecoder(r.Body).Decode(&req)
		writeJSON(w, scanTVs(req.IP))
	}))
	m.HandleFunc("/api/download", onlyLocal(func(w http.ResponseWriter, r *http.Request) {
		data, err := buildZip(r.URL.Query().Get("url"), "")
		if err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		w.Header().Set("Content-Type", "application/zip")
		w.Header().Set("Content-Disposition", "attachment; filename=OrsayCast_"+widgetVersion()+".zip")
		w.Write(data)
	}))
	m.HandleFunc("/api/quit", onlyLocal(func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, map[string]bool{"ok": true})
		go func() { time.Sleep(300 * time.Millisecond); stopTV(); os.Exit(0) }()
	}))
	return m
}

func openBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	cmd.Start()
}

func main() {
	uiPort := flag.Int("ui", 8780, "installer page port (localhost only)")
	tvPort := flag.Int("port", 80, "port for the TV (Orsay always uses 80)")
	noBrowser := flag.Bool("no-browser", false, "do not open the browser")
	headless := flag.String("serve", "", "no page: serve the app right away; value = Jellyfin address ('-' to ask on the TV)")
	ip := flag.String("ip", "", "this computer's IP for -serve (default: first private address)")
	flag.Parse()
	st.Port = *tvPort

	fmt.Printf("OrsayCast Installer %s (app %s)\n", appVersion, widgetVersion())
	firstIP := *ip
	if firstIP == "" {
		if ifs := interfaces(); len(ifs) > 0 {
			firstIP = ifs[0].IP
		}
	}

	if *headless != "" {
		u := *headless
		if u == "-" {
			u = ""
		}
		if err := startTV(firstIP, u, *tvPort, true); err != nil {
			fmt.Println("Cannot open port:", err)
			os.Exit(1)
		}
		fmt.Printf("On the TV, set IP Setting to: %s\nApp logs from the TV are printed here.\n", firstIP)
		last := 0
		for {
			time.Sleep(time.Second)
			st.mu.Lock()
			if last > len(st.Logs) {
				last = len(st.Logs)
			}
			for ; last < len(st.Logs); last++ {
				fmt.Printf("%s %s  %s\n", st.Logs[last].Time, st.Logs[last].Client, st.Logs[last].Path)
			}
			st.mu.Unlock()
		}
	}

	addr := fmt.Sprintf("127.0.0.1:%d", *uiPort)
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		// Уже запущен другой установщик (часто — прошлая версия, свёрнутая в окне). Он держит порт 80 и раздаёт
		// телевизору старое приложение, поэтому просим его закрыться и занимаем его место.
		fmt.Println("Another installer is running, asking it to quit...")
		c := &http.Client{Timeout: 3 * time.Second}
		if resp, e := c.Post("http://"+addr+"/api/quit", "application/json", nil); e == nil {
			resp.Body.Close()
		}
		for i := 0; i < 25 && err != nil; i++ {
			time.Sleep(200 * time.Millisecond)
			ln, err = net.Listen("tcp", addr)
		}
	}
	if err != nil {
		fmt.Println("The installer is already running:", err)
		if !*noBrowser {
			openBrowser("http://" + addr + "/")
		}
		time.Sleep(2 * time.Second)
		os.Exit(1)
	}
	// раздача для телевизора стартует сразу — на странице ничего нажимать не нужно
	autoStart(firstIP, *tvPort)
	url := "http://" + addr + "/"
	fmt.Println("Installer page:", url)
	fmt.Println("Keep this window open until the TV has installed the app.")
	if !*noBrowser {
		go func() { time.Sleep(400 * time.Millisecond); openBrowser(url) }()
	}
	log.Fatal(http.Serve(ln, uiMux()))
}
