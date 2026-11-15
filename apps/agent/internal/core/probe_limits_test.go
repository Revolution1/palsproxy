package core

import (
	"io"
	"net"
	"testing"
	"time"
)

func TestProbeConnectionByteLimits(t *testing.T) {
	left, right := net.Pipe()
	defer left.Close()
	defer right.Close()
	limited := &probeLimitedConn{Conn: left, readRemaining: 4, writeRemaining: 4}
	go func() { right.Write([]byte("four")) }()
	data := make([]byte, 20)
	n, err := limited.Read(data)
	if n != 4 || err != nil {
		t.Fatal(n, err)
	}
	if n, err = limited.Read(data); n != 0 || err != io.EOF {
		t.Fatal(n, err)
	}
	done := make(chan int, 1)
	go func() { data := make([]byte, 20); n, _ := right.Read(data); done <- n }()
	n, err = limited.Write([]byte("more-than-four"))
	if n != 4 || err != io.ErrShortWrite {
		t.Fatal(n, err)
	}
	select {
	case n = <-done:
		if n != 4 {
			t.Fatal(n)
		}
	case <-time.After(time.Second):
		t.Fatal("write stalled")
	}
	if n, err = limited.Write([]byte("x")); n != 0 || err != io.ErrShortWrite {
		t.Fatal(n, err)
	}
}
