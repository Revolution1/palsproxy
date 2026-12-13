import {
  certificateEnvironmentForURL,
  certificateIssuerBindingSchema,
  certificateTaskSchema,
  certificateWorkflowSchema,
  z,
} from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { CertificateWorkflowCancellationRepository } from "../certificate-workflow-cancellation.ts";
import { PgCertificateTasks } from "./certificate-tasks.ts";
import { PgCertificateDeployments } from "./certificate-deployments.ts";
import { certificateStageFacts } from "../../domain/certificate-workflow-stages.ts";
import { AppError } from "../../services/errors.ts";
const authoritySchema = z.object({
  kind: z.literal("certificate_workflow"),
  cleanup_only: z.literal(true).optional(),
  request_id: z.string(),
  owner_id: z.string(),
  stage: z.string(),
  revision: z.number().int(),
  lease_token: z.string(),
});
const statusSchema = z.object({
  workflow: certificateWorkflowSchema.nullable(),
});
type Repo = CertificateWorkflowCancellationRepository;
type Action =
  | "certificate_workflow_start"
  | "certificate_workflow_status"
  | "certificate_workflow_resume"
  | "certificate_workflow_due"
  | "certificate_workflow_inspect"
  | "certificate_workflow_complete"
  | "certificate_workflow_advance"
  | "certificate_workflow_attention"
  | "certificate_workflow_block"
  | "certificate_workflow_claim"
  | "certificate_workflow_release"
  | "certificate_workflow_cancel"
  | "certificate_workflow_resume_cleanup"
  | "certificate_workflow_due_cleanup"
  | "certificate_workflow_claim_cleanup"
  | "certificate_workflow_cleanup_facts"
  | "certificate_workflow_finish_cleanup"
  | "certificate_workflow_stop_cleanup";
export class PgCertificateWorkflows {
  readonly env: Bindings;
  readonly tasks: PgCertificateTasks;
  constructor(env: Bindings) {
    this.env = env;
    this.tasks = new PgCertificateTasks(env);
  }
  private async call<T>(
    action: Action,
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const payload = { ...input, audit_id: crypto.randomUUID() };
    let raw: unknown;
    try {
      if (this.env.PG_IDENTITY_RPC)
        raw = await this.env.PG_IDENTITY_RPC.call(action, payload, z.unknown());
      else if (this.env.PG)
        raw = await this.env.PG.transaction(
          async (tx) =>
            (
              await tx.first<{ result: unknown }>(
                "SELECT certificate_workflows_v1($1,$2::jsonb) AS result",
                [action, JSON.stringify(payload)],
              )
            )?.result,
        );
      else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    } catch (error) {
      const d = error as { rpcCode?: string; sqlstate?: string };
      if (["23505", "23514"].includes(d.rpcCode ?? d.sqlstate ?? ""))
        throw new AppError(
          "revision_conflict",
          409,
          "证书工作流或授权已变化。",
        );
      throw error;
    }
    const failure = z
      .object({
        error: z.enum([
          "not_found",
          "forbidden",
          "revision_conflict",
          "invalid_input",
        ]),
      })
      .safeParse(raw);
    if (failure.success) {
      const c = failure.data.error;
      throw new AppError(
        c,
        c === "not_found"
          ? 404
          : c === "forbidden"
            ? 403
            : c === "invalid_input"
              ? 400
              : 409,
        "证书工作流或授权已变化。",
      );
    }
    const result = z.object({ data: schema }).safeParse(raw);
    if (!result.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "证书工作流响应无效。",
      );
    return result.data.data;
  }
  read: Repo["read"] = (...args) => this.tasks.read(...args);
  start: Repo["start"] = async (principal, input, binding, deploy, renewAfterInstall = false) => {
    certificateIssuerBindingSchema.parse(binding);
    if (
      (input.environment ?? "staging") !==
      certificateEnvironmentForURL(binding.account_url)
    )
      throw new AppError("invalid_input", 400, "证书环境与签发账户不一致。");
    return this.call(
      "certificate_workflow_start",
      { principal, input, binding, deploy, renew_after_install: deploy && renewAfterInstall },
      certificateTaskSchema,
    );
  };
  publicStatus: Repo["publicStatus"] = (
    principal,
    machine,
    node,
    id,
    write = false,
  ) =>
    this.call(
      "certificate_workflow_status",
      { principal, machine, node, id, write },
      statusSchema,
    );
  resume: Repo["resume"] = async (
    principal,
    machine,
    node,
    id,
    revision,
    binding,
  ) => {
    certificateIssuerBindingSchema.parse(binding);
    await this.call(
      "certificate_workflow_resume",
      { principal, machine, node, id, revision, binding },
      z.null(),
    );
    return this.publicStatus(principal, machine, node, id, true);
  };
  due: Repo["due"] = (limit = 5) =>
    this.call("certificate_workflow_due", { limit }, z.array(z.string()));
  inspect: Repo["inspect"] = (principal) =>
    this.call(
      "certificate_workflow_inspect",
      { principal, id: principal.request_id },
      z.object({
        machine_id: z.string(),
        node_id: z.string(),
        task_state: z.string(),
        deploy: z.number(),
        machine_revision: z.number(),
        txt_state: z.string().nullable(),
        challenge_state: z.string().nullable(),
      }),
    );
  complete: Repo["complete"] = async (principal) => {
    if (principal.cleanup_only)
      throw new AppError("forbidden", 403, "清理授权不能完成部署。");
    const context = await this.inspect(principal);
    const e = await new PgCertificateDeployments(this.env).completionEvidence(
      principal,
      context.machine_id,
      context.node_id,
      principal.request_id,
    );
    if (e.projection.received_at === null) return false;
    const loaded = e.projection.loading;
    if (
      context.deploy &&
      (principal.stage !== "loading" ||
        loaded.state !== "loaded" ||
        !loaded.valid_until)
    )
      return false;
    if (!context.deploy && principal.stage !== "delivery") return false;
    await this.call(
      "certificate_workflow_complete",
      {
        principal,
        id: principal.request_id,
        evidence: {
          until: context.deploy
            ? Math.floor(Date.parse(loaded.valid_until!) / 1000)
            : 0,
          desired_revision: e.desired_revision,
          heartbeat: e.heartbeat,
          presence: e.presence,
          last_received_at: e.last_received_at,
        },
      },
      z.null(),
    );
    return true;
  };
  advance: Repo["advance"] = async (principal, next) => {
    if (principal.cleanup_only)
      throw new AppError("forbidden", 403, "清理授权不能推进签发。");
    if (!Object.hasOwn(certificateStageFacts, principal.stage + ":" + next))
      throw new AppError("invalid_input", 400, "证书阶段变化无效。");
    await this.call(
      "certificate_workflow_advance",
      { principal, id: principal.request_id, next },
      z.null(),
    );
  };
  attention: Repo["attention"] = async (principal, code) => {
    if (
      ![
        "authorization_changed",
        "stage_budget_exhausted",
        "authorization_failed",
        "execution_unavailable",
      ].includes(code)
    )
      throw new AppError("invalid_input", 400, "工作流错误类型无效。");
    await this.call(
      "certificate_workflow_attention",
      { principal, id: principal.request_id, code },
      z.null(),
    );
  };
  blockUnclaimable: Repo["blockUnclaimable"] = async (id, binding) => {
    certificateIssuerBindingSchema.parse(binding);
    await this.call("certificate_workflow_block", { id, binding }, z.null());
  };
  claim: Repo["claim"] = (id, binding) =>
    this.call(
      "certificate_workflow_claim",
      {
        id,
        binding: certificateIssuerBindingSchema.parse(binding),
        token: crypto.randomUUID(),
      },
      authoritySchema.nullable(),
    );
  release: Repo["release"] = async (principal, delay) => {
    if (!Number.isInteger(delay) || delay < 1 || delay > 300)
      throw new AppError("invalid_input", 400, "调度间隔无效。");
    await this.call(
      "certificate_workflow_release",
      { principal, id: principal.request_id, delay },
      z.null(),
    );
  };
  request: Repo["request"] = async (principal, machine, node, id, revision) => {
    await this.call(
      "certificate_workflow_cancel",
      { principal, machine, node, id, revision },
      z.null(),
    );
    return this.publicStatus(principal, machine, node, id, true);
  };
  resumeCleanup: Repo["resumeCleanup"] = async (
    principal,
    machine,
    node,
    id,
    revision,
    binding,
  ) => {
    await this.call(
      "certificate_workflow_resume_cleanup",
      { principal, machine, node, id, revision, binding },
      z.null(),
    );
    return this.publicStatus(principal, machine, node, id, true);
  };
  dueCleanup: Repo["dueCleanup"] = (limit = 5) =>
    this.call(
      "certificate_workflow_due_cleanup",
      { limit },
      z.array(z.string()),
    );
  claimCleanup: Repo["claimCleanup"] = (id, binding) =>
    this.call(
      "certificate_workflow_claim_cleanup",
      { id, binding, token: crypto.randomUUID() },
      authoritySchema.nullable(),
    );
  facts: Repo["facts"] = (principal) =>
    this.call(
      "certificate_workflow_cleanup_facts",
      { principal, id: principal.request_id },
      z.object({
        machine_id: z.string(),
        node_id: z.string(),
        order_state: z.string().nullable(),
        txt_state: z.string().nullable(),
        challenge_state: z.string().nullable(),
        issuance_state: z.string().nullable(),
      }),
    );
  finish: Repo["finish"] = async (principal) => {
    if (!principal.cleanup_only)
      throw new AppError("forbidden", 403, "取消完成需要独立清理授权。");
    await this.call(
      "certificate_workflow_finish_cleanup",
      { principal, id: principal.request_id },
      z.null(),
    );
  };
  stop: Repo["stop"] = async (principal) => {
    await this.call(
      "certificate_workflow_stop_cleanup",
      { principal, id: principal.request_id },
      z.null(),
    );
  };
}
