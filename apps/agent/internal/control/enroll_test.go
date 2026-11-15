package control

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestEnrollmentAcknowledgments(t *testing.T) {
	const id = "12345678-1234-4234-8234-123456789abc"
	for _, tc := range []struct {
		name, body string
		status     int
		valid      bool
	}{
		{"first", `{"machine_id":"` + id + `","replayed":false}`, 200, true},
		{"retry", `{"machine_id":"` + id + `","replayed":true}`, 200, true},
		{"missing", `{"machine_id":"` + id + `"}`, 200, false},
		{"unknown", `{"machine_id":"` + id + `","replayed":false,"token":"secret"}`, 200, false},
		{"trailing", `{"machine_id":"` + id + `","replayed":false}{}`, 200, false},
		{"oversize", strings.Repeat(" ", 4097), 200, false},
		{"expired", "sensitive response", 409, false},
		{"redirect", "sensitive response", 302, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			token := "pe_" + strings.Repeat("a", 64)
			machineToken := "pm_" + strings.Repeat("b", 64)
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != "POST" || r.URL.Path != "/api/v1/agent/enroll" || r.Header.Get("Authorization") != "Bearer "+token {
					t.Error("invalid enrollment request")
				}
				var body map[string]string
				if json.NewDecoder(r.Body).Decode(&body) != nil || len(body) != 1 || body["machine_token"] != machineToken {
					t.Error("invalid body")
				}
				w.WriteHeader(tc.status)
				w.Write([]byte(tc.body))
			}))
			defer server.Close()
			ack, err := Enroll(context.Background(), Identity{PanelOrigin: server.URL, MachineToken: machineToken}, token, true)
			if (err == nil) != tc.valid {
				t.Fatalf("unexpected success: %v", err)
			}
			if tc.valid && ack.MachineID != id {
				t.Fatal("wrong machine")
			}
			if err != nil && (strings.Contains(err.Error(), token) || strings.Contains(err.Error(), "sensitive response")) {
				t.Fatal("secret leaked")
			}
		})
	}
}
