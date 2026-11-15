import type { DatabaseStatement } from "../database/port.ts";

import {
  machineUsageSchema,
  machineUsageSummarySchema,
  machineUsageCursorSchema,
  z,
} from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";

// SQLite sums integer 32-bit limbs separately. Recombine with BigInt, never
// Number or SQLite SUM of full int64 counters (which may overflow across epochs).
export const limbSum = (column: string, expression = `c.${column}`) =>
  `CAST(SUM(CAST(${expression} AS INTEGER)/4294967296) AS TEXT) AS ${column}_high,CAST(SUM(CAST(${expression} AS INTEGER)%4294967296) AS TEXT) AS ${column}_low`;
// Expand only the selected receipt's immutable delta JSON.
export const batchDeltaJSON = `b.delta_payload`;
export class MachineUsageRepository extends CircleRepository {
  async list(p: Principal, machineId: string, cursor = "", nodeId = "") {
    if (
      !z.uuid().safeParse(machineId).success ||
      (nodeId && !z.uuid().safeParse(nodeId).success) ||
      (cursor && !machineUsageCursorSchema.safeParse(cursor).success)
    )
      throw new AppError("invalid_input", 400, "用量查询参数无效。");
    const [node, member] = cursor ? cursor.split("/") : ["", ""];
    const results = await this.readAuthorized(p, machineId, [
      this.statement(
        `SELECT c.node_id,n.name AS node_name,n.archived_at IS NOT NULL AS archived,c.member_id,u.display_name,MAX(c.sampled_at) AS last_sampled_at,${limbSum("upload_bytes")},${limbSum("download_bytes")}
    FROM node_usage_current_counters c JOIN node_instances n ON n.id=c.node_id AND n.machine_id=c.machine_id JOIN members u ON u.id=c.member_id
    WHERE c.machine_id=? AND (?='' OR c.node_id=?) AND (c.node_id>? OR (c.node_id=? AND c.member_id>?))
    GROUP BY c.node_id,c.member_id ORDER BY c.node_id,c.member_id LIMIT 51`,
        machineId,
        nodeId,
        nodeId,
        node,
        node,
        member,
      ),
    ]);
    const rows = results.at(-1)!.results as Array<{
      node_id: string;
      node_name: string;
      archived: number;
      member_id: string;
      display_name: string;
      last_sampled_at: string;
      upload_bytes_high: string;
      upload_bytes_low: string;
      download_bytes_high: string;
      download_bytes_low: string;
    }>;
    const items = rows
      .slice(0, 50)
      .map(
        ({
          upload_bytes_high,
          upload_bytes_low,
          download_bytes_high,
          download_bytes_low,
          ...row
        }) => ({
          ...row,
          archived: !!row.archived,
          upload_bytes: (
            BigInt(upload_bytes_high) * 4294967296n +
            BigInt(upload_bytes_low)
          ).toString(),
          download_bytes: (
            BigInt(download_bytes_high) * 4294967296n +
            BigInt(download_bytes_low)
          ).toString(),
        }),
      );
    return machineUsageSchema.parse({
      machine_id: machineId,
      basis: "reported_epoch_high_watermarks",
      items,
      next_cursor:
        rows.length > 50 ? rows[49].node_id + "/" + rows[49].member_id : null,
    });
  }
  private async readAuthorized(
    p: Principal,
    machineId: string,
    statements: DatabaseStatement[],
  ) {
    const guard = crypto.randomUUID();
    const key =
      p.kind === "key"
        ? "AND EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='machines:read') AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.machines.existing_ids') WHERE value=m.id))"
        : "";

    try {
      return await this.db.batch([
        ...this.principalGuard(p),
        this.statement(
          `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM machines m WHERE m.id=? AND m.owner_id=? ${key}) THEN 1 ELSE 0 END`,
          guard,
          machineId,
          p.id,
          ...(p.kind === "key" ? [p.hash] : []),
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
        ...statements,
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("not_found", 404, "服务器不存在或不可访问。");
      throw error;
    }
  }
  async summary(p: Principal, machineId: string, now = new Date()) {
    if (
      !z.uuid().safeParse(machineId).success ||
      !Number.isFinite(now.getTime())
    )
      throw new AppError("invalid_input", 400, "用量查询参数无效。");
    const observed = now.toISOString(),
      day = observed.slice(0, 10) + "T00:00:00.000Z",
      month = observed.slice(0, 7) + "-01T00:00:00.000Z";
    const results = await this.readAuthorized(
      p,
      machineId,
      [...new Set([day, month])].map((from) =>
        this.statement(
          `SELECT COUNT(DISTINCT b.batch_id) AS batch_count,${limbSum("upload_bytes", "json_extract(j.value,'$.upload_bytes')")},${limbSum("download_bytes", "json_extract(j.value,'$.download_bytes')")} FROM node_usage_batches b LEFT JOIN json_each(${batchDeltaJSON}) j ON true WHERE b.machine_id=? AND b.received_at>=? AND b.received_at<=?`,
          machineId,
          from,
          observed,
        ),
      ),
    );
    const rows = results
      .slice(-new Set([day, month]).size)
      .map(
        (result) => result.results[0] as Record<string, string | number | null>,
      );
    const period = (
      from: string,
      row: Record<string, string | number | null>,
    ) => {
      const sum = (field: string) =>
        BigInt(row[field + "_high"] ?? 0) * 4294967296n +
        BigInt(row[field + "_low"] ?? 0);
      const upload = sum("upload_bytes"),
        download = sum("download_bytes");
      return {
        from,
        upload_bytes: upload.toString(),
        download_bytes: download.toString(),
        total_bytes: (upload + download).toString(),
        batch_count: Number(row.batch_count),
      };
    };
    return machineUsageSummarySchema.parse({
      machine_id: machineId,
      basis: "received_deduplicated_deltas",
      timezone: "UTC",
      observed_at: observed,
      day: period(day, rows[0]),
      month: period(month, rows.at(-1)!),
    });
  }
}
