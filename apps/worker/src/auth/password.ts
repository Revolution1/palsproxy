import { AppError } from "../services/errors.ts";
import { scryptAsync } from "@noble/hashes/scrypt.js";
import { bytesToHex, hexToBytes, randomBytes } from "@noble/hashes/utils.js";
// OWASP scrypt profile: 16 MiB, p=5. No test-only low-cost parameters.
const options = { N: 16384, r: 8, p: 5, dkLen: 32, maxmem: 20 * 1024 * 1024 };
let activeDerivations = 0;
async function derive(password: Uint8Array, salt: Uint8Array) {
  if (activeDerivations >= 2)
    throw new AppError("rate_limited", 429, "请求过于频繁，请稍后再试。", true);
  activeDerivations++;
  try {
    return await scryptAsync(password, salt, options);
  } finally {
    activeDerivations--;
  }
}
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const result = await derive(new TextEncoder().encode(password), salt);
  return "scrypt-v1$" + bytesToHex(salt) + "$" + bytesToHex(result);
}
export async function verifyPassword(
  password: string,
  stored: string | undefined,
) {
  const match = /^scrypt-v1\$([a-f0-9]{32})\$([a-f0-9]{64})$/.exec(
    stored ?? "",
  );
  const result = await derive(
    new TextEncoder().encode(password),
    hexToBytes(match?.[1] ?? "00".repeat(16)),
  );
  const expected = hexToBytes(match?.[2] ?? "00".repeat(32));
  let diff = 0;
  for (let i = 0; i < result.length; i++) diff |= result[i] ^ expected[i];
  return !!match && diff === 0;
}
