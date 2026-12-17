package control

import (
	"context"
	"github.com/gorilla/websocket"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestCandidateNeedsMatchingGrant(t *testing.T) {
	const id = "11111111-1111-4111-8111-111111111111"
	const header = "PalsProxy-Update-Candidate"
	for _, grant := range []string{"", "0.1.0-rc.4", "0.1.0-rc.5"} {
		s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get(header) != "0.1.0-rc.5" {
				t.Error("missing candidate")
			}
			w.Header().Set(header, grant)
			w.Write([]byte(`{"configuration":{"machine_id":"` + id + `","revision":0,"nodes":[]},"tasks":{"certificate_requests":false,"issued_certificates":false}}`))
		}))
		p, _ := NewPanel(s.URL, "pm_"+strings.Repeat("a", 64), true)
		err := p.CheckCandidate(t.Context(), id, "0.1.0-rc.5")
		if (err == nil) != (grant == "0.1.0-rc.5") {
			t.Fatal("unexpected admission", err)
		}
		p.Close()
		s.Close()
	}
}

func TestNotificationsOptInAndDisable(t *testing.T) {
	const id = "11111111-1111-4111-8111-111111111111"
	token := "pm_" + strings.Repeat("a", 64)
	r, _ := NewReporter("test")
	connected := make(chan struct{})
	disconnected := make(chan struct{})
	count := 0
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.Header.Get("Authorization") != "Bearer "+token || req.URL.RawQuery != "" {
			t.Error("wrong authentication")
		}
		switch req.URL.Path {
		case "/api/v1/agent/exchange":
			count++
			if (count == 3) != (req.Header.Get(logQueryHeader) == "") {
				t.Error("wrong hint opt-in", count)
			}
			if count == 2 {
				w.Header().Set("PalsProxy-Notifications", "1")
			}
			w.Write([]byte(`{"accepted":true,"presence_status":"not_reported","configuration":{"machine_id":"` + id + `","revision":0,"nodes":[]},"tasks":{"certificate_requests":false,"issued_certificates":false}}`))
		case "/api/v1/agent/notifications":
			if req.Header.Get("PalsProxy-Agent-Boot") != r.bootID {
				t.Error("wrong boot")
			}
			c, err := (&websocket.Upgrader{}).Upgrade(w, req, nil)
			if err != nil {
				t.Error(err)
				return
			}
			defer c.Close()
			close(connected)
			c.ReadMessage()
			close(disconnected)
		default:
			t.Error("unexpected endpoint")
		}
	}))
	defer s.Close()
	p, _ := NewPanel(s.URL, token, true)
	defer p.Close()
	stop := p.ServeDiagnostics(t.Context(), nil, r)
	defer stop()
	ctx, cancel := context.WithTimeout(t.Context(), 4*time.Second)
	defer cancel()
	beat := func() {
		h, _ := r.Sample(time.Now(), 0, "unknown")
		if _, _, err := p.Exchange(ctx, id, h, nil); err != nil {
			t.Fatal(err)
		}
	}
	beat()
	beat()
	select {
	case <-connected:
	case <-ctx.Done():
		t.Fatal("missing socket")
	}
	// The server may observe a socket close before the client's read loop
	// returns and clears its flag. Exchange reads the client-side flag.
	waitConnected := func(want bool) {
		t.Helper()
		for p.connected.Load() != want {
			if ctx.Err() != nil {
				t.Fatalf("notification client did not reach connected=%t", want)
			}
			time.Sleep(time.Millisecond)
		}
	}
	waitConnected(true)
	beat()
	select {
	case <-disconnected:
	case <-ctx.Done():
		t.Fatal("socket survived disable")
	}
	waitConnected(false)
	beat()
}
