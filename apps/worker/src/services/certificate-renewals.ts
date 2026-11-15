import { PgCertificateRenewals } from "../repositories/postgres/certificate-renewals.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { CertificateRenewalsRepository } from "../repositories/certificate-renewals.ts";
import { NodeConfigService } from "./node-configs.ts";
import { CertificateIssuer } from "../adapters/certificate-issuer.ts";
import { AppError } from "./errors.ts";
export class CertificateRenewalsService {
  readonly env: Bindings;
  readonly repo: Pick<
    CertificateRenewalsRepository,
    "readPolicy" | "configure" | "due" | "dispatch"
  >;
  constructor(env: Bindings) {
    this.env = env;
    this.repo =
      env.DATABASE_PROVIDER === "postgres"
        ? new PgCertificateRenewals(env)
        : new CertificateRenewalsRepository(env.DB);
  }
  async read(p: Principal, machine: string, node: string) {
    await new NodeConfigService(this.env, p).get(machine, node);
    return this.repo.readPolicy(p, machine, node);
  }
  async configure(
    p: Principal,
    machine: string,
    node: string,
    input: { enabled: boolean; request_id: string; revision: number },
  ) {
    await new NodeConfigService(this.env, p).get(machine, node);
    let binding;
    try {
      binding = new CertificateIssuer(this.env).binding();
    } catch {
      if (input.enabled)
        throw new AppError("service_unavailable", 503, "签发执行器尚未配置。");
    }
    // Disabling does not require the old executor to be available.
    await this.repo.configure(p, machine, node, input, binding!);
    return this.repo.readPolicy(p, machine, node, true);
  }
  async runPending(limit = 5) {
    let binding;
    try {
      binding = new CertificateIssuer(this.env).binding();
    } catch {
      return;
    }
    for (const policy of await this.repo.due(limit)) {
      try {
        await this.repo.dispatch(policy.node_id, policy.revision, binding);
      } catch {
        /* Atomic conflict leaves original policy and child intact for next scan. */
      }
    }
  }
}
