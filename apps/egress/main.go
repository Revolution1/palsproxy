// pp-egress connects out to a single PalsProxy site and forwards opaque TLS records.
package main

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/gorilla/websocket"
)

type config struct{ Site, ID, Token string }
type command struct {
	Open, Close *uint32
	Host        string
}

var blocked = errors.New("blocked")
var restricted = []netip.Prefix{
	netip.MustParsePrefix("100.64.0.0/10"), netip.MustParsePrefix("192.0.0.0/24"), netip.MustParsePrefix("192.0.2.0/24"),
	netip.MustParsePrefix("198.18.0.0/15"), netip.MustParsePrefix("198.51.100.0/24"), netip.MustParsePrefix("203.0.113.0/24"),
	netip.MustParsePrefix("192.88.99.0/24"), netip.MustParsePrefix("240.0.0.0/4"),
}

func public(ip netip.Addr) bool {
	if !ip.Is4() || !ip.IsGlobalUnicast() || ip.IsPrivate() || ip.As4()[0] == 0 {
		return false
	}
	for _, n := range restricted {
		if n.Contains(ip) {
			return false
		}
	}
	return true
}
func dial(host string) (net.Conn, error) {
	if len(host) > 253 || !strings.Contains(host, ".") || strings.ContainsAny(host, "/:[]%") || net.ParseIP(host) != nil {
		return nil, blocked
	}
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip4", strings.TrimSuffix(host, ".")+".")
	if err != nil || len(ips) == 0 {
		return nil, errors.New("unavailable")
	}
	local, err := net.InterfaceAddrs()
	if err != nil {
		return nil, blocked
	}
	for _, ip := range ips {
		if !public(ip) {
			return nil, blocked
		}
		for _, a := range local {
			if p, e := netip.ParsePrefix(a.String()); e == nil && p.Addr().Unmap() == ip {
				return nil, blocked
			}
		}
	}
	return (&net.Dialer{}).DialContext(ctx, "tcp4", net.JoinHostPort(ips[0].String(), "443"))
}

func connect(c config, code string) (*websocket.Conn, error) {
	h := http.Header{}
	h.Set("Authorization", "Bearer "+c.Token)
	h.Set("X-Device-Id", c.ID)
	if code != "" {
		h.Set("X-Pair-Code", code)
	}
	d := websocket.Dialer{HandshakeTimeout: 10 * time.Second}
	ws, resp, err := d.Dial(c.Site, h)
	if err != nil {
		if resp != nil && resp.StatusCode == 403 {
			return nil, blocked
		}
		return nil, errors.New("connect")
	}
	return ws, nil
}

func serve(c config, code *string) error {
	ws, err := connect(c, *code)
	if err != nil {
		return err
	}
	defer ws.Close()
	*code = ""
	log.Print("connected")
	ws.SetReadLimit(65540)
	ws.SetPongHandler(func(string) error { return ws.SetReadDeadline(time.Now().Add(90 * time.Second)) })
	ws.SetReadDeadline(time.Now().Add(90 * time.Second))
	done := make(chan struct{})
	defer close(done)
	go func() {
		ticker := time.NewTicker(30 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				if ws.WriteControl(websocket.PingMessage, nil, time.Now().Add(5*time.Second)) != nil {
					ws.Close()
					return
				}
			}
		}
	}()
	// A single writer serializes responses from successive, independently tagged streams.
	out := make(chan frame, 4)
	go func() {
		for {
			select {
			case <-done:
				return
			case m := <-out:
				ws.SetWriteDeadline(time.Now().Add(5 * time.Second))
				if ws.WriteMessage(m.kind, m.b) != nil {
					ws.Close()
					return
				}
			}
		}
	}()
	send := func(m frame) {
		select {
		case out <- m:
		case <-done:
		}
	}
	var tcp net.Conn
	var seq uint32
	closeTCP := func() {
		if tcp != nil {
			tcp.Close()
			tcp = nil
		}
	}
	defer closeTCP()
	for {
		kind, data, err := ws.ReadMessage()
		if err != nil {
			return err
		}
		if kind == websocket.TextMessage {
			var cmd command
			if json.Unmarshal(data, &cmd) != nil {
				return blocked
			}
			if cmd.Close != nil {
				if seq == *cmd.Close {
					closeTCP()
				}
				continue
			}
			if cmd.Open == nil {
				return blocked
			}
			closeTCP()
			seq = *cmd.Open
			tcp, err = dial(cmd.Host)
			if err != nil {
				prefix := ""
				if errors.Is(err, blocked) {
					prefix = "blocked:"
				}
				send(frame{websocket.TextMessage, fmt.Appendf(nil, "%s%d", prefix, seq)})
				continue
			}
			tcp.SetDeadline(time.Now().Add(14 * time.Second))
			go pump(tcp, seq, send)
		} else if len(data) > 4 && tcp != nil && binary.BigEndian.Uint32(data) == seq {
			if _, err = tcp.Write(data[4:]); err != nil {
				closeTCP()
			}
		}
	}
}

type frame struct {
	kind int
	b    []byte
}

func pump(tcp net.Conn, seq uint32, send func(frame)) {
	defer tcp.Close()
	for remaining := 1200 * 1024; remaining > 0; {
		buf := make([]byte, 32772)
		binary.BigEndian.PutUint32(buf, seq)
		n, err := tcp.Read(buf[4:])
		if n > 0 {
			send(frame{websocket.BinaryMessage, buf[:4+n]})
			remaining -= n
		}
		if err != nil {
			break
		}
	}
	send(frame{websocket.TextMessage, fmt.Appendf(nil, "%d", seq)})
}
func pairingID(code string) (string, error) {
	if len(code) != 67 || !strings.HasPrefix(code, "px_") {
		return "", errors.New("invalid pairing code")
	}
	data, err := base64.RawURLEncoding.DecodeString(code[3:])
	if err != nil || len(data) != 48 {
		return "", errors.New("invalid pairing code")
	}
	return fmt.Sprintf("%x-%x-%x-%x-%x", data[:4], data[4:6], data[6:8], data[8:10], data[10:16]), nil
}

func main() {
	file := flag.String("config", "pp-egress.json", "device file")
	site := flag.String("site", "", "HTTPS site origin for pairing")
	pairOnly := flag.Bool("pair-only", false, "verify pairing and exit before starting the service")
	flag.Parse()
	if *pairOnly && *site == "" {
		log.Fatal("pairing requires -site")
	}
	var c config
	var code string
	if *site != "" {
		u, e := url.Parse(*site)
		if e != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") {
			log.Fatal("invalid HTTPS origin")
		}
		token := make([]byte, 32)
		rand.Read(token)
		if !*pairOnly {
			fmt.Fprintln(os.Stderr, "Pairing code:")
		}
		scanner := bufio.NewScanner(os.Stdin)
		if !scanner.Scan() {
			log.Fatal("missing code")
		}
		code = strings.TrimSpace(scanner.Text())
		id, err := pairingID(code)
		if err != nil {
			log.Fatal(err)
		}
		c = config{"wss://" + u.Host + "/api/v1/refresh-egress/connect", id, hex.EncodeToString(token)}
		f, e := os.OpenFile(*file, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if e != nil {
			log.Fatal("choose a new device file with -config")
		}
		if json.NewEncoder(f).Encode(c) != nil || f.Close() != nil {
			log.Fatal("cannot save device file")
		}
		if *pairOnly {
			ws, err := connect(c, code)
			if err == blocked {
				log.Fatal("pairing rejected or expired; pair again and copy the new command")
			}
			if err != nil {
				log.Fatal("cannot connect to the site over WSS; check network and certificate")
			}
			ws.Close()
			return
		}
	} else {
		data, e := os.ReadFile(*file)
		if e != nil || json.Unmarshal(data, &c) != nil || !strings.HasPrefix(c.Site, "wss://") || len(c.Token) != 64 {
			log.Fatal("invalid device file")
		}
	}
	for delay := time.Second; ; {
		start := time.Now()
		err := serve(c, &code)
		if err == blocked && code != "" {
			log.Fatal("pairing rejected or expired; request a new code and use a new device file")
		}
		if time.Since(start) > time.Minute {
			delay = time.Second
		}
		if err == blocked {
			delay = time.Minute
		}
		time.Sleep(delay)
		delay = min(2*delay, time.Minute)
	}
}
