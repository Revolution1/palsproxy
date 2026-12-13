import { certificateWorkflowStore } from "../repositories/certificate-workflow-store.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { CertificateTasksService } from "./certificate-tasks.ts";
import { CertificateIssuer } from "../adapters/certificate-issuer.ts";
import { AppError } from "./errors.ts";
/** User submission and recovery share operator configuration and resource authorization. */
export class CertificateWorkflowsService {
  readonly env: Bindings;
  readonly repo: ReturnType<typeof certificateWorkflowStore>;
  constructor(env: Bindings) {
    this.env = env;
    this.repo = certificateWorkflowStore(env);
  }
  async start(
    p: Principal,
    machine: string,
    node: string,
    input: unknown,
    deploy: boolean,
    renewAfterInstall = false,
  ) {
    const intent = await new CertificateTasksService(this.env).prepareIntent(
      p,
      machine,
      node,
      input,
    );
    return this.repo.start(p, intent, this.binding(), deploy, renewAfterInstall);
  }
  async resume(
    p: Principal,
    machine: string,
    node: string,
    id: string,
    revision: number,
  ) {
    await this.repo.read(p, machine, node, id, true);
    const status = await this.repo.publicStatus(p, machine, node, id, true);
    if (status.workflow?.state === "cancel_requested")
      return this.repo.resumeCleanup(
        p,
        machine,
        node,
        id,
        revision,
        this.binding(),
      );
    return this.repo.resume(p, machine, node, id, revision, this.binding());
  }
  private binding() {
    try {
      return new CertificateIssuer(this.env).binding();
    } catch {
      throw new AppError(
        "service_unavailable",
        503,
        "签发执行器尚未正确配置。",
      );
    }
  }
}
