import { databaseConfig } from "../../database/config.ts";
import type { Principal } from "../../services/principal.ts";
import { nodeArchiveImpactSchema } from "@palsproxy/contracts";
import { z } from "@palsproxy/contracts";
import ipaddr from "ipaddr.js";
import type { Bindings } from "../../types.ts";
import { publication, type NodeConfigRepository } from "../node-configs.ts";
import { siteDNSAddresses } from "../../domain/site-dns.ts";
import { AppError } from "../../services/errors.ts";
export class PgNodeConfigs {
  readonly env: Bindings;
  receipt: NodeConfigRepository["receipt"];
  readonly principal: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.principal = p;
  }
  private async access<T>(
    action:
      | "node_list"
      | "node_rename"
      | "node_receipt"
      | "node_clean_receipts"
      | "node_archive"
      | "node_archive_impact",
    p: Principal,
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const payload = { ...input, principal: p, audit_id: crypto.randomUUID() };
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(
        action,
        payload,
        z.unknown(),
        p.request_id,
      );
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              action === "node_rename"
                ? "SELECT node_rename_v1($1,$2::jsonb,$3) AS result"
                : action === "node_archive" || action === "node_archive_impact"
                ? "SELECT node_archive_v1($1,$2::jsonb,$3) AS result"
                : "SELECT node_access_v1($1,$2::jsonb) AS result",
              action === "node_rename" || action === "node_archive" || action === "node_archive_impact"
                ? [action, JSON.stringify(payload), p.request_id ?? null]
                : [action, JSON.stringify(payload)],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const error = z
      .object({
        error: z.enum([
          "invalid_input",
          "forbidden",
          "not_found",
          "revision_conflict",
          "node_dns_pending",
          "dns_retention_confirmation_required",
        ]),
      })
      .safeParse(raw);
    if (error.success) {
      const code = error.data.error;
      throw new AppError(
        code,
        code === "invalid_input"
          ? 400
          : code === "forbidden"
            ? 403
            : code === "not_found"
              ? 404
              : 409,
        "节点状态或权限已改变。",
      );
    }
    const result = z.object({ data: schema }).safeParse(raw);
    if (!result.success)
      throw new AppError("database_operation_failed", 503, "节点响应无效。");
    return result.data.data;
  }
  rename: NodeConfigRepository["rename"] = async (
    p, machine_id, node_id, machine_revision, node_revision, name,
  ) => {
    await this.access("node_rename", p,
      { machine_id, node_id, machine_revision, node_revision, name }, z.null());
  };
  list: NodeConfigRepository["list"] = async (p, machine_id, filter = {}) =>
    this.access(
      "node_list",
      p,
      { machine_id, filter },
      z.object({
        machine: z.object({
          id: z.string(),
          revision: z.number(),
          desired_revision: z.number(),
        }),
        nodes: z.array(
          z.object({
            site_dns: z.string().nullable(),
            node_id: z.string(),
            archived_at: z.string().nullable(),
            paused: z.number(),
            name: z.string(),
            revision: z.number(),
            config_ciphertext: z.string(),
            member_ids: z.string(),
            inactive_member_ids: z.string(),
          }),
        ),
      }),
    );
  readReceipt: NodeConfigRepository["readReceipt"] = async (p, id) =>
    this.access(
      "node_receipt",
      p,
      { id },
      z
        .object({
          id: z.string(),
          request_hash: z.string(),
          resource_kind: z.literal("node"),
          resource_id: z.string(),
          response_json: z.string().nullable(),
          response_sealed: z.string().nullable(),
          created_at: z.number(),
          expires_at: z.number(),
          available: z.number(),
        })
        .nullable(),
    );
  cleanReceipts: NodeConfigRepository["cleanReceipts"] = async () => {
    await this.access(
      "node_clean_receipts",
      this.principal,
      { limit: databaseConfig(this.env).limits.retention_batch_rows },
      z.null(),
    );
  };
  archiveImpact: NodeConfigRepository["archiveImpact"] = async (
    p,
    machine_id,
    node_id,
    conflictOnMissing = false,
  ) =>
    this.access(
      "node_archive_impact",
      p,
      { machine_id, node_id, conflict_on_missing: conflictOnMissing },
      nodeArchiveImpactSchema,
    );
  archive: NodeConfigRepository["archive"] = async (
    p,
    machine_id,
    node_id,
    machine_revision,
    node_revision,
    retain_dns_records = false,
  ) => {
    if (
      !z.uuid().safeParse(machine_id).success ||
      !z.uuid().safeParse(node_id).success ||
      !Number.isSafeInteger(machine_revision) ||
      machine_revision < 1 ||
      machine_revision >= Number.MAX_SAFE_INTEGER ||
      !Number.isSafeInteger(node_revision) ||
      node_revision < 1
    )
      throw new AppError("invalid_input", 400, "节点归档输入无效。");
    return this.access(
      "node_archive",
      p,
      {
        machine_id,
        node_id,
        machine_revision,
        node_revision,
        retain_dns_records,
      },
      z.object({ ok: z.literal(true) }),
    );
  };
  publish: NodeConfigRepository["publish"] = async (
    p,
    input,
    audienceDerived = false,
    sharingManaged = false,
  ) => {
    const parsed = publication.safeParse(input);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "节点配置无效。");
    const data = parsed.data,
      address = ipaddr.process(data.listen).toString();
    const payload = {
      principal: p,
      data,
      address,
      wildcard: address === "0.0.0.0" || address === "::" ? 1 : 0,
      addresses: siteDNSAddresses(data.siteDNSServer ?? ""),
      audienceDerived,
      sharingManaged,
      receipt: this.receipt,
      audit_id: crypto.randomUUID(),
    };
    let raw: unknown;
    try {
      if (this.env.PG_IDENTITY_RPC)
        raw = await this.env.PG_IDENTITY_RPC.call(
          "node_publish",
          payload,
          z.unknown(),
          p.request_id,
        );
      else if (this.env.PG)
        raw = await this.env.PG.transaction(
          async (tx) =>
            (
              await tx.first<{ result: unknown }>(
                "SELECT node_publish_v1($1::jsonb,$2) AS result",
                [JSON.stringify(payload), p.request_id ?? null],
              )
            )?.result,
        );
      else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    } catch (error) {
      const detail = error as { rpcCode?: string; sqlstate?: string };
      if (["23514", "23505"].includes(detail.rpcCode ?? detail.sqlstate ?? ""))
        throw new AppError("revision_conflict", 409, "节点状态或权限已改变。");
      throw error;
    }
    const failure = z
      .object({
        error: z.enum(["forbidden", "invalid_input", "revision_conflict"]),
      })
      .safeParse(raw);
    if (failure.success)
      throw new AppError(
        failure.data.error,
        failure.data.error === "forbidden"
          ? 403
          : failure.data.error === "invalid_input"
            ? 400
            : 409,
        "节点状态或权限已改变。",
      );
    const result = z
      .object({
        data: z.object({
          node_id: z.string(),
          revision: z.number().int(),
          machine_revision: z.number().int(),
        }),
      })
      .safeParse(raw);
    if (!result.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "节点发布响应无效。",
      );
    return result.data.data;
  };
}
