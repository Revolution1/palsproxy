package core

import (
	"errors"
	"io"
	"net"
	"sync"
	"time"
)

// Separate from member Usage: diagnostic traffic never creates online-member rows.
type ProbeTraffic struct {
	Final    bool
	ID       string
	Upload   int64
	Download int64
}
type ProbeSample struct {
	Epoch     string
	Revision  uint64
	SampledAt time.Time
	Probes    []ProbeTraffic
}

func (r *Runtime) ProbeUsage() (ProbeSample, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.instance == nil || r.state != "running" {
		return ProbeSample{}, errors.New("probe usage is unavailable")
	}
	sample := ProbeSample{Epoch: r.epoch, Revision: r.applied, SampledAt: time.Now().UTC(), Probes: []ProbeTraffic{}}
	if r.instance.probeRegistry() != nil {
		server := r.instance.probeRegistry()
		server.probeMu.RLock()
		defer server.probeMu.RUnlock()
		for _, accounts := range []map[string]*memberProxyCounter{server.accounts, server.probes} {
			for _, counter := range accounts {
				if counter.probe != nil {
					counter.mu.Lock()
					final := (counter.probeRevoked.Load() || !counter.probe.Active(time.Now())) && counter.probeCancel == nil
					sample.Probes = append(sample.Probes, ProbeTraffic{ID: counter.id, Upload: counter.upload.Load(), Download: counter.download.Load(), Final: final})
					counter.mu.Unlock()
				}
			}
		}
	}
	return sample, nil
}

type probeLimitedConn struct {
	net.Conn
	readMu         sync.Mutex
	writeMu        sync.Mutex
	readRemaining  int
	writeRemaining int
}

func (c *probeLimitedConn) Read(data []byte) (int, error) {
	c.readMu.Lock()
	defer c.readMu.Unlock()
	if c.readRemaining == 0 {
		return 0, io.EOF
	}
	if len(data) > c.readRemaining {
		data = data[:c.readRemaining]
	}
	n, err := c.Conn.Read(data)
	c.readRemaining -= n
	return n, err
}
func (c *probeLimitedConn) Write(data []byte) (int, error) {
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	if c.writeRemaining == 0 {
		return 0, io.ErrShortWrite
	}
	truncated := len(data) > c.writeRemaining
	if truncated {
		data = data[:c.writeRemaining]
	}
	n, err := c.Conn.Write(data)
	c.writeRemaining -= n
	if truncated && err == nil {
		err = io.ErrShortWrite
	}
	return n, err
}
