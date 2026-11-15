package control

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestControlSnapshotHintsSuppressOnlyEmptyPolling(t *testing.T) {
	machine := "11111111-1111-4111-8111-111111111111"
	calls := 0
	denyControl := false
	pending := false
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.URL.Path == "/api/v1/agent/control-snapshot" {
			if denyControl {
				w.WriteHeader(401)
				return
			}
			w.Write([]byte(`{"configuration":{"machine_id":"` + machine + `","revision":0,"nodes":[]},"tasks":{"certificate_requests":` + strconv.FormatBool(pending) + `,"issued_certificates":false}}`))
			return
		}
		w.WriteHeader(503)
	}))
	defer server.Close()
	p, e := NewPanel(server.URL, "pm_"+strings.Repeat("a", 64), true)
	if e != nil {
		t.Fatal(e)
	}
	defer p.Close()
	ctx := context.Background()
	if _, e = p.Configuration(ctx, machine); e != nil {
		t.Fatal(e)
	}
	if _, e = p.CertificateRequests(ctx, machine); e != nil {
		t.Fatal(e)
	}
	if _, e = p.IssuedCertificateRequests(ctx, machine); e != nil {
		t.Fatal(e)
	}
	if calls != 1 {
		t.Fatal(calls)
	}
	pending = true
	if _, e = p.Configuration(ctx, machine); e != nil {
		t.Fatal(e)
	}
	select {
	case <-p.CertificateWake():
	default:
		t.Fatal("new task did not wake polling")
	}
	if _, e = p.Configuration(ctx, machine); e != nil {
		t.Fatal(e)
	}
	select {
	case <-p.CertificateWake():
		t.Fatal("unchanged positive hints created a wake loop")
	default:
	}
	pending = false
	if _, e = p.Configuration(ctx, machine); e != nil {
		t.Fatal(e)
	}
	p.CertificateRecovery(true)
	select {
	case <-p.CertificateWake():
	default:
		t.Fatal("certificate recovery did not wake polling")
	}
	if _, e = p.IssuedCertificateRequests(ctx, machine); e == nil {
		t.Fatal("local certificate recovery suppressed by receipt hint")
	}
	p.CertificateRecovery(false)
	p.hintsUntil = time.Now().Add(-time.Second)
	if _, e = p.CertificateRequests(ctx, machine); e == nil {
		t.Fatal("expired hint suppressed recovery")
	}
	denyControl = true
	if _, e = p.Configuration(ctx, machine); e == nil {
		t.Fatal("revocation accepted")
	}
	if p.taskIdle("probes", "") {
		t.Fatal("failed authentication retained negative hints")
	}

}
