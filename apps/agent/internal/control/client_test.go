package control

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestHeartbeatClient(t *testing.T) {
	for _, tc := range []struct {
		body                   string
		status                 int
		valid, accepted, retry bool
	}{
		{`{"accepted":true}`, 200, true, true, false},
		{`{"accepted":false}`, 200, true, false, false},
		{`{}`, 200, false, false, false},
		{`{"accepted":true,"secret":"no"}`, 200, false, false, false},
		{`{"accepted":true} {}`, 200, false, false, false},
		{strings.Repeat("x", 4097), 200, false, false, false},
		{"synthetic sensitive error", 401, false, false, false},
		{"busy", 429, false, false, true},
		{"failure", 503, false, false, true},
	} {
		t.Run(tc.body[:min(len(tc.body), 20)], func(t *testing.T) {
			token := "pm_" + strings.Repeat("a", 64)
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != "POST" || r.URL.Path != "/api/v1/agent/heartbeat" || r.Header.Get("Authorization") != "Bearer "+token {
					t.Error("incorrect request")
				}
				w.WriteHeader(tc.status)
				w.Write([]byte(tc.body))
			}))
			defer server.Close()
			panel, err := NewPanel(server.URL, token, true)
			if err != nil {
				t.Fatal(err)
			}
			defer panel.Close()
			reporter, _ := NewReporter("test")
			report, _ := reporter.Sample(time.Now(), 0, "unknown")
			accepted, err := panel.Heartbeat(context.Background(), report)
			if tc.valid {
				if err != nil || accepted != tc.accepted {
					t.Fatal(accepted, err)
				}
				return
			}
			if err == nil {
				t.Fatal("accepted invalid response")
			}
			if strings.Contains(err.Error(), tc.body) || strings.Contains(err.Error(), token) {
				t.Fatal("sensitive error leaked")
			}
			if tc.status != 200 {
				var failure *RequestError
				if !errors.As(err, &failure) || failure.Retryable != tc.retry || failure.Status != tc.status {
					t.Fatal(err)
				}
			}
		})
	}
}
