import {
  certificateAttentionReason,
  certificateObservationSchema,
  machineCertificateSummarySchema,
  presenceState,
  z,
  type Machine,
} from "@palsproxy/contracts";

const snapshotSchema = z.object({
  boot_id: z.uuid(),
  sequence: z.number().int().positive(),
  applied_revision: z.number().int().nonnegative(),
  sampled_at: z.iso.datetime(),
});
const nodeSchema = z.object({
  paused: z.number().int().min(0).max(1),
  tls_required: z.number().int().min(0).max(1).nullable(),
  revision: z.number().int().positive().nullable(),
  reported_revision: z.number().int().positive().nullable(),
  certificate: z.unknown(),
});

/** Consumes an authorized, credential-free SQL projection in the same list read. */
export function machineCertificateSummary(
  machine: Machine,
  nodesJSON: string,
  snapshotJSON: string | null,
  now: number,
) {
  const nodes = z.array(nodeSchema).max(100).parse(JSON.parse(nodesJSON));
  const parsed = snapshotSchema.safeParse(
    snapshotJSON ? JSON.parse(snapshotJSON) : null,
  );
  const snapshot = parsed.success ? parsed.data : null;
  const current = presenceState(machine, snapshot, now) === "current";
  const result = {
    tls_nodes: 0,
    unknown_settings: 0,
    unknown: 0,
    expired: 0,
    expiring: 0,
    retained: 0,
    not_yet_valid: 0,
    sampled_at: snapshot?.sampled_at ?? null,
    valid_until:
      current && snapshot && machine.last_received_at
        ? new Date(
            Math.min(
              Date.parse(snapshot.sampled_at),
              Date.parse(machine.last_received_at),
            ) + 90000,
          ).toISOString()
        : null,
  };
  for (const node of nodes) {
    if (node.paused) continue;
    if (node.tls_required === null) {
      result.unknown_settings++;
      continue;
    }
    if (!node.tls_required) continue;
    result.tls_nodes++;
    const certificate = certificateObservationSchema.safeParse(
      node.certificate,
    );
    if (
      !current ||
      !node.revision ||
      node.revision !== node.reported_revision ||
      !certificate.success
    ) {
      result.unknown++;
      continue;
    }
    const reason = certificateAttentionReason(certificate.data, now);
    if (reason) result[reason]++;
    for (const boundary of [
      Date.parse(certificate.data.not_before),
      Date.parse(certificate.data.not_after),
      Date.parse(certificate.data.not_after) - 7 * 86400000,
    ]) {
      if (
        boundary > now &&
        result.valid_until &&
        boundary < Date.parse(result.valid_until)
      )
        result.valid_until = new Date(boundary).toISOString();
    }
  }
  return machineCertificateSummarySchema.parse(result);
}
