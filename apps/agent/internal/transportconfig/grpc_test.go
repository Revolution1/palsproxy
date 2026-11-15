package transportconfig

import "testing"

func TestGRPCServiceBoundary(t *testing.T) {
	for _, name := range []string{"", "palsproxy.test", "service_1-test"} {
		got, err := NormalizeWithService("grpc", "", "", name)
		if err != nil || got.Network != "grpc" || got.ServiceName == "" {
			t.Fatal(got, err)
		}
	}
	for _, item := range [][2]string{{"/friends/nested/Stream", "/friends/nested/Stream|StreamMulti"}, {"/friends/nested/Stream|MultiStream", "/friends/nested/Stream|MultiStream"}, {"/friends/Tun", "/friends/Tun|TunMulti"}} {
		got, err := NormalizeWithService("grpc", "", "", item[0])
		if err != nil || got.ServiceName != item[1] {
			t.Fatal("custom path normalization failed")
		}
	}
	for _, name := range []string{"/", "/Stream", "//service/Stream", "/service//Stream", "/service/Stream/", "/service/../Stream", "/./Stream", "/service/Stream|Stream", "/service/Stream|", "/service/Stream|Multi|Other", "/service%2Fother/Stream", "/service/Stream?query", "/service/Stream#fragment", "/service/space name"} {
		if _, err := NormalizeWithService("grpc", "", "", name); err == nil {
			t.Fatal("invalid custom gRPC path accepted")
		}
	}

	for _, fields := range [][4]string{{"grpc", "/ignored", "", "ok"}, {"grpc", "", "ignored.invalid", "ok"}, {"grpc", "", "", "bad\nname"}, {"grpc", "", "", "custom/path"}, {"tcp", "", "", "ignored"}, {"ws", "/", "", "ignored"}} {
		if _, err := NormalizeWithService(fields[0], fields[1], fields[2], fields[3]); err == nil {
			t.Fatal("accepted ambiguous transport")
		}
	}
}
