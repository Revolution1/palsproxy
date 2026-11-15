import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { SubscriptionService } from "../src/services/subscriptions.ts";
import { digest } from "../src/services/setup.ts";
import { nowSeconds } from "../src/services/auth.ts";
import type { SubscriptionInput } from "@palsproxy/contracts";

async function fixture(t: any) {
  const f = await circleFixture(t);
  const created = await f.request("/sources", "alice", "POST", {
    name: "Summary source",
    kind: "manual",
    nodes: ["A", "B", "C"].map((name) => ({
      name,
      protocol: "ss",
      server: "example.invalid",
      port: 443,
      cipher: "aes-128-gcm",
      password: "synthetic-" + name,
    })),
  });
  assert.equal(created.status, 201);
  const source = await created.json();
  const input: SubscriptionInput = {
    name: "Daily",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  };
  const service = new SubscriptionService(f.env, {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: nowSeconds(),
  });
  return { ...f, source, input, service };
}

test("base summary records validated output and configuration time, independent of link and record updates", async (t) => {
  const f = await fixture(t);
  const sub = await f.service.create(f.input, crypto.randomUUID());
  assert.equal(sub.base_node_count, 3);
  assert.ok(sub.base_generated_at);
  const path = "/subscriptions/" + sub.id;
  const get = async () => await (await f.request(path, "alice")).json();
  assert.equal((await f.service.list("")).items[0].base_node_count, 3);
  await f.service.setRecord(sub.id, 1, {
    monthly_cost: 10,
    currency: "CNY",
    monthly_traffic_gb: 100,
    notes: "",
  });
  await f.service.status(sub.id, 2, "paused");
  await f.service.rotate(sub.id, 3);
  assert.equal((await get()).base_generated_at, sub.base_generated_at);
  const fixed: SubscriptionInput = {
    ...f.input,
    inputs: [
      {
        ...f.input.inputs[0],
        selector: { mode: "fixed", node_ids: [f.source.nodes[0].id] },
      },
    ],
  };
  await f.service.update(sub.id, 4, fixed);
  const updated = await get();
  assert.equal(updated.base_node_count, 1);
  assert.ok(
    Date.parse(updated.base_generated_at) >= Date.parse(sub.base_generated_at!),
  );
  assert.equal(updated.status, "paused");
  await assert.rejects(() => f.service.update(sub.id, 4, f.input), {
    code: "revision_conflict",
  });
  assert.deepEqual(await get(), updated);
  assert.equal((await f.request(path, "bob")).status, 404);
});

test("script-selected base count uses the verified plan, and failed commit preserves the previous summary", async (t) => {
  const f = await fixture(t);
  const upload = await f.request("/recipes", "alice", "POST", {
    name: "Single node",
    bundle: {
      sdk_version: "1",
      target: "clash-meta",
      payload: {
        kind: "script",
        language: "javascript",
        source: "export default ctx => ({})",
      },
    },
  });
  assert.equal(upload.status, 201);
  const recipe = await upload.json();
  // Trusted adapter fixture returns a valid one-node plan; rendering still validates it.
  f.env.RECIPE_RUNNER = async (_source, nodes) => {
    const ref = nodes[0].source_id + ":" + nodes[0].node_id;
    return {
      sdk_version: "1",
      target: "clash-meta",
      nodes: [{ ref }],
      groups: [
        {
          id: "main",
          name: "Main",
          type: "select",
          members: [{ kind: "node", ref }],
        },
      ],
      rules: [{ type: "MATCH", policy: { kind: "group", id: "main" } }],
    };
  };
  const input = { ...f.input, template: { recipe_id: recipe.id, version: 1 } };
  const sub = await f.service.create(input, crypto.randomUUID());
  assert.equal(sub.base_node_count, 1);
  assert.equal(sub.source_count, 1);
  const original = f.service.validate.bind(f.service);
  f.service.validate = async (raw) => {
    const validated = await original(raw);
    await f.db
      .prepare("UPDATE sources SET revision=revision+1 WHERE id=?")
      .bind(f.source.id)
      .run();
    return validated;
  };
  await assert.rejects(
    () => f.service.update(sub.id, 1, { ...f.input, template: null }),
    { code: "revision_conflict" },
  );
  const retained = await f.service.get(sub.id);
  assert.equal(retained.base_node_count, 1);
  assert.equal(retained.base_generated_at, sub.base_generated_at);
});

test("summary migration leaves existing subscriptions unknown without touching their credentials or revision", async (t) => {
  const f = await fixture(t);
  const sub = await f.service.create(f.input, crypto.randomUUID());
  const before = await f.service.repo.getOwned(f.ids.alice, sub.id);
  await f.db
    .prepare("ALTER TABLE subscriptions DROP COLUMN base_generated_at")
    .run();
  await f.db
    .prepare("ALTER TABLE subscriptions DROP COLUMN base_node_count")
    .run();
  const migration = await readFile(
    new URL(
      "../../../packages/database/migrations/0044_subscription_base_summary.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migration
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean))
    await f.db.prepare(statement).run();
  const after = await f.service.repo.getOwned(f.ids.alice, sub.id);
  assert.equal(after!.base_node_count, null);
  assert.equal(after!.base_generated_at, null);
  for (const field of [
    "revision",
    "token_hash",
    "sealed_token",
    "updated_at",
  ] as const)
    assert.equal(after![field], before![field]);
  await f.service.status(sub.id, 1, "paused");
  assert.equal((await f.service.get(sub.id)).base_node_count, null);
  await f.service.update(sub.id, 2, f.input);
  assert.equal((await f.service.get(sub.id)).base_node_count, 3);
});

test("label changes between rule validation and save reject the stale summary and preserve the subscription", async (t) => {
  const f = await fixture(t);
  const metadataPath = `/sources/${f.source.id}/nodes/${f.source.nodes[0].id}/metadata`;
  assert.equal(
    (
      await f.request(
        metadataPath,
        "alice",
        "PUT",
        { region: "JP", tags: ["fast"] },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const sub = await f.service.create(f.input, crypto.randomUUID());
  const ruleInput: SubscriptionInput = {
    ...f.input,
    inputs: [
      {
        ...f.input.inputs[0],
        selector: {
          mode: "rules",
          name_contains: "",
          protocols: [],
          regions: ["JP"],
          tags: ["fast"],
        },
      },
    ],
  };
  const validate = f.service.validate.bind(f.service);
  const interception = t.mock.method(
    f.service,
    "validate",
    async (...args: Parameters<typeof validate>) => {
      const prepared = await validate(...args);
      assert.equal(
        (
          await f.request(
            metadataPath,
            "alice",
            "PUT",
            { region: "US", tags: [] },
            { "If-Match": '"2"' },
          )
        ).status,
        200,
      );
      return prepared;
    },
  );
  await assert.rejects(
    () => f.service.update(sub.id, sub.revision, ruleInput),
    { code: "revision_conflict" },
  );
  assert.deepEqual(await f.service.get(sub.id), sub);
  interception.mock.restore();
  await assert.rejects(
    () => f.service.update(sub.id, sub.revision, ruleInput),
    { code: "subscription_required_source" },
  );
  assert.deepEqual(await f.service.get(sub.id), sub);
  assert.equal(
    (
      await f.request(
        metadataPath,
        "alice",
        "PUT",
        { region: "JP", tags: ["fast"] },
        { "If-Match": '"3"' },
      )
    ).status,
    200,
  );
  await f.service.update(sub.id, sub.revision, ruleInput);
  const saved = await f.service.get(sub.id);
  assert.equal(saved.revision, sub.revision + 1);
  assert.equal(saved.base_node_count, 1);
  assert.deepEqual(saved.inputs[0].selector, ruleInput.inputs[0].selector);
});
