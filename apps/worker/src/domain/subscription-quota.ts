import type {
  QuotaSummary,
  SubscriptionInput,
  SubscriptionQuota,
} from "@palsproxy/contracts";
import { AppError } from "../services/errors.ts";

type Calendar = { reset_day: number; timezone: string };
type Policy = {
  quota: SubscriptionQuota;
  schedule: Calendar | null;
  start: number | null;
  end: number | null;
  extra: string;
  limit: string | null;
  disclose_usage: boolean;
  expires_at: number | null;
  expired: boolean;
  due: number | null;
};
type Meter = Pick<
  QuotaSummary,
  | "up"
  | "down"
  | "charged_up"
  | "charged_down"
  | "sampled_at"
  | "since"
  | "partial"
>;
type Stored = { quota_policy?: string | null; quota_meter?: string | null };
export function policy(row: Stored): Policy {
  return row.quota_policy
    ? JSON.parse(row.quota_policy)
    : {
        quota: { mode: "unlimited" },
        schedule: null,
        start: null,
        end: null,
        extra: "0",
        limit: null,
        disclose_usage: false,
        expires_at: null,
        expired: false,
        due: null,
      };
}
export function usage(row: Stored, p = policy(row)): QuotaSummary {
  const m: Meter = row.quota_meter
    ? JSON.parse(row.quota_meter)
    : {
        up: "0",
        down: "0",
        charged_up: "0",
        charged_down: "0",
        sampled_at: null,
        since: null,
        partial: false,
      };
  const used = BigInt(m.charged_up) + BigInt(m.charged_down);
  const remaining = p.limit === null ? null : BigInt(p.limit) - used;
  return {
    ...m,
    ...(p.quota.mode !== "unlimited" && p.quota.unit
      ? { unit: p.quota.unit }
      : {}),
    partial: Boolean(m.partial),
    period: String(p.start ?? "initial"),
    start: p.start,
    reset_at: p.end,
    extra: p.extra,
    limit: p.limit,
    remaining:
      remaining === null ? null : String(remaining > 0n ? remaining : 0n),
    exhausted: remaining !== null && remaining <= 0n,
    expired:
      p.expired || (p.expires_at !== null && p.expires_at <= Date.now() / 1000),
  };
}

// Find the first instant of a local calendar date, including missing or repeated
// midnight. Clamping is per month, so February never moves March's anchor.
export function periodAt(rule: Calendar, now: number) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: rule.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const civil = (s: number) => {
    const parts = Object.fromEntries(
      fmt.formatToParts(s * 1000).map((x) => [x.type, +x.value]),
    );
    return Date.UTC(parts.year, parts.month - 1, parts.day) / 1000;
  };
  const today = new Date(civil(now) * 1000);
  const edge = (offset: number) => {
    const year = today.getUTCFullYear(),
      month = today.getUTCMonth() + offset;
    const day = Math.min(
      rule.reset_day,
      new Date(Date.UTC(year, month + 1, 0)).getUTCDate(),
    );
    const goal = Date.UTC(year, month, day) / 1000;
    let lo = goal - 86400,
      hi = goal + 86400;
    while (hi - lo > 1) {
      const mid = Math.floor((hi + lo) / 2);
      if (civil(mid) < goal) lo = mid;
      else hi = mid;
    }
    return hi;
  };
  const current = edge(0);
  return current <= now
    ? { start: current, end: edge(1) }
    : { start: edge(-1), end: current };
}
function add(a: string, b: string) {
  const n = BigInt(a) + BigInt(b);
  if (n > 9223372036854775807n)
    throw new AppError("invalid_input", 400, "额度超过允许范围。");
  return String(n);
}
function finish(p: Policy, now: number) {
  p.expired = p.expires_at !== null && p.expires_at <= now;
  p.due =
    p.expired || p.expires_at === null
      ? p.end
      : Math.min(p.end ?? Infinity, p.expires_at);
  p.limit = p.quota.mode === "unlimited" ? null : add(p.quota.bytes, p.extra);
  return p;
}
export function advance(p: Policy, now: number) {
  if (p.schedule && p.end !== null && p.end <= now) {
    // Calendar edits take effect only at the previously agreed boundary.
    const next = periodAt(p.schedule, now);
    p.start = Math.max(p.end, next.start);
    p.end = next.end;
    p.extra = "0";
  }
  return finish(p, now);
}
export function adjust(
  row: Stored,
  input: { period: string; bytes: string },
  now = Math.floor(Date.now() / 1000),
) {
  const p = policy(row);
  if (p.quota.mode === "unlimited")
    throw new AppError("quota_ineligible", 409, "不限额订阅无需追加。");
  if (input.period !== usage(row, p).period || (p.end !== null && p.end <= now))
    throw new AppError("period_changed", 409, "额度周期已变化，请刷新重试。");
  if (p.quota.mode === "once") p.quota.bytes = add(p.quota.bytes, input.bytes);
  else p.extra = add(p.extra, input.bytes);
  return finish(p, now);
}
export function configure(
  row: Stored,
  input: SubscriptionInput,
  now = Math.floor(Date.now() / 1000),
) {
  const p = policy(row),
    before = usage(row, p);
  if (p.due !== null && p.due <= now)
    throw new AppError("period_changed", 409, "额度周期已变化，请刷新重试。");
  const q = input.quota ?? p.quota;
  if (q.mode === "monthly") {
    const schedule = { timezone: q.timezone, reset_day: q.reset_day };
    if (!p.schedule) {
      const next = periodAt(schedule, now);
      p.end = next.end;
      if (p.quota.mode === "unlimited" && p.start === null)
        p.start = next.start;
    }
    p.schedule = schedule;
  } else if (q.mode === "once") {
    p.extra = "0";
    p.schedule = null;
    p.end = null;
  }
  p.quota = q;
  p.disclose_usage = input.disclose_usage ?? p.disclose_usage;
  if (input.expires_at !== undefined) p.expires_at = input.expires_at;
  finish(p, now);
  const after = usage(row, p);
  if (
    !before.exhausted &&
    after.exhausted &&
    (input.confirm_exhaustion?.period !== before.period ||
      input.confirm_exhaustion.charged !==
        String(BigInt(before.charged_up) + BigInt(before.charged_down)))
  )
    throw new AppError(
      "quota_would_stop",
      409,
      "已用流量达到新上限，请核对最新扣量并确认停用。",
    );
  return p;
}
export function quotaView(row: Stored) {
  const p = policy(row);
  return {
    ...(row.quota_policy
      ? {
          quota: p.quota,
          disclose_usage: p.disclose_usage,
          expires_at: p.expires_at,
        }
      : {}),
    ...(row.quota_meter || row.quota_policy ? { usage: usage(row, p) } : {}),
  };
}
