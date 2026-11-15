package control

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestConfigurationClient(t *testing.T) {
	id := "11111111-1111-4111-8111-111111111111"
	for _, tc := range []struct {
		body         string
		status       int
		valid, retry bool
	}{
		{`{"machine_id":"` + id + `","revision":0,"nodes":[]}`, 200, true, false},
		{`{"machine_id":"` + id + `","nodes":[]}`, 200, false, false},
		{`{"machine_id":"` + id + `","revision":0,"revision":1,"nodes":[]}`, 200, false, false},
		{`{"machine_id":"22222222-2222-4222-8222-222222222222","revision":0,"nodes":[]}`, 200, false, false},
		{`{"secret":"must-not-leak"}`, 409, false, false},
		{`{}`, 401, false, false}, {`{}`, 503, false, true},
	} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/api/v1/agent/control-snapshot" || r.Method != "GET" || r.Header.Get("Authorization") != "Bearer pm_"+strings.Repeat("a", 64) {
				t.Error("incorrect request")
			}
			w.WriteHeader(tc.status)
			w.Write([]byte(`{"configuration":` + tc.body + `,"tasks":{"certificate_requests":true,"issued_certificates":true}}`))
		}))
		panel, err := NewPanel(server.URL, "pm_"+strings.Repeat("a", 64), true)
		if err != nil {
			t.Fatal(err)
		}
		_, err = panel.Configuration(context.Background(), id)
		panel.Close()
		server.Close()
		if (err == nil) != tc.valid {
			t.Fatalf("unexpected result: %v", err)
		}
		if err != nil && strings.Contains(err.Error(), "must-not-leak") {
			t.Fatal("response leaked")
		}
		var requestError *RequestError
		retry := errors.As(err, &requestError) && requestError.Retryable
		if retry != tc.retry {
			t.Fatal("incorrect retry policy")
		}
	}
}
