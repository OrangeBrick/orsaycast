package main

// Поиск телевизоров Samsung в локальной сети: SSDP (UPnP M-SEARCH) + проверка портов
// пульта (55000, 7676, 8001), как в установщике TemaSM / Jellyfin2Samsung.

import (
	"bufio"
	"encoding/xml"
	"fmt"
	"io"
	"net"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

type TV struct {
	IP     string `json:"ip"`
	Name   string `json:"name"`
	Model  string `json:"model"`
	Series string `json:"series"`
	Via    string `json:"via"`
}

var reModel = regexp.MustCompile(`(?i)\b(U[AEKN]|PS|PE|LE|UN)\d{2}([CDEFHJK])[A-Z]?\d{3,5}[A-Z0-9]*\b`)

func seriesOf(s string) string {
	if m := reModel.FindStringSubmatch(s); m != nil {
		return strings.ToUpper(m[2])
	}
	return ""
}

type upnpDesc struct {
	Device struct {
		FriendlyName string `xml:"friendlyName"`
		Manufacturer string `xml:"manufacturer"`
		ModelName    string `xml:"modelName"`
		ModelNumber  string `xml:"modelNumber"`
		ModelDesc    string `xml:"modelDescription"`
	} `xml:"device"`
}

func describe(location string) (upnpDesc, bool) {
	var d upnpDesc
	c := &http.Client{Timeout: 2 * time.Second}
	resp, err := c.Get(location)
	if err != nil {
		return d, false
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 256<<10))
	if xml.Unmarshal(b, &d) != nil {
		return d, false
	}
	return d, true
}

func ssdp(localIP string, wait time.Duration) map[string]*TV {
	found := map[string]*TV{}
	laddr := &net.UDPAddr{IP: net.ParseIP(localIP)}
	if localIP == "" {
		laddr = nil
	}
	conn, err := net.ListenUDP("udp4", laddr)
	if err != nil {
		return found
	}
	defer conn.Close()
	dst := &net.UDPAddr{IP: net.IPv4(239, 255, 255, 250), Port: 1900}
	for _, stv := range []string{"ssdp:all", "urn:samsung.com:device:RemoteControlReceiver:1", "urn:schemas-upnp-org:device:MediaRenderer:1"} {
		msg := "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: " + stv + "\r\n\r\n"
		conn.WriteToUDP([]byte(msg), dst)
	}
	locations := map[string]string{}
	conn.SetReadDeadline(time.Now().Add(wait))
	buf := make([]byte, 4096)
	for {
		n, from, err := conn.ReadFromUDP(buf)
		if err != nil {
			break
		}
		resp := string(buf[:n])
		low := strings.ToLower(resp)
		if !(strings.Contains(low, "samsung") || strings.Contains(low, "sec_hhp") || strings.Contains(low, "allshare")) {
			continue
		}
		ip := from.IP.String()
		if _, ok := found[ip]; !ok {
			found[ip] = &TV{IP: ip, Via: "ssdp"}
		}
		sc := bufio.NewScanner(strings.NewReader(resp))
		for sc.Scan() {
			l := sc.Text()
			if i := strings.IndexByte(l, ':'); i > 0 && strings.EqualFold(strings.TrimSpace(l[:i]), "location") {
				locations[ip+"|"+strings.TrimSpace(l[i+1:])] = ip
			}
		}
	}
	var wg sync.WaitGroup
	var mu sync.Mutex
	for key, ip := range locations {
		loc := key[len(ip)+1:]
		wg.Add(1)
		go func(ip, loc string) {
			defer wg.Done()
			d, ok := describe(loc)
			if !ok {
				return
			}
			mu.Lock()
			defer mu.Unlock()
			tv := found[ip]
			for _, s := range []string{d.Device.ModelName, d.Device.ModelNumber, d.Device.FriendlyName, d.Device.ModelDesc} {
				if tv.Series == "" {
					if se := seriesOf(s); se != "" {
						tv.Series = se
						tv.Model = reModel.FindString(s)
					}
				}
			}
			if tv.Name == "" || strings.Contains(strings.ToLower(tv.Name), "allshare") {
				if d.Device.FriendlyName != "" {
					tv.Name = d.Device.FriendlyName
				}
			}
		}(ip, loc)
	}
	wg.Wait()
	return found
}

func portScan(localIP string, found map[string]*TV) {
	ip := net.ParseIP(localIP).To4()
	if ip == nil {
		return
	}
	var wg sync.WaitGroup
	var mu sync.Mutex
	sem := make(chan struct{}, 64)
	for h := 1; h < 255; h++ {
		target := fmt.Sprintf("%d.%d.%d.%d", ip[0], ip[1], ip[2], h)
		if target == localIP {
			continue
		}
		wg.Add(1)
		go func(t string) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			for _, p := range []int{55000, 7676} {
				c, err := net.DialTimeout("tcp", fmt.Sprintf("%s:%d", t, p), 700*time.Millisecond)
				if err == nil {
					c.Close()
					mu.Lock()
					if _, ok := found[t]; !ok {
						found[t] = &TV{IP: t, Name: "Samsung TV", Via: fmt.Sprintf("port %d", p)}
					}
					mu.Unlock()
					return
				}
			}
		}(target)
	}
	wg.Wait()
}

func scanTVs(localIP string) []TV {
	found := ssdp(localIP, 3*time.Second)
	portScan(localIP, found)
	out := make([]TV, 0, len(found))
	for _, tv := range found {
		if tv.Name == "" {
			tv.Name = "Samsung"
		}
		out = append(out, *tv)
	}
	sort.Slice(out, func(a, b int) bool { return out[a].IP < out[b].IP })
	return out
}
