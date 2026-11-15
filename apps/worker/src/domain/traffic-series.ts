import { maxTrafficSampleGapSeconds } from "./usage-sample-time.ts";
import {
  agentUsageBatchSchema,
  type AgentUsageBatch,
} from "@palsproxy/contracts";

type Reason = "baseline" | "gap" | "conflict" | "counter_regression";
export type TrafficPoint = {
  node_id: string;
  epoch: string;
  sampled_at: string;
  interval_start: string | null;
  duration_ns: string | null;
  upload_bytes: string | null;
  download_bytes: string | null;
  missing_reason: Reason | null;
};
const nanos = (value: string) => {
  const [whole, fraction = ""] = value.slice(0, -1).split(".");
  return (
    BigInt(Date.parse(whole + "Z")) * 1000000n + BigInt(fraction.padEnd(9, "0"))
  );
};

/** Interval deltas from immutable samples, never arrival-time deltas. The first
 * sample of each runtime is a baseline, not traffic since an invented start.
 * Caller must bound rows and include a predecessor when querying a time range. */
export function trafficSeries(
  input: AgentUsageBatch[],
  maxGapSeconds = maxTrafficSampleGapSeconds,
): TrafficPoint[] {
  if (
    !Number.isSafeInteger(maxGapSeconds) ||
    maxGapSeconds < 1 ||
    maxGapSeconds > 3600
  )
    throw new Error("invalid traffic gap");
  const groups = new Map<string, AgentUsageBatch[]>();
  for (const raw of input) {
    const sample = agentUsageBatchSchema.parse(raw),
      key = sample.node_id + "/" + sample.epoch;
    const group = groups.get(key) ?? [];
    group.push(sample);
    groups.set(key, group);
  }
  const points: TrafficPoint[] = [];
  for (const group of groups.values()) {
    group.sort((a, b) =>
      nanos(a.sampled_at) < nanos(b.sampled_at)
        ? -1
        : nanos(a.sampled_at) > nanos(b.sampled_at)
          ? 1
          : 0,
    );
    let previous: AgentUsageBatch | null = null;
    for (let i = 0; i < group.length;) {
      const current = group[i++],
        at = nanos(current.sampled_at);
      const signature = (s: AgentUsageBatch) =>
        JSON.stringify([
          s.revision,
          [...s.members].sort((a, b) => a.member_id.localeCompare(b.member_id)),
        ]);
      let conflict = false;
      while (i < group.length && nanos(group[i].sampled_at) === at) {
        if (signature(group[i]) !== signature(current)) conflict = true;
        i++;
      }
      const point: TrafficPoint = {
        node_id: current.node_id,
        epoch: current.epoch,
        sampled_at: current.sampled_at,
        interval_start: null,
        duration_ns: null,
        upload_bytes: null,
        download_bytes: null,
        missing_reason: "baseline",
      };
      if (conflict) {
        point.missing_reason = "conflict";
        previous = null;
      } else if (previous) {
        const duration = at - nanos(previous.sampled_at),
          before = new Map(previous.members.map((m) => [m.member_id, m]));
        if (
          previous.revision !== current.revision ||
          before.size !== current.members.length ||
          current.members.some((m) => !before.has(m.member_id))
        )
          point.missing_reason = "conflict";
        else if (duration > BigInt(maxGapSeconds) * 1000000000n)
          point.missing_reason = "gap";
        else {
          let upload = 0n,
            download = 0n,
            regression = false;
          for (const m of current.members) {
            const old = before.get(m.member_id)!;
            const u = BigInt(m.upload_bytes) - BigInt(old.upload_bytes),
              d = BigInt(m.download_bytes) - BigInt(old.download_bytes);
            if (u < 0n || d < 0n) regression = true;
            upload += u;
            download += d;
          }
          if (regression) point.missing_reason = "counter_regression";
          else
            Object.assign(point, {
              interval_start: previous.sampled_at,
              duration_ns: duration.toString(),
              upload_bytes: upload.toString(),
              download_bytes: download.toString(),
              missing_reason: null,
            });
        }
      }
      points.push(point);
      if (!conflict) previous = current;
    }
  }
  return points.sort((a, b) =>
    nanos(a.sampled_at) < nanos(b.sampled_at)
      ? -1
      : nanos(a.sampled_at) > nanos(b.sampled_at)
        ? 1
        : a.node_id.localeCompare(b.node_id) || a.epoch.localeCompare(b.epoch),
  );
}
