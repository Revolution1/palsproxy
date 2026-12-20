import { trafficSchema, z, type Traffic } from "@palsproxy/contracts";
import type { TrafficRepository } from "../repositories/traffic.ts";
import type { Principal } from "./principal.ts";
import { usageSampleOrder } from "../domain/usage-sample-time.ts";
import { AppError } from "./errors.ts";

export function cycleStart(now: Date, day: number) {
  const y = now.getUTCFullYear(),
    m = now.getUTCMonth();
  const start = (month: number) =>
    new Date(
      Date.UTC(
        y,
        month,
        Math.min(day, new Date(Date.UTC(y, month + 1, 0)).getUTCDate()),
      ),
    );
  return (start(m) > now ? start(m - 1) : start(m)).toISOString();
}
export async function readTraffic(
  repo: Pick<TrafficRepository, "read">,
  p: Principal,
  q: Record<string, string | undefined>,
) {
  const batch = q.machine_ids ?? q.source_ids;
  const compact = batch !== undefined;
  const ids = batch?.split(",") ?? [q.machine_id ?? q.source_id ?? ""];
  if (
    Object.keys(q).length !== 1 ||
    !z.array(z.uuid()).min(1).max(50).safeParse(ids).success
  )
    throw new AppError("invalid_input", 400, "用量查询参数无效。");
  const now = new Date(),
    observed = now.toISOString();
  const rows = await repo.read(p, {
    machine: q.machine_id ?? q.machine_ids ?? "",
    ids,
    compact,
    observed,
    day: observed.slice(0, 10) + "T00:00:00.000Z",
    month: cycleStart(now, 1),
    cycles: Array.from({ length: 31 }, (_, i) => cycleStart(now, i + 1)),
  });
  const zero = () => ({ up: "0", down: "0" });
  const totals = () => ({
    day: zero(),
    month: zero(),
    lifetime: compact ? null : zero(),
  });
  const items = new Map<string, Traffic>(),
    details = new Map<string, Traffic["rows"][number]>(),
    active = new Map<string, Set<string>>();
  for (const r of rows) {
    let item = items.get(r.id);
    if (!item) {
      const start = cycleStart(now, r.reset);
      item = {
        id: r.id,
        owner: !!r.owner,
        ...totals(),
        active: 0,
        reported: false,
        rows: [],
        quota:
          r.owner && r.quota && Math.round(r.quota * 1e9) > 0
            ? {
                limit: String(Math.round(r.quota * 1e9)),
                used: r.calibrated_bytes ?? "0",
                revision: r.revision,
                period_start: start,
                calibrated_at: r.calibrated_at,
                calibrated_bytes: r.calibrated_bytes,
                multiplier: r.multiplier,
                reported: false,
                partial:
                  !!r.removed &&
                  (r.calibrated_at
                    ? r.removed > usageSampleOrder(r.calibrated_at)
                    : r.removed >= usageSampleOrder(start)),
                reset_day: r.reset,
              }
            : null,
      };
      items.set(r.id, item);
      active.set(r.id, new Set());
    }
    if (!r.member || !r.period) continue;
    const amount = BigInt(r.up) + BigInt(r.down);
    if (r.period === "month") item.reported = true;
    if (
      r.period === "cycle" ||
      (r.period === "month" && r.reset === 1 && !r.calibrated_at)
    ) {
      if (item.quota) {
        item.quota.reported = true;
        item.quota.used = String(
          BigInt(item.quota.used) + amount * BigInt(r.multiplier),
        );
      }
      if (r.period === "cycle") continue;
    }
    if (r.period === "month" && amount > 0)
      item.active = active.get(r.id)!.add(r.member).size;
    const period = r.period;
    const add = (target: ReturnType<typeof totals>) => {
      const value = target[period]!;
      value.up = String(BigInt(value.up) + BigInt(r.up));
      value.down = String(BigInt(value.down) + BigInt(r.down));
    };
    add(item);
    if (!compact && r.node) {
      const key = [r.id, r.node, r.member].join("/");
      let entry = details.get(key);
      if (!entry) {
        entry = {
          node: r.node,
          name: r.name ?? "",
          member: r.member,
          display: r.display ?? "",
          ...totals(),
        };
        details.set(key, entry);
        item.rows.push(entry);
      }
      add(entry);
    }
  }
  if (!compact && !items.size)
    throw new AppError("not_found", 404, "资源不可访问。");
  return trafficSchema.parse({ items: [...items.values()] });
}
