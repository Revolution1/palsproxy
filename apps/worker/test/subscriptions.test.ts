import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import {
  subscriptionSchema,
  subscriptionsResponseSchema,
} from "@palsproxy/contracts";
import { unseal } from "../src/crypto/secrets.ts";
import { digest } from "../src/services/setup.ts";
import { SubscriptionService } from "../src/services/subscriptions.ts";
import { nowSeconds } from "../src/services/auth.ts";
import { readFile } from "node:fs/promises";

async function fixture(t: any, runtime = false, localDownload = false) {
  const f = await circleFixture(t, {
    runtime,
    ...(localDownload
      ? { origin: "http://127.0.0.1:8788", ipMode: "local" }
      : {}),
  });
  const response = await f.request("/sources", "alice", "POST", {
    name: "Subscription fixture",
    kind: "manual",
    nodes: [
      {
        name: "Test",
        protocol: "ss",
        server: "edge.example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "synthetic-subscription-password",
      },
    ],
  });
  assert.equal(response.status, 201);
  const source = await response.json();
  const input = {
    name: "Daily",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  };
  return { ...f, source, input };
}
test("real Worker subscription lifecycle is private, idempotent and does not issue IP leases", async (t) => {
  const f = await fixture(t, true),
    key = crypto.randomUUID();
  const response = await f.request("/subscriptions", "alice", "POST", f.input, {
    "Idempotency-Key": key,
  });
  assert.equal(response.status, 201, await response.clone().text());
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const created = subscriptionSchema.parse(await response.json()),
    path = "/subscriptions/" + created.id;
  assert.equal(created.routing?.dns, "recommended");
  assert.deepEqual(
    await (
      await f.request("/subscriptions", "alice", "POST", f.input, {
        "Idempotency-Key": key,
      })
    ).json(),
    created,
  );
  assert.equal(
    (
      await f.request(
        "/subscriptions",
        "alice",
        "POST",
        { ...f.input, name: "Changed" },
        { "Idempotency-Key": key },
      )
    ).status,
    409,
  );
  assert.equal((await f.request(path, "owner")).status, 404);
  assert.equal(
    (await f.request(path, "bob", "PUT", f.input, { "If-Match": '"1"' }))
      .status,
    404,
  );
  const list = subscriptionsResponseSchema.parse(
    await (await f.request("/subscriptions", "alice")).json(),
  );
  assert.equal(list.items.length, 1);
  assert.ok(!JSON.stringify(list).includes("token"));
  const stored = await f.db
    .prepare("SELECT token_hash,sealed_token FROM subscriptions WHERE id=?")
    .bind(created.id)
    .first<{ token_hash: string; sealed_token: string }>();
  const raw = await unseal(
    f.env.DATA_ENCRYPTION_KEY,
    stored!.sealed_token,
    JSON.stringify(["subscription-link", created.id]),
  );
  assert.match(raw, /^ps_[a-f0-9]{64}$/);
  assert.equal(await digest(raw), stored!.token_hash);
  assert.ok(!JSON.stringify(created).includes(raw));
  assert.equal(
    (
      await f.db
        .prepare("SELECT COUNT(*) AS count FROM source_ip_issues")
        .first<{ count: number }>()
    )?.count,
    0,
  );
  assert.equal(
    (
      await f.request(
        path,
        "alice",
        "PUT",
        { ...f.input, name: "Renamed" },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  assert.equal(
    (await f.request(path, "alice", "PUT", f.input, { "If-Match": '"1"' }))
      .status,
    409,
  );
  assert.equal(
    (
      await f.request(
        path + "/status",
        "alice",
        "PUT",
        { status: "paused" },
        { "If-Match": '"2"' },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await f.request(
        path + "/credentials/reset",
        "alice",
        "POST",
        {},
        { "If-Match": '"3"' },
      )
    ).status,
    200,
  );
  const after = subscriptionSchema.parse(
    await (await f.request(path, "alice")).json(),
  );
  assert.equal(after.status, "paused");
  assert.equal(after.revision, 4);
  assert.notEqual(
    (
      await f.db
        .prepare("SELECT token_hash FROM subscriptions WHERE id=?")
        .bind(created.id)
        .first()
    )?.token_hash,
    stored!.token_hash,
  );
  const retry = await f.request("/subscriptions", "alice", "POST", f.input, {
    "Idempotency-Key": key,
  });
  assert.equal((await retry.json()).error.code, "idempotency_unavailable");
});
test("an existing owner key can manage a personal subscription without snapshot grants", async (t) => {
  const f = await fixture(t);
  const key = await f.createKey("alice");
  const idem = crypto.randomUUID();
  const create = () => f.request("/subscriptions", key.token, "POST", f.input, { "Idempotency-Key": idem });
  const response = await create();
  assert.equal(response.status, 201);
  const { id } = subscriptionSchema.parse(await response.json());
  const replay = await create();
  assert.equal(replay.status, 201);
  assert.equal((await replay.json()).id, id);

  const path = "/subscriptions/" + id;
  const anotherKey = await f.createKey("alice");
  assert.equal((await f.request(path, anotherKey.token)).status, 200);
  assert.deepEqual((await (await f.request("/subscriptions", key.token)).json()).items.map((item: { id: string }) => item.id), [id]);
  const write = (suffix: string, method: string, body: object, revision: number) =>
    f.request(path + suffix, key.token, method, body, { "If-Match": '"' + revision + '"' });
  assert.equal((await write("", "PUT", { ...f.input, name: "Updated" }, 1)).status, 200);
  assert.equal((await write("/status", "PUT", { status: "paused" }, 2)).status, 200);
  assert.equal((await write("/credentials/reset", "POST", {}, 3)).status, 200);
  assert.equal((await write("", "DELETE", {}, 4)).status, 200);
  assert.equal((await f.request(path, key.token)).status, 404);
});
test("saving rejects inaccessible optional sources and stale fixed nodes without committing subscriptions", async (t) => {
  const f = await fixture(t);
  const optional = {
    ...f.input,
    inputs: [
      {
        source_id: crypto.randomUUID(),
        required: false,
        selector: { mode: "all" },
      },
      ...f.input.inputs,
    ],
  };
  assert.equal(
    (await f.request("/subscriptions", "alice", "POST", optional)).status,
    409,
  );
  const fixed = {
    ...f.input,
    inputs: [
      {
        source_id: f.source.id,
        required: true,
        selector: { mode: "fixed", node_ids: [crypto.randomUUID()] },
      },
    ],
  };
  assert.equal(
    (await f.request("/subscriptions", "alice", "POST", fixed)).status,
    409,
  );
  assert.equal(
    (
      await f.db
        .prepare("SELECT COUNT(*) AS count FROM subscriptions")
        .first<{ count: number }>()
    )?.count,
    0,
  );
});
test("source changes between validation and save roll back both subscription and receipt", async (t) => {
  const f = await fixture(t);
  const service = new SubscriptionService(f.env, {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: nowSeconds(),
  });
  const create = service.repo.create.bind(service.repo);
  service.repo.create = async (...args) => {
    await f.db
      .prepare(
        "UPDATE sources SET status='archived',revision=revision+1 WHERE id=?",
      )
      .bind(f.source.id)
      .run();
    return create(...args);
  };
  await assert.rejects(
    () => service.create(f.input as any, crypto.randomUUID()),
    { code: "revision_conflict" },
  );
  assert.equal(
    (
      await f.db
        .prepare("SELECT COUNT(*) AS count FROM subscriptions")
        .first<{ count: number }>()
    )?.count,
    0,
  );
  assert.equal(
    (
      await f.db
        .prepare(
          "SELECT COUNT(*) AS count FROM operation_receipts WHERE resource_kind='subscription'",
        )
        .first<{ count: number }>()
    )?.count,
    0,
  );
});
test("receipt migration preserves existing source and API key receipts verbatim", async (t) => {
  const f = await fixture(t);
  await f.createKey("alice");
  const before = (
    await f.db.prepare("SELECT * FROM operation_receipts ORDER BY id").all()
  ).results;
  assert.ok(before.length >= 2);
  const sql = await readFile(
    new URL(
      "../../../packages/database/migrations/0011_subscription_receipts.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await f.db.batch(
    sql
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => f.db.prepare(s)),
  );
  assert.deepEqual(
    (await f.db.prepare("SELECT * FROM operation_receipts ORDER BY id").all())
      .results,
    before,
  );
});

test("personal subscriptions cannot add duplicate costs and preserve private historical records when edited", async (t) => {
  const f = await fixture(t, true);
  const record = { monthly_cost: 0, currency: "USD", monthly_traffic_gb: 150, notes: "old plan" };
  const create = await f.request("/subscriptions", "alice", "POST", f.input);
  assert.equal(create.status, 201);
  const created = await create.json();
  assert.equal(created.record, null);
  const path = "/subscriptions/" + created.id;
  const headers = { "If-Match": '"1"' };
  const key = await f.createKey("alice");
  for (const who of ["alice", key.token]) {
    assert.equal((await f.request(path + "/record", who, "PUT", record, headers)).status, 404);
  }
  for (const [url, method] of [["/subscriptions", "POST"], [path, "PUT"]]) {
    assert.equal((await f.request(url, "alice", method, { ...f.input, record }, headers)).status, 400);
  }
  const read = async () => (await f.request(path, "alice")).json();
  assert.equal((await read()).revision, 1);
  assert.equal((await read()).record, null);
  await f.db.prepare("UPDATE subscriptions SET record=? WHERE id=?")
    .bind(JSON.stringify(record), created.id).run();
  const link = await (await f.request(path + "/link", "alice")).json();
  assert.equal((await f.request(path, "owner")).status, 404);
  assert.equal((await f.request(path, "bob")).status, 404);
  const renamed = { ...f.input, name: "Work nodes", inputs: [{ ...f.input.inputs[0],
    selector: { mode: "fixed", node_ids: [f.source.nodes[0].id] } }] };
  assert.equal((await f.request(path, key.token, "PUT", renamed, headers)).status, 200);
  const edited = await read();
  assert.equal(edited.name, renamed.name);
  assert.deepEqual(edited.inputs[0].selector, renamed.inputs[0].selector);
  assert.equal(edited.revision, 2);
  assert.deepEqual(edited.record, record);
  assert.deepEqual((await (await f.request("/subscriptions", "alice")).json()).items[0].record, record);
  assert.equal((await (await f.request(path + "/link", "alice")).json()).url, link.url);
  const openapi = await (await f.request("/openapi.json", "none")).json();
  const paths = openapi.paths;
  assert.equal(paths["/api/v1/subscriptions/{id}/record"], undefined);
  assert.equal(openapi.components.schemas.Subscription.properties.record.readOnly, true);
  const cap = await (await f.request("/capabilities", "none")).json();
  assert.ok(!cap.operations.some((op: { id: string }) => op.id === "updateSubscriptionRecord"));
  for (const op of [
    paths["/api/v1/subscriptions"].post,
    paths["/api/v1/subscriptions"].get,
    paths["/api/v1/subscriptions/{id}"].get,
    paths["/api/v1/subscriptions/{id}"].put,
    paths["/api/v1/subscriptions/{id}"].delete,
    paths["/api/v1/subscriptions/{id}/status"].put,
    paths["/api/v1/subscriptions/{id}/link"].get,
    paths["/api/v1/subscriptions/{id}/credentials/reset"].post,
  ]) assert.equal(op["x-required-scope"], undefined, op.operationId);
});

test("cached subscription principals cannot return links or mutate after key revocation or expiry", async (t) => {
  const f = await fixture(t);
  const sub = await (
    await f.request("/subscriptions", "alice", "POST", f.input)
  ).json();
  const baseline = await f.db
    .prepare("SELECT * FROM subscriptions WHERE id=?")
    .bind(sub.id)
    .first();
  const actions = [
    ["link", (s: SubscriptionService) => s.link(sub.id)],
    ["rotate", (s: SubscriptionService) => s.rotate(sub.id, 1)],
    ["status", (s: SubscriptionService) => s.status(sub.id, 1, "paused")],
    ["update", (s: SubscriptionService) => s.update(sub.id, 1, f.input as any)],
  ] as const;
  for (const revoke of ["revoked", "expired"]) {
    for (const [name, action] of actions) {
      const scopes = [
        "subscriptions:read",
        "subscriptions:write",
        "subscriptions:links",
        "sources:read",
      ] as const;
      const policy = {
        ...f.policy,
        sources: { existing_ids: [f.source.id], allow_create: false },
        subscriptions: { existing_ids: [sub.id], allow_create: false },
      };
      const key = await f.createKey("alice");
      const service = new SubscriptionService(f.env, {
        id: f.ids.alice,
        role: "member",
        kind: "key",
        key_id: key.key.id,
        hash: await digest(key.token),
        created_at: nowSeconds(),


      });
      await f.db.prepare(revoke === "revoked"
        ? "UPDATE api_keys SET revoked_at=1 WHERE id=?"
        : "UPDATE api_keys SET expires_at=1 WHERE id=?").bind(key.key.id).run();
      const audits = await f.db
        .prepare("SELECT count(*) n FROM audit_events")
        .first("n");
      await assert.rejects(
        () => action(service),
        { code: "revision_conflict" },
        name + " " + revoke,
      );
      assert.deepEqual(
        await f.db
          .prepare("SELECT * FROM subscriptions WHERE id=?")
          .bind(sub.id)
          .first(),
        baseline,
      );
      assert.equal(
        await f.db.prepare("SELECT count(*) n FROM audit_events").first("n"),
        audits,
      );
    }
  }
});

test("subscription creation rechecks the original credential before committing", async (t) => {
  const f = await fixture(t);
  for (const revoke of ["revoked", "expired"]) {
    const scopes = ["subscriptions:write", "sources:read"] as const;
    const policy = {
      ...f.policy,
      sources: { existing_ids: [f.source.id], allow_create: false },
      subscriptions: { existing_ids: [], allow_create: true },
    };
    const key = await f.createKey("alice");
    const service = new SubscriptionService(f.env, {
      id: f.ids.alice,
      role: "member",
      kind: "key",
      key_id: key.key.id,
      hash: await digest(key.token),
      created_at: nowSeconds(),


    });
    const create = service.repo.create.bind(service.repo);
    service.repo.create = async (...args) => {
      await f.db.prepare(revoke === "revoked"
        ? "UPDATE api_keys SET revoked_at=1 WHERE id=?"
        : "UPDATE api_keys SET expires_at=1 WHERE id=?").bind(key.key.id).run();
      return create(...args);
    };
    await assert.rejects(
      () => service.create(f.input as any, crypto.randomUUID()),
      { code: "revision_conflict" },
    );
    assert.equal(
      await f.db.prepare("SELECT count(*) n FROM subscriptions").first("n"),
      0,
    );
    assert.equal(
      await f.db
        .prepare(
          "SELECT count(*) n FROM operation_receipts WHERE resource_kind='subscription'",
        )
        .first("n"),
      0,
    );
    assert.equal(
      await f.db
        .prepare(
          "SELECT count(*) n FROM audit_events WHERE action='subscription.created'",
        )
        .first("n"),
      0,
    );
  }
});

test("subscription list and detail use ownership and current credentials", async (t) => {
  const f = await fixture(t);
  const sub = await (
    await f.request("/subscriptions", "alice", "POST", f.input)
  ).json();
  const policy = {
    ...f.policy,
    sources: {existing_ids:[],allow_create:false},
    subscriptions: { existing_ids: [sub.id], allow_create: false },
  };
  const key = await f.createKey("alice");
  const service = new SubscriptionService(f.env, {
    id: f.ids.alice,
    role: "member",
    kind: "key",
    key_id: key.key.id,
    hash: await digest(key.token),
    created_at: nowSeconds(),


  });
  const visible = await service.list("");
  assert.equal(visible.items.length, 1);
  assert(!JSON.stringify(visible).includes("sealed_token"));
  assert(!JSON.stringify(visible).includes("token_hash"));
  assert.equal((await service.list("")).items.length, 1);
  assert.equal((await service.get(sub.id)).id, sub.id);
  await f.db.prepare("UPDATE api_keys SET revoked_at=1 WHERE id=?").bind(key.key.id).run();
  await assert.rejects(() => service.list(""), { code: "revision_conflict" });
  await assert.rejects(() => service.get(sub.id), { code: "revision_conflict" });
  const session = new SubscriptionService(f.env, {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: nowSeconds(),
  });
  await f.db
    .prepare("UPDATE sessions SET revoked_at=1 WHERE member_id=?")
    .bind(f.ids.alice)
    .run();
  await assert.rejects(() => session.list(""), { code: "revision_conflict" });
  await assert.rejects(() => session.get(sub.id), {
    code: "revision_conflict",
  });
});
