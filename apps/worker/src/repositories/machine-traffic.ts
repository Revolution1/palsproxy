import {
  usageSampleOrder,
  maxTrafficSampleGapSeconds,
} from "../domain/usage-sample-time.ts";
import {
  machineTrafficQuerySchema,
  machineTrafficSchema,
  z,
  type AgentUsageBatch,
} from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
import { trafficSeries } from "../domain/traffic-series.ts";

export class MachineTrafficRepository extends CircleRepository {
  async read(p: Principal, machineId: string, input: unknown) {
    const parsed = machineTrafficQuerySchema.safeParse(input);
    if (!parsed.success || !z.uuid().safeParse(machineId).success)
      throw new AppError(
        "invalid_input",
        400,
        "请选择节点和最长 24 小时的时间范围。",
      );
    const q = parsed.data,
      guard = crypto.randomUUID();
    // Include the preceding valid interval; normalized UTC strings are directly
    // indexable, including nanoseconds. End remains exclusive.
    const start = usageSampleOrder(
        new Date(
          Date.parse(q.from) - maxTrafficSampleGapSeconds * 1000,
        ).toISOString(),
      ),
      end = usageSampleOrder(q.to);
    const key =
      p.kind === "key"
        ? "AND EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='machines:read') AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.machines.existing_ids') WHERE value=m.id))"
        : "";
    const where =
      "machine_id=? AND node_id=? AND payload IS NOT NULL AND sample_order>=? AND sample_order<?";
    // Once 2001 rows are found the query is already over its output limit. Stop
    // scanning even if a high-frequency node accumulated millions in this window.
    const candidates = `SELECT payload FROM node_usage_batches WHERE ${where} ORDER BY sample_order,batch_id LIMIT 2001`;
    const summary = `SELECT COUNT(*) AS count,COALESCE(SUM(length(payload)),0) AS bytes FROM (${candidates})`;
    let result;
    try {
      result = await this.db.batch([
        ...this.principalGuard(p),
        this.statement(
          `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM machines m JOIN node_instances n ON n.machine_id=m.id WHERE m.id=? AND m.owner_id=? AND n.id=? ${key}) THEN 1 ELSE 0 END`,
          guard,
          machineId,
          p.id,
          q.node_id,
          ...(p.kind === "key" ? [p.hash] : []),
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
        this.statement(
          "SELECT removed_through FROM usage_history_boundaries WHERE machine_id=? AND node_id=?",
          machineId,
          q.node_id,
        ),
        this.statement(summary, machineId, q.node_id, start, end),
        this.statement(
          `SELECT payload FROM (${candidates}) WHERE (SELECT count<=2000 AND bytes<=8388608 FROM (${summary}))`,
          machineId,
          q.node_id,
          start,
          end,
          machineId,
          q.node_id,
          start,
          end,
        ),
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("not_found", 404, "服务器或节点不可访问。");
      throw error;
    }
    const size = result.at(-2)!.results[0] as { count: number; bytes: number };
    if (size.count > 2000 || size.bytes > 8388608)
      throw new AppError(
        "traffic_range_too_large",
        409,
        "此范围采样过多，请缩短时间范围。",
      );
    const points = trafficSeries(
      (result.at(-1)!.results as { payload: string }[]).map(
        (r) => JSON.parse(r.payload) as AgentUsageBatch,
      ),
    ).filter(
      (v) =>
        Date.parse(v.sampled_at) >= Date.parse(q.from) &&
        Date.parse(v.sampled_at) < Date.parse(q.to),
    );
    const boundary=result.at(-3)!.results[0] as {removed_through:string}|undefined;
    return machineTrafficSchema.parse({
      machine_id: machineId,
      ...q,
      basis: "sample_interval_deltas",
      history_removed_through:boundary?.removed_through??null,
      history_truncated:!!boundary&&usageSampleOrder(q.from)<=boundary.removed_through,
      points,
    });
  }
}
