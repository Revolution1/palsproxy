import assert from "node:assert/strict";
import test from "node:test";
import {
  quotaBytes,
  subscriptionTargetSchema,
  type Source,
} from "@palsproxy/contracts";
import {
  advance,
  configure,
  adjust,
  periodAt,
  usage,
} from "../src/domain/subscription-quota.ts";
import {
  clientUsage,
  exhaustedProfile,
  packageUsage,
} from "../src/domain/client-usage.ts";
import type { SubscriptionRow } from "../src/repositories/subscriptions.ts";

const spec = { name: "Family", inputs: [] };
const gb = (n: number) => String(BigInt(n) * 1000000000n);
const now = Date.parse("2026-01-31T00:00:00Z") / 1000;

test("calendar clamping, IANA midnight, carryover, extra and exact integral units", () => {
  const calendar = { reset_day: 31, timezone: "Asia/Shanghai" };
  const feb = Date.parse("2026-02-27T16:00:00Z") / 1000;
  const march = Date.parse("2026-03-30T16:00:00Z") / 1000;
  assert.equal(periodAt(calendar, now).end, feb);
  assert.deepEqual(periodAt(calendar, feb), { start: feb, end: march });
  assert.equal(
    periodAt({ reset_day: 1, timezone: "America/New_York" }, march).end,
    Date.parse("2026-04-01T04:00:00Z") / 1000,
  );
  const monthly = configure(
    {},
    { ...spec, quota: { mode: "monthly", bytes: gb(100), ...calendar } },
    now,
  );
  const stored = { quota_policy: JSON.stringify(monthly) };
  const extra = adjust(
    stored,
    { bytes: gb(3), period: usage(stored).period },
    now,
  );
  assert.equal(extra.limit, gb(103));
  const edited = configure(
    { quota_policy: JSON.stringify(extra) },
    {
      ...spec,
      quota: { mode: "monthly", bytes: gb(97), reset_day: 5, timezone: "UTC" },
    },
    now,
  );
  assert.equal(edited.end, feb);
  assert.equal(edited.limit, gb(100));
  assert.equal(advance(edited, feb).limit, gb(97));
  assert.equal(edited.start, feb);
  assert.equal(edited.end, Date.parse("2026-03-05T00:00:00Z") / 1000);
  assert.equal(quotaBytes("0.000000001", "GB"), "1");
  assert.equal(quotaBytes("1.5", "GiB"), "1610612736");
  for (const input of ["0.1", "1e9", "-1", "0", "9223372036854775808"])
    assert.equal(quotaBytes(input, "B"), null);
});

test("subscription charge is distinct from actual bytes and never mixed with shared totals", () => {
  const quota = configure(
    {},
    { ...spec, quota: { mode: "once", bytes: gb(100) }, disclose_usage: true },
  );
  const row = {
    owner_id: "owner",
    quota_policy: JSON.stringify(quota),
    quota_meter: JSON.stringify({
      up: gb(7),
      down: gb(43),
      charged_up: gb(12),
      charged_down: gb(68),
      sampled_at: new Date().toISOString(),
    }),
  } as SubscriptionRow;
  const summary = clientUsage(row, [], "clash-meta");
  assert.equal(
    summary.standard,
    "upload=12000000000; download=68000000000; total=100000000000",
  );
  assert.equal(usage(row).remaining, gb(20));
  assert.match(
    summary.comments!,
    /transferred 50000000000 B, charged 80000000000 B .* remaining 20000000000 B/,
  );
  const dated = {
    ...row,
    quota_policy: JSON.stringify({ ...quota, expires_at: now + 3600 }),
  };
  assert.ok(
    clientUsage(dated, [], "clash-meta", now).standard?.endsWith(
      "expire=" + (now + 3600),
    ),
  );
  assert.equal(
    usage({
      quota_policy: JSON.stringify(advance({ ...quota, expires_at: now }, now)),
    }).expired,
    true,
  );
  assert.equal(
    clientUsage({ ...row, quota_meter: null }, [], "json").standard,
    undefined,
  );
  const restricted = exhaustedProfile(
    "clash-meta",
    "https://update.example.invalid",
    [
      {
        type: "DOMAIN",
        value: "remote.example.invalid",
        policy: { kind: "group", id: "vpn" },
      },
      {
        type: "DOMAIN-SUFFIX",
        value: "example.invalid",
        policy: { kind: "builtin", name: "DIRECT" },
      },
      {
        type: "RULE-SET",
        value: "gfwlist",
        policy: { kind: "builtin", name: "REJECT" },
      },
      {
        type: "DOMAIN",
        value: "later.invalid",
        policy: { kind: "builtin", name: "DIRECT" },
      },
    ],
  );
  assert.match(
    restricted,
    /remote.example.invalid,REJECT\n  - DOMAIN-SUFFIX,example.invalid,DIRECT\n  - MATCH,REJECT/,
  );
  for (const target of subscriptionTargetSchema.options) {
    const text = exhaustedProfile(target, "https://update.example.invalid");
    if (target === "sing-box" || target === "json") JSON.parse(text);
    if (target === "clash-meta") assert.match(text, /MATCH,REJECT/);
    if (target === "surge" || target === "surge-mac")
      assert.match(text, /FINAL,REJECT/);
  }
});

test("owned snapshots use one reading per confirmed account, clamp per plan and redact private fields", () => {
  const source = (
    id: string,
    account: string | undefined,
    used: number,
    at = now,
    owner = "owner",
  ) =>
    ({
      id,
      owner_id: owner,
      kind: "subscription_url",
      name: "secret name",
      record: { traffic_account: account },
      remote: {
        usage: { upload: 0, download: used, total: 100, expire: null },
        last_success_at: at,
      },
    }) as Source;
  const candidates = [
    source("a", "secret label", 10, now - 1),
    source("b", "secret label", 110),
    source("c", "other", 30),
    source("private", "hidden", 77, now, "friend"),
    source("stale", "old", 56, now - 900000),
  ];
  const result = packageUsage(candidates, "owner", now);
  assert.equal(result.total, "200");
  assert.equal(result.used, "130");
  assert.equal(result.remaining, "70");
  assert.equal(result.items.length, 3);
  assert.equal(
    packageUsage(
      [source("x", undefined, 42), source("y", undefined, 42)],
      "owner",
      now,
    ).total,
    "0",
  );
  const row = {
    owner_id: "owner",
    quota_policy: JSON.stringify(
      configure({}, { ...spec, disclose_usage: true }),
    ),
  } as SubscriptionRow;
  const info = clientUsage(row, candidates, "clash-meta", now);
  assert.equal(info.standard, "download=130; total=200");
  assert.doesNotMatch(
    Buffer.from(info.header!, "base64url").toString() + info.comments,
    /secret|friend|hidden|private/,
  );
  const many = clientUsage(
    row,
    Array.from({ length: 50 }, (_, i) => source(String(i), String(i), i)),
    "json",
    now,
  );
  assert.ok(many.header!.length <= 4096);
  assert.equal(
    JSON.parse(Buffer.from(many.header!, "base64url").toString()).truncated,
    true,
  );
});
