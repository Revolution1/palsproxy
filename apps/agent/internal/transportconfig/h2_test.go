package transportconfig

import "testing"

func TestH2Settings(t *testing.T) {
	for _, path := range []string{"", "/proxy"} {
		got, err := NormalizeSettings(Settings{Network: "h2", H2Path: path, H2Host: "node.example.invalid"})
		if err != nil || got.Network != "h2" || got.Host != "node.example.invalid" {
			t.Fatalf("normalization: %+v %v", got, err)
		}
	}
	for _, s := range []Settings{{Network: "tcp", H2Path: "/ignored"}, {Network: "h2", WebSocketPath: "/mixed"}, {Network: "h2", GRPCServiceName: "mixed"}, {Network: "h2", HTTPUpgradePath: "/mixed"}, {Network: "h2", XHTTPMode: "auto"}, {Network: "h2", H2Path: "//foreign.invalid"}, {Network: "h2", H2Host: "bad\r\nhost"}} {
		if _, err := NormalizeSettings(s); err == nil {
			t.Fatal("accepted invalid H2 settings", s)
		}
	}
}

func TestH2HostList(t *testing.T) {
	hosts := []string{"one.example.invalid", "two.example.invalid:8443"}
	got, err := NormalizeSettings(Settings{Network: "h2", H2Path: "/proxy", H2Hosts: hosts})
	if err != nil || len(got.Hosts) != 2 || got.Hosts[1] != hosts[1] {
		t.Fatal("lost host list", err)
	}
	hosts[0] = "changed.invalid"
	if got.Hosts[0] != "one.example.invalid" {
		t.Fatal("shared mutable host slice")
	}
	for _, s := range []Settings{{Network: "h2", H2Hosts: []string{}}, {Network: "ws", H2Hosts: []string{"one.invalid"}}, {Network: "h2", H2Host: "one.invalid", H2Hosts: []string{"two.invalid"}}, {Network: "h2", H2Hosts: []string{""}}, {Network: "h2", H2Hosts: []string{"one.invalid", "ONE.invalid"}}, {Network: "h2", H2Hosts: []string{"bad\r\nhost"}}, {Network: "h2", H2Hosts: []string{"one.invalid,two.invalid"}}, {Network: "h2", H2Hosts: make([]string, 17)}} {
		if _, err := NormalizeSettings(s); err == nil {
			t.Fatal("accepted invalid host list")
		}
	}
}
