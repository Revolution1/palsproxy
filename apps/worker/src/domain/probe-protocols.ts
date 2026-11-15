import type { managedNodeSettingsSchema, z } from "@palsproxy/contracts";

// Keep task admission, lifecycle guards and dispatch on the same backend set.
export const probeProtocols = [
  "socks",
  "http",
  "trojan",
  "vmess",
  "vless",
  "shadowsocks",
  "anytls",
  "hysteria",
  "hysteria2",
  "tuic",
  "mieru",
  "naive",
] as const;
export const probeProtocolSQL =
  "(" + probeProtocols.map((value) => "'" + value + "'").join(",") + ")";
export function supportsManagedProbe(
  settings: z.infer<typeof managedNodeSettingsSchema>,
): boolean {
  return (
    probeProtocols.includes(
      settings.protocol as (typeof probeProtocols)[number],
    ) &&
    (settings.protocol !== "shadowsocks" ||
      ["aes-128-gcm", "aes-256-gcm", "chacha20-ietf-poly1305"].includes(
        settings.cipher,
      ))
  );
}
