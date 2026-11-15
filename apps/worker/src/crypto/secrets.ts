import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { AppError } from "../services/errors.ts";
const enc = new TextEncoder();
async function encryptionKey(secret: string | undefined) {
  if (!secret || !/^[a-f0-9]{64}$/.test(secret))
    throw new AppError(
      "encryption_not_configured",
      503,
      "请配置数据加密密钥。",
    );
  return crypto.subtle.importKey(
    "raw",
    new Uint8Array(hexToBytes(secret)),
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function seal(
  secret: string | undefined,
  plaintext: string,
  purpose: string,
) {
  const key = await encryptionKey(secret),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: enc.encode(purpose) },
    key,
    enc.encode(plaintext),
  );
  return "v1." + bytesToHex(iv) + "." + bytesToHex(new Uint8Array(cipher));
}
export async function unseal(
  secret: string | undefined,
  sealed: string,
  purpose: string,
) {
  const key = await encryptionKey(secret);
  try {
    const parts = /^v1\.([a-f0-9]{24})\.([a-f0-9]+)$/.exec(sealed);
    if (!parts) throw new Error("format");
    const bytes = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: new Uint8Array(hexToBytes(parts[1])),
        additionalData: enc.encode(purpose),
      },
      key,
      new Uint8Array(hexToBytes(parts[2])),
    );
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new AppError(
      "encrypted_data_unavailable",
      503,
      "加密数据无法读取，请检查密钥配置。",
    );
  }
}

// Keyed hashes avoid a public password-verification oracle in retry metadata.
export async function secretDigest(secret: string | undefined, value: string) {
  await encryptionKey(secret);
  const key = await crypto.subtle.importKey(
    "raw",
    new Uint8Array(hexToBytes(secret!)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return bytesToHex(
    new Uint8Array(
      await crypto.subtle.sign(
        "HMAC",
        key,
        enc.encode("palsproxy:request:" + value),
      ),
    ),
  );
}
