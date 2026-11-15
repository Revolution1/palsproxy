package control

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestReportUsesCombinedEndpointAndNeverDowngradesRejection(t *testing.T) {
	for _, status := range []int{200, 404, 401, 429, 503} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			calls := []string{}
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls = append(calls, r.URL.Path)
				if r.URL.Path == "/api/v1/agent/telemetry" {
					w.WriteHeader(status)
				}
				w.Write([]byte(`{"accepted":true}`))
			}))
			defer server.Close()
			panel, e := NewPanel(server.URL, "pm_"+strings.Repeat("a", 64), true)
			if e != nil {
				t.Fatal(e)
			}
			defer panel.Close()
			reporter, _ := NewReporter("test")
			h, _ := reporter.Sample(time.Now(), 0, "unknown")
			ok, e := panel.Report(context.Background(), h, nil)
			if status == 200 {
				if !ok || e != nil {
					t.Fatal(ok, e)
				}
			} else if e == nil {
				t.Fatal("rejection accepted")
			}
			if len(calls) != 1 {
				t.Fatal(calls)
			}
		})
	}
}
