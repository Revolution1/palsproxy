import { z } from "zod";
// Agent-reported validated leaf, not independent endpoint verification.
export const certificateObservationSchema = z
  .object({
    issued_request: z
      .object({
        request_id: z.uuid(),
        csr_sha256: z.string().regex(/^[a-f0-9]{64}$/),
      })
      .strict()
      .optional(),
    fingerprint_sha256: z.string().regex(/^[a-f0-9]{64}$/),
    server_name: z
      .string()
      .min(1)
      .max(253)
      .regex(/^[a-zA-Z0-9.:-]+$/),
    not_before: z.iso.datetime(),
    not_after: z.iso.datetime(),
    reload_state: z.enum(["loaded", "retained_previous"]).optional(),
    trust_store: z.enum(["system", "local"]),
  })
  .strict()
  .refine((v) => Date.parse(v.not_after) > Date.parse(v.not_before));
