package main

import (
	"net/netip"
	"testing"
)

func TestPublicIPv4(t *testing.T) {
	for _, ip := range []string{"127.0.0.1", "172.18.0.3", "10.1.2.3", "192.168.1.1", "100.64.0.1", "169.254.169.254", "0.0.0.0", "::1", "fc00::1", "198.18.1.1", "224.0.0.1", "255.255.255.255"} {
		if public(netip.MustParseAddr(ip)) {
			t.Fatal(ip)
		}
	}
	if !public(netip.MustParseAddr("1.1.1.1")) {
		t.Fatal("public address rejected")
	}
}
