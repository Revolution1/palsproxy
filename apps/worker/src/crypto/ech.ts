// ECH material is generated inside the existing private node configuration
// boundary. This module does not persist, log or dispatch private keys.
import { createECHConfigList, validECHPublicName } from "@palsproxy/contracts";
export type ECHKeys = { ech_server_keys: string; ech_config_list: string };
export type ECHSettings = { public_name: string };
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const decode = (value: string) => {
  const bytes = Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
  if (encode(bytes) !== value) throw new Error("invalid ECH material");
  return bytes;
};
const urlDecode = (value: string) =>
  decode(
    value
      .replaceAll("-", "+")
      .replaceAll("_", "/")
      .padEnd(Math.ceil(value.length / 4) * 4, "="),
  );
const urlEncode = (value: Uint8Array) =>
  encode(value).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const concat = (...values: Uint8Array[]) => {
  const result = new Uint8Array(
    values.reduce((n, value) => n + value.length, 0),
  );
  let offset = 0;
  for (const value of values) {
    result.set(value, offset);
    offset += value.length;
  }
  return result;
};
const length16 = (value: Uint8Array) => {
  if (value.length > 65535) throw new Error("invalid ECH material");
  return concat(new Uint8Array([value.length >> 8, value.length & 255]), value);
};

function publicRecord(name: string, key: Uint8Array): Uint8Array {
  return decode(createECHConfigList(name, key)).slice(2);
}
function equal(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i]! ^ b[i]!;
  return difference === 0;
}
async function validateRetained(
  name: string,
  material: ECHKeys,
): Promise<boolean> {
  try {
    if (
      material.ech_server_keys.length > 4096 ||
      material.ech_config_list.length > 4096
    )
      return false;
    const server = decode(material.ech_server_keys),
      list = decode(material.ech_config_list);
    if (server.length < 74 || server[0] !== 0 || server[1] !== 32) return false;
    const secret = server.slice(2, 34),
      record = server.slice(36),
      publicKey = record.slice(9, 41);
    if (
      server[34] !== record.length >> 8 ||
      server[35] !== (record.length & 255) ||
      !equal(record, publicRecord(name, publicKey)) ||
      !equal(list, length16(record))
    )
      return false;
    const privateKey = await crypto.subtle.importKey(
      "jwk",
      {
        kty: "OKP",
        crv: "X25519",
        d: urlEncode(secret),
        x: urlEncode(publicKey),
      },
      { name: "X25519" },
      false,
      ["deriveBits"],
    );
    const base = new Uint8Array(32);
    base[0] = 9;
    const baseKey = await crypto.subtle.importKey(
      "raw",
      base,
      { name: "X25519" },
      false,
      [],
    );
    const derived = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: "X25519", public: baseKey },
        privateKey,
        256,
      ),
    );
    return equal(derived, publicKey);
  } catch {
    return false;
  }
}

// Omitted ECH removes material. Same outer name retains the complete key pair;
// changing it, or disabling then enabling, generates an independent identity.
type PreviousECH = { settings: ECHSettings; keys: ECHKeys };
export function echNodeKeys(
  settings: ECHSettings,
  previous?: PreviousECH,
): Promise<ECHKeys>;
export function echNodeKeys(
  settings: undefined,
  previous?: PreviousECH,
): Promise<Record<string, never>>;
export async function echNodeKeys(
  settings?: ECHSettings,
  previous?: { settings: ECHSettings; keys: ECHKeys },
): Promise<ECHKeys | Record<string, never>> {
  if (!settings) return {};
  if (!validECHPublicName(settings.public_name))
    throw new Error("invalid ECH configuration");
  if (previous?.settings.public_name === settings.public_name) {
    if (!(await validateRetained(settings.public_name, previous.keys)))
      throw new Error("ECH configuration unavailable");
    return { ...previous.keys };
  }
  const pair = (await crypto.subtle.generateKey("X25519", true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  if (!jwk.d || !jwk.x) throw new Error("ECH configuration unavailable");
  const secret = urlDecode(jwk.d),
    publicKey = urlDecode(jwk.x);
  const record = publicRecord(settings.public_name, publicKey);
  try {
    return {
      ech_server_keys: encode(concat(length16(secret), length16(record))),
      ech_config_list: encode(length16(record)),
    };
  } finally {
    secret.fill(0);
  }
}
