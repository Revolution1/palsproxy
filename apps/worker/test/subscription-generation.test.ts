import { SubscriptionGenerationRepository } from "../src/repositories/subscription-generations.ts";
import { scheduled } from "../src/scheduled.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { SubscriptionGenerationService } from "../src/services/subscription-generation.ts";
import { SubscriptionOutput } from "../src/services/subscription-output.ts";
import { SourceReader } from "../src/services/source-reader.ts";
import { DistributionAdmission } from "../src/services/distribution-admission.ts";

async function fixture(t: any) {
  const f = await circleFixture(t);
  const makeSource = async (name: string) =>
    (
      await f.request("/sources", "alice", "POST", {
        name,
        kind: "manual",
        nodes: ["A", "B"].map((label) => ({
          name: label,
          protocol: "ss",
          server: "private-generation.invalid",
          port: 443,
          password: "generation-secret-" + label,
          cipher: "aes-128-gcm",
        })),
      })
    ).json();
  const source = await makeSource("Generation source"),
    other = await makeSource("Unbound source");
  const input = {
    name: "Automatic",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  };
  const result = await f.request("/subscriptions", "alice", "POST", input);
  assert.equal(result.status, 201, await result.clone().text());
  const sub = await result.json(),
    service = new SubscriptionGenerationService(f.env),
    path = `/subscriptions/${sub.id}`;
  const due = async () => {
    await f.db
      .prepare(
        "UPDATE subscription_generation_state SET due_at=0 WHERE subscription_id=?",
      )
      .bind(sub.id)
      .run();
  };
  const history = async () =>
    (await f.request(path + "/generations", "alice")).json();
  return { ...f, source, other, input, sub, service, path, due, history };
}

test("automatic checks use the real saved output, deduplicate unchanged results and never issue IPs or credentials", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.history()).status, "pending");
  await scheduled({ cron: "2-59/10 * * * *", scheduledTime: 0 } as any, f.env);
  let history = await f.history();
  assert.equal(history.status, "succeeded");
  assert.equal(history.items.length, 1);
  assert.equal(history.items[0].node_count, 2);
  assert.equal(history.items[0].node_changes, null);
  assert(!JSON.stringify(history).includes("generation-secret"));
  assert(!JSON.stringify(history).includes("private-generation"));
  await f.due();
  await f.service.runPending();
  assert.equal((await f.history()).items.length, 1);
  const updated = await f.request(
    f.path,
    "alice",
    "PUT",
    {
      ...f.input,
      inputs: [
        {
          ...f.input.inputs[0],
          selector: { mode: "fixed", node_ids: [f.source.nodes[0].id] },
          output_aliases: { [f.source.nodes[0].id]: "Changed" },
        },
      ],
    },
    { "If-Match": '"1"' },
  );
  assert.equal(updated.status, 200);
  assert.equal((await f.history()).status, "pending");
  await f.due();
  await f.service.runPending();
  history = await f.history();
  assert.equal(history.items[0].node_count, 1);
  assert.deepEqual(history.items[0].node_changes, {
    added: 0,
    removed: 1,
    renamed: 1,
  });
  assert.equal(
    await f.db.prepare("SELECT count(*) AS n FROM source_ip_issues").first("n"),
    0,
  );
  assert.equal(
    await f.db
      .prepare("SELECT count(*) AS n FROM source_usage_summaries")
      .first("n"),
    0,
  );
  assert.equal((await f.request(f.path + "/generations", "bob")).status, 404);
  for (const cursor of ["0", "-1", "1.5", "9007199254740992"])
    assert.equal(
      (await f.request(f.path + "/generations?cursor=" + cursor, "alice"))
        .status,
      400,
    );
});

test("generation leases cannot overlap, read unbound sources, deliver credentials or mutate resources", async (t) => {
  const f = await fixture(t);
  await f.service.repo.initialize();
  const [p] = await f.service.repo.claim();
  assert(p);
  assert.equal((await f.service.repo.claim()).length, 0);
  await assert.rejects(() => new SourceReader(f.env, p).get(f.other.id), {
    code: "not_found",
  });
  await assert.rejects(
    () =>
      new SubscriptionOutput(f.env, p).generate(
        f.input.inputs as any,
        "203.0.113.5",
        true,
      ),
    { code: "forbidden" },
  );
  await assert.rejects(
    () =>
      new DistributionAdmission(f.env).reserve(
        p as any,
        [{ id: f.source.id, revision: 1 }],
        "203.0.113.5",
      ),
    { code: "forbidden" },
  );
  await assert.rejects(
    () =>
      new SubscriptionGenerationRepository(f.env.DB).write(
        p as any,
        "test",
        f.sub.id,
        [],
      ),
    { code: "forbidden" },
  );
  await f.db
    .prepare(
      "UPDATE subscription_generation_state SET lease_until=0 WHERE subscription_id=?",
    )
    .bind(f.sub.id)
    .run();
  const [replacement] = await f.service.repo.claim();
  assert(replacement);
  assert.notEqual(replacement.lease_token, p.lease_token);
  assert.equal(await f.service.execute(p), false);
  assert.equal((await f.history()).items.length, 0);
  assert.equal(await f.service.execute(replacement), true);
  assert.equal((await f.history()).items.length, 1);
  assert.equal(await f.service.execute(replacement), false);
});

test("source changes or subscription pause during generation prevent stale success, failures recover without reusing stale output", async (t) => {
  const f = await fixture(t);
  const original = SubscriptionOutput.prototype.prepare;
  const hook = t.mock.method(
    SubscriptionOutput.prototype,
    "prepare",
    async function (
      this: SubscriptionOutput,
      ...args: Parameters<typeof original>
    ) {
      const result = await original.apply(this, args);
      await f.db
        .prepare("UPDATE sources SET revision=revision+1 WHERE id=?")
        .bind(f.source.id)
        .run();
      return result;
    },
  );
  await f.service.runPending();
  assert.equal((await f.history()).items.length, 0);
  hook.mock.restore();
  await f.db
    .prepare(
      "UPDATE subscription_generation_state SET lease_until=0,due_at=0 WHERE subscription_id=?",
    )
    .bind(f.sub.id)
    .run();
  await f.service.runPending();
  assert.equal((await f.history()).status, "succeeded");
  await f.db
    .prepare(
      "UPDATE sources SET distribution_paused=1,revision=revision+1 WHERE id=?",
    )
    .bind(f.source.id)
    .run();
  await f.due();
  await f.service.runPending();
  let history = await f.history();
  assert.equal(history.status, "failed");
  assert.equal(history.items[0].error_code, "subscription_required_source");
  assert.equal(history.items[0].node_count, null);
  await f.due();
  await f.service.runPending();
  assert.equal((await f.history()).items.length, 2);
  await f.db
    .prepare(
      "UPDATE sources SET distribution_paused=0,revision=revision+1 WHERE id=?",
    )
    .bind(f.source.id)
    .run();
  await f.due();
  await f.service.runPending();
  history = await f.history();
  assert.equal(history.status, "succeeded");
  assert.equal(history.items.length, 3);
  assert.deepEqual(history.items[0].node_changes, {
    added: 0,
    removed: 0,
    renamed: 0,
  });
  await f.due();
  const [p] = await f.service.repo.claim();
  await f.db
    .prepare("UPDATE subscriptions SET status='paused' WHERE id=?")
    .bind(f.sub.id)
    .run();
  assert.equal(await f.service.execute(p), false);
  assert.equal((await f.history()).status, "paused");
  assert.equal((await f.service.repo.claim()).length, 0);
});

test("generation history uses live Key scope, stable pagination and current membership", async (t) => {
  const f = await fixture(t);
  await f.service.runPending();
  const key = await f.createKey("alice", ["subscriptions:read"], {
    ...f.policy,
    subscriptions: { existing_ids: [f.sub.id], allow_create: false },
  });
  const wrong = await f.createKey("alice", ["subscriptions:read"], {
    ...f.policy,
    subscriptions: { existing_ids: [], allow_create: false },
  });
  assert.equal(
    (await f.request(f.path + "/generations", key.token)).status,
    200,
  );
  assert.equal(
    (await f.request(f.path + "/generations", wrong.token)).status,
    403,
  );
  const inserts = Array.from({ length: 51 }, () =>
    f.db
      .prepare(
        "INSERT INTO subscription_generations(subscription_id,configuration_revision,status,node_count,created_at) VALUES(?,1,'succeeded',2,?)",
      )
      .bind(f.sub.id, new Date().toISOString()),
  );
  await f.db.batch(inserts);
  const first = await f.history();
  assert.equal(first.items.length, 50);
  assert(first.next_cursor);
  await f.db
    .prepare(
      "INSERT INTO subscription_generations(subscription_id,configuration_revision,status,node_count,created_at) VALUES(?,1,'succeeded',2,?)",
    )
    .bind(f.sub.id, new Date().toISOString())
    .run();
  const second = await (
    await f.request(
      f.path + "/generations?cursor=" + first.next_cursor,
      "alice",
    )
  ).json();
  assert.equal(second.items.length, 2);
  assert.equal(second.next_cursor, null);
  assert(
    !second.items.some((entry: any) =>
      first.items.some((old: any) => old.sequence === entry.sequence),
    ),
  );
  await f.due();
  const [p] = await f.service.repo.claim();
  await f.db
    .prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(f.ids.alice)
    .run();
  assert.equal(await f.service.execute(p), false);
  assert.equal((await f.service.repo.claim()).length, 0);
  assert.notEqual(
    (await f.request(f.path + "/generations", key.token)).status,
    200,
  );
});

test("generation uses script-selected output and does not add history for a name-only edit", async (t) => {
  const f = await fixture(t);
  await f.service.runPending();
  const recipe = await (
    await f.request("/recipes", "alice", "POST", {
      name: "One node",
      bundle: {
        sdk_version: "1",
        target: "clash-meta",
        payload: {
          kind: "script",
          language: "javascript",
          source: "export default ctx => ({})",
        },
      },
    })
  ).json();
  f.env.RECIPE_RUNNER = async (_source, nodes) => {
    const ref = nodes[0].source_id + ":" + nodes[0].node_id;
    return {
      sdk_version: "1",
      target: "clash-meta",
      nodes: [{ ref, name: "Script selected" }],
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
  const input = { ...f.input, script: { recipe_id: recipe.id, version: 1 } };
  assert.equal(
    (await f.request(f.path, "alice", "PUT", input, { "If-Match": '"1"' }))
      .status,
    200,
  );
  await f.due();
  await f.service.runPending();
  let history = await f.history();
  assert.equal(history.items[0].node_count, 1);
  assert.deepEqual(history.items[0].node_changes, {
    added: 0,
    removed: 1,
    renamed: 1,
  });
  assert.equal(
    (
      await f.request(
        f.path,
        "alice",
        "PUT",
        { ...input, name: "Name only" },
        { "If-Match": '"2"' },
      )
    ).status,
    200,
  );
  await f.due();
  await f.service.runPending();
  assert.equal((await f.history()).items.length, history.items.length);
  assert.equal((await f.history()).status, "succeeded");
});

test("shared source withdrawal during compilation blocks another member's automatic result even without a revision bump", async (t) => {
  const f = await fixture(t);
  await f.db
    .prepare("UPDATE sources SET visibility='circle',sharing=? WHERE id=?")
    .bind(
      JSON.stringify({
        visibility: "circle",
        groups: [],
        excluded_member_ids: [],
      }),
      f.source.id,
    )
    .run();
  const result = await f.request("/subscriptions", "bob", "POST", {
    ...f.input,
    name: "Bob automatic",
  });
  assert.equal(result.status, 201);
  const bob = await result.json();
  const original = SubscriptionOutput.prototype.prepare;
  const hook = t.mock.method(
    SubscriptionOutput.prototype,
    "prepare",
    async function (
      this: SubscriptionOutput,
      ...args: Parameters<typeof original>
    ) {
      const prepared = await original.apply(this, args);
      if (this.p.id === f.ids.bob)
        await f.db
          .prepare("UPDATE sources SET visibility='private' WHERE id=?")
          .bind(f.source.id)
          .run();
      return prepared;
    },
  );
  await f.service.runPending();
  hook.mock.restore();
  assert.equal(
    await f.db
      .prepare(
        "SELECT count(*) AS n FROM subscription_generations WHERE subscription_id=?",
      )
      .bind(bob.id)
      .first("n"),
    0,
  );
  await f.db
    .prepare(
      "UPDATE subscription_generation_state SET due_at=0,lease_until=0 WHERE subscription_id=?",
    )
    .bind(bob.id)
    .run();
  await f.service.runPending();
  const history = await (
    await f.request(`/subscriptions/${bob.id}/generations`, "bob")
  ).json();
  assert.equal(history.status, "failed");
  assert.equal(history.items[0].error_code, "subscription_required_source");
});

test("0061 initializes empty automatic state without changing populated subscriptions, encrypted history or links", async (t) => {
  const f = await fixture(t);
  const before = await f.db
    .prepare("SELECT * FROM subscriptions WHERE id=?")
    .bind(f.sub.id)
    .first();
  const history = await f.db
    .prepare("SELECT * FROM subscription_history WHERE subscription_id=?")
    .bind(f.sub.id)
    .all();
  await f.db.prepare("DROP TABLE subscription_generation_requests").run();
  await f.db.prepare("DROP TABLE subscription_generations").run();
  await f.db.prepare("DROP TABLE subscription_generation_state").run();
  const { readFile } = await import("node:fs/promises");
  const { migrationStatements } =
    await import("./fixtures/migration-statements.ts");
  const sql = await readFile(
    new URL(
      "../../../packages/database/migrations/0061_subscription_generations.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migrationStatements(sql))
    await f.db.prepare(statement).run();
  assert.deepEqual(
    await f.db
      .prepare("SELECT * FROM subscriptions WHERE id=?")
      .bind(f.sub.id)
      .first(),
    before,
  );
  assert.deepEqual(
    (
      await f.db
        .prepare("SELECT * FROM subscription_history WHERE subscription_id=?")
        .bind(f.sub.id)
        .all()
    ).results,
    history.results,
  );
  assert.equal(
    await f.db
      .prepare("SELECT count(*) AS n FROM subscription_generation_state")
      .first("n"),
    0,
  );
  const requestMigration = await readFile(
    new URL(
      "../../../packages/database/migrations/0062_generation_requests.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migrationStatements(requestMigration))
    await f.db.prepare(statement).run();
  const traceMigration = await readFile(
    new URL(
      "../../../packages/database/migrations/0108_generation_activity.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migrationStatements(traceMigration))
    await f.db.prepare(statement).run();
  assert.equal((await f.history()).status, "pending");
  await f.service.runPending();
  assert.equal((await f.history()).status, "succeeded");
});

test("budget exhaustion remains readable as a generation failure and defers automatic retry to the next UTC day", async (t) => {
  const { AppError } = await import("../src/services/errors.ts");
  const f = await fixture(t);
  t.mock.method(SubscriptionOutput.prototype, "prepare", async () => {
    throw new AppError("usage_budget_exceeded", 429, "budget");
  });
  await f.service.runPending();
  const response = await f.request(f.path + "/generations", "alice");
  assert.equal(response.status, 200, await response.clone().text());
  const history = await response.json();
  assert.equal(history.items[0].error_code, "usage_budget_exceeded");
  const state = await f.db
    .prepare(
      "SELECT due_at,lease_until FROM subscription_generation_state WHERE subscription_id=?",
    )
    .bind(f.sub.id)
    .first();
  assert.equal(state!.due_at, (Math.floor(Date.now() / 86400000) + 1) * 86400);
  assert.equal(state!.lease_until, 0);
  assert.equal((await f.service.runPending()).attempted, 0);
});
