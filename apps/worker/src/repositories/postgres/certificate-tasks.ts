import type { CertificateActor } from "../../domain/certificate-workflow.ts";
import {
  certificateEnvironmentForURL,
  certificateIssuerBindingSchema,
} from "@palsproxy/contracts";
import type { SiteCertificateDispatchRepository } from "../site-certificate-dispatch.ts";
import {
  z,
  certificateTaskSchema,
  agentCertificateTasksSchema,
  certificateRequestIntentSchema,
  agentCertificateReceivedSchema,
  agentCertificateReceivedAckSchema,
} from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { CertificateTasksRepository } from "../certificate-tasks.ts";
import type { AgentIssuedCertificatesRepository } from "../agent-issued-certificates.ts";
import { issuedCertificateFromRow } from "../agent-issued-certificates.ts";
import { AppError } from "../../services/errors.ts";
const actions = [
  "certificate_dns_grant",
  "site_certificate_dispatch",
  "certificate_task_read",
  "certificate_task_latest",
  "certificate_task_create",
  "certificate_task_cancel",
  "certificate_agent_pending",
  "certificate_agent_intent",
  "certificate_agent_attach",
  "certificate_agent_issued",
  "certificate_agent_received",
] as const;
export class PgCertificateTasks {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  async call<T>(
    action: (typeof actions)[number],
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
    requestId?: string,
  ): Promise<T> {
    const payload = { ...input, audit_id: crypto.randomUUID() };
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(
        action,
        payload,
        z.unknown(),
        requestId,
      );
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              action === "certificate_dns_grant"
                ? "SELECT certificate_dns_grant_v1($1::jsonb) AS result"
                : action === "site_certificate_dispatch"
                  ? "SELECT site_certificate_dispatch_v1($1::jsonb) AS result"
                  : "SELECT certificate_tasks_v1($1,$2::jsonb,$3) AS result",
              action === "site_certificate_dispatch" ||
                action === "certificate_dns_grant"
                ? [JSON.stringify(payload)]
                : [action, JSON.stringify(payload), requestId ?? null],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const error = z
      .object({
        error: z.enum([
          "forbidden",
          "not_found",
          "revision_conflict",
          "invalid_input",
          "authentication_required",
        ]),
      })
      .safeParse(raw);
    if (error.success) {
      const code = error.data.error;
      throw new AppError(
        code,
        code === "forbidden"
          ? 403
          : code === "not_found"
            ? 404
            : code === "invalid_input"
              ? 400
              : code === "authentication_required"
                ? 401
                : 409,
        "证书任务或当前授权已改变。",
      );
    }
    const parsed = z.object({ data: schema }).safeParse(raw);
    if (!parsed.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "证书任务响应无效。",
      );
    return parsed.data.data;
  }
  async dnsCredential(
    principal: CertificateActor,
    id: string,
    revision: number,
  ) {
    return this.call(
      "certificate_dns_grant",
      { principal, id, revision },
      z.discriminatedUnion("kind", [
        z.object({
          kind: z.literal("site"),
          name: z.string(),
          zone_id: z.string(),
          zone_name: z.string(),
          instance_id: z.string(),
        }),
        z.object({
          kind: z.literal("credential"),
          id: z.string(),
          owner_id: z.string(),
          revision: z.number(),
          token_sealed: z.string(),
          zone_id: z.string(),
          zone_name: z.string(),
          names: z.string(),
        }),
      ]),
      principal.request_id,
    );
  }
  dispatch: SiteCertificateDispatchRepository["dispatch"] = async (
    config,
    raw,
    limit = 10,
  ) => {
    const binding = certificateIssuerBindingSchema.parse(raw);
    await this.call(
      "site_certificate_dispatch",
      {
        config,
        binding,
        limit,
        environment: certificateEnvironmentForURL(binding.account_url),
      },
      z.null(),
    );
  };
  read: CertificateTasksRepository["read"] = async (
    principal,
    machine,
    node,
    id,
    write = false,
  ) =>
    this.call(
      "certificate_task_read",
      { principal, machine, node, id, write },
      certificateTaskSchema,
      principal.request_id,
    );
  latest: CertificateTasksRepository["latest"] = async (
    principal,
    machine,
    node,
  ) =>
    this.call(
      "certificate_task_latest",
      { principal, machine, node },
      z.object({ task: certificateTaskSchema.nullable() }),
      principal.request_id,
    );
  create: CertificateTasksRepository["create"] = async (principal, input) =>
    this.call(
      "certificate_task_create",
      { principal, input },
      certificateTaskSchema,
      principal.request_id,
    );
  cancel: CertificateTasksRepository["cancel"] = async (
    principal,
    machine,
    node,
    id,
    revision,
  ) => {
    await this.call(
      "certificate_task_cancel",
      { principal, machine, node, id, revision },
      z.null(),
      principal.request_id,
    );
  };
  pending: CertificateTasksRepository["pending"] = async (hash, machine) =>
    this.call(
      "certificate_agent_pending",
      { hash, machine },
      agentCertificateTasksSchema,
    );
  agentIntent: CertificateTasksRepository["agentIntent"] = async (hash, id) =>
    this.call(
      "certificate_agent_intent",
      { hash, id },
      certificateRequestIntentSchema,
    );
  attach: CertificateTasksRepository["attach"] = async (hash, input, csr) => {
    await this.call(
      "certificate_agent_attach",
      { hash, id: input.request_id, input, csr },
      z.null(),
    );
  };
}
export class PgAgentIssuedCertificates {
  readonly tasks: PgCertificateTasks;
  constructor(env: Bindings) {
    this.tasks = new PgCertificateTasks(env);
  }
  received: AgentIssuedCertificatesRepository["received"] = async (
    hash,
    machine,
    id,
    raw,
  ) => {
    const input = agentCertificateReceivedSchema.parse(raw);
    if (input.request_id !== id)
      throw new AppError("invalid_input", 400, "证书回执与原任务不一致。");
    await this.tasks.call(
      "certificate_agent_received",
      { hash, machine, id, input },
      z.null(),
    );
    return agentCertificateReceivedAckSchema.parse({
      ...input,
      state: "received",
    });
  };
  pending: AgentIssuedCertificatesRepository["pending"] = async (
    hash,
    machine,
  ) => {
    const rows = await this.tasks.call(
      "certificate_agent_issued",
      { hash, machine },
      z.array(
        certificateRequestIntentSchema.extend({ csr_sha256: z.string() }),
      ),
    );
    return agentCertificateTasksSchema.parse({
      machine_id: machine,
      items: rows.map(({ csr_sha256, ...intent }) => intent),
    });
  };
  read: AgentIssuedCertificatesRepository["read"] = async (
    hash,
    machine,
    id,
  ) => {
    const rows = await this.tasks.call(
      "certificate_agent_issued",
      { hash, machine, id },
      z.array(
        certificateRequestIntentSchema.extend({
          csr_sha256: z.string(),
          receipt_json: z.string(),
        }),
      ),
    );
    return issuedCertificateFromRow(rows[0]);
  };
}
