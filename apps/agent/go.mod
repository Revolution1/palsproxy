module palsproxy/agent

go 1.27.0

toolchain go1.27.4

replace github.com/sagernet/sing-shadowsocks => ./third_party/sing-shadowsocks

replace github.com/xtls/xray-core => ./third_party/xray-core

replace github.com/anytls/sing-anytls => ./third_party/sing-anytls

replace github.com/sagernet/sing => ./third_party/sing

require (
	github.com/anytls/sing-anytls v0.0.11
	github.com/coreos/go-systemd/v22 v22.8.0
	github.com/enfein/mieru/v3 v3.39.0
	github.com/google/uuid v1.6.0
	github.com/miekg/dns v1.1.72
	github.com/ncruces/go-sqlite3 v0.39.0
	github.com/sagernet/quic-go v0.59.0-sing-box-mod.2
	github.com/sagernet/sing v0.8.2
	github.com/sagernet/sing-mux v0.3.4
	github.com/sagernet/sing-quic v0.6.5
	github.com/sagernet/sing-shadowsocks v0.2.7
	github.com/shirou/gopsutil/v4 v4.26.9
	github.com/xtls/xray-core v1.260327.0
	go.etcd.io/bbolt v1.5.0
	golang.org/x/crypto v0.60.0
	golang.org/x/mod v0.43.0
	golang.org/x/net v0.63.0
	google.golang.org/protobuf v1.36.11
	palsproxy/naivecodec v0.0.0
)

require (
	github.com/andybalholm/brotli v1.0.6 // indirect
	github.com/apernet/quic-go v0.59.1-0.20260217092621-db4786c77a22 // indirect
	github.com/cloudflare/circl v1.6.3 // indirect
	github.com/ebitengine/purego v0.11.1 // indirect
	github.com/ghodss/yaml v1.0.1-0.20220118164431-d8423dcdf344 // indirect
	github.com/go-ole/go-ole v1.2.6 // indirect
	github.com/gofrs/uuid/v5 v5.3.2 // indirect
	github.com/google/btree v1.1.3 // indirect
	github.com/gorilla/websocket v1.5.3 // indirect
	github.com/hashicorp/yamux v0.1.2 // indirect
	github.com/juju/ratelimit v1.0.2 // indirect
	github.com/klauspost/compress v1.17.4 // indirect
	github.com/klauspost/cpuid/v2 v2.3.0 // indirect
	github.com/lufia/plan9stats v0.0.0-20211012122336-39d0f177ccd0 // indirect
	github.com/ncruces/go-sqlite3-wasm/v6 v6.8.35500 // indirect
	github.com/ncruces/julianday v1.0.0 // indirect
	github.com/pelletier/go-toml v1.9.5 // indirect
	github.com/pires/go-proxyproto v0.11.0 // indirect
	github.com/power-devops/perfstat v0.0.0-20260805114148-88456608a4f6 // indirect
	github.com/quic-go/qpack v0.6.0 // indirect
	github.com/refraction-networking/utls v1.8.3-0.20260301010127-aa6edf4b11af // indirect
	github.com/sagernet/smux v1.5.50-sing-box-mod.1 // indirect
	github.com/tklauser/go-sysconf v0.4.0 // indirect
	github.com/tklauser/numcpus v0.12.0 // indirect
	github.com/vishvananda/netlink v1.3.1 // indirect
	github.com/vishvananda/netns v0.0.5 // indirect
	github.com/xtls/reality v0.0.0-20260322125925-9234c772ba8f // indirect
	github.com/yusufpapurcu/wmi v1.2.4 // indirect
	go4.org/netipx v0.0.0-20231129151722-fdeea329fbba // indirect
	golang.org/x/exp v0.0.0-20250911091902-df9299821621 // indirect
	golang.org/x/sync v0.25.0 // indirect
	golang.org/x/sys v0.51.0 // indirect
	golang.org/x/text v0.44.0 // indirect
	golang.org/x/time v0.12.0 // indirect
	golang.org/x/tools v0.53.0 // indirect
	golang.zx2c4.com/wintun v0.0.0-20230126152724-0fa3db229ce2 // indirect
	golang.zx2c4.com/wireguard v0.0.0-20250521234502-f333402bd9cb // indirect
	google.golang.org/genproto/googleapis/rpc v0.0.0-20251202230838-ff82c1b0f217 // indirect
	google.golang.org/grpc v1.79.3 // indirect
	gopkg.in/yaml.v2 v2.4.0 // indirect
	gvisor.dev/gvisor v0.0.0-20260122175437-89a5d21be8f0 // indirect
	lukechampine.com/blake3 v1.4.1 // indirect
)

replace palsproxy/naivecodec => ./third_party/naive-codec

replace github.com/sagernet/sing-quic => ./third_party/sing-quic

replace github.com/sagernet/sing-mux => ./third_party/sing-mux
