import {
  presenceHistoryQuerySchema,
  presenceHistorySchema,
  z,
} from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
export class PresenceHistoryRepository extends CircleRepository {
  async read(
    p: Principal,
    machineId: string,
    input: unknown,
    now = Date.now(),
  ) {
    const parsed = presenceHistoryQuerySchema.safeParse(input);
    if (!parsed.success || !z.uuid().safeParse(machineId).success)
      throw new AppError("invalid_input", 400, "在线历史查询参数无效。");
    const q = parsed.data,
      guard = crypto.randomUUID(),
      retained = new Date(now - 86400000).toISOString(),
      lower = Math.max(Date.parse(q.from), Date.parse(retained));
    const key =
      p.kind === "key"
        ? "AND EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='machines:read') AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.machines.existing_ids') WHERE value=m.id))"
        : "";
    let result;
    try {
      result = await this.db.batch([
        ...this.principalGuard(p),
        this.statement(
          `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM machines m WHERE m.id=? AND m.owner_id=? ${q.node_id ? "AND EXISTS(SELECT 1 FROM node_instances n WHERE n.machine_id=m.id AND n.id=?)" : ""} ${key}) THEN 1 ELSE 0 END`,
          guard,
          machineId,
          p.id,
          ...(q.node_id ? [q.node_id] : []),
          ...(p.kind === "key" ? [p.hash] : []),
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
        this.statement(
          `SELECT boot_id,sequence,applied_revision,sampled_at,${q.node_id ? "(SELECT json_extract(value,'$.online_members') FROM json_each(node_counts) WHERE json_extract(value,'$.node_id')=?)" : "online_members"} AS online_members
    FROM machine_presence_observations WHERE machine_id=? AND received_at>=? AND received_at<=? AND julianday(sampled_at)>=julianday(?) AND julianday(sampled_at)<=julianday(?) ORDER BY sampled_at,boot_id,sequence LIMIT 20001`,
          ...(q.node_id ? [q.node_id] : []),
          machineId,
          new Date(lower - 91000).toISOString(),
          new Date(Date.parse(q.to) + 91000).toISOString(),
          new Date(lower - 1000).toISOString(),
          new Date(Date.parse(q.to) + 1000).toISOString(),
        ),
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("not_found", 404, "服务器或节点不可访问。");
      throw error;
    }
    const rows = result.at(-1)!.results as {
      boot_id: string;
      sequence: number;
      applied_revision: number;
      sampled_at: string;
      online_members: number | null;
    }[];
    return projectPresenceHistory(machineId, q, retained, rows);
  }
}
export function projectPresenceHistory(
  machineId: string,
  q: z.infer<typeof presenceHistoryQuerySchema>,
  retained: string,
  rows: {
    boot_id: string;
    sequence: number;
    applied_revision: number;
    sampled_at: string;
    online_members: number | null;
  }[],
) {
  const lower = Math.max(Date.parse(q.from), Date.parse(retained));
  if (rows.length > 20000)
    throw new AppError(
      "traffic_range_too_large",
      409,
      "此范围采样过多，请缩短时间范围。",
    );
  const order = (s: string) =>
    s.replace(
      /(?:\.(\d+))?Z$/,
      (_m, f: string | undefined) => "." + (f ?? "").padEnd(9, "0") + "Z",
    );
  const points = rows
    .filter(
      (r) =>
        Date.parse(r.sampled_at) >= lower &&
        Date.parse(r.sampled_at) < Date.parse(q.to),
    )
    .sort(
      (a, b) =>
        order(a.sampled_at).localeCompare(order(b.sampled_at)) ||
        a.boot_id.localeCompare(b.boot_id) ||
        a.sequence - b.sequence,
    );
  return presenceHistorySchema.parse({
    machine_id: machineId,
    node_id: q.node_id ?? null,
    from: q.from,
    to: q.to,
    retained_from: retained,
    coverage: "core_excludes_loopback",
    points,
  });
}
