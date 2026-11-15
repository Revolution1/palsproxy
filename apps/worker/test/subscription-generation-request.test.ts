import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { SubscriptionGenerationService } from "../src/services/subscription-generation.ts";
import { SubscriptionGenerationRepository } from "../src/repositories/subscription-generations.ts";

async function fixture(t: any) {
  const f = await circleFixture(t);
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Check source",
      kind: "manual",
      nodes: [
        {
          name: "A",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          password: "synthetic",
          cipher: "aes-128-gcm",
        },
      ],
    })
  ).json();
  const sub = await (
    await f.request("/subscriptions", "alice", "POST", {
      name: "Check request",
      target: "clash-meta",
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
    })
  ).json();
  const path = `/subscriptions/${sub.id}`,
    service = new SubscriptionGenerationService(f.env);
  const request = (key = crypto.randomUUID(), revision = 1, actor = "alice") =>
    f.request(
      path + "/generation-requests",
      actor,
      "POST",
      {},
      { "If-Match": `"${revision}"`, "Idempotency-Key": key },
    );
  return { ...f, sub, path, service, requestCheck: request };
}
test("manual check is durable and idempotent; acknowledgment is not completion and replay never queues again", async (t) => {
  const f = await fixture(t),
    key = crypto.randomUUID();
  const response = await f.requestCheck(key);
  assert.equal(response.status, 202, await response.clone().text());
  const ack = await response.json();
  assert.equal(ack.accepted, true);
  let state = await (await f.request(f.path + "/generations", "alice")).json();
  assert.equal(state.queued, true);
  assert.equal(state.status, "pending");
  assert.equal(state.items.length, 0);
  assert.equal(await f.service.runRequested(f.sub.id), true);
  state = await (await f.request(f.path + "/generations", "alice")).json();
  assert.equal(state.queued, false);
  assert.equal(state.status, "succeeded");
  const events=await (await f.request("/admin/audit?resource_id="+f.sub.id,"owner")).json();
  const event=events.items.find((item:any)=>item.action==="subscription.generation_succeeded");
  assert.ok(event.task_id);
  assert.equal(event.resource_revision,1);
  assert.equal(await f.db.prepare("SELECT task_id FROM subscription_generations WHERE subscription_id=?").bind(f.sub.id).first("task_id"),event.task_id);
  const replay = await f.requestCheck(key);
  assert.equal(replay.status, 202);
  assert.deepEqual(await replay.json(), ack);
  assert.equal(await f.service.runRequested(f.sub.id), false);
  assert.equal(
    await f.db
      .prepare(
        "SELECT count(*) AS n FROM audit_events WHERE action='subscription.generation_requested'",
      )
      .first("n"),
    1,
  );
  assert.equal(
    await f.db.prepare("SELECT count(*) AS n FROM source_ip_issues").first("n"),
    0,
  );
  assert.equal((await f.requestCheck(key, 2)).status, 409);
  const spec = await (await f.request("/openapi.json", "alice")).json();
  const operation =
    spec.paths["/api/v1/subscriptions/{id}/generation-requests"].post;
  assert(operation.responses["202"]);
  for (const name of ["If-Match", "Idempotency-Key"])
    assert(
      operation.parameters.some(
        (parameter: any) => parameter.name === name && parameter.required,
      ),
    );
});
test("manual checks enforce current ownership, write scopes, revision, pause and per-member rate budget", async (t) => {
  const f = await fixture(t);
  assert.equal(
    (await f.requestCheck(crypto.randomUUID(), 1, "bob")).status,
    404,
  );
  const key = await f.createKey("alice", ["subscriptions:write"], {
    ...f.policy,
    subscriptions: { existing_ids: [f.sub.id], allow_create: false },
  });
  const readKey = await f.createKey("alice", ["subscriptions:read"], {
    ...f.policy,
    subscriptions: { existing_ids: [f.sub.id], allow_create: false },
  });
  assert.equal(
    (await f.requestCheck(crypto.randomUUID(), 1, readKey.token)).status,
    403,
  );
  const receipt = crypto.randomUUID();
  assert.equal((await f.requestCheck(receipt, 1, key.token)).status, 202);
  await f.db
    .prepare("UPDATE api_keys SET resource_policy=? WHERE id=?")
    .bind(
      JSON.stringify({
        ...f.policy,
        subscriptions: { existing_ids: [], allow_create: false },
      }),
      key.key.id,
    )
    .run();
  assert.equal((await f.requestCheck(receipt, 1, key.token)).status, 409);
  assert.equal((await f.requestCheck(crypto.randomUUID(), 2)).status, 409);
  assert.equal((await f.requestCheck()).status, 202);
  assert.equal((await f.requestCheck()).status, 202);
  assert.equal((await f.requestCheck()).status, 429);
  await f.db
    .prepare("UPDATE subscriptions SET status='paused',revision=2 WHERE id=?")
    .bind(f.sub.id)
    .run();
  assert.equal((await f.requestCheck(crypto.randomUUID(), 2)).status, 409);
});
test("manual request rechecks Key scope during atomic enqueue and merges with an existing live lease", async (t) => {
  const f = await fixture(t);
  await f.service.repo.initialize();
  const [claim] = await f.service.repo.claim();
  assert.equal((await f.requestCheck()).status, 202);
  assert.equal((await f.service.repo.claim(1, f.sub.id)).length, 0);
  assert.equal(await f.service.execute(claim), true);
  assert.equal(
    (await (await f.request(f.path + "/generations", "alice")).json()).queued,
    false,
  );
  const key = await f.createKey("alice", ["subscriptions:write"], {
    ...f.policy,
    subscriptions: { existing_ids: [f.sub.id], allow_create: false },
  });
  const original = SubscriptionGenerationRepository.prototype.request;
  t.mock.method(
    SubscriptionGenerationRepository.prototype,
    "request",
    async function (
      this: SubscriptionGenerationRepository,
      ...args: Parameters<typeof original>
    ) {
      await f.db
        .prepare("UPDATE api_keys SET scopes='[]' WHERE id=?")
        .bind(key.key.id)
        .run();
      return original.apply(this, args);
    },
  );
  assert.equal(
    (await f.requestCheck(crypto.randomUUID(), 1, key.token)).status,
    409,
  );
  assert.equal(
    (await (await f.request(f.path + "/generations", "alice")).json()).queued,
    false,
  );
});

test("0062 preserves populated receipts and generation baselines before accepting new requests", async (t) => {
  const f = await fixture(t);
  await f.service.runPending();
  const receipts = (
    await f.db.prepare("SELECT * FROM operation_receipts ORDER BY id").all()
  ).results;
  const baseline = await f.db
    .prepare(
      "SELECT fingerprint,output_ciphertext,checked_at,status FROM subscription_generation_state WHERE subscription_id=?",
    )
    .bind(f.sub.id)
    .first();
  await f.db
    .prepare(
      "ALTER TABLE subscription_generation_state DROP COLUMN requested_at",
    )
    .run();
  await f.db
    .prepare(
      "ALTER TABLE subscription_generation_state DROP COLUMN requested_revision",
    )
    .run();
  const { readFile } = await import("node:fs/promises"),
    { migrationStatements } =
      await import("./fixtures/migration-statements.ts");
  const sql = await readFile(
    new URL(
      "../../../packages/database/migrations/0062_generation_requests.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migrationStatements(sql))
    await f.db.prepare(statement).run();
  assert.deepEqual(
    (await f.db.prepare("SELECT * FROM operation_receipts ORDER BY id").all())
      .results,
    receipts,
  );
  assert.deepEqual(
    await f.db
      .prepare(
        "SELECT fingerprint,output_ciphertext,checked_at,status FROM subscription_generation_state WHERE subscription_id=?",
      )
      .bind(f.sub.id)
      .first(),
    baseline,
  );
  assert.equal((await f.requestCheck()).status, 202);
  assert.equal(await f.service.runRequested(f.sub.id), true);
});

test("generation activity correlates coalesced requests, exact results and current read authority without periodic noise", async (t) => {
  const f = await fixture(t);
  const first = await (await f.requestCheck()).json();
  const second = await (await f.requestCheck()).json();
  assert.notEqual(first.request_id, second.request_id);
  assert.equal(await f.service.runRequested(f.sub.id), true);
  const history = await (await f.request(f.path + "/generations", "alice")).json();
  const sequence = history.items[0].sequence;
  const activity = async (actor = "alice") => (await (await f.request("/activity?object=subscription", actor)).json()).items;
  const events = await activity();
  const audit = await (await f.request("/admin/audit?result=queued&resource_id="+f.sub.id,"owner")).json();
  assert.deepEqual(audit.items.map((e:any)=>e.id).sort(),[first.request_id,second.request_id].sort());
  for (const id of [first.request_id, second.request_id]) {
    const event = events.find((e: any) => e.id === id);
    assert.equal(event.result, "queued");
    assert.equal(event.target.kind, "subscription_generation");
    assert.equal(event.target.version, sequence);
    assert.equal(event.target.id, f.sub.id);
  }
  assert.equal(events.filter((e: any) => e.action === "subscription.generation_succeeded").length, 1);
  await f.db.prepare("UPDATE subscription_generation_state SET due_at=0 WHERE subscription_id=?").bind(f.sub.id).run();
  await f.service.runPending();
  assert.equal((await activity()).length, events.length);
  // A deliberate unchanged check still has its own result; periodic checks do not.
  await f.requestCheck();
  assert.equal(await f.service.runRequested(f.sub.id), true);
  assert.equal((await (await f.request(f.path + "/generations", "alice")).json()).items.length, 2);
  // Older deep links exclude newer sequences before pagination, even beyond a page.
  await f.db.batch(Array.from({length:60},()=>f.db.prepare("INSERT INTO subscription_generations(subscription_id,configuration_revision,status,node_count,created_at) VALUES(?,1,'succeeded',1,?)").bind(f.sub.id,new Date().toISOString())));
  const older = await (await f.request(f.path + "/generations?cursor=" + (sequence+1),"alice")).json();
  assert.equal(older.items[0].sequence,sequence);
  const key = await f.createKey("alice", ["activity:read", "subscriptions:read"], {
    ...f.policy, subscriptions: { existing_ids: [f.sub.id], allow_create: false },
  });
  assert((await activity(key.token)).some((e: any) => e.target?.kind === "subscription_generation"));
  await f.db.prepare("UPDATE api_keys SET scopes=? WHERE id=?").bind(JSON.stringify(["activity:read"]),key.key.id).run();
  assert((await activity(key.token)).every((e: any) => e.target === null));
  assert(!(await activity("bob")).some((e: any) => e.resource_id === f.sub.id));
  await f.db.prepare("DELETE FROM subscriptions WHERE id=?").bind(f.sub.id).run();
  const after = await activity();
  assert(after.some((e: any) => e.id === first.request_id && e.target === null));
  assert(!JSON.stringify(after).includes("synthetic"));
});

test("only the current generation lease records failure activity and request correlation", async (t) => {
  const f = await fixture(t);
  const request = await (await f.requestCheck()).json();
  const [stale] = await f.service.repo.claim();
  await f.db.prepare("UPDATE subscription_generation_state SET lease_until=0 WHERE subscription_id=?").bind(f.sub.id).run();
  const [fresh] = await f.service.repo.claim();
  const result = {status:"failed" as const,error_code:"subscription_required_source",node_count:null,fingerprint:null,output_ciphertext:null,node_changes:null};
  assert.equal(await f.service.repo.finish(stale,result),false);
  assert.equal(await f.service.repo.finish(fresh,result),true);
  assert.equal(await f.service.repo.finish(fresh,result),false);
  const events = (await (await f.request("/activity?object=subscription", "alice")).json()).items;
  const failed = events.filter((e: any) => e.action === "subscription.generation_failed");
  assert.equal(failed.length,1);
  assert.equal(failed[0].id,fresh.lease_token);
  assert.equal(failed[0].error_code,"subscription_required_source");
  assert.equal(failed[0].result,"failed");
  assert.equal(events.find((e:any)=>e.id===request.request_id).target.version,failed[0].target.version);
});

test("0108 upgrades populated generation history without inventing activity or changing prior results", async (t) => {
  const f = await fixture(t);
  await f.service.runPending();
  await f.db.prepare("DROP TABLE subscription_generation_requests").run();
  await f.db.prepare("DROP INDEX subscription_generation_task").run();
  await f.db.prepare("ALTER TABLE subscription_generations DROP COLUMN task_id").run();
  const rows = (await f.db.prepare("SELECT * FROM subscription_generations").all()).results;
  const events = (await f.db.prepare("SELECT * FROM audit_events ORDER BY id").all()).results;
  const {readFile} = await import("node:fs/promises");
  const {migrationStatements} = await import("./fixtures/migration-statements.ts");
  const sql = await readFile(new URL("../../../packages/database/migrations/0108_generation_activity.sql",import.meta.url),"utf8");
  for(const statement of migrationStatements(sql)) await f.db.prepare(statement).run();
  const migrated = (await f.db.prepare("SELECT * FROM subscription_generations").all()).results;
  assert.deepEqual(migrated.map(({task_id,...row})=>{assert.equal(task_id,null);return row;}),rows);
  assert.deepEqual((await f.db.prepare("SELECT * FROM audit_events ORDER BY id").all()).results,events);
  await f.requestCheck();
  assert.equal(await f.service.runRequested(f.sub.id),true);
  const current = await (await f.request(f.path+"/generations","alice")).json();
  assert.equal(current.items.length,2);
  assert.equal(current.items[1].sequence,rows[0].sequence);
});
