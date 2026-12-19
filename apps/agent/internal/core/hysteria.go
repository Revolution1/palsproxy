package core

import (
	"context"
	"errors"
	"time"

	"github.com/sagernet/sing-quic/hysteria"
	"github.com/sagernet/sing/common/auth"
	"github.com/sagernet/sing/common/logger"
)

type Hysteria struct {
	XPlusPassword       string
	Transport           TLSNode
	SendBPS, ReceiveBPS uint64
}

func StartHysteria(input Hysteria) (*Instance, error) {
	if len(input.XPlusPassword) > 512 || input.SendBPS < hysteria.MinSpeedBPS || input.ReceiveBPS < hysteria.MinSpeedBPS || input.SendBPS > 125000000000 || input.ReceiveBPS > 125000000000 {
		return nil, errors.New("invalid Hysteria settings")
	}
	return startQUICProxy(input.Transport, func(ctx context.Context, handler *quicForwarder, config *standardTLSConfig) (quicProxyService, error) {
		service, err := hysteria.NewService[string](hysteria.ServiceOptions{Context: ctx, Logger: logger.NOP(), TLSConfig: config, SendBPS: input.SendBPS, ReceiveBPS: input.ReceiveBPS, XPlusPassword: input.XPlusPassword, UDPTimeout: time.Minute, Handler: handler})
		if err != nil {
			return nil, err
		}
		ids, passwords := make([]string, len(input.Transport.Members)), make([]string, len(input.Transport.Members))
		for index, member := range input.Transport.Members {
			ids[index], passwords[index] = member.ID, member.Password
		}
		service.UpdateUsers(handler.server.transportNames(ids), passwords)
		handler.server.configureProbeUsers(memberProbeUsers(input.Transport.Members), func(values []auth.User) error {
			ids, passwords := splitProbeUsers(values)
			service.UpdateUsers(handler.server.transportNames(ids), passwords)
			return nil
		})
		return service, nil
	})
}
