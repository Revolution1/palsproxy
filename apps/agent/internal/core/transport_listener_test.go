package core

import (
	"context"
	"net"
	"testing"

	xnet "github.com/xtls/xray-core/common/net"
	"github.com/xtls/xray-core/transport/internet"
	grpc "github.com/xtls/xray-core/transport/internet/grpc"
	h2 "github.com/xtls/xray-core/transport/internet/http"
)

func transportListenerFactories() map[string]func(uint16) (internet.Listener, error) {
	return map[string]func(uint16) (internet.Listener, error){
		"grpc": func(port uint16) (internet.Listener, error) {
			return grpc.Listen(context.Background(), xnet.IPAddress(net.ParseIP("127.0.0.1")), xnet.Port(port), &internet.MemoryStreamConfig{ProtocolSettings: &grpc.Config{}}, nil)
		},
		"h2c": func(port uint16) (internet.Listener, error) {
			return h2.Listen(context.Background(), xnet.IPAddress(net.ParseIP("127.0.0.1")), xnet.Port(port), &internet.MemoryStreamConfig{ProtocolSettings: &h2.Config{}}, nil)
		},
	}
}

func TestTransportListenerBindsBeforeReturning(t *testing.T) {
	for name, start := range transportListenerFactories() {
		t.Run(name, func(t *testing.T) {
			reserved, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			defer reserved.Close()
			listener, err := start(uint16(reserved.Addr().(*net.TCPAddr).Port))
			if listener != nil {
				defer listener.Close()
			}
			if err == nil {
				t.Fatal("transport startup reported success despite occupied listener")
			}
		})
	}
}
func TestTransportListenerImmediateCloseReleasesPort(t *testing.T) {
	for name, start := range transportListenerFactories() {
		t.Run(name, func(t *testing.T) {
			for range 30 {
				reserved, err := net.Listen("tcp", "127.0.0.1:0")
				if err != nil {
					t.Fatal(err)
				}
				port := uint16(reserved.Addr().(*net.TCPAddr).Port)
				reserved.Close()
				listener, err := start(port)
				if err != nil {
					t.Fatal(err)
				}
				if err = listener.Close(); err != nil {
					t.Fatal(err)
				}
				rebound, err := net.Listen("tcp", net.JoinHostPort("127.0.0.1", xnet.Port(port).String()))
				if err != nil {
					t.Fatal("closed transport retained its port", err)
				}
				rebound.Close()
			}
		})
	}
}
