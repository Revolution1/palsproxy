package control

import (
	"context"
	"net/http"
	"net/http/httptest"
	"palsproxy/agent/internal/usage"
	"strings"
	"testing"
	"time"
)

func TestPresenceSampleAgeAndAcknowledgement(t *testing.T) {
	now := time.Now().UTC()
	r, _ := NewReporter("test")
	h, _ := r.Sample(now, 1, "running")
	id := "12345678-1234-4234-8234-123456789012"
	sample := usage.Sample{Revision: 1, SampledAt: now.Add(-time.Second), OnlineCoverage: "core_excludes_loopback", Members: []usage.Member{{MemberID: id, ActiveIPs: 2}}}
	samples := map[string]usage.Sample{id: sample}
	p, err := PresenceSnapshot(h, samples, now)
	if err != nil || p.SampledAt != sample.SampledAt.Format(time.RFC3339Nano) || p.Nodes[0].Members[0].ActiveIPs != 2 {
		t.Fatal("incorrect snapshot", err)
	}
	if _, err = PresenceSnapshot(h, samples, now.Add(91*time.Second)); err == nil {
		t.Fatal("stale snapshot accepted")
	}
	for _, body := range []string{`{"ok":true}`, `{"ok":false}`, `{}`, `{"ok":true,"extra":1}`, `{"ok":true} {}`} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/api/v1/agent/presence" || r.Header.Get("Authorization") != "Bearer pm_"+strings.Repeat("a", 64) {
				t.Error("wrong request")
			}
			w.Write([]byte(body))
		}))
		panel, _ := NewPanel(server.URL, "pm_"+strings.Repeat("a", 64), true)
		err = panel.SendPresence(context.Background(), p)
		if (err == nil) != (body == `{"ok":true}`) {
			t.Fatal("wrong acknowledgement handling", err)
		}
		panel.Close()
		server.Close()
	}
}
