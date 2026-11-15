import { migrationStatements } from "./fixtures/migration-statements.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import {
  issueRestoreConfirmation,
  readRestoreConfirmation,
} from "../src/services/subscription-restore-confirmation.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";

test("confirmed restore creates one new history revision and preserves links, pause and cost; changed dependencies require a fresh preview", async (t) => {
  const f = await circleFixture(t);
  const makeSource = async (name: string) =>
    await (
      await f.request("/sources", "alice", "POST", {
        name,
        kind: "manual",
        nodes: [
          {
            name,
            protocol: "ss",
            server: "example.invalid",
            port: 443,
            password: "synthetic",
            cipher: "aes-128-gcm",
          },
        ],
      })
    ).json();
  const a = await makeSource("A"),
    b = await makeSource("B");
  const input = {
    name: "Original",
    target: "clash-meta",
    inputs: [{ source_id: a.id, required: true, selector: { mode: "all" } }],
  };
  const sub = await (
      await f.request("/subscriptions", "alice", "POST", input)
    ).json(),
    path = `/subscriptions/${sub.id}`;
  const history = (await (await f.request(path + "/history", "alice")).json())
    .items[0];
  const template = await readFile(
    new URL(
      "../../../packages/subscriptions/examples/template.json",
      import.meta.url,
    ),
    "utf8",
  );
  const recipe = await (
    await f.request("/recipes", "alice", "POST", {
      name: "Current template",
      bundle: {
        sdk_version: "1",
        target: "clash-meta",
        payload: { kind: "template", format: "json", source: template },
      },
    })
  ).json();
  assert.equal(
    (
      await f.request(
        path,
        "alice",
        "PUT",
        {
          ...input,
          name: "Current",
          inputs: [{ ...input.inputs[0], source_id: b.id }],
          template: { recipe_id: recipe.id, version: 1 },
        },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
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
  const record = {
    monthly_cost: 9,
    currency: "USD",
    monthly_traffic_gb: 150,
    notes: "Keep this record",
  };
  assert.equal(
    (
      await f.request(path + "/record", "alice", "PUT", record, {
        "If-Match": '"3"',
      })
    ).status,
    200,
  );
  await f.db
    .prepare("UPDATE subscriptions SET default_link_status='paused' WHERE id=?")
    .bind(sub.id)
    .run();
  const before = await (await f.request(path, "alice")).json(),
    link = await (await f.request(path + "/link", "alice")).json();
  const root = path + "/history/" + history.id;
  const preview = async () => {
    const r = await f.request(root + "/restore-preview", "alice", "POST", {});
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };
  const receiptsBefore = (
    await f.db.prepare("SELECT * FROM operation_receipts ORDER BY id").all()
  ).results;
  const oldMigration = await readFile(
    new URL(
      "../../../packages/database/migrations/0043_subscription_links.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const sql of migrationStatements(
    oldMigration.slice(
      oldMigration.indexOf("CREATE TABLE operation_receipts_v8"),
    ),
  ))
    await f.db.prepare(sql).run();
  const migration = await readFile(
    new URL(
      "../../../packages/database/migrations/0054_subscription_restore_receipts.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const sql of migrationStatements(migration))
    await f.db.prepare(sql).run();
  assert.deepEqual(
    (await f.db.prepare("SELECT * FROM operation_receipts ORDER BY id").all())
      .results,
    receiptsBefore,
  );
  let proposed = await preview();
  assert.equal(proposed.validation.status, "valid");
  assert(proposed.preview_token);
  assert(proposed.expires_at);
  const restore = (token: string, key = crypto.randomUUID()) =>
    f.request(
      root + "/restore",
      "alice",
      "POST",
      { preview_token: token },
      { "If-Match": '"4"', "Idempotency-Key": key },
    );
  assert.equal((await restore("tampered")).status, 409);
  for (const who of ["bob", "owner"])
    assert.equal(
      (
        await f.request(
          root + "/restore",
          who,
          "POST",
          { preview_token: proposed.preview_token },
          { "If-Match": '"4"' },
        )
      ).status,
      404,
    );
  await f.db
    .prepare("UPDATE sources SET revision=revision+1 WHERE id=?")
    .bind(a.id)
    .run();
  assert.equal((await restore(proposed.preview_token)).status, 409);
  assert.deepEqual(await (await f.request(path, "alice")).json(), before);
  proposed = await preview();
  const key = crypto.randomUUID();
  const response = await restore(proposed.preview_token, key);
  assert.equal(response.status, 200, await response.clone().text());
  const restored = await response.json();
  assert.equal(restored.revision, 5);
  assert.deepEqual(
    await (await restore(proposed.preview_token, key)).json(),
    restored,
  );
  const after = await (await f.request(path, "alice")).json();
  assert.equal(after.name, input.name);
  assert.deepEqual(after.inputs, input.inputs);
  assert.equal(after.template, null);
  assert.equal(after.script, null);
  assert.equal(after.status, "paused");
  assert.equal(after.default_link_status, "paused");
  assert.deepEqual(after.record, record);
  assert.equal(
    (await (await f.request(path + "/link", "alice")).json()).url,
    link.url,
  );
  const list = await (await f.request(path + "/history", "alice")).json();
  assert.equal(list.items.length, 3);
  assert.equal(list.items[0].action, "restored");
  assert.equal(list.items[0].restored_from, history.id);
  assert.equal(list.current_configuration_revision, 5);
  assert.equal(
    await f.db.prepare("SELECT count(*) AS n FROM source_ip_issues").first("n"),
    0,
  );
  assert.equal((await restore(proposed.preview_token)).status, 409);
  await f.db
    .prepare(
      "UPDATE sources SET distribution_paused=1,revision=revision+1 WHERE id=?",
    )
    .bind(a.id)
    .run();
  const blocked = await preview();
  assert.equal(blocked.validation.status, "blocked");
  assert.equal(blocked.preview_token, null);
  assert.equal(blocked.expires_at, null);
  await f.db
    .prepare(
      "UPDATE sources SET distribution_paused=0,revision=revision+1 WHERE id=?",
    )
    .bind(a.id)
    .run();
  const policy = {
    ...f.policy,
    subscriptions: { existing_ids: [sub.id], allow_create: false },
    sources: { existing_ids: [a.id], allow_create: false },
  };
  const readonly = await f.createKey(
    "alice",
    ["subscriptions:read", "sources:read"],
    policy,
  );
  const readPreview = await (
    await f.request(root + "/restore-preview", readonly.token, "POST", {})
  ).json();
  assert.equal(
    (
      await f.request(
        root + "/restore",
        readonly.token,
        "POST",
        { preview_token: readPreview.preview_token },
        { "If-Match": '"5"' },
      )
    ).status,
    403,
  );
  const writer = await f.createKey(
    "alice",
    ["subscriptions:read", "subscriptions:write", "sources:read"],
    policy,
  );
  const writePreview = await (
    await f.request(root + "/restore-preview", writer.token, "POST", {})
  ).json();
  const writeHeaders = {
    "If-Match": '"5"',
    "Idempotency-Key": crypto.randomUUID(),
  };
  assert.equal(
    (
      await f.request(
        root + "/restore",
        writer.token,
        "POST",
        { preview_token: readPreview.preview_token },
        writeHeaders,
      )
    ).status,
    409,
  );
  const writeResult = await f.request(
    root + "/restore",
    writer.token,
    "POST",
    { preview_token: writePreview.preview_token },
    writeHeaders,
  );
  assert.equal(writeResult.status, 200, await writeResult.clone().text());
  const writeBody = await writeResult.json();
  assert.deepEqual(
    await (
      await f.request(
        root + "/restore",
        writer.token,
        "POST",
        { preview_token: writePreview.preview_token },
        writeHeaders,
      )
    ).json(),
    writeBody,
  );
  await f.db
    .prepare("UPDATE api_keys SET scopes=? WHERE id=?")
    .bind(JSON.stringify(["subscriptions:read", "sources:read"]), writer.key.id)
    .run();
  assert.equal(
    (
      await f.request(
        root + "/restore",
        writer.token,
        "POST",
        { preview_token: writePreview.preview_token },
        writeHeaders,
      )
    ).status,
    403,
  );
  const spec = await (await f.request("/openapi.json", "alice")).json();
  const operation =
    spec.paths["/api/v1/subscriptions/{id}/history/{historyId}/restore"].post;
  for (const name of ["If-Match", "Idempotency-Key", "historyId"])
    assert(
      operation.parameters.some((p: any) => p.name === name && p.required),
    );
});

test("restore confirmation expires and cannot be moved across credentials or history records", async (t) => {
  const f = await circleFixture(t);
  const p: Principal = {
    id: f.ids.alice,
    kind: "session",
    role: "member",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
  const id = crypto.randomUUID(),
    history = crypto.randomUUID();
  const issued = await issueRestoreConfirmation(
    f.env,
    p,
    id,
    history,
    1,
    "a".repeat(64),
  );
  assert.equal(
    (await readRestoreConfirmation(f.env, p, id, history, issued.preview_token))
      .revision,
    1,
  );
  await assert.rejects(
    readRestoreConfirmation(
      f.env,
      { ...p, hash: "other" },
      id,
      history,
      issued.preview_token,
    ),
    { code: "revision_conflict" },
  );
  await assert.rejects(
    readRestoreConfirmation(
      f.env,
      p,
      id,
      crypto.randomUUID(),
      issued.preview_token,
    ),
    { code: "revision_conflict" },
  );
  const real = Date.now;
  Date.now = () => new Date(issued.expires_at).getTime();
  try {
    await assert.rejects(
      readRestoreConfirmation(f.env, p, id, history, issued.preview_token),
      { code: "revision_conflict" },
    );
  } finally {
    Date.now = real;
  }
});
