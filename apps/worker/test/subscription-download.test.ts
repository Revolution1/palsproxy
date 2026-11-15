import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { parseSubscription } from "@palsproxy/subscriptions/import";
import { SubscriptionRepository } from "../src/repositories/subscriptions.ts";
import { SubscriptionDownload } from "../src/services/subscription-download.ts";
import { SubscriptionOutput } from "../src/services/subscription-output.ts";
import { SourceReader } from "../src/services/source-reader.ts";

test("revoking a shared source immediately removes it from a recipient's subscription", async (t) => {
  const f = await fixture(t);
  const edit = {
    name: f.source.name,
    record: f.source.record,
    status: "active",
    sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
  };
  assert.equal(
    (
      await f.request("/sources/" + f.source.id, "alice", "PATCH", edit, {
        "If-Match": '"1"',
      })
    ).status,
    200,
  );
  const created = await f.request("/subscriptions", "bob", "POST", {
    name: "Shared",
    target: "clash-meta",
    inputs: [
      { source_id: f.source.id, required: true, selector: { mode: "all" } },
    ],
  });
  assert.equal(created.status, 201);
  const sub = await created.json();
  const link = await (
    await f.request("/subscriptions/" + sub.id + "/link", "bob")
  ).json();
  const download = new URL(link.url).pathname.replace("/api/v1", "");
  assert.equal((await f.request(download, "unknown")).status, 200);
  assert.equal(
    (
      await f.request(
        "/sources/" + f.source.id,
        "alice",
        "PATCH",
        { ...edit, sharing: { ...edit.sharing, visibility: "private" } },
        { "If-Match": '"2"' },
      )
    ).status,
    200,
  );
  const revoked = await f.request(download, "unknown");
  assert.equal(revoked.status, 409);
  assert.ok(!(await revoked.text()).includes("synthetic-download"));
});

async function fixture(t: any, local = false) {
  const f = await circleFixture(
    t,
    local
      ? { runtime: true, origin: "http://127.0.0.1:8788", ipMode: "local" }
      : {},
  );
  const createSource = async (name: string) => {
    const r = await f.request("/sources", "alice", "POST", {
      name,
      kind: "manual",
      nodes: [
        {
          name,
          protocol: "ss",
          server: "edge.example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic-" + name,
        },
      ],
    });
    assert.equal(r.status, 201);
    return r.json();
  };
  const source = await createSource("download"),
    other = await createSource("unselected");
  const r = await f.request("/subscriptions", "alice", "POST", {
    name: "Daily",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  });
  assert.equal(r.status, 201);
  const subscription = await r.json(),
    path = "/subscriptions/" + subscription.id;
  const link = await (await f.request(path + "/link", "alice")).json();
  const token = link.url.split("/").at(-1),
    downloadPath = new URL(link.url).pathname.replace("/api/v1", "");
  return { ...f, source, other, subscription, path, link, token, downloadPath };
}
test("real Worker link delivery needs no session and never uses conditional, range or HEAD shortcuts", async (t) => {
  const f = await fixture(t, true);
  await f.request(
    "/sources/" + f.source.id + "/distribution",
    "alice",
    "PUT",
    { enabled: true, max_unique_ips: 1, window_seconds: 21600 },
    { "If-Match": '"1"' },
  );
  const head = await f.request(f.downloadPath, "unknown", "HEAD");
  assert.equal(head.status, 405);
  assert.equal(
    (
      await f.db
        .prepare("SELECT COUNT(*) AS count FROM source_ip_issues")
        .first<{ count: number }>()
    )?.count,
    0,
  );
  const first = await f.request(f.downloadPath, "unknown");
  assert.equal(first.status, 200, await first.clone().text());
  assert.match(first.headers.get("Content-Type")!, /text\/yaml/);
  for (const h of [
    "Cache-Control",
    "CDN-Cache-Control",
    "Cloudflare-CDN-Cache-Control",
  ])
    assert.match(first.headers.get(h)!, /no-store/);
  const config = await first.text();
  assert.equal(
    parseSubscription(config).nodes[0].password,
    "synthetic-download",
  );
  assert.ok(!config.includes("synthetic-unselected"));
  const conditional = await f.request(
    f.downloadPath,
    "unknown",
    "GET",
    undefined,
    {
      "If-None-Match": "*",
      "If-Modified-Since": new Date().toUTCString(),
      Range: "bytes=0-15",
      "CF-Connecting-IP": "192.0.2.4",
    },
  );
  assert.equal(conditional.status, 200);
  assert.equal(await conditional.text(), config);
  assert.equal(
    (
      await f.db
        .prepare("SELECT COUNT(*) AS count FROM source_ip_issues")
        .first<{ count: number }>()
    )?.count,
    1,
  );
  assert.equal((await f.request(f.path + "/link", "bob")).status, 404);
  assert.equal((await f.request(f.path, f.token)).status, 401);
  await f.request(
    f.path + "/status",
    "alice",
    "PUT",
    { status: "paused" },
    { "If-Match": '"1"' },
  );
  assert.equal((await f.request(f.downloadPath, "unknown")).status, 404);
  await f.request(
    f.path + "/link/reset",
    "alice",
    "POST",
    {},
    { "If-Match": '"2"' },
  );
  await f.request(
    f.path + "/status",
    "alice",
    "PUT",
    { status: "active" },
    { "If-Match": '"3"' },
  );
  assert.equal((await f.request(f.downloadPath, "unknown")).status, 404);
  const fresh = await (await f.request(f.path + "/link", "alice")).json();
  assert.equal(
    (
      await f.request(
        new URL(fresh.url).pathname.replace("/api/v1", ""),
        "unknown",
      )
    ).status,
    200,
  );
});
test("download key is restricted to current inputs and cannot mutate resources; rotation during admission aborts", async (t) => {
  const f = await fixture(t),
    service = new SubscriptionDownload(f.env),
    resolved = await service.resolve(f.token);
  const reader = new SourceReader(f.env, resolved.p);
  await assert.rejects(() => reader.get(f.other.id), { code: "not_found" });
  await assert.rejects(
    () =>
      new SubscriptionRepository(f.env.DB).setStatus(
        resolved.p as any,
        f.subscription.id,
        1,
        "paused",
      ),
    { code: "forbidden" },
  );
  const output = new SubscriptionOutput(f.env, resolved.p),
    reserve = output.admission.reserve.bind(output.admission);
  output.admission.reserve = async (...args) => {
    await f.request(
      f.path + "/link/reset",
      "alice",
      "POST",
      {},
      { "If-Match": '"1"' },
    );
    return reserve(...args);
  };
  await assert.rejects(() => output.generate(resolved.inputs, "192.0.2.1"), {
    code: "revision_conflict",
  });
  assert.equal(
    (
      await f.db
        .prepare("SELECT COUNT(*) AS count FROM source_ip_issues")
        .first<{ count: number }>()
    )?.count,
    0,
  );
});
test("download enforces account IP budget and unknown ingress fails closed for required limited sources", async (t) => {
  const f = await fixture(t);
  await f.request(
    "/sources/" + f.source.id + "/distribution",
    "alice",
    "PUT",
    { enabled: true, max_unique_ips: 1, window_seconds: 21600 },
    { "If-Match": '"1"' },
  );
  const service = new SubscriptionDownload(f.env);
  assert.equal((await service.generate(f.token, "192.0.2.1")).node_count, 1);
  await assert.rejects(() => service.generate(f.token, "192.0.2.2"), {
    code: "subscription_required_source",
  });
  const spoof = await f.request(f.downloadPath, "unknown", "GET", undefined, {
    "CF-Connecting-IP": "192.0.2.1",
    "X-Forwarded-For": "192.0.2.1",
  });
  assert.equal(spoof.status, 409);
  assert.ok(!(await spoof.text()).includes("synthetic-download"));
  const usage = await f.db
    .prepare(
      "SELECT member_id,distribution_count FROM source_usage_summaries WHERE source_id=?",
    )
    .bind(f.source.id)
    .all();
  assert.equal(usage.results.length, 1);
  assert.equal(usage.results[0].member_id, f.ids.alice);
  assert.equal(usage.results[0].distribution_count, 1);
  await f.db
    .prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(f.ids.alice)
    .run();
  await assert.rejects(() => service.generate(f.token, "192.0.2.1"), {
    code: "not_found",
  });
});
test("link retrieval needs a secret-specific key scope and explicit subscription resource", async (t) => {
  const f = await fixture(t);
  const policy = {
    ...f.policy,
    subscriptions: { existing_ids: [f.subscription.id], allow_create: false },
  };
  const read = await f.createKey("alice", ["subscriptions:read"], policy);
  assert.equal((await f.request(f.path + "/link", read.token)).status, 403);
  const empty = await f.createKey("alice", ["subscriptions:links"]);
  assert.equal((await f.request(f.path + "/link", empty.token)).status, 403);
  const secret = await f.createKey("alice", ["subscriptions:links"], policy);
  const reply = await f.request(f.path + "/link", secret.token);
  assert.equal(reply.status, 200);
  assert.equal((await reply.json()).url, f.link.url);
  await f.request(
    "/api-keys/" + secret.key.id + "/revoke",
    "alice",
    "POST",
    {},
  );
  assert.equal((await f.request(f.path + "/link", secret.token)).status, 401);
});
