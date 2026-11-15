import {
  resourceHistoryQuerySchema,
  resourceHistorySchema,
  z,
} from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
export class ResourceHistoryRepository extends CircleRepository {
  async read(
    p: Principal,
    machineId: string,
    input: unknown,
    now = Date.now(),
  ) {
    const parsed = resourceHistoryQuerySchema.safeParse(input);
    if (!parsed.success || !z.uuid().safeParse(machineId).success)
      throw new AppError("invalid_input", 400, "资源历史查询无效。");
    const q = parsed.data,
      guard = crypto.randomUUID(),
      retained = new Date(now - 86400000).toISOString();
    const lower = new Date(
      Math.max(Date.parse(q.from), Date.parse(retained)),
    ).toISOString();
    const key =
      p.kind === "key"
        ? "AND EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='machines:read') AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.machines.existing_ids') WHERE value=m.id))"
        : "";
    let result;
    try {
      result = await this.db.batch([
        ...this.principalGuard(p),
        this.statement(
          `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM machines m WHERE m.id=? AND m.owner_id=? ${key}) THEN 1 ELSE 0 END`,
          guard,
          machineId,
          p.id,
          ...(p.kind === "key" ? [p.hash] : []),
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
        this.statement(
          "SELECT boot_id,sequence,sampled_at,received_at,resources FROM machine_resource_observations WHERE machine_id=? AND received_at>=? AND received_at<? ORDER BY received_at,boot_id,sequence LIMIT 20001",
          machineId,
          lower,
          q.to,
        ),
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("not_found", 404, "服务器不可访问。");
      throw error;
    }
    const rows = result.at(-1)!.results as {
      boot_id: string;
      sequence: number;
      sampled_at: string;
      received_at: string;
      resources: string;
    }[];
    if (rows.length > 20000)
      throw new AppError(
        "traffic_range_too_large",
        409,
        "采样过多，请缩小时间范围。",
      );
    return resourceHistorySchema.parse({
      machine_id: machineId,
      from: q.from,
      to: q.to,
      retained_from: retained,
      points: rows.map((row) => ({
        ...row,
        resources: JSON.parse(row.resources),
      })),
    });
  }
  async prune(now: number, batchSize = 64) {
    if (!Number.isSafeInteger(now) || now < 86400000 || now > 8640000000000000)
      throw Error("invalid retention time");
    if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 10000) throw Error("invalid cleanup batch size");
    const journal = await this.statement(
      `DELETE FROM machine_heartbeat_journal WHERE (machine_id,received_at,generation,sequence) IN (
 SELECT j.machine_id,j.received_at,j.generation,j.sequence FROM machine_heartbeat_journal j WHERE j.received_at<? AND (
 EXISTS(SELECT 1 FROM machines m WHERE m.id=j.machine_id AND m.enrollment_state='revoked') OR EXISTS(SELECT 1 FROM machine_heartbeat_journal newer WHERE newer.machine_id=j.machine_id AND (newer.received_at,newer.generation,newer.sequence)>(j.received_at,j.generation,j.sequence))) ORDER BY j.received_at LIMIT ?)`,
      new Date(now - 86400000).toISOString(),
      batchSize,
    ).run();
    return { deleted: journal.meta.changes };
  }
}
