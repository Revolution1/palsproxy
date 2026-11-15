package core

import (
	_ "github.com/xtls/xray-core/proxy/vmess/inbound"
	_ "github.com/xtls/xray-core/proxy/vmess/outbound"
)

// VMess uses shared transports with TLS by default or explicit no TLS. Member.Password holds a
// private canonical UUID credential, never the public circle member ID.
type VMess = TLSNode

func StartVMess(input VMess) (*Instance, error) {
	clients, err := uuidMemberClients(input)
	if err != nil {
		return nil, err
	}
	return startTLSNode(input, "vmess", clients)
}
