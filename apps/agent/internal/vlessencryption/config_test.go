package vlessencryption

import (
	"bytes"
	"encoding/json"
	"github.com/xtls/xray-core/infra/conf"
	"strings"
	"testing"
)

func TestFormatParity(t *testing.T) {
	max := uint32(900)
	for _, auth := range [][]string{{"x25519"}, {"mlkem768"}, {"x25519", "mlkem768"}} {
		for _, mode := range []string{"native", "xorpub", "random"} {
			for _, rtt := range []string{"0rtt", "1rtt"} {
				o := Options{Authentications: auth, Mode: mode, RTT: rtt, ReuseSeconds: 600, ReuseSecondsMax: &max, ClientPadding: "100-35-80.50-0-1.50-0-40", ServerPadding: "100-35-40"}
				keys := [][]byte{}
				for _, a := range auth {
					n := 32
					if a == "mlkem768" {
						n = 64
					}
					keys = append(keys, bytes.Repeat([]byte{23}, n))
				}
				server, client, e := o.BuildPair(keys)
				if e != nil {
					t.Fatal("pair rejected")
				}
				var inbound conf.VLessInboundConfig
				raw, _ := json.Marshal(map[string]any{"clients": []any{map[string]any{"id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"}}, "decryption": server})
				if json.Unmarshal(raw, &inbound) != nil {
					t.Fatal("fixture")
				}
				if _, e = inbound.Build(); e != nil {
					t.Fatal("upstream inbound rejected valid configuration")
				}
				var outbound conf.VLessOutboundConfig
				raw, _ = json.Marshal(map[string]any{"address": "127.0.0.1", "port": 443, "id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "encryption": client})
				if json.Unmarshal(raw, &outbound) != nil {
					t.Fatal("fixture")
				}
				if _, e = outbound.Build(); e != nil {
					t.Fatal("upstream outbound rejected valid configuration")
				}
				if o.ValidatePair(server, client) != nil {
					t.Fatal("pair mismatch")
				}
				if _, e = ParseClient(server); e == nil {
					t.Fatal("accepted server material as client")
				}
			}
		}
	}
}
func TestInvalidConfiguration(t *testing.T) {
	o := Options{Authentications: []string{"x25519"}, Mode: "native", RTT: "0rtt", ReuseSeconds: 600}
	server, client, e := o.BuildPair([][]byte{bytes.Repeat([]byte{1}, 32)})
	if e != nil {
		t.Fatal(e)
	}
	for _, bad := range []string{"", server, "mlkem768x25519plus.native.0rtt.secret", strings.Replace(client, ".native.", ".unknown.", 1), strings.Replace(client, ".0rtt.", ".600s.", 1), strings.Replace(client, ".0rtt.", ".0rtt.100-34-35.", 1), client + ".100-35-40", client + "=", strings.Repeat("a", 16385)} {
		if _, e := ParseClient(bad); e == nil || strings.Contains(e.Error(), "secret") {
			t.Fatal("bad client admission or error disclosure")
		}
	}
	for _, bad := range []string{client, strings.Replace(server, "600s", "-1s", 1), strings.Replace(server, "600s", "900-600s", 1), strings.Replace(server, "600s", "86401s", 1), strings.Replace(server, "600s", "0rtt", 1)} {
		if _, e := ParseServer(bad); e == nil {
			t.Fatal("bad server accepted")
		}
	}
	for _, bad := range []string{"100-34-35", "101-35-35", "100-35-65554", "100-35-40.50-60001-60001", "100-35-40.50-2-1", "100-35-40000.50-0-0.50-35-40000"} {
		if ValidPadding(bad) {
			t.Fatal("invalid padding")
		}
	}
	wrong, _ := DeriveClient(strings.Replace(server, "600s", "601s", 1), "0rtt", "")
	if o.ValidatePair(strings.Replace(server, "600s", "601s", 1), wrong) == nil {
		t.Fatal("ignored declared session settings")
	}
}
