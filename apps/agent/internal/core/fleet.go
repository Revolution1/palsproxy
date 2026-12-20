package core

import (
	"crypto/sha256"
	"crypto/x509"
	"encoding/json"
	"errors"
	"net/netip"
	"palsproxy/agent/internal/certrequest"
	"reflect"
	"strings"
	"sync"
	"time"

	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/diagnostics"
	"palsproxy/agent/internal/nodeconfig"
	"palsproxy/agent/internal/ss2022keys"
)

// ErrCertificateUnavailable keeps the managed control loop alive only when
// the operator has configured issued-certificate storage and trust. Listeners
// remain stopped until a fully validated certificate can be applied.
var ErrCertificateUnavailable = errors.New("managed certificate material is unavailable")

// Preserve the failed stage without propagating private listener or TLS details.
var ErrCertificateLoad = errors.New("certificate could not be loaded")
var ErrListenerStart = errors.New("listener could not be started")

type retainedCertificate struct {
	requestID string
	alias     string
	material  control.CertificateMaterial
}

type Fleet struct {
	meterRevision            uint64
	boundaries               []int64
	appliedNodes             map[string]nodeconfig.Node
	Diagnostics              *diagnostics.Store
	issued                   *certrequest.Store
	issuedRoots              *x509.CertPool
	certificateMaterials     map[string]retainedCertificate
	mu                       sync.Mutex
	machine                  string
	certificates             *control.CertificateStore
	nodes                    map[string]*Runtime
	appliedCertificates      map[string]control.CertificateMetadata
	state                    State
	seen                     bool
	configHash, materialHash [32]byte
}

func NewFleet(machine string, certificates *control.CertificateStore) *Fleet {
	return &Fleet{machine: machine, certificates: certificates, nodes: map[string]*Runtime{}, state: State{CoreState: "not_configured"}}
}

// Local operator trust is required; a panel binding cannot choose roots or paths.
func NewFleetWithIssuedCertificates(machine string, external *control.CertificateStore, issued *certrequest.Store, roots *x509.CertPool) *Fleet {
	f := NewFleet(machine, external)
	f.issued = issued
	if roots != nil {
		f.issuedRoots = roots.Clone()
	}
	return f
}

func (f *Fleet) State() State { f.mu.Lock(); defer f.mu.Unlock(); return f.state }

// Samples captures current cumulative counters without mutating them.
func (f *Fleet) Samples() (map[string]Usage, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	result := make(map[string]Usage, len(f.nodes))
	for id, node := range f.nodes {
		sample, err := node.Usage()
		if err != nil {
			return nil, err
		}
		if len(f.appliedNodes[id].AccessOwners) > 0 {
			sample.ControlRevision = f.meterRevision
		}
		result[id], err = accountUsage(sample, f.appliedNodes[id].AccessOwners)
		if err != nil {
			return nil, err
		}
	}
	return result, nil
}

// AppliedCertificates contains only metadata from successfully applied configuration.
func (f *Fleet) AppliedCertificates() map[string]control.CertificateMetadata {
	f.mu.Lock()
	defer f.mu.Unlock()
	result := map[string]control.CertificateMetadata{}
	if f.state.CoreState != "running" {
		return result
	}
	for id, metadata := range f.appliedCertificates {
		result[id] = metadata
	}
	return result
}

func (f *Fleet) stop() error {
	f.appliedNodes = nil
	f.appliedCertificates = nil
	f.certificateMaterials = nil
	var failed bool
	for id, node := range f.nodes {
		if node.Close() != nil {
			failed = true
		} else {
			delete(f.nodes, id)
		}
	}
	if failed {
		f.state.CoreState = "failed"
		return errors.New("unable to stop all managed nodes")
	}
	f.state.CoreState = "stopped"
	return nil
}
func (f *Fleet) Close() error { f.mu.Lock(); defer f.mu.Unlock(); return f.stop() }

func (f *Fleet) Apply(snapshot nodeconfig.Snapshot) error {
	return f.ApplyWithTail(snapshot, nil)
}

// ApplyWithTail keeps unmodified listeners live. For identity-only changes the
// old epoch must be durably sealed before the new roster can be acknowledged.
func (f *Fleet) ApplyWithTail(snapshot nodeconfig.Snapshot, persist func(string, Usage) error) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	fail := func() error {
		_ = f.stop()
		f.state.CoreState = "failed"
		return errors.New("machine configuration could not be applied")
	}
	certificateFailure := func() error {
		err := errors.Join(fail(), ErrCertificateLoad)
		if f.issued != nil && f.issuedRoots != nil {
			return errors.Join(err, ErrCertificateUnavailable)
		}
		return err
	}
	data, err := json.Marshal(snapshot)
	if err != nil {
		return fail()
	}
	checked, err := nodeconfig.Parse(data, f.machine)
	if err != nil {
		return fail()
	}
	hash := sha256.Sum256(data)
	if f.seen && (checked.Revision < f.state.DesiredRevision || (checked.Revision == f.state.DesiredRevision && hash != f.configHash)) {
		return fail()
	}
	f.seen = true
	f.configHash = hash
	f.state.DesiredRevision = checked.Revision
	type preparedNode struct {
		listen string
		port   uint16
		apply  func(*Runtime, uint64) error
	}
	activeNodes := make([]nodeconfig.Node, 0, len(checked.Nodes))
	for _, node := range checked.Nodes {
		if (!node.Settings.UsesNamedAccounts() && node.Settings.Protocol != "anytls" && !node.Settings.UsesQUIC() && ss2022keys.Size(node.Settings.Cipher) == 0) || len(node.Members) > 0 || (node.Probe != nil && node.Probe.Active(time.Now())) {
			activeNodes = append(activeNodes, node)
		}
	}
	checked.Nodes = activeNodes
	inputs := make([]preparedNode, 0, len(checked.Nodes))
	material := sha256.New()
	certificates := map[string]control.CertificateMetadata{}
	materials := map[string]retainedCertificate{}
	for index, node := range checked.Nodes {
		address := netip.MustParseAddr(node.Settings.Listen).Unmap()
		for _, previous := range checked.Nodes[:index] {
			existing := previous.Settings
			other := netip.MustParseAddr(existing.Listen).Unmap()
			end, otherEnd := node.Settings.ListenPortEnd, existing.ListenPortEnd
			if end == 0 {
				end = node.Settings.Port
			}
			if otherEnd == 0 {
				otherEnd = existing.Port
			}
			if node.Settings.Port <= otherEnd && existing.Port <= end && (address == other || address.IsUnspecified() || other.IsUnspecified()) {
				return fail()
			}
		}
		members := make([]Member, 0, len(node.Members))
		for _, m := range node.Members {
			members = append(members, Member{m.ID, m.Password})
		}
		if node.Settings.Protocol == "shadowsocks" && node.Settings.Cipher == "2022-blake3-chacha20-poly1305" {
			assigned := make([]Shadowsocks2022PortMember, 0, len(node.Members))
			for _, m := range node.Members {
				assigned = append(assigned, Shadowsocks2022PortMember{Member: Member{ID: m.ID, Password: m.Password}, Port: node.Settings.Port + *m.PortOffset})
			}
			input := Shadowsocks2022ChaCha{Listen: node.Settings.Listen, Port: node.Settings.Port, PortEnd: node.Settings.ListenPortEnd, Members: assigned}
			inputs = append(inputs, preparedNode{input.Listen, input.Port, func(r *Runtime, revision uint64) error { return r.ApplyShadowsocks2022ChaCha(revision, input) }})
			continue
		}
		if node.Settings.Protocol == "shadowsocks" && ss2022keys.Size(node.Settings.Cipher) > 0 {
			input := Shadowsocks2022{Listen: node.Settings.Listen, Port: node.Settings.Port, Cipher: node.Settings.Cipher, ServerKey: node.ServerKey, Members: members}
			inputs = append(inputs, preparedNode{input.Listen, input.Port, func(r *Runtime, revision uint64) error { return r.ApplyShadowsocks2022(revision, input) }})
			continue
		}
		if node.Settings.Protocol == "shadowsocks" {
			input := Shadowsocks{Listen: node.Settings.Listen, Port: node.Settings.Port, Cipher: node.Settings.Cipher, Members: members}
			inputs = append(inputs, preparedNode{input.Listen, input.Port, func(r *Runtime, revision uint64) error { return r.ApplyShadowsocks(revision, input) }})
			continue
		}
		if node.Settings.Protocol == "mieru" {
			input := Mieru{TrafficPattern: node.Settings.TrafficPattern, PortEnd: node.Settings.ListenPortEnd, Listen: node.Settings.Listen, Port: node.Settings.Port, Transport: node.Settings.Transport, Accounts: proxyAccounts(node.Members)}
			inputs = append(inputs, preparedNode{input.Listen, input.Port, func(r *Runtime, revision uint64) error { return r.ApplyMieru(revision, input) }})
			continue
		}
		if node.Settings.UsesProxyAccounts() && !node.Settings.UsesTLS() {
			input := TLSNode{Listen: node.Settings.Listen, Port: node.Settings.Port}
			inputs = append(inputs, preparedNode{input.Listen, input.Port, accountProxyApply(node, input)})
			continue
		}
		if (node.Settings.Protocol == "vless" || node.Settings.Protocol == "trojan") && node.Settings.Security == "reality" {
			transport := nodeTransport(node, members)
			transport.Reality = &Reality{Target: node.Settings.RealityTarget, PrivateKey: node.RealityPrivateKey, ShortID: node.Settings.RealityShortID}
			if node.Settings.Protocol == "trojan" {
				inputs = append(inputs, preparedNode{transport.Listen, transport.Port, func(r *Runtime, revision uint64) error { return r.Apply(revision, transport) }})
			} else {
				input := VLESS{TLSNode: transport, Flow: node.Settings.Flow, Decryption: node.VlessDecryption}
				inputs = append(inputs, preparedNode{input.Listen, input.Port, func(r *Runtime, revision uint64) error { return r.ApplyVLESS(revision, input) }})
			}
			continue
		}
		if (node.Settings.Protocol == "vmess" || node.Settings.Protocol == "vless") && node.Settings.Security == "none" {
			input := nodeTransport(node, members)
			input.DisableTLS = true
			if node.Settings.Protocol == "vmess" {
				inputs = append(inputs, preparedNode{input.Listen, input.Port, func(r *Runtime, revision uint64) error { return r.ApplyVMess(revision, input) }})
			} else {
				vless := VLESS{TLSNode: input, Decryption: node.VlessDecryption}
				inputs = append(inputs, preparedNode{input.Listen, input.Port, func(r *Runtime, revision uint64) error { return r.ApplyVLESS(revision, vless) }})
			}
			continue
		}
		if f.certificates == nil && node.IssuedCertificate == nil {
			return certificateFailure()
		}
		var previous *control.CertificateMaterial
		if cached, ok := f.certificateMaterials[node.ID]; ok && cached.requestID == "" && node.IssuedCertificate == nil && cached.alias == node.Settings.CertificateRef && cached.material.Metadata.ServerName == node.Settings.ServerName {
			previous = &cached.material
		}
		var cert control.CertificateMaterial
		var err error
		if binding := node.IssuedCertificate; binding != nil {
			if f.issued == nil || f.issuedRoots == nil {
				return certificateFailure()
			}
			local, e := f.issued.SelectedMaterial(certrequest.Intent{RequestID: binding.RequestID, MachineID: node.MachineID, NodeID: node.ID, NodeRevision: node.Revision, ServerName: node.Settings.ServerName}, binding.CSRHash, binding.Fingerprint, f.issuedRoots, time.Now())
			err = e
			if e == nil {
				cert = control.CertificateMaterial{Certificate: local.Certificate, PrivateKey: local.PrivateKey, Roots: f.issuedRoots, Metadata: control.CertificateMetadata{IssuedRequest: &control.IssuedCertificateIdentity{RequestID: binding.RequestID, CSRHash: binding.CSRHash}, ReloadState: "loaded", FingerprintSHA256: local.Metadata.Fingerprint, ServerName: node.Settings.ServerName, NotBefore: local.Metadata.NotBefore, NotAfter: local.Metadata.NotAfter, TrustStore: local.Metadata.TrustStore}}
			}
		} else {
			cert, err = f.certificates.ResolveRetaining(node.Settings.CertificateRef, node.Settings.ServerName, previous)
		}
		if err != nil {
			return certificateFailure()
		}
		certificates[node.ID] = cert.Metadata
		retained := retainedCertificate{alias: node.Settings.CertificateRef, material: cert}
		if node.IssuedCertificate != nil {
			retained.requestID = node.IssuedCertificate.RequestID
		}
		materials[node.ID] = retained
		material.Write(cert.Certificate)
		material.Write(cert.PrivateKey)
		input := nodeTransport(node, members)
		input.Certificate = cert.Certificate
		input.PrivateKey = cert.PrivateKey
		input.Roots = cert.Roots
		if node.Settings.Protocol == "hysteria" {
			quicInput := Hysteria{XPlusPassword: node.ObfsPassword, Transport: input, SendBPS: node.Settings.SendBPS, ReceiveBPS: node.Settings.ReceiveBPS}
			inputs = append(inputs, preparedNode{input.Listen, input.Port, func(r *Runtime, revision uint64) error { return r.ApplyHysteria(revision, quicInput) }})
		} else if node.Settings.Protocol == "hysteria2" {
			obfsPassword := node.Settings.SalamanderPassword
			if node.Settings.ObfsEnabled {
				obfsPassword = node.ObfsPassword
			}
			quicInput := Hysteria2{Transport: input, SendBPS: node.Settings.SendBPS, ReceiveBPS: node.Settings.ReceiveBPS, IgnoreClientBandwidth: node.Settings.IgnoreClientBandwidth, SalamanderPassword: obfsPassword}
			inputs = append(inputs, preparedNode{input.Listen, input.Port, func(r *Runtime, revision uint64) error { return r.ApplyHysteria2(revision, quicInput) }})
		} else if node.Settings.Protocol == "tuic" {
			input.Members = nil
			accounts := make([]TUICMember, 0, len(node.Members))
			for _, member := range node.Members {
				accounts = append(accounts, TUICMember{ID: member.ID, UUID: member.UUID, Password: member.Password})
			}
			quicInput := TUIC{Transport: input, Accounts: accounts, CongestionControl: node.Settings.CongestionControl, ALPN: node.Settings.ALPN}
			inputs = append(inputs, preparedNode{input.Listen, input.Port, func(r *Runtime, revision uint64) error { return r.ApplyTUIC(revision, quicInput) }})
		} else if node.Settings.Protocol == "naive" {
			input.Members = nil
			naiveInput := Naive{Transport: input, Accounts: proxyAccounts(node.Members), HTTP3: node.Settings.QUIC, UDPOverTCP: node.Settings.UDPOverTCP}
			inputs = append(inputs, preparedNode{input.Listen, input.Port, func(r *Runtime, revision uint64) error { return r.ApplyNaive(revision, naiveInput) }})
		} else if node.Settings.Protocol == "anytls" {
			anyInput := AnyTLS{Transport: input, PaddingScheme: strings.Join(node.Settings.PaddingScheme, "\n")}
			inputs = append(inputs, preparedNode{input.Listen, input.Port, func(r *Runtime, revision uint64) error { return r.ApplyAnyTLS(revision, anyInput) }})
		} else if node.Settings.UsesProxyAccounts() {
			input.Members = nil
			inputs = append(inputs, preparedNode{input.Listen, input.Port, accountProxyApply(node, input)})
		} else if node.Settings.Protocol == "vless" {
			vless := VLESS{TLSNode: input, Flow: node.Settings.Flow, Decryption: node.VlessDecryption}
			inputs = append(inputs, preparedNode{input.Listen, input.Port, func(r *Runtime, revision uint64) error { return r.ApplyVLESS(revision, vless) }})
		} else if node.Settings.Protocol == "vmess" {
			inputs = append(inputs, preparedNode{input.Listen, input.Port, func(r *Runtime, revision uint64) error { return r.ApplyVMess(revision, input) }})
		} else {
			inputs = append(inputs, preparedNode{input.Listen, input.Port, func(r *Runtime, revision uint64) error { return r.Apply(revision, input) }})
		}
	}
	var materialHash [32]byte
	copy(materialHash[:], material.Sum(nil))
	if f.state.AppliedRevision == checked.Revision && f.materialHash == materialHash && (f.state.CoreState == "running" || (f.state.CoreState == "stopped" && len(inputs) == 0)) {
		f.appliedCertificates = certificates
		f.certificateMaterials = materials
		return nil
	}
	wanted := make(map[string]nodeconfig.Node, len(checked.Nodes))
	for _, n := range checked.Nodes {
		wanted[n.ID] = n
	}
	for id, current := range f.nodes {
		next, ok := wanted[id]
		old := f.appliedNodes[id]
		if ok && reflect.DeepEqual(materials[id].material.Metadata, f.certificateMaterials[id].material.Metadata) {
			if reflect.DeepEqual(old, next) {
				if (f.meterRevision != checked.MeterRevision || !reflect.DeepEqual(f.boundaries, checked.MeterBoundaries)) && len(old.AccessOwners) > 0 {
					if err := f.cutNode(id, current, time.Time{}, persist); err != nil {
						return errors.Join(fail(), err)
					}
				}
				continue
			}
			oldMembers, nextMembers := old.Members, next.Members
			old.Members, next.Members = nil, nil
			old.AccessOwners, next.AccessOwners = nil, nil
			old.Revision = next.Revision
			// The first user establishes the protocol account template (including
			// VLESS flow). An empty listener has no ordinary streams to preserve.
			if len(oldMembers) > 0 && reflect.DeepEqual(old, next) && current.instance.changeUsers != nil {
				if err := current.changeAccess(next.Revision, oldMembers, nextMembers, func(u Usage) error {
					if persist != nil {
						u.ControlRevision = f.meterRevision
						tail, err := accountUsage(u, f.appliedNodes[id].AccessOwners)
						if err != nil {
							return err
						}
						return persist(id, tail)
					}
					return nil
				}); err != nil {
					return errors.Join(fail(), err)
				}
				continue
			}
		}
		if err := current.Close(); err != nil {
			return fail()
		}
		delete(f.nodes, id)
	}
	f.state.CoreState = "starting"
	for i, input := range inputs {
		n := checked.Nodes[i]
		node := f.nodes[n.ID]
		if node == nil {
			node = &Runtime{}
			if err := input.apply(node, n.Revision); err != nil {
				return errors.Join(fail(), ErrListenerStart)
			}
		}
		if f.Diagnostics != nil {
			node.instance.observe(&nodeObserver{f.Diagnostics, n.ID, n.Settings.Protocol, n.Revision})
		}
		f.nodes[n.ID] = node
	}
	f.meterRevision = checked.MeterRevision
	f.boundaries = checked.MeterBoundaries
	f.appliedNodes = wanted
	f.appliedCertificates = certificates
	f.certificateMaterials = materials
	f.state.AppliedRevision = checked.Revision
	f.materialHash = materialHash
	f.state.CoreState = "running"
	if len(inputs) == 0 {
		f.state.CoreState = "stopped"
	}
	return nil
}

func proxyAccounts(members []nodeconfig.Member) []ProxyAccount {
	accounts := make([]ProxyAccount, len(members))
	for index, member := range members {
		accounts[index] = ProxyAccount{ID: member.ID, Username: member.Username, Password: member.Password}
	}
	return accounts
}

func accountProxyApply(node nodeconfig.Node, transport TLSNode) func(*Runtime, uint64) error {
	accounts := proxyAccounts(node.Members)
	secure := node.Settings.UsesTLS()
	return func(runtime *Runtime, revision uint64) error {
		if node.Settings.Protocol == "socks" {
			return runtime.ApplySOCKS(revision, SOCKS{Transport: transport, TLS: secure, Accounts: accounts, Probe: node.Probe})
		}
		return runtime.ApplyHTTP(revision, HTTP{Transport: transport, TLS: secure, Accounts: accounts})
	}
}

func nodeTransport(node nodeconfig.Node, members []Member) TLSNode {
	return TLSNode{Multiplex: node.Settings.Multiplex, ECHServerKeys: node.ECHServerKeys, XHTTPExtra: node.Settings.XHTTPExtra, H2Hosts: node.Settings.H2Hosts, H2Path: node.Settings.H2Path, H2Host: node.Settings.H2Host, XHTTPPath: node.Settings.XHTTPPath, XHTTPHost: node.Settings.XHTTPHost, XHTTPMode: node.Settings.XHTTPMode, HTTPUpgradePath: node.Settings.HTTPUpgradePath, HTTPUpgradeHost: node.Settings.HTTPUpgradeHost, GRPCServiceName: node.Settings.GRPCServiceName, Network: node.Settings.Network, WebSocketPath: node.Settings.WebSocketPath, WebSocketHost: node.Settings.WebSocketHost, Listen: node.Settings.Listen, Port: node.Settings.Port, ServerName: node.Settings.ServerName, Members: members}
}
