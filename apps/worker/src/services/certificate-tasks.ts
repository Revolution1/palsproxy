import {PgCertificateTasks} from "../repositories/postgres/certificate-tasks.ts";
import {certificateEnvironmentSchema, usesManagedTLS} from "@palsproxy/contracts";
import {
  certificateTaskCreateSchema,
  certificateRequestIntentSchema,
  certificateSigningRequestSchema,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { NodeConfigService } from "./node-configs.ts";
import { CertificateTasksRepository } from "../repositories/certificate-tasks.ts";
import { AppError } from "./errors.ts";

export class CertificateTasksService {
  readonly repo: Pick<CertificateTasksRepository,"read"|"latest"|"create"|"cancel"|"pending"|"agentIntent"|"attach">;
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
    this.repo = env.DATABASE_PROVIDER==="postgres"?new PgCertificateTasks(env):new CertificateTasksRepository(env.DB);
  }
  async latest(p: Principal, machine: string, node: string) {
    await new NodeConfigService(this.env, p).get(machine, node);
    return this.repo.latest(p, machine, node);
  }
  async create(p: Principal, machine: string, nodeId: string, raw: unknown) {
    return this.repo.create(p, await this.prepareIntent(p, machine, nodeId, raw));
  }
  async prepareIntent(p: Principal, machine: string, nodeId: string, raw: unknown) {
    const parsed = certificateTaskCreateSchema.safeParse(raw);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "证书任务输入无效。");
    const input = parsed.data;
    const environment = certificateEnvironmentSchema.safeParse(this.env.CERTIFICATE_ISSUER_ENVIRONMENT ?? "staging");
    if (!environment.success || input.environment !== environment.data) throw new AppError("invalid_input",400,"证书环境与站点配置不一致。");
    const { node } = await new NodeConfigService(this.env, p).get(
      machine,
      nodeId,
    );
    if (
      node.revision !== input.node_revision ||
      node.archived_at ||
      node.paused
    )
      throw new AppError("revision_conflict", 409, "节点已变化或暂停。");
    if(!usesManagedTLS(node.settings)) throw new AppError("invalid_input",400,"该协议不使用 TLS 证书。");
    const intent = certificateRequestIntentSchema.safeParse({
      request_id: input.request_id,
      machine_id: machine,
      node_id: nodeId,
      node_revision: node.revision,
      server_name: node.settings.server_name,
    });
    if (!intent.success)
      throw new AppError(
        "invalid_input",
        400,
        "自动证书需要规范化的精确域名。",
      );
    return {
      ...intent.data,
      environment: input.environment,
      connection_id: input.connection_id,
      connection_revision: input.connection_revision,
    };
  }
  // Internal authenticated-agent boundary. HTTP authentication will hash the
  // credential first; no owner input or submitted name determines expected intent.
  async submitCSR(credentialHash: string, raw: unknown) {
    const parsed = certificateSigningRequestSchema.safeParse(raw);
    if (!/^[a-f0-9]{64}$/.test(credentialHash) || !parsed.success)
      throw new AppError("invalid_input", 400, "证书请求无效。");
    const expected = await this.repo.agentIntent(
      credentialHash,
      parsed.data.request_id,
    );
    const { verifyCertificateRequest, CertificateRequestError } =
      await import("../adapters/certificate-request.ts");
    const verified = await verifyCertificateRequest(
      parsed.data,
      expected,
    ).catch((error: unknown) => {
      if (error instanceof CertificateRequestError)
        throw new AppError("invalid_input", 400, "证书请求验证失败。");
      throw error;
    });
    await this.repo.attach(credentialHash, expected, verified);
    return {
      request_id: expected.request_id,
      state: "csr_ready" as const,
      csr_sha256: verified.csr_sha256,
    };
  }
}
