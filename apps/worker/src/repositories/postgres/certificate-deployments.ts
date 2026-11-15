import { projectMachineCertificates, type MachineCertificatesRepository } from "../machine-certificates.ts";
import { z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { CertificateActor } from "../../domain/certificate-workflow.ts";
import {
  projectCertificateDeployment,
  projectCertificateProgress,
  type CertificateDeploymentsRepository,
} from "../certificate-deployments.ts";
import { AppError } from "../../services/errors.ts";
export class PgCertificateDeployments {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  private async call<T>(
    action: "certificate_deployment_facts" | "certificate_deployment_select" | "certificate_machine_observations",
    principal: CertificateActor,
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const payload = { ...input, principal, audit_id: crypto.randomUUID() };
    let raw: unknown;
    try {
      if (this.env.PG_IDENTITY_RPC)
        raw = await this.env.PG_IDENTITY_RPC.call(
          action,
          payload,
          z.unknown(),
          principal.request_id,
        );
      else if (this.env.PG)
        raw = await this.env.PG.transaction(
          async (tx) =>
            (
              await tx.first<{ result: unknown }>(
                "SELECT certificate_deployment_v1($1,$2::jsonb,$3) AS result",
                [action, JSON.stringify(payload), principal.request_id ?? null],
              )
            )?.result,
        );
      else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    } catch (error) {
      const detail = error as { rpcCode?: string; sqlstate?: string };
      if (["23505", "23514"].includes(detail.rpcCode ?? detail.sqlstate ?? ""))
        throw new AppError("revision_conflict", 409, "证书部署或授权已变化。");
      throw error;
    }
    const error = z
      .object({
        error: z.enum([
          "forbidden",
          "not_found",
          "revision_conflict",
          "invalid_input",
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
              : 409,
        "证书部署或授权已变化。",
      );
    }
    const parsed = z.object({ data: schema }).safeParse(raw);
    if (!parsed.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "证书部署响应无效。",
      );
    return parsed.data.data;
  }
  list: MachineCertificatesRepository["list"] = async (principal, machine, now = Date.now()) => {
    if (!z.uuid().safeParse(machine).success) throw new AppError("invalid_input", 400, "在线查询参数无效。");
    const data = await this.call("certificate_machine_observations", principal, {machine}, z.object({
      runtime: z.object({enrollment_state: z.enum(["pending", "paired", "revoked"]), desired_revision: z.number(), last_received_at: z.string().nullable(), heartbeat: z.string().nullable(), payload: z.string().nullable()}),
      nodes: z.array(z.object({node_id: z.string(), node_name: z.string(), revision: z.number()})),
    }));
    return projectMachineCertificates(machine, data.runtime, data.nodes, now);
  };
  private facts(
    principal: CertificateActor,
    machine: string,
    node: string,
    request: string,
    write = false,
  ) {
    return this.call(
      "certificate_deployment_facts",
      principal,
      { machine, node, request, write },
      z.record(z.string(), z.unknown()),
    );
  }
  read: CertificateDeploymentsRepository["read"] = async (
    p,
    machine,
    node,
    request,
    write = false,
    now = Date.now(),
  ) =>
    projectCertificateDeployment(
      await this.facts(p, machine, node, request, write),
      now,
    );
  progress: CertificateDeploymentsRepository["progress"] = async (
    p,
    machine,
    node,
    request,
    now = Date.now(),
  ) =>
    projectCertificateProgress(
      await this.facts(p, machine, node, request),
      now,
    );
  completionEvidence: CertificateDeploymentsRepository["completionEvidence"] =
    async (p, machine, node, request) => {
      const row = await this.facts(p, machine, node, request, true);
      return {
        projection: projectCertificateDeployment(row, Date.now()),
        presence: row.presence as string | null,
        heartbeat: row.heartbeat as string | null,
        last_received_at: row.last_received_at as string | null,
        desired_revision: Number(row.current_desired_revision),
      };
    };
  select: CertificateDeploymentsRepository["select"] = async (
    p,
    machine,
    node,
    request,
    revision,
  ) => {
    await this.call(
      "certificate_deployment_select",
      p,
      { machine, node, request, revision },
      z.null(),
    );
  };
}
