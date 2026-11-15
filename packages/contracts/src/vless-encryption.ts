import { z } from "zod";
export const vlessEncryptionModeSchema = z.enum(["native", "xorpub", "random"]);
export const vlessAuthenticationSchema = z.enum(["x25519", "mlkem768"]);
export type VlessDotConfig = {
  mode: "native" | "xorpub" | "random";
  session: string;
  padding: string;
  keys: Uint8Array[];
  from?: number;
  to?: number;
};
const algorithm = "mlkem768x25519plus";
const numeric = (s: string, max: number) =>
  /^(?:0|[1-9][0-9]*)$/.test(s) &&
  Number.isSafeInteger(Number(s)) &&
  Number(s) <= max;
export function validVlessPadding(value: string): boolean {
  if (value === "") return true;
  const fields = value.split(".");
  if (fields.length > 16) return false;
  let total = 0;
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i]!,
      p = field.split("-");
    if (field.length >= 20 || p.length !== 3 || !numeric(p[0]!, 100))
      return false;
    const cap = i % 2 === 0 ? 65553 : 60000;
    if (
      !numeric(p[1]!, cap) ||
      !numeric(p[2]!, cap) ||
      Number(p[1]) > Number(p[2])
    )
      return false;
    if (i === 0 && (Number(p[0]) !== 100 || Number(p[1]) < 35)) return false;
    if (i % 2 === 0) total += Number(p[2]);
  }
  return total <= 65553;
}
export const vlessPaddingSchema = z.string().max(320).refine(validVlessPadding);
const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
export function parseVlessDotConfig(
  value: string,
  server = false,
): VlessDotConfig | null {
  if (typeof value !== "string" || value.length > (server ? 4096 : 16384))
    return null;
  const fields = value.split(".");
  if (fields.length < 4 || fields.length > 27 || fields[0] !== algorithm)
    return null;
  const mode = vlessEncryptionModeSchema.safeParse(fields[1]);
  if (!mode.success) return null;
  const result: VlessDotConfig = {
    mode: mode.data,
    session: fields[2]!,
    padding: "",
    keys: [],
  };
  if (server) {
    const values = result.session.replace(/s$/, "").split("-");
    if (
      values.length > 2 ||
      !numeric(values[0]!, 86400) ||
      (values.length === 2 && !numeric(values[1]!, 86400))
    )
      return null;
    result.from = Number(values[0]);
    result.to = Number(values[1] ?? values[0]);
    if (result.to < result.from) return null;
  } else if (result.session !== "0rtt" && result.session !== "1rtt")
    return null;
  const padding: string[] = [];
  for (const field of fields.slice(3)) {
    if (field.length < 20) {
      if (result.keys.length) return null;
      padding.push(field);
      continue;
    }
    if (result.keys.length === 8 || !/^[A-Za-z0-9_-]+$/.test(field))
      return null;
    try {
      const text = atob(
        field
          .replaceAll("-", "+")
          .replaceAll("_", "/")
          .padEnd(Math.ceil(field.length / 4) * 4, "="),
      );
      const key = Uint8Array.from(text, (c) => c.charCodeAt(0));
      if (
        encode(key) !== field ||
        (key.length !== 32 && key.length !== (server ? 64 : 1184))
      )
        return null;
      result.keys.push(key);
    } catch {
      return null;
    }
  }
  result.padding = padding.join(".");
  return result.keys.length && validVlessPadding(result.padding)
    ? result
    : null;
}
export const vlessClientEncryptionSchema = z
  .string()
  .max(16384)
  .refine((value) => value === "none" || parseVlessDotConfig(value) !== null);
export const vlessServerDecryptionSchema = z
  .string()
  .max(4096)
  .refine((value) => parseVlessDotConfig(value, true) !== null);
export const vlessEncryptionOptionsSchema = z
  .object({
    authentications: z
      .array(vlessAuthenticationSchema)
      .min(1)
      .max(8)
      .default(["mlkem768"]),
    mode: vlessEncryptionModeSchema.default("native"),
    rtt: z.enum(["0rtt", "1rtt"]).default("1rtt"),
    reuse_seconds: z.number().int().min(0).max(86400).default(600),
    reuse_seconds_max: z.number().int().min(0).max(86400).optional(),
    client_padding: vlessPaddingSchema.optional(),
    server_padding: vlessPaddingSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.reuse_seconds_max === undefined ||
      value.reuse_seconds_max >= value.reuse_seconds,
  );
export type VlessEncryptionOptions = z.infer<
  typeof vlessEncryptionOptionsSchema
>;
export function renderVlessDotConfig(
  config: Pick<VlessDotConfig, "mode" | "session" | "padding" | "keys">,
): string {
  return [
    algorithm,
    config.mode,
    config.session,
    ...(config.padding ? config.padding.split(".") : []),
    ...config.keys.map(encode),
  ].join(".");
}
/** Structural pair checks are synchronous; key derivation is verified by the Agent. */
export function validVlessEncryptionPair(
  options: VlessEncryptionOptions,
  server: string,
  client: string,
): boolean {
  const s = parseVlessDotConfig(server, true),
    c = parseVlessDotConfig(client);
  return (
    !!s &&
    !!c &&
    s.mode === options.mode &&
    c.mode === options.mode &&
    s.from === options.reuse_seconds &&
    s.to === (options.reuse_seconds_max ?? options.reuse_seconds) &&
    c.session === options.rtt &&
    s.padding === (options.server_padding ?? "") &&
    c.padding === (options.client_padding ?? "") &&
    s.keys.length === options.authentications.length &&
    c.keys.length === s.keys.length &&
    s.keys.every(
      (key, i) =>
        key.length === (options.authentications[i] === "x25519" ? 32 : 64) &&
        c.keys[i]!.length ===
          (options.authentications[i] === "x25519" ? 32 : 1184),
    )
  );
}
