import { z } from "zod";
import type { certificateObservationSchema } from "./certificate-observation.ts";

const count = z.number().int().min(0).max(100);
export const machineCertificateSummarySchema = z
  .object({
    tls_nodes: count,
    unknown_settings: count,
    unknown: count,
    expired: count,
    expiring: count,
    retained: count,
    not_yet_valid: count,
    sampled_at: z.iso.datetime().nullable(),
    valid_until: z.iso.datetime().nullable(),
  })
  .strict()
  .refine(
    (value) =>
      value.tls_nodes + value.unknown_settings <= 100 &&
      value.unknown +
        value.expired +
        value.expiring +
        value.retained +
        value.not_yet_valid <=
        value.tls_nodes,
  );
export type MachineCertificateSummary = z.infer<
  typeof machineCertificateSummarySchema
>;

export function certificateAttentionReason(
  certificate: z.infer<typeof certificateObservationSchema>,
  now: number,
) {
  if (Date.parse(certificate.not_before) > now) return "not_yet_valid" as const;
  if (Date.parse(certificate.not_after) <= now) return "expired" as const;
  if (certificate.reload_state === "retained_previous")
    return "retained" as const;
  if (Date.parse(certificate.not_after) - now <= 7 * 86400000)
    return "expiring" as const;
  return null;
}

export function currentMachineCertificateSummary(
  summary: MachineCertificateSummary,
  now: number,
): MachineCertificateSummary {
  if (
    summary.sampled_at &&
    summary.valid_until &&
    Date.parse(summary.sampled_at) <= now &&
    now < Date.parse(summary.valid_until)
  )
    return summary;
  return {
    ...summary,
    unknown: summary.tls_nodes,
    expired: 0,
    expiring: 0,
    retained: 0,
    not_yet_valid: 0,
  };
}
