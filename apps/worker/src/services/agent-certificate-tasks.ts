import { PgAgentIssuedCertificates } from "../repositories/postgres/certificate-tasks.ts";
import { heartbeatStore } from "../repositories/heartbeat-store.ts";
import { authStore } from "../repositories/identity.ts";
import { AgentIssuedCertificatesRepository } from "../repositories/agent-issued-certificates.ts";
import type { Bindings } from "../types.ts";
import { MachineRepository } from "../repositories/machines.ts";
import { CertificateTasksService } from "./certificate-tasks.ts";
import { digest } from "./setup.ts";
import { AppError } from "./errors.ts";
export class AgentCertificateTasksService {
  readonly repo: Pick<MachineRepository, "machineIdentity" | "limit">;
  readonly issuedRepo: Pick<
    AgentIssuedCertificatesRepository,
    "received" | "read" | "pending"
  >;
  readonly tasks: CertificateTasksService;
  constructor(env: Bindings) {
    const identity = heartbeatStore(env),
      auth = authStore(env);
    this.repo = {
      machineIdentity: identity.machineIdentity.bind(identity),
      limit: auth.limit.bind(auth),
    };
    this.issuedRepo =
      env.DATABASE_PROVIDER === "postgres"
        ? new PgAgentIssuedCertificates(env)
        : new AgentIssuedCertificatesRepository(env.DB);
    this.tasks = new CertificateTasksService(env);
  }
  private async authenticate(
    authorization: string | undefined,
    write: boolean,
  ) {
    if (!authorization || !/^Bearer pm_[a-f0-9]{64}$/.test(authorization))
      throw new AppError("authentication_required", 401, "需要有效机器凭证。");
    const hash = await digest(authorization.slice(7)),
      identity = await this.repo.machineIdentity(hash);
    if (!identity)
      throw new AppError("authentication_required", 401, "机器凭证已失效。");
    await this.repo.limit(
      await digest(
        `machine-certificate-${write ? "submit" : "poll"}:${identity.machine_id}`,
      ),
      Math.floor(Date.now() / 1000),
      60,
      write ? 120 : 12,
    );
    return { hash, machine: identity.machine_id };
  }
  async received(
    authorization: string | undefined,
    requestId: string,
    raw: unknown,
  ) {
    const { hash, machine } = await this.authenticate(authorization, true);
    return this.issuedRepo.received(hash, machine, requestId, raw);
  }
  async issued(authorization: string | undefined, requestId?: string) {
    const { hash, machine } = await this.authenticate(authorization, false);
    const repo = this.issuedRepo;
    return requestId
      ? repo.read(hash, machine, requestId)
      : repo.pending(hash, machine);
  }
  async pending(authorization: string | undefined) {
    const { hash, machine } = await this.authenticate(authorization, false);
    return this.tasks.repo.pending(hash, machine);
  }
  async submit(authorization: string | undefined, raw: unknown) {
    const { hash } = await this.authenticate(authorization, true);
    return this.tasks.submitCSR(hash, raw);
  }
}
