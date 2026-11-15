import { z } from "zod";

export const realityPublicKeySchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/);
export const realityShortIDSchema = z.string().regex(/^(?:[0-9a-f]{2}){0,8}$/);
export const realityFingerprintSchema = z.enum([
  "chrome",
  "firefox",
  "safari",
  "ios",
  "android",
  "edge",
  "360",
  "qq",
  "random",
  "randomized",
]);
export const realityClientFields = {
  security: z.enum(["none", "tls", "reality"]).optional(),
  reality_public_key: realityPublicKeySchema.optional(),
  reality_short_id: realityShortIDSchema.optional(),
  client_fingerprint: realityFingerprintSchema.optional(),
};

export function validRealityClient(value: {
  protocol: string;
  security?: string;
  network?: string;
  reality_public_key?: string;
  reality_short_id?: string;
  client_fingerprint?: string;
}): boolean {
  if (value.protocol !== "vless" && value.protocol!=="trojan") return true;
  if (value.security === "reality") {
    return (
      !!value.reality_public_key &&
      (value.network === undefined || value.network === "tcp")
    );
  }
  return (
    value.reality_public_key === undefined &&
    value.reality_short_id === undefined &&
    value.client_fingerprint === undefined
  );
}
