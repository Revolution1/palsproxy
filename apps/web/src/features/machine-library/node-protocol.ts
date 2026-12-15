import type { nodeSummarySchema, z } from "@palsproxy/contracts";
export function nodeProtocolLabel(settings:z.infer<typeof nodeSummarySchema>["settings"]):string {
 switch (settings.protocol) {
   case "vless":
   case "vmess":
   case "trojan": {
     const name = {vless:"VLESS", vmess:"VMess", trojan:"Trojan"}[settings.protocol];
     const transport = {tcp:"TCP", ws:"WebSocket", grpc:"gRPC", httpupgrade:"HTTPUpgrade", xhttp:"XHTTP", h2:"HTTP/2"}[settings.network ?? "tcp"];
     const security = settings.security === "reality" ? "REALITY" : settings.security === "none" ? null : "TLS";
     return [name, security, transport, settings.protocol === "vless" && settings.flow && "Vision"].filter(Boolean).join(" + ");
   }
   case "shadowsocks": return "Shadowsocks + " + settings.cipher;
   case "naive": return settings.quic ? "Naive + TLS + HTTP/3" : "Naive + TLS + TCP";
   case "mieru": return "Mieru + " + settings.transport.toUpperCase();
   case "hysteria": return "Hysteria + TLS + QUIC";
   case "hysteria2": return "Hysteria2 + TLS + QUIC";
   case "tuic": return "TUIC + TLS + QUIC";
   case "anytls": return "AnyTLS + TLS + TCP";
   case "http":
   case "socks": return (settings.protocol === "http" ? "HTTP" : "SOCKS5") + (settings.tls_enabled ? " + TLS" : "") + " + TCP";
 }

}

export function nodeEndpoint(settings:z.infer<typeof nodeSummarySchema>["settings"]):string {
 const host=settings.server.includes(":")?"["+settings.server+"]":settings.server;
 const ports=(settings.protocol==="hysteria"||settings.protocol==="hysteria2")&&settings.ports?settings.ports:(settings.protocol==="mieru"||settings.protocol==="shadowsocks")&&settings.server_port_end!==undefined?`${settings.server_port}–${settings.server_port_end}`:settings.server_port;
 const endpoint = host+":"+ports;
 const sni = "server_name" in settings ? settings.server_name : undefined;
 return sni && sni !== settings.server ? endpoint + " · SNI " + sni : endpoint;
}
