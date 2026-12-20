import { databaseConfig } from "../../database/config.ts";
import {
  z,
  machineDeleteImpactSchema,
  machineInputSchema,
  machineRecordSchema,
} from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { Principal } from "../../services/principal.ts";
import { AppError } from "../../services/errors.ts";
import type { MachineMutationStore } from "../machine-mutation-store.ts";
export class PgMachineMutations implements MachineMutationStore {
  receipt: MachineMutationStore["receipt"];
  readonly env: Bindings;
  readonly principal: Principal;
  constructor(env: Bindings, p: Principal) {
    this.principal = p;
    this.env = env;
  }
  async call(
    action:
      | "machine_receipt"
      | "machine_clean_receipts"
      | "machine_create"
      | "machine_issue_enrollment"
      | "machine_rename"
      | "machine_calibrate"
      | "machine_record"
      | "machine_delete_impact"
      | "machine_delete"
      | "machine_reset_pairing"
      | "machine_revoke",
    p: Principal,
    id: string,
    revision: number,
    input: Record<string, unknown> = {},
    schema: z.ZodType = z.null(),
  ) {
    if (!Number.isSafeInteger(revision) || revision < 1)
      throw new AppError("invalid_input", 400, "版本无效。");
    const payload = {
      ...input,
      principal: p,
      id,
      revision,
      audit_id: crypto.randomUUID(),
      receipt: this.receipt,
    };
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
              action.startsWith("machine_delete") ||
                action === "machine_reset_pairing"
                ? "SELECT machine_lifecycle_v1($1,$2::jsonb,$3) AS result"
                : action === "machine_calibrate"
                  ? "SELECT machine_calibrate_v1($1,$2::jsonb,$3) AS result"
                  : "SELECT machine_management_v1($1,$2::jsonb,$3) AS result",
              [action, JSON.stringify(payload), p.request_id ?? null],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const failure = z
      .object({
        error: z.enum(["invalid_input", "forbidden", "revision_conflict"]),
      })
      .safeParse(raw);
    if (failure.success) {
      const code = failure.data.error;
      throw new AppError(
        code,
        code === "forbidden" ? 403 : code === "revision_conflict" ? 409 : 400,
        "服务器状态或权限已改变。",
      );
    }
    const parsed = z.object({ data: schema }).safeParse(raw);
    if (!parsed.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "服务器更新响应无效。",
      );
    return parsed.data.data;
  }
  readReceipt: MachineMutationStore["readReceipt"] = async (p, id) => {
    const schema = z
      .object({
        id: z.string(),
        request_hash: z.string(),
        resource_kind: z.enum(["machine", "machine_enrollment"]),
        resource_id: z.string(),
        response_json: z.string().nullable(),
        response_sealed: z.string().nullable(),
        created_at: z.number(),
        expires_at: z.number(),
        available: z.number(),
      })
      .nullable();
    return schema.parse(
      await this.call("machine_receipt", p, id, 1, {}, schema),
    );
  };
  cleanReceipts: MachineMutationStore["cleanReceipts"] = async () => {
    await this.call("machine_clean_receipts", this.principal, "", 1, {
      limit: databaseConfig(this.env).limits.retention_batch_rows,
    });
  };
  create: MachineMutationStore["create"] = async (
    p,
    id,
    input,
    createdAt = new Date().toISOString(),
  ) => {
    const data = machineInputSchema.safeParse(input);
    if (!data.success)
      throw new AppError("invalid_input", 400, "服务器输入无效。");
    await this.call("machine_create", p, id, 1, {
      name: data.data.name,
      created_at: createdAt,
    });
  };
  issueEnrollment: MachineMutationStore["issueEnrollment"] = async (
    p,
    id,
    revision,
    tokenHash,
    now,
    enrollmentId = crypto.randomUUID(),
    capacity = null,
  ) => {
    if (
      !/^[a-f0-9]{64}$/.test(tokenHash) ||
      !Number.isSafeInteger(now) ||
      now < 0
    )
      throw new AppError("invalid_input", 400, "配对参数无效。");
    await this.call("machine_issue_enrollment", p, id, revision, {
      token_hash: tokenHash,
      now,
      enrollment_id: enrollmentId,
      capacity,
    });
    return { id: enrollmentId, expires_at: now + 600, revision: revision + 1 };
  };
  rename: MachineMutationStore["rename"] = async (p, id, revision, input) => {
    const data = machineInputSchema.safeParse(input);
    if (!data.success)
      throw new AppError("invalid_input", 400, "服务器输入无效。");
    await this.call("machine_rename", p, id, revision, {
      name: data.data.name,
    });
  };
  calibrate: MachineMutationStore["calibrate"] = async (
    p,
    id,
    revision,
    input,
    at,
  ) => {
    await this.call("machine_calibrate", p, id, revision, {
      ...input,
      calibrated_at: at,
    });
  };
  setRecord: MachineMutationStore["setRecord"] = async (
    p,
    id,
    revision,
    input,
  ) => {
    const data = machineRecordSchema.safeParse(input);
    if (!data.success)
      throw new AppError("invalid_input", 400, "服务器记录无效。");
    await this.call("machine_record", p, id, revision, { record: data.data });
  };
  deleteImpact: MachineMutationStore["deleteImpact"] = async (p, id) =>
    machineDeleteImpactSchema.parse(
      await this.call(
        "machine_delete_impact",
        p,
        id,
        1,
        {},
        machineDeleteImpactSchema,
      ),
    );
  changeConnection: MachineMutationStore["changeConnection"] = async (
    p,
    id,
    revision,
    _now,
    impact,
  ) => {
    await this.call(
      impact ? "machine_delete" : "machine_reset_pairing",
      p,
      id,
      revision,
      { impact },
    );
  };
  revokeMachine: MachineMutationStore["revokeMachine"] = async (
    p,
    id,
    revision,
    now,
  ) => {
    if (!Number.isSafeInteger(now) || now < 0)
      throw new AppError("invalid_input", 400, "时间无效。");
    await this.call("machine_revoke", p, id, revision);
  };
}
