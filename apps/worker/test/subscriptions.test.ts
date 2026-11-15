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
        path + "/link/reset",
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
test("subscription API keys require explicit creation, source access and link scopes", async (t) => {
  const f = await fixture(t);
  const old = await f.createKey("alice", ["sources:read"]);
  assert.equal((await f.request("/subscriptions", old.token)).status, 403);
  const denied = await f.createKey(
    "alice",
    ["subscriptions:write", "sources:read"],
    { ...f.policy, subscriptions: { existing_ids: [], allow_create: true } },
  );
  assert.equal(
    (await f.request("/subscriptions", denied.token, "POST", f.input)).status,
    403,
  );
  const allowed = await f.createKey(
    "alice",
    ["subscriptions:read", "subscriptions:write", "sources:read"],
    {
      ...f.policy,
      subscriptions: { existing_ids: [], allow_create: true },
      sources: { existing_ids: [f.source.id], allow_create: false },
    },
  );
  const response = await f.request(
    "/subscriptions",
    allowed.token,
    "POST",
    f.input,
  );
  assert.equal(response.status, 201, await response.clone().text());
  const created = await response.json(),
    path = "/subscriptions/" + created.id;
  assert.equal((await f.request(path, allowed.token)).status, 200);
  assert.equal(
    (await (await f.request("/subscriptions", allowed.token)).json()).items
      .length,
    1,
  );
  assert.equal(
    (
      await f.request(
        path + "/link/reset",
        allowed.token,
        "POST",
        {},
        { "If-Match": '"1"' },
      )
    ).status,
    403,
  );
  const other = await f.createKey("alice", ["subscriptions:read"]);
  assert.equal((await f.request(path, other.token)).status, 403);
  assert.equal(
    (await (await f.request("/subscriptions", other.token)).json()).items
      .length,
    0,
  );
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
  await f.createKey("alice", ["sources:read"]);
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

test("subscription records are private, revision guarded and independent of configuration", async (t) => {
  const f = await fixture(t, true, true);
  const created = await (
    await f.request("/subscriptions", "alice", "POST", f.input)
  ).json();
  const path = "/subscriptions/" + created.id;
  assert.equal(created.record, null);
  const linkBefore = await (await f.request(path + "/link", "alice")).json();
  const downloadPath = new URL(linkBefore.url).pathname.replace("/api/v1", "");
  const downloaded = await f.request(downloadPath, "none");
  assert.equal(downloaded.status, 200);
  const outputBefore = await downloaded.text();
  const record = {
    monthly_cost: 0,
    currency: "USD",
    monthly_traffic_gb: 150,
    notes: "private cost note",
  };
  const headers = { "If-Match": '"1"' };
  assert.equal(
    (await f.request(path + "/record", "bob", "PUT", record, headers)).status,
    404,
  );
  assert.equal(
    (await f.request(path + "/record", "owner", "PUT", record, headers)).status,
    404,
  );
  assert.equal(
    (
      await f.request(
        path + "/record",
        "alice",
        "PUT",
        { ...record, monthly_cost: -1 },
        headers,
      )
    ).status,
    400,
  );
  assert.equal(
    (await f.request(path + "/record", "alice", "PUT", record, headers)).status,
    200,
  );
  assert.equal(
    (await f.request(path + "/record", "alice", "PUT", record, headers)).status,
    409,
  );
  let current = await (await f.request(path, "alice")).json();
  assert.deepEqual(current.record, record);
  assert.equal(current.revision, 2);
  const list = await (await f.request("/subscriptions", "alice")).json();
  assert.deepEqual(
    list.items.find((item: any) => item.id === created.id).record,
    record,
  );
  assert.equal(
    (await (await f.request(path + "/link", "alice")).json()).url,
    linkBefore.url,
  );
  assert.equal(
    await (await f.request(downloadPath, "none")).text(),
    outputBefore,
  );
  assert.equal(
    (await f.request(path, "alice", "PUT", f.input, { "If-Match": '"2"' }))
      .status,
    200,
  );
  current = await (await f.request(path, "alice")).json();
  assert.deepEqual(current.record, record);
  const key = await f.createKey("alice", ["subscriptions:write"], {
    ...f.policy,
    subscriptions: { existing_ids: [created.id], allow_create: false },
  });
  assert.equal(
    (
      await f.request(path + "/record", key.token, "PUT", null, {
        "If-Match": '"3"',
      })
    ).status,
    200,
  );
  assert.equal((await (await f.request(path, "alice")).json()).record, null);
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.subscriptions.existing_ids',json('[]')) WHERE id=?",
    )
    .bind(key.key.id)
    .run();
  assert.equal(
    (
      await f.request(path + "/record", key.token, "PUT", record, {
        "If-Match": '"4"',
      })
    ).status,
    403,
  );
  const openapi = await (await f.request("/openapi.json", "none")).json();
  assert.equal(
    openapi.paths["/api/v1/subscriptions/{id}/record"].put.operationId,
    "updateSubscriptionRecord",
  );
  assert(
    openapi.paths["/api/v1/subscriptions/{id}/record"].put.parameters.some(
      (p: any) => p.name === "If-Match" && p.required,
    ),
  );
});

test("cached subscription principals cannot return links or mutate after key grants change", async (t) => {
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
    ["record", (s: SubscriptionService) => s.setRecord(sub.id, 1, null)],
  ] as const;
  for (const revoke of ["resource", "scope"]) {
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
      const key = await f.createKey("alice", [...scopes], policy);
      const service = new SubscriptionService(f.env, {
        id: f.ids.alice,
        role: "member",
        kind: "key",
        key_id: key.key.id,
        hash: await digest(key.token),
        created_at: nowSeconds(),
        scopes: [...scopes],
        policy,
      });
      if (revoke === "resource")
        await f.db
          .prepare(
            "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.subscriptions.existing_ids',json('[]')) WHERE id=?",
          )
          .bind(key.key.id)
          .run();
      else
        await f.db
          .prepare("UPDATE api_keys SET scopes='[\"sources:read\"]' WHERE id=?")
          .bind(key.key.id)
          .run();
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

test("subscription creation rechecks current key creation permission before committing", async (t) => {
  const f = await fixture(t);
  for (const revoke of ["creation", "scope"]) {
    const scopes = ["subscriptions:write", "sources:read"] as const;
    const policy = {
      ...f.policy,
      sources: { existing_ids: [f.source.id], allow_create: false },
      subscriptions: { existing_ids: [], allow_create: true },
    };
    const key = await f.createKey("alice", [...scopes], policy);
    const service = new SubscriptionService(f.env, {
      id: f.ids.alice,
      role: "member",
      kind: "key",
      key_id: key.key.id,
      hash: await digest(key.token),
      created_at: nowSeconds(),
      scopes: [...scopes],
      policy,
    });
    const create = service.repo.create.bind(service.repo);
    service.repo.create = async (...args) => {
      if (revoke === "creation")
        await f.db
          .prepare(
            "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.subscriptions.allow_create',json('false')) WHERE id=?",
          )
          .bind(key.key.id)
          .run();
      else
        await f.db
          .prepare("UPDATE api_keys SET scopes='[\"sources:read\"]' WHERE id=?")
          .bind(key.key.id)
          .run();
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

test("subscription list and detail use current credential and resource permissions", async (t) => {
  const f = await fixture(t);
  const sub = await (
    await f.request("/subscriptions", "alice", "POST", f.input)
  ).json();
  const policy = {
    ...f.policy,
    sources: {existing_ids:[],allow_create:false},
    subscriptions: { existing_ids: [sub.id], allow_create: false },
  };
  const key = await f.createKey("alice", ["subscriptions:read"], policy);
  const service = new SubscriptionService(f.env, {
    id: f.ids.alice,
    role: "member",
    kind: "key",
    key_id: key.key.id,
    hash: await digest(key.token),
    created_at: nowSeconds(),
    scopes: ["subscriptions:read"],
    policy,
  });
  const visible = await service.list("");
  assert.equal(visible.items.length, 1);
  assert(!JSON.stringify(visible).includes("sealed_token"));
  assert(!JSON.stringify(visible).includes("token_hash"));
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.subscriptions.existing_ids',json('[]')) WHERE id=?",
    )
    .bind(key.key.id)
    .run();
  assert.equal((await service.list("")).items.length, 0);
  await assert.rejects(() => service.get(sub.id), {
    code: "revision_conflict",
  });
  await f.db
    .prepare("UPDATE api_keys SET scopes='[]' WHERE id=?")
    .bind(key.key.id)
    .run();
  await assert.rejects(() => service.list(""), { code: "revision_conflict" });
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
