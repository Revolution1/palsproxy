import type { ManualNode, NodeListTarget } from "@palsproxy/contracts";
import { lineValueUnsupported } from "./client-lines.ts";
type Target = NodeListTarget | "auto";
export function listProtocol(target: Target, protocol: ManualNode["protocol"]) {
  switch (target) {
    case "json":
      return true;
    case "stash":
    case "shadowrocket":
      return protocol !== "naive";
    case "auto":
    case "uri":
    case "v2ray":
      return protocol !== "mieru";
    default:
      return (
        !["naive", "mieru", "hysteria"].includes(protocol) &&
        (protocol !== "tuic" || target === "egern" || target === "surfboard")
      );
  }
}

export function listOption(target: Target, n: ManualNode) {
  const uri = target === "auto" || target === "uri" || target === "v2ray";
  const network = "network" in n ? (n.network ?? "tcp") : "tcp";
  const reality = "security" in n && n.security === "reality";
  if (target === "stash" || target === "shadowrocket" || target === "json") {
    if (network === "xhttp" && n.protocol !== "vless") return "XHTTP";
    if (
      network === "h2" &&
      (n.protocol === "trojan" ||
        (n.protocol === "vless" && (n.udp || n.multiplex)))
    )
      return "transport";
    if (target === "json") return;
    if (reality && n.protocol !== "vless") return "TLS";
    if (
      n.protocol === "ss" &&
      n.plugin &&
      !["obfs", "v2ray-plugin"].includes(n.plugin.type)
    )
      return "plugin";
    if (
      target === "stash" &&
      n.protocol === "ss" &&
      n.cipher === "2022-blake3-chacha20-poly1305"
    )
      return "cipher";
    if (
      ("ech_config_list" in n && n.ech_config_list) ||
      ("ech_dns" in n && n.ech_dns)
    )
      return "ECH";
    return;
  }
  if ("multiplex" in n && n.multiplex) return "multiplex";
  if (
    ("ech_dns" in n && n.ech_dns) ||
    (!uri && "ech_config_list" in n && n.ech_config_list)
  )
    return "ECH";
  if (
    n.protocol === "ss" &&
    n.plugin &&
    n.plugin.type !== "obfs" &&
    !(uri && n.plugin.type === "v2ray-plugin")
  )
    return "plugin";
  if (uri) {
    if (
      (n.protocol === "http" && n.sni && n.sni !== n.server) ||
      (n.protocol === "socks" && n.tls)
    )
      return "TLS";
    if ("hop_interval" in n && n.hop_interval !== undefined)
      return "port-hopping";
    return;
  }
  if (n.protocol === "vless" && n.encryption && n.encryption !== "none")
    return "transport";
  if (network === "xhttp") return "XHTTP";
  if (network === "grpc") {
    if (
      target === "quantumult-x" ||
      (target === "surfboard" && n.protocol !== "vless") ||
      (target === "egern" &&
        (n.protocol === "trojan" ||
          (n.protocol === "vmess" && n.tls === false) ||
          (n.protocol === "vless" && n.security === "none")))
    )
      return "transport";
  } else if (network !== "tcp" && network !== "ws") return "transport";
  if (
    reality &&
    (network === "ws" || (target === "surfboard" && n.protocol !== "vless"))
  )
    return "TLS";
  if (target === "egern") return;
  if (n.protocol === "hysteria2" && target === "quantumult-x") {
    if (n.hop_interval && n.hop_interval > 3600) return "port-hopping";
    if (n.obfs_enabled && new TextEncoder().encode(n.obfs_password).length < 4)
      return "obfs";
  }
  if (n.protocol === "ss" && n.cipher === "2022-blake3-chacha20-poly1305")
    return "cipher";
  if (lineValueUnsupported(target, n)) return "value";
}
