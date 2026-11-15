import { z } from "@palsproxy/contracts";
import { dnsChangeInputSchema } from "./dns-change-plan.ts";

export const certificateTXTNameSchema = z
  .string()
  .max(253)
  .refine(
    (name) =>
      name.startsWith("_acme-challenge.") &&
      z.hostname().safeParse(name.slice(16)).success &&
      name === name.toLowerCase(),
  );
export const certificateTXTValueSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/);
export const certificateTXTRecordSchema =
  dnsChangeInputSchema.shape.current.element.extend({
    id: z.string().regex(/^[a-f0-9]{32}$/),
    name: certificateTXTNameSchema,
  });
export function certificateTXTComment(operationId: string) {
  if (
    !z.uuid().safeParse(operationId).success ||
    operationId !== operationId.toLowerCase() ||
    operationId === "00000000-0000-0000-0000-000000000000"
  )
    throw new Error("Invalid certificate TXT operation identity");
  return "palsproxy:acme:" + operationId;
}
// Cloudflare may expose a single TXT string with quotes. Accept only this exact
// representation of the base64url digest, never concatenate or unescape input.
export function matchesCertificateTXT(content: string, value: string) {
  return content === value || content === '"' + value + '"';
}
export function reconcileCertificateTXT(
  name: string,
  value: string,
  records: z.infer<typeof certificateTXTRecordSchema>[],
  marked: Set<string>,
) {
  certificateTXTNameSchema.parse(name);
  certificateTXTValueSchema.parse(value);
  if (
    records.some(
      (row) => row.name !== name || row.type === "CNAME" || row.type === "NS",
    )
  )
    return { state: "conflict" as const };
  const owned = records.filter((row) => marked.has(row.id));
  if (
    owned.length === 1 &&
    owned[0].type === "TXT" &&
    !owned[0].proxied &&
    matchesCertificateTXT(owned[0].content, value)
  )
    return { state: "found" as const, record: owned[0] };
  if (
    owned.length ||
    records.some(
      (row) => row.type === "TXT" && matchesCertificateTXT(row.content, value),
    )
  )
    return { state: "conflict" as const };
  return { state: "missing" as const };
}
