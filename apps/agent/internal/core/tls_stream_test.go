package core

import "testing"

func TestTLSStreamRejectsUnmodeledOrAmbiguousSettings(t *testing.T) {
	for _, input := range []TLSNode{
		{Network: "unmodeled"}, {Network: "grpc", WebSocketPath: "/ignored"}, {Network: "grpc", GRPCServiceName: "bad\nname"}, {Network: "tcp", GRPCServiceName: "ignored"}, {Network: "tcp", WebSocketPath: "/ignored"},
		{Network: "ws", WebSocketPath: "https://example.invalid/"},
		{Network: "ws", WebSocketPath: "//example.invalid/path"},
		{Network: "ws", WebSocketPath: "/path?ed=2048"},
		{Network: "ws", WebSocketPath: "/path#fragment"},
		{Network: "ws", WebSocketHost: "user@example.invalid"},
		{Network: "ws", WebSocketHost: "example.invalid/path"},
		{Network: "ws", WebSocketHost: "example.invalid\r\nInjected: value"},
	} {
		if _, err := tlsStream(input); err == nil {
			t.Fatal("accepted invalid transport")
		}
	}
	if _, err := StartVLESS(VLESS{TLSNode: TLSNode{Network: "ws"}, Flow: "xtls-rprx-vision"}); err == nil {
		t.Fatal("accepted Vision over WebSocket")
	}
}
