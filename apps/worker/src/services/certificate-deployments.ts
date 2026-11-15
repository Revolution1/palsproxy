import {PgCertificateDeployments} from "../repositories/postgres/certificate-deployments.ts";
import { CertificateDeploymentsRepository } from "../repositories/certificate-deployments.ts";
import type { Bindings } from "../types.ts";
import type { CertificateActor } from "../domain/certificate-workflow.ts";
import { AppError } from "./errors.ts";
export class CertificateDeploymentsService {
  readonly repo:Pick<CertificateDeploymentsRepository,"read"|"progress"|"completionEvidence"|"select">;
  constructor(env: Bindings) {
    this.repo = env.DATABASE_PROVIDER==="postgres"?new PgCertificateDeployments(env):new CertificateDeploymentsRepository(env.DB);
  }
  async select(
    p: CertificateActor,
    machine: string,
    node: string,
    request: string,
    revision: number,
  ) {
    const previous = await this.repo.read(p, machine, node, request, true);
    // A lost response can be recovered, but historical intent never reselects an old certificate.
    if (previous.deployment) return previous;
    try {
      await this.repo.select(p, machine, node, request, revision);
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== "revision_conflict")
        throw error;
      const raced = await this.repo.read(p, machine, node, request, true);
      if (raced.deployment) return raced;
      throw error;
    }
    return this.repo.read(p, machine, node, request, true);
  }
}
