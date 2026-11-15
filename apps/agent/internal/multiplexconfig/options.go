package multiplexconfig

import "errors"

type Brutal struct {
	UpMbps   uint64 `json:"up_mbps"`
	DownMbps uint64 `json:"down_mbps"`
}
type Options struct {
	Protocol       string  `json:"protocol,omitempty"`
	MaxConnections int     `json:"max_connections,omitempty"`
	Padding        bool    `json:"padding,omitempty"`
	Brutal         *Brutal `json:"brutal,omitempty"`
}

func (o *Options) Validate() error {
	if o == nil {
		return nil
	}
	if (o.Protocol != "" && o.Protocol != "yamux" && o.Protocol != "smux" && o.Protocol != "h2mux") || o.MaxConnections < 0 || o.MaxConnections > 32 {
		return errors.New("invalid multiplex configuration")
	}
	if o.Brutal != nil && (o.Brutal.UpMbps < 1 || o.Brutal.DownMbps < 1 || o.Brutal.UpMbps > 1000000 || o.Brutal.DownMbps > 1000000) {
		return errors.New("invalid multiplex brutal bandwidth")
	}
	return nil
}
func (o *Options) SendBPS() uint64 {
	if o == nil || o.Brutal == nil {
		return 0
	}
	return o.Brutal.UpMbps * 125000
}
func (o *Options) ReceiveBPS() uint64 {
	if o == nil || o.Brutal == nil {
		return 0
	}
	return o.Brutal.DownMbps * 125000
}
