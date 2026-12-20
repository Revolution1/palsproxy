import {
  subscriptionFormat,
  type Source,
  type CustomRouting,
  type SubscriptionTarget,
} from "@palsproxy/contracts";
import type { SubscriptionRow } from "../repositories/subscriptions.ts";
import { policy, usage } from "./subscription-quota.ts";

type Package = {
  up: string;
  down: string;
  total: string;
  remaining: string;
  at: number;
  expire: number | null;
  status: "valid" | "stale" | "unconfirmed";
};
export function packageUsage(sources: Source[], owner: string, now: number) {
  const accounts = new Map<string, Package>();
  const fingerprints = new Map<string, Package[]>();
  for (const s of sources) {
    const remote = s.remote,
      v = remote?.usage,
      at = remote?.last_success_at;
    if (
      s.owner_id !== owner ||
      s.kind !== "subscription_url" ||
      !v ||
      !at ||
      v.upload === null ||
      v.download === null ||
      !v.total
    )
      continue;
    const key = s.record.traffic_account
      ? "account/" + s.record.traffic_account
      : "source/" + s.id;
    if ((accounts.get(key)?.at ?? 0) >= at) continue;
    const remaining = BigInt(v.total) - BigInt(v.upload) - BigInt(v.download);
    const stale =
      !!remote.last_error ||
      at > now ||
      now - at > (remote.refresh?.interval_seconds ?? 86400) * 2 ||
      (v.expire !== null && v.expire <= now);
    accounts.set(key, {
      up: String(v.upload),
      down: String(v.download),
      total: String(v.total),
      remaining: String(remaining < 0n ? 0n : remaining),
      at,
      expire: v.expire,
      status: stale ? "stale" : "valid",
    });
  }
  // Equality is a reason to ask for confirmation, never proof of shared ownership.
  for (const [key, x] of accounts)
    if (key.startsWith("source/")) {
      const fingerprint = [x.up, x.down, x.total, x.expire].join("/");
      const list = fingerprints.get(fingerprint) ?? [];
      list.push(x);
      fingerprints.set(fingerprint, list);
      if (list.length > 1) for (const item of list) item.status = "unconfirmed";
    }
  let up = 0n,
    down = 0n,
    total = 0n,
    remaining = 0n;
  for (const x of accounts.values())
    if (x.status === "valid") {
      up += BigInt(x.up);
      down += BigInt(x.down);
      total += BigInt(x.total);
      remaining += BigInt(x.remaining);
    }
  const used = total - remaining;
  return {
    items: [...accounts.values()],
    total: String(total),
    used: String(used),
    remaining: String(remaining),
    ...(used === up + down
      ? { up: String(up), down: String(down) }
      : { combined: true }),
  };
}

// Never evaluate a user script or fetch a rule provider while blocked.
// Keep order, including denials. Stop at rules we cannot resolve locally
// so later DIRECT rules cannot accidentally override an earlier denial.
function exhaustedRules(
  rules: CustomRouting["rules"],
  target: SubscriptionTarget,
) {
  const lines: string[] = [];
  const routes: Record<string, unknown>[] = [];
  for (const rule of rules ?? []) {
    if (
      rule.type === "MATCH" ||
      rule.type === "RULE-SET" ||
      (target === "sing-box" && rule.type === "GEOIP")
    )
      break;
    const direct =
      rule.policy.kind === "builtin" && rule.policy.name === "DIRECT";
    if (target === "sing-box") {
      const key =
        rule.type === "DOMAIN"
          ? "domain"
          : rule.type === "DOMAIN-SUFFIX"
            ? "domain_suffix"
            : "ip_cidr";
      routes.push({
        [key]: [rule.value],
        ...(direct
          ? { action: "route", outbound: "direct" }
          : { action: "reject" }),
      });
    } else {
      const suffix =
        rule.type === "IP-CIDR" || rule.type === "IP-CIDR6"
          ? ",no-resolve"
          : "";
      lines.push(
        rule.type +
          "," +
          rule.value +
          "," +
          (direct ? "DIRECT" : "REJECT") +
          suffix,
      );
    }
  }
  return { lines, routes };
}
export function exhaustedProfile(
  target: SubscriptionTarget,
  origin?: string,
  rules?: CustomRouting["rules"],
) {
  const host = origin ? new URL(origin).hostname : "";
  const update = /^[a-zA-Z0-9.-]+$/.test(host) ? host : undefined;
  const { lines, routes } = exhaustedRules(rules, target);
  if (update) lines.unshift("DOMAIN," + update + ",DIRECT");
  switch (target) {
    case "clash-meta":
      return [
        "mode: rule",
        "proxies: []",
        "proxy-groups: []",
        "rules:",
        ...lines.map((line) => "  - " + line),
        "  - MATCH,REJECT",
        "",
      ].join("\n");
    case "sing-box":
      return JSON.stringify({
        outbounds: [{ type: "direct", tag: "direct" }],
        route: {
          rules: [
            ...(update
              ? [{ domain: [update], action: "route", outbound: "direct" }]
              : []),
            ...routes,
            { action: "reject" },
          ],
        },
      });
    case "surge":
    case "surge-mac":
      return [
        "[General]",
        "[Proxy]",
        "[Rule]",
        ...lines,
        "FINAL,REJECT",
        "",
      ].join("\n");
    case "json":
      return "[]";
    case "stash":
    case "shadowrocket":
    case "egern":
      return "proxies: []\n";
    default:
      return "";
  }
}

export function clientUsage(
  row: SubscriptionRow,
  sources: Source[],
  target: SubscriptionTarget,
  now = Math.floor(Date.now() / 1000),
) {
  const p = policy(row),
    u = usage(row, p);
  const packages =
    p.disclose_usage && !u.exhausted
      ? packageUsage(sources, row.owner_id, now)
      : undefined;
  const managed =
    u.sampled_at || u.limit !== null
      ? {
          scope: "managed",
          status: !u.sampled_at
            ? "pending"
            : u.partial
              ? "partial"
              : now - Date.parse(u.sampled_at) / 1000 > 390
                ? "stale"
                : "reported",
          ...(u.sampled_at
            ? {
                up: u.up,
                down: u.down,
                charged_up: u.charged_up,
                charged_down: u.charged_down,
                remaining: u.remaining,
              }
            : {}),
          limit: u.limit,
          reset_at: u.reset_at,
          at: u.sampled_at,
          exhausted: u.exhausted,
        }
      : undefined;
  let standard: string | undefined;
  if (u.limit !== null) {
    if (u.sampled_at)
      standard =
        "upload=" +
        u.charged_up +
        "; download=" +
        u.charged_down +
        "; total=" +
        u.limit;
  } else if (packages && packages.total !== "0") {
    standard =
      ("up" in packages
        ? "upload=" + packages.up + "; download=" + packages.down
        : "download=" + packages.used) +
      "; total=" +
      packages.total;
  }
  if (standard && p.expires_at) standard += "; expire=" + p.expires_at;
  const shared = packages?.items.length ? packages : undefined;
  if (!managed && !shared) return {};
  const detail = { v: 1, unit: "B", managed, shared, truncated: false };
  const encode = () =>
    btoa(JSON.stringify(detail))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  let header = encode();
  while (header.length > 4096 && shared?.items.length) {
    detail.truncated = true;
    shared.items.pop();
    header = encode();
  }
  const comments =
    subscriptionFormat(target) === "yaml"
      ? [
          ...(managed
            ? [
                "# PP managed only (" +
                  managed.status +
                  ")" +
                  (u.sampled_at
                    ? " transferred " +
                      (BigInt(u.up) + BigInt(u.down)) +
                      " B, charged " +
                      (BigInt(u.charged_up) + BigInt(u.charged_down)) +
                      " B"
                    : "") +
                  (u.limit ? " / limit " + u.limit + " B" : "") +
                  (u.sampled_at && u.remaining !== null
                    ? ", remaining " + u.remaining + " B"
                    : "") +
                  (u.sampled_at ? ", as of " + u.sampled_at : "") +
                  (u.reset_at
                    ? ", reset " + new Date(u.reset_at * 1000).toISOString()
                    : ""),
              ]
            : []),
          ...(shared
            ? [
                "# PP shared accounts (includes other traffic), valid items only. " +
                  (shared.total === "0"
                    ? "No confirmed total"
                    : "Used " +
                      shared.used +
                      " / " +
                      shared.total +
                      " B, remaining " +
                      shared.remaining +
                      " B"),
                ...shared.items.map(
                  (item, i) =>
                    "# PP account " +
                    (i + 1) +
                    " (" +
                    item.status +
                    ") used " +
                    (BigInt(item.up) + BigInt(item.down)) +
                    " / " +
                    item.total +
                    " B, remaining " +
                    item.remaining +
                    " B, as of " +
                    new Date(item.at * 1000).toISOString(),
                ),
              ]
            : []),
          ...(detail.truncated ? ["# PP truncated"] : []),
          "",
        ].join("\n")
      : "";
  return { standard, header, comments };
}
