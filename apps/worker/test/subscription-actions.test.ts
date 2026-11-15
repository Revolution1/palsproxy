import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { SubscriptionDownload } from "../src/services/subscription-download.ts";
import { SubscriptionOutput } from "../src/services/subscription-output.ts";
import { SubscriptionService } from "../src/services/subscriptions.ts";
import { digest } from "../src/services/setup.ts";
import { nowSeconds } from "../src/services/auth.ts";

async function fixture(t: any) {
  const f = await circleFixture(t, {
    runtime: true,
    origin: "http://127.0.0.1:18821",
    ipMode: "local",
  });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Copy source",
      kind: "manual",
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic",
        },
      ],
    })
  ).json();
  const input = {
    name: "Original",
    target: "clash-meta",
    inputs: [
      {
        source_id: source.id,
        required: true,
        selector: { mode: "fixed", node_ids: [source.nodes[0].id] },
      },
    ],
  };
  const created = await f.request("/subscriptions", "alice", "POST", input);
  assert.equal(created.status, 201);
  const sub = await created.json();
  const path = `/subscriptions/${sub.id}`;
  const get = async () => await (await f.request(path, "alice")).json();
  const mutate = async (suffix: string, method: string, body: unknown = {}) =>
    f.request(path + suffix, "alice", method, body, {
      "If-Match": '"' + (await get()).revision + '"',
    });
  return { ...f, source, input, sub, path, get, mutate };
}

test("copy revalidates configuration and creates one private result with a new default link", async (t) => {
  const f = await fixture(t);
  const template = await readFile(new URL("../../../packages/subscriptions/examples/template.json", import.meta.url), "utf8");
  const recipe = await (await f.request("/recipes", "alice", "POST", {name: "Pinned template", bundle: {sdk_version: "1", target: "clash-meta", payload: {kind: "template", format: "json", source: template}}})).json();
  assert.equal((await f.mutate("", "PUT", {...f.input, template: {recipe_id: recipe.id, version: 1}})).status, 200);
  await f.mutate("/record", "PUT", {
    monthly_cost: 5,
    currency: "CNY",
    monthly_traffic_gb: 100,
    notes: "record",
  });
  await f.mutate("/links", "POST", { label: "Phone" });
  await f.mutate("/status", "PUT", { status: "paused" });
  const original = await f.get();
  const headers = {
    "If-Match": '"' + original.revision + '"',
    "Idempotency-Key": crypto.randomUUID(),
  };
  const copies = await Promise.all(
    [1, 2].map(() =>
      f.request(f.path + "/clone", "alice", "POST", { name: "Copy" }, headers),
    ),
  );
  for (const response of copies)
    assert.equal(response.status, 201, await response.clone().text());
  const [copy, replay] = await Promise.all(copies.map((r) => r.json()));
  assert.deepEqual(copy, replay);
  assert.notEqual(copy.id, original.id);
  assert.deepEqual(copy.inputs, original.inputs);
  assert.deepEqual(copy.template, original.template);
  assert.equal(copy.status, "active");
  assert.equal(copy.record, null);
  assert.equal(copy.link_count, 1);
  assert.equal(copy.base_node_count, 1);
  const rows = await f.db
    .prepare("SELECT token_hash FROM subscriptions WHERE id IN (?,?)")
    .bind(copy.id, original.id)
    .all();
  assert.notEqual(rows.results[0].token_hash, rows.results[1].token_hash);
  assert.deepEqual(await f.get(), original);
  assert.equal(
    (await (await f.request("/subscriptions/" + copy.id, "bob")).json()).error
      .code,
    "not_found",
  );
  assert.equal(
    (
      await f.db
        .prepare("SELECT COUNT(*) AS n FROM source_ip_issues")
        .first<any>()
    ).n,
    0,
  );
  assert.equal(
    (
      await f.request(
        f.path + "/clone",
        "alice",
        "POST",
        { name: "Other" },
        headers,
      )
    ).status,
    409,
  );
  await f.db
    .prepare(
      "UPDATE sources SET status='archived',revision=revision+1 WHERE id=?",
    )
    .bind(f.source.id)
    .run();
  assert.equal(
    (await f.mutate("/clone", "POST", { name: "Unavailable" })).status,
    409,
  );
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) AS n FROM subscriptions").first<any>())
      .n,
    2,
  );
});

test("copy checks current Key read, source and creation grants and rejects changed originals at commit", async (t) => {
  const f = await fixture(t);
  const policy = {
    ...f.policy,
    sources: { existing_ids: [f.source.id], allow_create: false },
    subscriptions: { existing_ids: [f.sub.id], allow_create: true },
  };
  for (const scopes of [
    ["subscriptions:write", "sources:read"],
    ["subscriptions:read", "subscriptions:write"],
  ]) {
    const key = await f.createKey("alice", scopes as any, policy);
    assert.equal(
      (
        await f.request(
          f.path + "/clone",
          key.token,
          "POST",
          { name: "Denied" },
          { "If-Match": '"1"' },
        )
      ).status,
      403,
    );
  }
  const key = await f.createKey(
    "alice",
    ["subscriptions:read", "subscriptions:write", "sources:read"],
    policy,
  );
  const copied = await f.request(
    f.path + "/clone",
    key.token,
    "POST",
    { name: "Key copy" },
    { "If-Match": '"1"' },
  );
  assert.equal(copied.status, 201);
  const copy = await copied.json();
  assert.equal(
    (await f.request("/subscriptions/" + copy.id, key.token)).status,
    200,
  );
  const service = new SubscriptionService(f.env, {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: nowSeconds(),
  });
  const validate = service.validate.bind(service);
  service.validate = async (input) => {
    const result = await validate(input);
    await f.db
      .prepare("UPDATE subscriptions SET revision=revision+1 WHERE id=?")
      .bind(f.sub.id)
      .run();
    return result;
  };
  await assert.rejects(
    () => service.clone(f.sub.id, 1, "Racing", crypto.randomUUID()),
    { code: "revision_conflict" },
  );
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) AS n FROM subscriptions").first<any>())
      .n,
    2,
  );
});

test("delete invalidates every link and in-flight output while retaining sources and IP reservations", async (t) => {
  const f = await fixture(t);
  const named = await (
    await f.mutate("/links", "POST", { label: "Phone" })
  ).json();
  const secret = async (suffix: string) =>
    (await (await f.request(f.path + suffix, "alice")).json()).url
      .split("/")
      .at(-1)!;
  const token = await secret("/link"),
    phone = await secret(`/links/${named.link.id}/secret`);
  assert.equal(
    (
      await f.request(
        `/sources/${f.source.id}/distribution`,
        "alice",
        "PUT",
        { enabled: true, max_unique_ips: 1, window_seconds: 21600 },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const key = await f.createKey(
    "alice",
    ["subscriptions:read", "subscriptions:write"],
    {
      ...f.policy,
      subscriptions: { existing_ids: [f.sub.id], allow_create: true },
    },
  );
  assert.equal(
    (await f.request(f.path, "bob", "DELETE", {}, { "If-Match": '"2"' }))
      .status,
    404,
  );
  assert.equal(
    (await f.request(f.path, "alice", "DELETE", {}, { "If-Match": '"1"' }))
      .status,
    409,
  );
  const downloads = new SubscriptionDownload(f.env);
  const pending = await downloads.resolve(phone);
  const output = new SubscriptionOutput(f.env, pending.p);
  const reserve = output.admission.reserve.bind(output.admission);
  output.admission.reserve = async (...args) => {
    const result = await reserve(...args);
    assert.equal(
      (await f.request(f.path, key.token, "DELETE", {}, { "If-Match": '"2"' }))
        .status,
      200,
    );
    return result;
  };
  await assert.rejects(
    () => output.generate(pending.inputs, "192.0.2.1", true),
    { code: "revision_conflict" },
  );
  for (const value of [token, phone])
    await assert.rejects(() => downloads.resolve(value), { code: "not_found" });
  assert.equal(
    (await f.request(`/sources/${f.source.id}`, "alice")).status,
    200,
  );
  assert.equal(
    (
      await f.db
        .prepare("SELECT COUNT(*) AS n FROM source_ip_issues")
        .first<any>()
    ).n,
    1,
  );
  assert.equal(
    (
      await f.db
        .prepare("SELECT COUNT(*) AS n FROM subscription_links")
        .first<any>()
    ).n,
    0,
  );
  assert.equal(
    (
      await f.db
        .prepare("SELECT COUNT(*) AS n FROM source_usage_summaries")
        .first<any>()
    ).n,
    0,
  );
  const remaining = await f.db
    .prepare("SELECT resource_policy FROM api_keys WHERE id=?")
    .bind(key.key.id)
    .first<any>();
  assert.deepEqual(
    JSON.parse(remaining.resource_policy).subscriptions.existing_ids,
    [],
  );
  assert.equal(
    (await f.request(f.path, "alice", "DELETE", {}, { "If-Match": '"2"' }))
      .status,
    404,
  );
});

test("copy and delete publish their revision, idempotency and response contracts", async t => {
  const f = await circleFixture(t);
  const spec = await (await f.request("/openapi.json", "alice")).json();
  const clone = spec.paths["/api/v1/subscriptions/{id}/clone"].post;
  assert.ok(clone.responses["201"]);
  for (const name of ["If-Match", "Idempotency-Key"]) assert.ok(clone.parameters.some((p: any) => p.name === name && p.required));
  assert.ok(clone["x-additional-scope-conditions"]["subscriptions:read"]);
  const remove = spec.paths["/api/v1/subscriptions/{id}"].delete;
  assert.ok(remove.parameters.some((p: any) => p.name === "If-Match" && p.required));
  assert.ok(remove.responses["200"]);
});
