package transportconfig

import "testing"

func TestHTTPUpgradeSettings(t *testing.T) {
	for _, path := range []string{"", "/proxy", "/proxy?mode=test"} {
		got, err := NormalizeTLS("httpupgrade", "", "", "", path, "node.example.invalid")
		if err != nil || got.Network != "httpupgrade" || got.Host != "node.example.invalid" {
			t.Fatalf("normalization: %+v %v", got, err)
		}
	}
	for _, args := range [][6]string{
		{"tcp", "", "", "", "/proxy", ""},
		{"grpc", "", "", "service", "", "node.example.invalid"},
		{"httpupgrade", "/ws", "", "", "/proxy", ""},
		{"httpupgrade", "", "", "grpc", "/proxy", ""},
		{"httpupgrade", "", "", "", "//foreign.invalid", ""},
		{"httpupgrade", "", "", "", "/proxy?ed=2048", ""},
		{"httpupgrade", "", "", "", "/proxy", "bad\r\nhost"},
	} {
		if _, err := NormalizeTLS(args[0], args[1], args[2], args[3], args[4], args[5]); err == nil {
			t.Fatal("accepted mixed/invalid transport", args)
		}
	}
}
