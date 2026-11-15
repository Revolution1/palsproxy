import type { ManualNode } from "@palsproxy/contracts";

export const sourceProtocolLabels: Record<ManualNode["protocol"], string> = {
  ss: "Shadowsocks",
  trojan: "Trojan",
  vmess: "VMess",
  vless: "VLESS",
  http: "HTTP",
  socks: "SOCKS5",
  anytls: "AnyTLS",
  hysteria: "Hysteria",
  hysteria2: "Hysteria2",
  tuic: "TUIC",
  mieru: "Mieru",
  naive: "Naive",
};
