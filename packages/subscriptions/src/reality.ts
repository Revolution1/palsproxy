/** Client-only Reality projections. Private server keys and targets never enter these values. */
type ClientReality = {
  security?: string;
  reality_public_key?: string;
  reality_short_id?: string;
  client_fingerprint?: string;
};
export function mihomoReality(node: ClientReality) {
  return node.security === "reality"
    ? {
        "reality-opts": {
          "public-key": node.reality_public_key,
          ...(node.reality_short_id !== undefined
            ? { "short-id": node.reality_short_id }
            : {}),
        },
        "client-fingerprint": node.client_fingerprint ?? "chrome",
      }
    : {};
}
export function singBoxReality(node: ClientReality) {
  return node.security === "reality"
    ? {
        utls: {
          enabled: true,
          fingerprint: node.client_fingerprint ?? "chrome",
        },
        reality: {
          enabled: true,
          public_key: node.reality_public_key,
          ...(node.reality_short_id !== undefined
            ? { short_id: node.reality_short_id }
            : {}),
        },
      }
    : {};
}
export function redactedReality(node: ClientReality) {
  return node.security === "reality"
    ? {
        security: "reality" as const,
        reality_public_key: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        ...(node.reality_short_id !== undefined
          ? { reality_short_id: "0000000000000000" }
          : {}),
        client_fingerprint: node.client_fingerprint,
      }
    : {};
}
