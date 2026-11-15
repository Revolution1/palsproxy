import type { Bindings } from "../types.ts";
import { CertificateWorkflowCancellationRepository } from "./certificate-workflow-cancellation.ts";
import { PgCertificateWorkflows } from "./postgres/certificate-workflows.ts";
export function certificateWorkflowStore(
  env: Bindings,
): Pick<
  CertificateWorkflowCancellationRepository,
  | "read"
  | "start"
  | "publicStatus"
  | "resume"
  | "due"
  | "inspect"
  | "complete"
  | "advance"
  | "attention"
  | "blockUnclaimable"
  | "claim"
  | "release"
  | "request"
  | "resumeCleanup"
  | "dueCleanup"
  | "claimCleanup"
  | "facts"
  | "finish"
  | "stop"
> {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgCertificateWorkflows(env)
    : new CertificateWorkflowCancellationRepository(env.DB);
}
