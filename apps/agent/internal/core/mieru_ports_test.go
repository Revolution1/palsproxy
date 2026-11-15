package core

import (
	"context"
	"fmt"
	"net"
	"strconv"
	"strings"
	"testing"
)

func TestMieruRangeBindingAndRollback(t *testing.T) {
	for _, transport := range []string{"tcp", "udp"} {
		t.Run(transport, func(t *testing.T) {
			reserve := func(port int) (interface{ Close() error }, int, error) {
				address := fmt.Sprintf("127.0.0.1:%d", port)
				if transport == "tcp" {
					c, e := net.Listen("tcp", address)
					if e != nil {
						return nil, 0, e
					}
					return c, c.Addr().(*net.TCPAddr).Port, nil
				}
				c, e := net.ListenPacket("udp", address)
				if e != nil {
					return nil, 0, e
				}
				return c, c.LocalAddr().(*net.UDPAddr).Port, nil
			}
			var start int
			for attempt := 0; attempt < 100; attempt++ {
				a, p, e := reserve(0)
				if e != nil {
					t.Fatal(e)
				}
				if p == 65535 {
					a.Close()
					continue
				}
				b, _, e := reserve(p + 1)
				a.Close()
				if e == nil {
					b.Close()
					start = p
					break
				}
			}
			if start == 0 {
				t.Fatal("unable to reserve adjacent ports")
			}
			input := Mieru{Listen: "127.0.0.1", Port: uint16(start), PortEnd: uint16(start + 1), Transport: transport, Accounts: []ProxyAccount{{ID: "alice", Username: "alice-private-identity", Password: strings.Repeat("a", 64)}}}
			instance, e := StartMieru(input)
			if e != nil {
				t.Fatal(e)
			}
			for _, p := range []int{start, start + 1} {
				c, _, e := reserve(p)
				if e == nil {
					c.Close()
					t.Fatalf("port %d not bound", p)
				}
			}
			instance.Close()
			blocked, _, e := reserve(start + 1)
			if e != nil {
				t.Fatal(e)
			}
			defer blocked.Close()
			instance, e = StartMieru(input)
			if e == nil {
				instance.Close()
				t.Fatal("partial range accepted")
			}
			free, _, e := reserve(start)
			if e != nil {
				t.Fatal("partial listener leaked", e)
			}
			free.Close()
		})
	}
}

func TestMieruListenerAddressNormalization(t *testing.T) {
	for _, host := range []string{"0:0:0:0:0:0:0:1", "::ffff:127.0.0.1"} {
		t.Run(host, func(t *testing.T) {
			reservation, err := net.Listen("tcp", net.JoinHostPort(host, "0"))
			if err != nil {
				t.Fatal(err)
			}
			port := reservation.Addr().(*net.TCPAddr).Port
			reservation.Close()
			owned, err := bindMieruListeners(Mieru{Listen: host, Port: uint16(port), Transport: "tcp"}, uint16(port))
			if err != nil {
				t.Fatal(err)
			}
			defer owned.Close()
			if _, err := owned.Listen(context.Background(), "tcp", net.JoinHostPort(net.ParseIP(host).String(), strconv.Itoa(port))); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func freeMieruTestPortRange(t *testing.T, transport string) uint16 {
	t.Helper()
	for attempt := 0; attempt < 100; attempt++ {
		if transport == "tcp" {
			first, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			port := first.Addr().(*net.TCPAddr).Port
			if port == 65535 {
				first.Close()
				continue
			}
			last, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port+1))
			first.Close()
			if err == nil {
				last.Close()
				return uint16(port)
			}
		} else {
			first, err := net.ListenPacket("udp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			port := first.LocalAddr().(*net.UDPAddr).Port
			if port == 65535 {
				first.Close()
				continue
			}
			last, err := net.ListenPacket("udp", fmt.Sprintf("127.0.0.1:%d", port+1))
			first.Close()
			if err == nil {
				last.Close()
				return uint16(port)
			}
		}
	}
	t.Fatal("unable to reserve adjacent Mieru ports")
	return 0
}
