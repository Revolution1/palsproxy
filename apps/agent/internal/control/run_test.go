package control

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestRunStopsOnRevocation(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var report Heartbeat
		if err := json.NewDecoder(r.Body).Decode(&report); err != nil {
			t.Error(err)
		}
		if report.CoreState != "not_configured" || report.AppliedRevision != 0 {
			t.Error("invented core state")
		}
		w.WriteHeader(401)
	}))
	defer server.Close()
	panel, _ := NewPanel(server.URL, "pm_"+strings.Repeat("a", 64), true)
	defer panel.Close()
	reporter, _ := NewReporter("test")
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	var failure *RequestError
	if err := Run(ctx, panel, reporter); !errors.As(err, &failure) || failure.Status != 401 {
		t.Fatal(err)
	}
}

func TestRunCancellationInterruptsBackoff(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(503); cancel() }))
	defer server.Close()
	panel, _ := NewPanel(server.URL, "pm_"+strings.Repeat("a", 64), true)
	defer panel.Close()
	reporter, _ := NewReporter("test")
	if err := Run(ctx, panel, reporter); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}
