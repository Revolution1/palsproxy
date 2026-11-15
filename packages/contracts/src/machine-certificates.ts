import { z } from "zod";
import { certificateObservationSchema } from "./certificate-observation.ts";
const observation = z.enum(["current", "stale", "unavailable"]);
export const machineCertificatesSchema = z
  .object({
    machine_id: z.uuid(),
    sampled_at: z.iso.datetime().nullable(),
    observation_state: observation,
    valid_until: z.iso.datetime().nullable(),
    items: z
      .array(
        z
          .object({
            node_id: z.uuid(),
            node_name: z.string(),
            revision: z.number().int().positive(),
            observation_state: observation,
            validity: z.enum(["unknown", "valid", "expired", "not_yet_valid"]),
            certificate: certificateObservationSchema.nullable(),
          })
          .strict(),
      )
      .max(100),
  })
  .strict();
