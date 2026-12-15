import type { ManualNode } from "@palsproxy/contracts";

type ClientSecurity = Extract<ManualNode, { protocol: "vless" | "trojan" | "anytls" }>;

export function mihomoClientTLS(node: ClientSecurity) {
  if (node.protocol === "anytls" || node.security !== "reality") {
    return node.client_fingerprint ? { "client-fingerprint": node.client_fingerprint } : {};
  }
  return {
    "client-fingerprint": node.client_fingerprint ?? "chrome",
    "reality-opts": {
      "public-key": node.reality_public_key,
      ...(node.reality_short_id !== undefined ? { "short-id": node.reality_short_id } : {}),
    },
  };
}

export function singBoxClientTLS(node: ClientSecurity) {
  const reality = node.protocol !== "anytls" && node.security === "reality";
  const fingerprint = node.client_fingerprint ?? (reality ? "chrome" : undefined);
  return {
    ...(fingerprint ? { utls: { enabled: true, fingerprint } } : {}),
    ...(reality ? {
      reality: {
        enabled: true,
        public_key: node.reality_public_key,
        ...(node.reality_short_id !== undefined ? { short_id: node.reality_short_id } : {}),
      },
    } : {}),
  };
}

export function redactedReality(node: ClientSecurity) {
  if (node.protocol === "anytls" || node.security !== "reality") {
    return node.client_fingerprint ? { client_fingerprint: node.client_fingerprint } : {};
  }
  return {
    security: "reality" as const,
    reality_public_key: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    ...(node.reality_short_id !== undefined ? { reality_short_id: "0000000000000000" } : {}),
    client_fingerprint: node.client_fingerprint,
  };
}
