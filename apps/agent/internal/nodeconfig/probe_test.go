package nodeconfig

import (
	"encoding/json"
	guuid "github.com/google/uuid"
	"palsproxy/agent/internal/probeidentity"
	"strings"
	"testing"
	"time"
)

func TestProbeSnapshotScopeAndCredentials(t *testing.T) {
	machine := guuid.NewString()
	plain := false
	member := Member{ID: guuid.NewString(), Username: "member_username_123456", Password: strings.Repeat("b", 64)}
	profile := probeidentity.Profile{ID: guuid.NewString(), Username: "probe_username_123456", Password: strings.Repeat("a", 64), Destination: "93.184.216.34:443", ExpiresAt: time.Now().Add(time.Minute)}
	snapshot := Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{{ID: guuid.NewString(), MachineID: machine, Revision: 1, Settings: Settings{Protocol: "socks", Listen: "127.0.0.1", Port: 1080, Server: "proxy.example.com", ServerPort: 1080, TLSEnabled: &plain}, Members: []Member{member}, Probe: &profile}}}
	encoded, _ := json.Marshal(snapshot)
	if _, err := Parse(encoded, machine); err != nil {
		t.Fatal(err)
	}
	for _, mutate := range []func(*Snapshot){func(s *Snapshot) { s.Nodes[0].Settings.Protocol = "http" }, func(s *Snapshot) { s.Nodes[0].Probe.Username = member.Username }, func(s *Snapshot) { s.Nodes[0].Probe.Password = member.Password }, func(s *Snapshot) { s.Nodes[0].Probe.ID = member.ID }, func(s *Snapshot) { s.Nodes[0].Probe.Destination = "127.0.0.1:443" }, func(s *Snapshot) { s.Nodes[0].Probe.ExpiresAt = time.Now().Add(time.Hour) }} {
		var input Snapshot
		json.Unmarshal(encoded, &input)
		mutate(&input)
		data, _ := json.Marshal(input)
		if _, err := Parse(data, machine); err == nil {
			t.Fatal("invalid probe snapshot accepted")
		}
	}
	var expired Snapshot
	json.Unmarshal(encoded, &expired)
	expired.Nodes[0].Probe.ExpiresAt = time.Now().Add(-time.Second)
	data, _ := json.Marshal(expired)
	if _, err := Parse(data, machine); err != nil {
		t.Fatal("expired identity prevented ordinary configuration", err)
	}
}
