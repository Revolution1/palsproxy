package core

import (
	"bufio"
	"context"
	"encoding/base64"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"palsproxy/agent/internal/probeidentity"
)

func TestHTTPDynamicProbeScopeAndMemberContinuity(t *testing.T) {
	echo, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer echo.Close()
	go func() {
		for {
			conn, e := echo.Accept()
			if e != nil {
				return
			}
			go func() { defer conn.Close(); io.Copy(conn, conn) }()
		}
	}()
	reserved, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := uint16(reserved.Addr().(*net.TCPAddr).Port)
	reserved.Close()
	member := HTTPMember{ID: "alice", Username: "ordinary_http_123456", Password: strings.Repeat("b", 64)}
	var runtime Runtime
	if err = runtime.ApplyHTTP(1, HTTP{Transport: TLSNode{Listen: "127.0.0.1", Port: port}, Accounts: []HTTPMember{member}}); err != nil {
		t.Fatal(err)
	}
	defer runtime.Close()
	var dials atomic.Int32
	runtime.instance.accountProxy.dial = func(ctx context.Context, network, address string) (net.Conn, error) {
		dials.Add(1)
		if address == "93.184.216.34:443" {
			address = echo.Addr().String()
		}
		return (&net.Dialer{}).DialContext(ctx, network, address)
	}
	connect := func(user, password, method, destination string) (net.Conn, *bufio.Reader, int) {
		t.Helper()
		conn, e := net.DialTimeout("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(int(port))), time.Second)
		if e != nil {
			t.Fatal(e)
		}
		conn.SetDeadline(time.Now().Add(3 * time.Second))
		auth := base64.StdEncoding.EncodeToString([]byte(user + ":" + password))
		fmt.Fprintf(conn, "%s %s HTTP/1.1\r\nHost: %s\r\nProxy-Authorization: Basic %s\r\n\r\n", method, destination, destination, auth)
		reader := bufio.NewReader(conn)
		response, e := http.ReadResponse(reader, nil)
		if e != nil {
			conn.Close()
			t.Fatal(e)
		}
		return conn, reader, response.StatusCode
	}
	exchange := func(conn net.Conn, reader *bufio.Reader) {
		t.Helper()
		conn.SetDeadline(time.Now().Add(time.Second))
		conn.Write([]byte("alive"))
		data := make([]byte, 5)
		if _, e := io.ReadFull(reader, data); e != nil || string(data) != "alive" {
			t.Fatal("session interrupted", e)
		}
	}
	ordinary, reader, status := connect(member.Username, member.Password, "CONNECT", echo.Addr().String())
	defer ordinary.Close()
	if status != 200 {
		t.Fatal(status)
	}
	exchange(ordinary, reader)
	before, _ := runtime.Usage()
	profile := probeidentity.Profile{ID: uuid.NewString(), Username: "probe_http_123456789", Password: strings.Repeat("a", 64), Destination: "93.184.216.34:443", ExpiresAt: time.Now().Add(time.Minute)}
	if err = runtime.InstallProbe(1, profile); err != nil {
		t.Fatal(err)
	}
	count := dials.Load()
	for _, request := range [][2]string{{"CONNECT", "127.0.0.1:443"}, {"CONNECT", "example.com:443"}, {"CONNECT", "93.184.216.34:80"}, {"GET", "http://93.184.216.34:443/"}} {
		conn, _, status := connect(profile.Username, profile.Password, request[0], request[1])
		conn.Close()
		if status != 403 {
			t.Fatal("probe target or method accepted", status)
		}
	}
	if dials.Load() != count {
		t.Fatal("denied probe reached upstream")
	}
	diagnostic, diagnosticReader, status := connect(profile.Username, profile.Password, "CONNECT", profile.Destination)
	if status != 200 {
		t.Fatal(status)
	}
	exchange(diagnostic, diagnosticReader)
	diagnostic.Close()
	conn, _, status := connect(profile.Username, profile.Password, "CONNECT", profile.Destination)
	conn.Close()
	if status != 403 {
		t.Fatal("identity reused", status)
	}
	if err = runtime.RevokeProbe(profile.ID); err != nil {
		t.Fatal(err)
	}
	exchange(ordinary, reader)
	after, _ := runtime.Usage()
	if after.Epoch != before.Epoch || len(after.Members) != 1 || after.Members[0].UploadBytes != 10 || after.Members[0].DownloadBytes != 10 {
		t.Fatal("probe changed member traffic", after)
	}
	samples, _ := runtime.ProbeUsage()
	if len(samples.Probes) != 1 || samples.Probes[0].Upload != 5 || samples.Probes[0].Download != 5 {
		t.Fatal("probe accounting", samples)
	}
}

func TestHTTPForwardingKeepsBodyAndStripsProxyCredentials(t *testing.T) {
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Proxy-Authorization") != "" {
			t.Error("proxy credentials reached destination")
		}
		if r.Header.Get("Upgrade") == "websocket" {
			conn, writer, err := w.(http.Hijacker).Hijack()
			if err != nil {
				t.Error(err)
				return
			}
			defer conn.Close()
			_, _ = writer.WriteString("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n")
			_ = writer.Flush()
			_, _ = io.Copy(conn, conn)
			return
		}
		body, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
			return
		}
		_, _ = w.Write(body)
	}))
	defer target.Close()
	reserve, _ := net.Listen("tcp", "127.0.0.1:0")
	port := uint16(reserve.Addr().(*net.TCPAddr).Port)
	reserve.Close()
	instance, err := StartHTTP(HTTP{Transport: TLSNode{Listen: "127.0.0.1", Port: port}, Accounts: []HTTPMember{{ID: "alice", Username: "http_forward_123456", Password: strings.Repeat("a", 64)}}})
	if err != nil {
		t.Fatal(err)
	}
	defer instance.Close()
	conn, err := net.Dial("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(int(port))))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(5 * time.Second))
	reader := bufio.NewReader(conn)
	for i := 0; i < 2; i++ {
		body := strings.Repeat("payload", 12000)
		auth := base64.StdEncoding.EncodeToString([]byte("http_forward_123456:" + strings.Repeat("a", 64)))
		fmt.Fprintf(conn, "POST %s HTTP/1.1\r\nHost: %s\r\nProxy-Authorization: Basic %s\r\nProxy-Connection: keep-alive\r\nContent-Length: %d\r\n\r\n%s", target.URL, strings.TrimPrefix(target.URL, "http://"), auth, len(body), body)
		response, e := http.ReadResponse(reader, nil)
		if e != nil {
			t.Fatal(e)
		}
		data, e := io.ReadAll(response.Body)
		response.Body.Close()
		if e != nil || response.StatusCode != 200 || string(data) != body {
			t.Fatal("HTTP body/keepalive changed", i, response.StatusCode, len(data), e)
		}
	}
	auth := base64.StdEncoding.EncodeToString([]byte("http_forward_123456:" + strings.Repeat("a", 64)))
	fmt.Fprintf(conn, "GET %s HTTP/1.1\r\nHost: %s\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nProxy-Authorization: Basic %s\r\n\r\n", target.URL, strings.TrimPrefix(target.URL, "http://"), auth)
	response, err := http.ReadResponse(reader, nil)
	if err != nil || response.StatusCode != 101 {
		t.Fatal("HTTP upgrade failed", err)
	}
	_, _ = conn.Write([]byte("ping"))
	data := make([]byte, 4)
	if _, err = io.ReadFull(reader, data); err != nil || string(data) != "ping" {
		t.Fatal("upgrade stream failed", err)
	}
}
