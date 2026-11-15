package core

import (
	"context"
	"errors"
	"io"
	"net/netip"
	"palsproxy/agent/internal/probeidentity"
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
	normal := map[string]bool{}
	var template proto.Message
	for _, user := range users.GetUsers(ctx) {
		normal[user.Email] = true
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
	registry := &accountProxyServer{ctx: ctx, accounts: map[string]*memberProxyCounter{}}
	for email := range normal {
		registry.accounts[email] = &memberProxyCounter{id: email}
	}
	registry.installProbeUser = func(profile probeidentity.Profile) error {
		if normal[profile.Username] || users.GetUser(ctx, profile.Username) != nil {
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
	om, ok := instance.GetFeature(outbound.ManagerType()).(outbound.Manager)
	if !ok {
		return errors.New("outbound manager unavailable")
	}
	direct := om.GetHandler("direct")
	if direct == nil {
		return nil
	}
	gate := &probeOutbound{Handler: direct, registry: registry, normal: normal}
	if om.RemoveHandler(ctx, "direct") != nil {
		return errors.New("unable to register diagnostic gate")
	}
	if om.AddHandler(ctx, gate) != nil {
		return errors.New("unable to register diagnostic gate")
	}
	instance.probeServer = registry
	return nil
}

type probeOutbound struct {
	multiplex *multiplexServer
	outbound.Handler
	registry *accountProxyServer
	normal   map[string]bool
}

func (h *probeOutbound) Dispatch(ctx context.Context, link *transport.Link) {
	inbound := session.InboundFromContext(ctx)
	if inbound == nil || inbound.User == nil {
		h.Handler.Dispatch(ctx, link)
		return
	}
	if h.normal[inbound.User.Email] {
		if h.multiplex != nil {
			h.multiplex.dispatch(ctx, link, inbound)
			return
		}
		h.Handler.Dispatch(ctx, link)
		return
	}
	counter := h.registry.account(inbound.User.Email)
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
