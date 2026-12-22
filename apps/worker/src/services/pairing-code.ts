// 16 bytes of public device ID and 32 random bytes fit in 64 base64url characters.
// The server authenticates the complete code by its digest, never the embedded ID.
export function pairingCode(kind: "agent" | "egress", id: string) {
  const bytes = new Uint8Array(48);
  const hex = id.replaceAll("-", "");
  if (!/^[a-f0-9]{32}$/i.test(hex)) throw new Error("Invalid device ID");
  for (let i = 0; i < 16; i++)
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  crypto.getRandomValues(bytes.subarray(16));
  const payload = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_");
  return (kind === "agent" ? "pe_" : "px_") + payload;
}
