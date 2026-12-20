import { z } from "@palsproxy/contracts";
import type { Principal } from "../services/principal.ts";
import { sourceReadAccess } from "./source-access.ts";
import { limbSum } from "./machine-usage.ts";
import { CircleRepository } from "./circle.ts";

export type WindowInput = {
  machine: string;
  ids: string[];
  compact: boolean;
  day: string;
  month: string;
  observed: string;
  cycles: string[];
};
export const trafficRows = z.array(
  z.object({
    id: z.string(),
    owner: z.number(),
    quota: z.number().nullable(),
    reset: z.number(),
    revision: z.number(),
    multiplier: z.union([z.literal(1), z.literal(2)]),
    calibrated_at: z.string().nullable(),
    calibrated_bytes: z.string().nullable(),
    removed: z.string().nullable(),
    node: z.string().nullable(),
    name: z.string().nullable(),
    member: z.string().nullable(),
    display: z.string().nullable(),
    period: z.enum(["day", "month", "cycle", "lifetime"]).nullable(),
    up: z.string(),
    down: z.string(),
  }),
);
export class TrafficRepository extends CircleRepository {
  async read(p: Principal, input: WindowInput) {
    const access = sourceReadAccess(p);
    const scope = input.machine
      ? "x.id IN (SELECT value FROM json_each(?)) AND x.owner_id=?"
      : `s.kind='managed' AND s.id IN (SELECT value FROM json_each(?)) AND ${access.sql}`;
    const sql = `WITH targets AS MATERIALIZED (
 SELECT ${input.machine ? "x" : "s"}.id,x.id machine,x.revision,x.owner_id=? owner,
 CASE WHEN x.record->>'billing_direction'='both' THEN 2 ELSE 1 END multiplier,
 c.calibrated_at,c.used_bytes calibrated_bytes,json_extract(x.record,'$.monthly_traffic_gb') quota,
 coalesce(json_extract(x.record,'$.reset_day'),1) reset
,(SELECT MAX(removed_through) FROM usage_history_boundaries WHERE machine_id=x.id) removed
 FROM machines x LEFT JOIN machine_traffic_calibrations c ON c.machine_id=x.id
 AND c.period_start=json_extract(?,'$['||(coalesce(x.record->>'reset_day',1)-1)||']')
 ${input.machine ? "" : "JOIN machine_managed_sources l ON l.machine_id=x.id JOIN sources s ON s.id=l.source_id AND s.owner_id=x.owner_id JOIN members m ON m.id=s.owner_id"}
 WHERE x.deleted_at IS NULL AND ${scope}),
 periods AS (SELECT id,'month' period,? since FROM targets UNION ALL SELECT id,'day',? FROM targets
 UNION ALL SELECT id,'cycle',coalesce(calibrated_at,json_extract(?,'$['||(reset-1)||']')) FROM targets WHERE owner AND quota>0 AND (reset<>1 OR calibrated_at IS NOT NULL)),
 usage AS (
 SELECT t.id,${input.compact ? "NULL" : "b.node_id"} node,json_extract(j.value,'$.member_id') member,r.period,
 ${limbSum("up", "json_extract(j.value,'$.upload_bytes')")},${limbSum("down", "json_extract(j.value,'$.download_bytes')")}
 FROM targets t JOIN periods r ON r.id=t.id JOIN node_usage_batches b ON b.machine_id=t.machine AND b.received_at BETWEEN r.since AND ?
 AND (r.period<>'cycle' OR t.calibrated_at IS NULL OR b.received_at>t.calibrated_at)
 JOIN json_each(b.delta_payload) j WHERE t.owner OR json_extract(j.value,'$.member_id')=?
 GROUP BY 1,2,3,4
 ${
   input.compact
     ? ""
     : `UNION ALL SELECT t.id,c.node_id,c.member_id,'lifetime',${limbSum("up", "c.upload_bytes")},${limbSum("down", "c.download_bytes")}
 FROM targets t JOIN node_usage_current_counters c ON c.machine_id=t.machine WHERE t.owner OR c.member_id=? GROUP BY 1,2,3`
 })
 SELECT t.id,t.owner,t.revision,t.multiplier,CASE WHEN t.owner THEN t.calibrated_at END calibrated_at,
 CASE WHEN t.owner THEN t.calibrated_bytes END calibrated_bytes,CASE WHEN t.owner THEN t.quota END quota,t.reset,t.removed,u.node,u.member,u.period,u.up_high,u.up_low,u.down_high,u.down_low,n.name,m.display_name display
 FROM targets t LEFT JOIN usage u ON u.id=t.id LEFT JOIN node_instances n ON n.id=u.node LEFT JOIN members m ON m.id=u.member`;
    const result = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        sql,
        p.id,
        JSON.stringify(input.cycles),
        JSON.stringify(input.ids),
        ...(input.machine ? [p.id] : access.args),
        input.month,
        input.day,
        JSON.stringify(input.cycles),
        input.observed,
        p.id,
        ...(input.compact ? [] : [p.id]),
      ),
    ]);
    return trafficRows.parse(
      result.at(-1)!.results.map((raw) => {
        const r = raw as Record<string, string>;
        const sum = (key: string) =>
          String(
            BigInt(r[key + "_high"] ?? 0) * 4294967296n +
              BigInt(r[key + "_low"] ?? 0),
          );
        return { ...r, up: sum("up"), down: sum("down") };
      }),
    );
  }
}
