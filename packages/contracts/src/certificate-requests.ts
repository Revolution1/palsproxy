import { z } from "zod";

const canonicalID = z
  .uuid()
  .refine(
    (value) =>
      value === value.toLowerCase() &&
      value !== "00000000-0000-0000-0000-000000000000",
  );
// Issuance accepts canonical, exact DNS names, never IPs or wildcards.
export const certificateDNSNameSchema = z
  .hostname()
  .max(253)
  .refine(
    (value) =>
      value === value.toLowerCase() &&
      /^[a-z0-9.-]+$/.test(value) &&
      value.includes(".") &&
      !value.endsWith(".") &&
      !z.ipv4().safeParse(value).success,
  );
export const certificateRequestIntentSchema = z
  .object({
    request_id: canonicalID,
    machine_id: canonicalID,
    node_id: canonicalID,
    node_revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    server_name: certificateDNSNameSchema,
  })
  .strict();
export const certificateSigningRequestSchema = certificateRequestIntentSchema
  .extend({
    csr_pem: z.string().min(1).max(24576),
    csr_sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export type CertificateRequestIntent = z.infer<
  typeof certificateRequestIntentSchema
>;
