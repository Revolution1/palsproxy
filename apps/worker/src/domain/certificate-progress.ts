import type { certificateDeploymentSchema, z } from "@palsproxy/contracts";
export type CertificateProgressFacts = {
  task_state: string;
  authorization_current: boolean;
  order_state: string | null;
  txt_state: string | null;
  challenge_state: string | null;
  issuance_state: string | null;
};
// User-facing progress, not authorization to dispatch another external request.
export function certificateProgress(
  f: CertificateProgressFacts,
  d: z.infer<typeof certificateDeploymentSchema>,
) {
  const cleanup =
    f.txt_state === "cleaned" || f.txt_state === "not_required"
      ? "confirmed"
      : f.txt_state === null
        ? "none"
        : "pending";
  let phase: string,
    attention = "none";
  if (f.task_state === "cancelled") phase = "cancelled";
  else if (d.deployment) {
    if (!d.deployment.selected || !d.deployment.configuration_current)
      phase = "configuration_changed";
    else if (d.loading.state === "loaded") phase = "loaded";
    else if (d.loading.state === "stale") phase = "stale";
    else phase = "awaiting_loading";
  } else if (f.challenge_state === "authorization_failed") {
    phase = "failed";
    if (cleanup === "pending") attention = "dns_cleanup_required";
  } else if (!f.authorization_current) {
    phase = "blocked";
    attention = "authorization_changed";
  } else if (d.received_at !== null) phase = "ready_to_deploy";
  else if (f.issuance_state === "issued") phase = "awaiting_receipt";
  else if (f.issuance_state) {
    phase = "issuing";
  } else if (f.challenge_state === "authorization_valid") phase = "issuing";
  else if (f.order_state === "order_known") phase = "validating_domain";
  else phase = "preparing";
  const unknown =
    f.order_state === "submitted" ||
    f.txt_state === "submitting" ||
    f.txt_state === "cleanup_submitting" ||
    f.challenge_state === "submitted" ||
    f.issuance_state === "submitted";
  // These facts describe unresolved outcomes even after task authorization expires.
  if (unknown && attention === "none") attention = "external_result_unknown";
  return {
    phase,
    attention,
    cleanup,
    authorization_current: f.authorization_current,
    unresolved_external: unknown,
  };
}
