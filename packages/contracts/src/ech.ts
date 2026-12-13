import { z } from "zod";
export function validECHPublicName(value: string): boolean {
  return (
    value.length <= 253 &&
    value.includes(".") &&
    /[a-z]/.test(value) &&
    value
      .split(".")
      .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  );
}
export const echOptionsSchema = z
  .object({ public_name: z.string().refine(validECHPublicName) })
  .strict();
const decode = (value: string) => {
  if (value.length > 4096) throw new Error();
  const raw = Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
  if (btoa(String.fromCharCode(...raw)) !== value) throw new Error();
  return raw;
};
export function parseECHConfigList(
  value: string,
): { publicName: string; record: Uint8Array } | null {
  try {
    const raw = decode(value);
    let offset = 0;
    const take = (length: number) => {
      if (length < 0 || offset + length > raw.length) throw new Error();
      const result = raw.slice(offset, offset + length);
      offset += length;
      return result;
    };
    const byte = () => take(1)[0]!;
    const word = () => byte() * 256 + byte();
    const vector = () => take(word());
    if (
      word() !== raw.length - 2 ||
      word() !== 0xfe0d ||
      word() !== raw.length - 6
    )
      return null;
    byte();
    if (word() !== 0x20 || vector().length !== 32) return null;
    const suites = vector();
    if (!suites.length || suites.length % 4) return null;
    for (let i = 0; i < suites.length; i += 4)
      if (
        suites[i] !== 0 ||
        suites[i + 1] !== 1 ||
        suites[i + 2] !== 0 ||
        suites[i + 3]! < 1 ||
        suites[i + 3]! > 3
      )
        return null;
    byte();
    const name = take(byte());
    if (word() !== 0 || offset !== raw.length) return null;
    const publicName = new TextDecoder("utf-8", { fatal: true }).decode(name);
    if (!validECHPublicName(publicName)) return null;
    return { publicName, record: raw.slice(2) };
  } catch {
    return null;
  }
}
export const echConfigListSchema = z
  .string()
  .refine((value) => parseECHConfigList(value) !== null);
export const echDnsSchema = z
  .object({ query_server_name: z.hostname().optional() })
  .strict();
export type ECHDNS = z.infer<typeof echDnsSchema>;
export const clientECHFields = {
  ech_config_list: echConfigListSchema.optional(),
  ech_dns: echDnsSchema.optional(),
};
export function validECHPrivateMaterial(
  name: string,
  keys: string,
  publicList: string,
): boolean {
  try {
    const parsed = parseECHConfigList(publicList),
      raw = decode(keys);
    return (
      !!parsed &&
      parsed.publicName === name &&
      raw[0] === 0 &&
      raw[1] === 32 &&
      raw[34] === parsed.record.length >> 8 &&
      raw[35] === (parsed.record.length & 255) &&
      raw.length === 36 + parsed.record.length &&
      parsed.record.every((b, i) => raw[i + 36] === b)
    );
  } catch {
    return false;
  }
}
export function validManagedECH(value: {
  protocol: string;
  ech?: unknown;
  security?: string;
}): boolean {
  return (
    value.ech === undefined ||
    (["vmess", "vless", "trojan"].includes(value.protocol) &&
      value.security !== "none" &&
      value.security !== "reality")
  );
}
export function validClientECH(value: {
  protocol: string;
  ech_config_list?: string;
  ech_dns?: ECHDNS;
  security?: string;
  tls?: boolean;
}): boolean {
  return (
    (value.ech_config_list === undefined && value.ech_dns === undefined) ||
    (!(value.ech_config_list && value.ech_dns) &&
      ["vmess", "vless", "trojan"].includes(value.protocol) &&
      value.security !== "none" &&
      value.security !== "reality" &&
      value.tls !== false)
  );
}

/** Canonical public client configuration. No private key material is accepted. */
export function createECHConfigList(
  publicName: string,
  publicKey: Uint8Array,
): string {
  if (!validECHPublicName(publicName) || publicKey.length !== 32)
    throw new Error("invalid ECH configuration");
  const concat = (...parts: Uint8Array[]) => {
    const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let offset = 0;
    for (const part of parts) {
      bytes.set(part, offset);
      offset += part.length;
    }
    return bytes;
  };
  const vector = (bytes: Uint8Array) =>
    concat(new Uint8Array([bytes.length >> 8, bytes.length & 255]), bytes);
  const name = new TextEncoder().encode(publicName);
  const record = concat(
    new Uint8Array([0xfe, 0x0d]),
    vector(
      concat(
        new Uint8Array([1, 0, 0x20]),
        vector(publicKey),
        new Uint8Array([0, 4, 0, 1, 0, 1, 0, name.length]),
        name,
        new Uint8Array([0, 0]),
      ),
    ),
  );
  return btoa(String.fromCharCode(...vector(record)));
}
