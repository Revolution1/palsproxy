package core

import (
	"context"
	"errors"
	"io"
	"net/netip"
	"palsproxy/agent/internal/nodeconfig"
	"palsproxy/agent/internal/probeidentity"
	"strings"
	"sync/atomic"
	"time"

	"github.com/xtls/xray-core/common"
	"github.com/xtls/xray-core/common/buf"
	"github.com/xtls/xray-core/common/protocol"
	"github.com/xtls/xray-core/common/serial"
	"github.com/xtls/xray-core/common/session"
	"github.com/xtls/xray-core/features/inbound"
	"github.com/xtls/xray-core/features/outbound"
	"github.com/xtls/xray-core/proxy"
	"github.com/xtls/xray-core/proxy/shadowsocks"
	ss2022 "github.com/xtls/xray-core/proxy/shadowsocks_2022"
	"github.com/xtls/xray-core/proxy/trojan"
	"github.com/xtls/xray-core/proxy/vless"
	"github.com/xtls/xray-core/proxy/vmess"
	"github.com/xtls/xray-core/transport"
	"google.golang.org/protobuf/proto"
)

// Use the same public UserManager API as the reference Agent. Ordinary users
// keep their connections, revision and counter epoch during diagnostic changes.
func attachXrayProbes(ctx context.Context, instance *Instance, config map[string]any) error {
	inbounds, ok := config["inbounds"].([]any)
	if ok && len(inbounds) > 0 {
		if first, ok := inbounds[0].(map[string]any); ok {
			if tag, _ := first["tag"].(string); strings.HasPrefix(tag, "managed-ss2022-member-") {
				return attachPortAccess(ctx, instance, inbounds)
			}
		}
	}
	if !ok || len(inbounds) != 1 {
		return nil
	}
	input, ok := inbounds[0].(map[string]any)
	if !ok {
		return nil
	}
	tag, _ := input["tag"].(string)
	name, _ := input["protocol"].(string)
	if tag != "managed-"+name || (name != "vmess" && name != "vless" && name != "trojan" && name != "shadowsocks") {
		return nil
	}
	im, ok := instance.GetFeature(inbound.ManagerType()).(inbound.Manager)
	if !ok {
		return errors.New("inbound manager unavailable")
	}
	handler, err := im.GetHandler(ctx, tag)
	if err != nil {
		return errors.New("inbound handler unavailable")
	}
	getter, ok := handler.(proxy.GetInbound)
	if !ok {
		return errors.New("inbound users unavailable")
	}
	users, ok := getter.GetInbound().(proxy.UserManager)
	if !ok {
		return errors.New("inbound users unavailable")
	}
	registry := &accountProxyServer{ctx: ctx, accounts: map[string]*memberProxyCounter{}}
	var template proto.Message
	for _, user := range users.GetUsers(ctx) {
		registry.accounts[user.Email] = &memberProxyCounter{id: user.Email, xrayUser: user}
		if template == nil {
			template = user.Account.ToProto()
		}
	}
	// An empty listener remains valid; use the protocol's default account form.
	if template == nil {
		switch name {
		case "vmess":
			template = &vmess.Account{SecuritySettings: &protocol.SecurityConfig{Type: protocol.SecurityType_AUTO}}
		case "vless":
			template = &vless.Account{}
		case "trojan":
			template = &trojan.Account{}
		default:
			return nil
		}
	}
	registry.installProbeUser = func(profile probeidentity.Profile) error {
		if registry.accounts[profile.Username] != nil || users.GetUser(ctx, profile.Username) != nil {
			return errors.New("diagnostic identity conflict")
		}
		account := proto.Clone(template)
		switch a := account.(type) {
		case *vmess.Account:
			a.Id = probeidentity.UUID(profile.Password)
		case *vless.Account:
			a.Id = probeidentity.UUID(profile.Password)
		case *trojan.Account:
			a.Password = profile.Password
		case *shadowsocks.Account:
			a.Password = profile.Password
		default:
			return errors.New("unsupported diagnostic account")
		}
		user, err := (&protocol.User{Email: profile.Username, Level: 1, Account: serial.ToTypedMessage(account)}).ToMemoryUser()
		if err != nil {
			return errors.New("invalid diagnostic identity")
		}
		if users.AddUser(ctx, user) != nil {
			return errors.New("unable to install diagnostic identity")
		}
		return nil
	}
	registry.removeProbeUser = func(email string) error {
		if users.GetUser(ctx, email) == nil {
			return nil
		}
		if users.RemoveUser(ctx, email) != nil {
			return errors.New("unable to remove diagnostic identity")
		}
		return nil
	}
	if err := registerAccessGate(ctx, instance, registry); err != nil {
		return err
	}
	instance.changeUsers = func(old, next []nodeconfig.Member, cut func() error) error {
		return registry.updateAccess(old, next, cut, func(removed, added []nodeconfig.Member) error {
			for _, m := range removed {
				if err := users.RemoveUser(ctx, m.ID); err != nil {
					return errors.New("unable to retire access")
				}
			}
			for _, m := range added {
				account := proto.Clone(template)
				switch a := account.(type) {
				case *vmess.Account:
					a.Id = m.Password
				case *vless.Account:
					a.Id = m.Password
				case *trojan.Account:
					a.Password = m.Password
				case *shadowsocks.Account:
					a.Password = m.Password
				case *ss2022.Account:
					a.Key = m.Password
				default:
					return errors.New("unsupported access account")
				}
				user, err := (&protocol.User{Email: m.ID, Account: serial.ToTypedMessage(account)}).ToMemoryUser()
				if err != nil || users.AddUser(ctx, user) != nil {
					return errors.New("unable to register access")
				}
				registry.accounts[m.ID].xrayUser = user
			}
			return nil
		})
	}
	return nil
}

type probeOutbound struct {
	multiplex *multiplexServer
	outbound.Handler
	registry *accountProxyServer
}

// Native mux copies the authenticated inbound context into each new stream.
// Its email remains the stable stats key, even when the account was replaced.
// Check the original user object, or the unique inbound tag on single-user
// ChaCha ports where Xray creates a fresh MemoryUser for each connection.
func (h *probeOutbound) authenticatedCounter(in *session.Inbound) *memberProxyCounter {
	c := h.registry.account(in.User.Email)
	if c == nil || c.probe != nil {
		return c
	}
	if c.xrayUser != nil && c.xrayUser == in.User || c.xrayTag != "" && c.xrayTag == in.Tag {
		return c
	}
	return nil
}

func (h *probeOutbound) Dispatch(ctx context.Context, link *transport.Link) {
	inbound := session.InboundFromContext(ctx)
	if inbound == nil || inbound.User == nil {
		h.Handler.Dispatch(ctx, link)
		return
	}
	counter := h.authenticatedCounter(inbound)
	if counter != nil && counter.probe == nil {
		ctx, cancel := context.WithCancel(ctx)
		defer cancel()
		stop := func() {
			cancel()
			if inbound.Conn != nil {
				_ = inbound.Conn.Close()
			}
			common.Interrupt(link.Reader)
			common.Interrupt(link.Writer)
		}
		leave, ok := counter.sessions.register(stop)
		if !ok {
			stop()
			return
		}
		defer leave()
		if h.multiplex != nil {
			h.multiplex.dispatch(ctx, link, inbound)
			return
		}
		h.Handler.Dispatch(ctx, link)
		return
	}
	fail := func() { common.Interrupt(link.Reader); common.Interrupt(link.Writer) }
	if counter == nil || counter.probe == nil {
		fail()
		return
	}
	outbounds := session.OutboundsFromContext(ctx)
	if len(outbounds) == 0 {
		fail()
		return
	}
	target := outbounds[len(outbounds)-1].Target
	if target.Network.SystemString() != "tcp" || !target.Address.Family().IsIP() {
		fail()
		return
	}
	address, ok := netip.AddrFromSlice(target.Address.IP())
	if !ok || !counter.probe.Allows(netip.AddrPortFrom(address, uint16(target.Port)), time.Now()) || counter.probeRevoked.Load() || !counter.probeUsed.CompareAndSwap(false, true) {
		fail()
		return
	}
	deadline := time.Now().Add(probeidentity.MaxConnectionTime)
	if counter.probe.ExpiresAt.Before(deadline) {
		deadline = counter.probe.ExpiresAt
	}
	ctx, cancel := context.WithDeadline(ctx, deadline)
	counter.mu.Lock()
	if counter.probeRevoked.Load() {
		counter.mu.Unlock()
		cancel()
		fail()
		return
	}
	counter.probeCancel = cancel
	counter.mu.Unlock()
	stop := context.AfterFunc(ctx, fail)
	defer func() { cancel(); stop(); counter.mu.Lock(); counter.probeCancel = nil; counter.mu.Unlock() }()
	h.Handler.Dispatch(ctx, &transport.Link{Reader: &probeBufferReader{Reader: link.Reader, remaining: probeidentity.MaxBytes, counter: &counter.upload}, Writer: &probeBufferWriter{Writer: link.Writer, remaining: probeidentity.MaxBytes, counter: &counter.download}})
}

type probeBufferReader struct {
	buf.Reader
	remaining int32
	counter   *atomic.Int64
}

func (r *probeBufferReader) ReadMultiBuffer() (buf.MultiBuffer, error) {
	if r.remaining <= 0 {
		return nil, io.EOF
	}
	data, err := r.Reader.ReadMultiBuffer()
	if data.Len() > r.remaining {
		var rest buf.MultiBuffer
		rest, data = buf.SplitSize(data, r.remaining)
		// SplitSize moves whole buffers first; split its remaining first buffer
		// once more when the budget ends in the middle of that buffer.
		if budget := r.remaining - data.Len(); budget > 0 && rest.Len() > 0 {
			var tail buf.MultiBuffer
			rest, tail = buf.SplitSize(rest, budget)
			data = append(data, tail...)
		}
		buf.ReleaseMulti(rest)
		err = io.EOF
	}
	size := data.Len()
	r.remaining -= size
	r.counter.Add(int64(size))
	return data, err
}

type probeBufferWriter struct {
	buf.Writer
	remaining int32
	counter   *atomic.Int64
}

func (w *probeBufferWriter) WriteMultiBuffer(data buf.MultiBuffer) error {
	size := data.Len()
	if size > w.remaining {
		buf.ReleaseMulti(data)
		return io.ErrShortWrite
	}
	if err := w.Writer.WriteMultiBuffer(data); err != nil {
		return err
	}
	w.remaining -= size
	w.counter.Add(int64(size))
	return nil
}

func registerAccessGate(ctx context.Context, instance *Instance, registry *accountProxyServer) error {
	om, ok := instance.GetFeature(outbound.ManagerType()).(outbound.Manager)
	if !ok {
		return errors.New("outbound manager unavailable")
	}
	direct := om.GetHandler("direct")
	if direct == nil {
		return nil
	}
	gate := &probeOutbound{Handler: direct, registry: registry}
	if om.RemoveHandler(ctx, "direct") != nil {
		return errors.New("unable to register diagnostic gate")
	}
	if om.AddHandler(ctx, gate) != nil {
		return errors.New("unable to register diagnostic gate")
	}
	instance.probeServer = registry
	return nil
}
