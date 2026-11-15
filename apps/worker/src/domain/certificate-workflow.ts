import type { certificateIssuerBindingSchema, z } from "@palsproxy/contracts";
export type CertificateWorkflowBinding = z.infer<
  typeof certificateIssuerBindingSchema
>;
/** Internal, lease-bound authority. Never accepted by general resource services. */
export type CertificateWorkflowAuthority = {
  kind: "certificate_workflow";
  cleanup_only?: true;
  request_id: string;
  owner_id: string;
  stage: string;
  revision: number;
  lease_token: string;
};

export type CertificateActor =
  import("../services/principal.ts").Principal | CertificateWorkflowAuthority;
export function certificateOwner(actor: CertificateActor) {
  return actor.kind === "certificate_workflow" ? actor.owner_id : actor.id;
}
