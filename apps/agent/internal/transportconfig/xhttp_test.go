package transportconfig

import "testing"

func TestXHTTPSettings(t *testing.T) {
	for _, mode := range []string{"", "auto", "stream-one", "stream-up", "packet-up"} {
		got, err := NormalizeSettings(Settings{Network: "xhttp", XHTTPPath: "/proxy", XHTTPHost: "node.example.invalid", XHTTPMode: mode})
		if err != nil || got.Network != "xhttp" || got.Path != "/proxy" || got.Host != "node.example.invalid" {
			t.Fatalf("normalization: %+v %v", got, err)
		}
		if mode == "" && got.Mode != "auto" {
			t.Fatal("missing default")
		}
	}
	for _, s := range []Settings{
		{Network: "tcp", XHTTPPath: "/ignored"},
		{Network: "xhttp", WebSocketPath: "/ignored"},
		{Network: "xhttp", GRPCServiceName: "ignored"},
		{Network: "xhttp", HTTPUpgradeHost: "ignored.invalid"},
		{Network: "xhttp", XHTTPMode: "unmodeled"},
		{Network: "xhttp", XHTTPPath: "//foreign.invalid"},
		{Network: "xhttp", XHTTPHost: "bad\r\nhost"},
	} {
		if _, err := NormalizeSettings(s); err == nil {
			t.Fatal("accepted invalid transport", s)
		}
	}
}
