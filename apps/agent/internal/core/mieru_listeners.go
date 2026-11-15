package core

import (
	"context"
	"errors"
	"net"
	"strconv"
	"sync"
)

// Own sockets before handing them to Mieru. Binding is all-or-nothing and
// Close releases listening ports synchronously, independent of mux goroutines.
type mieruListeners struct {
	mu      sync.Mutex
	streams map[string]net.Listener
	packets map[string]net.PacketConn
}

func bindMieruListeners(input Mieru, end uint16) (*mieruListeners, error) {
	result := &mieruListeners{streams: map[string]net.Listener{}, packets: map[string]net.PacketConn{}}
	for port := int(input.Port); port <= int(end); port++ {
		address := net.JoinHostPort(net.ParseIP(input.Listen).String(), strconv.Itoa(port))
		if input.Transport == "tcp" {
			listener, err := net.Listen("tcp", address)
			if err != nil {
				result.Close()
				return nil, err
			}
			result.streams[address] = listener
		} else {
			listener, err := net.ListenPacket("udp", address)
			if err != nil {
				result.Close()
				return nil, err
			}
			result.packets[address] = listener
		}
	}
	return result, nil
}
func (l *mieruListeners) Listen(_ context.Context, _ string, address string) (net.Listener, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if value := l.streams[address]; value != nil {
		return value, nil
	}
	return nil, errors.New("unreserved Mieru listener")
}
func (l *mieruListeners) ListenPacket(_ context.Context, _ string, address string) (net.PacketConn, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if value := l.packets[address]; value != nil {
		return value, nil
	}
	return nil, errors.New("unreserved Mieru listener")
}
func (l *mieruListeners) Close() {
	l.mu.Lock()
	defer l.mu.Unlock()
	for _, v := range l.streams {
		v.Close()
	}
	for _, v := range l.packets {
		v.Close()
	}
}
