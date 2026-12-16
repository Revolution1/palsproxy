package control

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestExchangeValidatesReplyWithoutProtocolFallback(t *testing.T) {
	machine := "11111111-1111-4111-8111-111111111111"
	for _, status := range []int{200, 404, 401, 429, 503} {
		t.Run(fmt.Sprint(status), func(t *testing.T) {
			calls := 0
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls++
				if r.URL.Path != "/api/v1/agent/exchange" || r.Method != "POST" {
					t.Error("unexpected transport")
				}
				w.Header().Set("PalsProxy-Agent-Version", "0.1.0-rc.2")
				w.WriteHeader(status)
				w.Write([]byte(`{"accepted":true,"presence_status":"not_reported","configuration":{"machine_id":"` + machine + `","revision":0,"nodes":[]},"tasks":{"certificate_requests":false,"issued_certificates":false}}`))
			}))
			defer server.Close()
			p, _ := NewPanel(server.URL, "pm_"+strings.Repeat("a", 64), true)
			defer p.Close()
			reporter, _ := NewReporter("test")
			h, _ := reporter.Sample(time.Now(), 0, "unknown")
			_, version, e := p.Exchange(context.Background(), machine, h, nil)
			if (status == 200 && version != "0.1.0-rc.2") || (status != 200 && version != "") {
				t.Fatal("unexpected update hint", version)
			}
			if (e == nil) != (status == 200) {
				t.Fatal("incorrect exchange result", e)
			}
			if calls != 1 {
				t.Fatal("unexpected fallback", calls)
			}
		})
	}
}
