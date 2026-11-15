package core

import (
	"bufio"
	"encoding/base64"
	"fmt"
	"io"
	"net"
	"strings"
	"testing"
	"time"
)

// Establish the pinned core's authentication/accounting contract before exposing
// HTTP in managed configuration. Usernames here are independent opaque IDs.
func TestHTTPAccountIsolation(t *testing.T) {
	echo, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer echo.Close()
	go func() {
		for {
			conn, err := echo.Accept()
			if err != nil {
				return
			}
			go func() { defer conn.Close(); io.Copy(conn, conn) }()
		}
	}()
	reserve, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := reserve.Addr().(*net.TCPAddr).Port
	reserve.Close()
	input := HTTP{Transport: TLSNode{Listen: "127.0.0.1", Port: uint16(port)}, Accounts: []HTTPMember{{ID: "alice", Username: "opaque-account-a", Password: strings.Repeat("a", 32)}, {ID: "bob", Username: "opaque-account-b", Password: strings.Repeat("b", 32)}}}
	var runtime Runtime
	err = runtime.ApplyHTTP(1, input)
	if err != nil {
		t.Fatal(err)
	}
	defer runtime.Close()
	for _, item := range []struct {
		user, password string
		size           int
		allowed        bool
	}{
		{"opaque-account-a", strings.Repeat("a", 32), 4096, true},
		{"opaque-account-b", strings.Repeat("b", 32), 8192, true},
		{"opaque-account-a", strings.Repeat("b", 32), 0, false},
		{"unknown", strings.Repeat("a", 32), 0, false},
	} {
		conn, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), time.Second)
		if err != nil {
			t.Fatal(err)
		}
		conn.SetDeadline(time.Now().Add(3 * time.Second))
		credential := base64.StdEncoding.EncodeToString([]byte(item.user + ":" + item.password))
		fmt.Fprintf(conn, "CONNECT %s HTTP/1.1\r\nHost: %s\r\nProxy-Authorization: Basic %s\r\n\r\n", echo.Addr(), echo.Addr(), credential)
		reader := bufio.NewReader(conn)
		status, err := reader.ReadString('\n')
		if err != nil {
			conn.Close()
			t.Fatal(err)
		}
		if !item.allowed {
			conn.Close()
			if !strings.Contains(status, "407") {
				t.Fatal("invalid credentials accepted")
			}
			continue
		}
		if !strings.Contains(status, "200") {
			conn.Close()
			t.Fatal("authorized CONNECT failed")
		}
		for {
			line, err := reader.ReadString('\n')
			if err != nil {
				t.Fatal(err)
			}
			if line == "\r\n" {
				break
			}
		}
		payload := strings.Repeat("x", item.size)
		if _, err = io.WriteString(conn, payload); err != nil {
			t.Fatal(err)
		}
		received := make([]byte, item.size)
		if _, err = io.ReadFull(reader, received); err != nil {
			t.Fatal(err)
		}
		if string(received) != payload {
			t.Fatal("echo mismatch")
		}
		conn.Close()
	}
	sample, err := runtime.Usage()
	if err != nil {
		t.Fatal(err)
	}
	if len(sample.Members) != 2 {
		t.Fatal("missing members")
	}
	for _, member := range sample.Members {
		minimum := int64(4096)
		if member.MemberID == "bob" {
			minimum = 8192
		} else if member.MemberID != "alice" {
			t.Fatal("credential leaked as member identity")
		}
		if member.UploadBytes < minimum || member.DownloadBytes < minimum {
			t.Fatal("incorrect member accounting")
		}
	}
	input.Accounts = input.Accounts[1:]
	if err = runtime.ApplyHTTP(2, input); err != nil {
		t.Fatal(err)
	}
	for _, item := range []struct {
		user, password string
		allowed        bool
	}{{"opaque-account-a", strings.Repeat("a", 32), false}, {"opaque-account-b", strings.Repeat("b", 32), true}} {
		conn, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), time.Second)
		if err != nil {
			t.Fatal(err)
		}
		conn.SetDeadline(time.Now().Add(3 * time.Second))
		credential := base64.StdEncoding.EncodeToString([]byte(item.user + ":" + item.password))
		fmt.Fprintf(conn, "CONNECT %s HTTP/1.1\r\nHost: %s\r\nProxy-Authorization: Basic %s\r\n\r\n", echo.Addr(), echo.Addr(), credential)
		status, err := bufio.NewReader(conn).ReadString('\n')
		conn.Close()
		if err != nil {
			t.Fatal(err)
		}
		expected := "407"
		if item.allowed {
			expected = "200"
		}
		if !strings.Contains(status, expected) {
			t.Fatal("replacement authorization mismatch")
		}
	}
	replaced, err := runtime.Usage()
	if err != nil {
		t.Fatal(err)
	}
	if replaced.Epoch == sample.Epoch || len(replaced.Members) != 1 || replaced.Members[0].MemberID != "bob" {
		t.Fatal("replacement retained old accounting")
	}
	input.Accounts = nil
	if runtime.ApplyHTTP(3, input) == nil {
		t.Fatal("empty accounts accepted")
	}
	conn, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), time.Second)
	if err == nil {
		conn.Close()
		t.Fatal("failed replacement left listener active")
	}
	if _, err = runtime.Usage(); err == nil {
		t.Fatal("failed runtime returned stale usage")
	}

}

func TestHTTPRejectsAnonymousConfiguration(t *testing.T) {
	if instance, err := StartHTTP(HTTP{Transport: TLSNode{Listen: "127.0.0.1", Port: 12345}}); err == nil {
		instance.Close()
		t.Fatal("empty accounts accepted")
	}
}
