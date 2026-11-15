import type { nodeSummarySchema, z } from "@palsproxy/contracts";
export function nodeProtocolLabel(settings:z.infer<typeof nodeSummarySchema>["settings"]):string {
 const transport=(settings.protocol==="trojan"||settings.protocol==="vmess"||settings.protocol==="vless")&&settings.network&&settings.network!=="tcp"?" · "+({ws:"WebSocket",grpc:"gRPC",httpupgrade:"HTTPUpgrade",xhttp:"XHTTP",h2:"HTTP/2"} as const)[settings.network]:"";
 return (settings.protocol === "naive" ? (settings.quic ? "Naive · HTTP/3" : "Naive · TLS") : settings.protocol === "mieru" ? "Mieru · " + settings.transport.toUpperCase() : settings.protocol === "hysteria" ? "Hysteria · QUIC" : settings.protocol === "hysteria2" ? "Hysteria2 · QUIC" : settings.protocol === "tuic" ? "TUIC · QUIC" : settings.protocol === "anytls" ? "AnyTLS · TLS" : (settings.protocol === "http"||settings.protocol === "socks") ? (settings.protocol === "socks" ? "SOCKS5" : "HTTP")+(settings.tls_enabled?" · TLS":"") : settings.protocol === "shadowsocks" ? "Shadowsocks · " + settings.cipher : settings.protocol === "vmess" ? (settings.security==="none" ? "VMess" : "VMess · TLS") : settings.protocol === "vless" ? (settings.security === "reality" ? "VLESS · Reality" : settings.security==="none" ? "VLESS" : "VLESS · TLS") + (settings.flow ? " · Vision" : "") : settings.protocol==="trojan" && settings.security==="reality" ? "Trojan · Reality" : "Trojan · TLS") + transport;
}

export function nodeEndpoint(settings:z.infer<typeof nodeSummarySchema>["settings"]):string {
 const host=settings.server.includes(":")?"["+settings.server+"]":settings.server;
 const ports=(settings.protocol==="hysteria"||settings.protocol==="hysteria2")&&settings.ports?settings.ports:(settings.protocol==="mieru"||settings.protocol==="shadowsocks")&&settings.server_port_end!==undefined?`${settings.server_port}–${settings.server_port_end}`:settings.server_port;
 return host+":"+ports;
}
