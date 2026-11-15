import { SubscriptionService } from "../src/services/subscriptions.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { SubscriptionHistoryRepository } from "../src/repositories/subscription-history.ts";

test("restore preview compares saved inputs under current permissions without changing subscription or issuing credentials", async (t) => {
  const f = await circleFixture(t);
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "History source",
      kind: "manual",
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "private-preview.invalid",
          port: 443,
          password: "preview-secret-canary",
          cipher: "aes-128-gcm",
        },
      ],
    })
  ).json();
  const input = {
    name: "Original name",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  };
  const sub = await (
    await f.request("/subscriptions", "alice", "POST", input)
  ).json();
  const path = `/subscriptions/${sub.id}`;
  const history = (await (await f.request(path + "/history", "alice")).json())
    .items[0];
  assert.equal(
    (
      await f.request(
        path,
        "alice",
        "PUT",
        { ...input, name: "Current name" },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const before = await (await f.request(path, "alice")).json();
  const preview = path + "/history/" + history.id + "/restore-preview";
  const response = await f.request(preview, "alice", "POST", {});
  assert.equal(response.status, 200, await response.clone().text());
  assert.match(response.headers.get("cache-control")!, /no-store/);
  const result = await response.json();
  assert.equal(result.current_revision, 2);
  assert.equal(result.history_revision, 1);
  assert.equal(result.current.name, "Current name");
  assert.equal(result.historical.name, "Original name");
  assert.equal(result.historical.template, null);
  assert.equal(result.historical.script, null);
  assert.deepEqual(result.validation, { status: "valid", node_count: 1 });
  assert.equal(result.changes.name, true);
  assert.equal(result.changes.template, false);
  assert.deepEqual(result.changes.added, []);
  assert.equal(result.distribution_checked, false);
  assert(!JSON.stringify(result).includes("preview-secret-canary"));
  assert(!JSON.stringify(result).includes("private-preview.invalid"));
  assert.deepEqual(await (await f.request(path, "alice")).json(), before);
  assert.equal(
    await f.db.prepare("SELECT count(*) AS n FROM source_ip_issues").first("n"),
    0,
  );
  assert.equal(
    (await (await f.request(path + "/history", "alice")).json()).items.length,
    2,
  );
  for (const who of ["bob", "owner"])
    assert.equal((await f.request(preview, who, "POST", {})).status, 404);
  assert.equal(
    (await f.request(preview, "alice", "POST", { apply: true })).status,
    400,
  );
  const readonly = await f.createKey("alice", ["subscriptions:read"], {
    ...f.policy,
    subscriptions: { existing_ids: [sub.id], allow_create: false },
  });
  assert.equal(
    (await f.request(preview, readonly.token, "POST", {})).status,
    403,
  );
  const key = await f.createKey(
    "alice",
    ["subscriptions:read", "sources:read"],
    {
      ...f.policy,
      subscriptions: { existing_ids: [sub.id], allow_create: false },
      sources: { existing_ids: [source.id], allow_create: false },
    },
  );
  assert.equal((await f.request(preview, key.token, "POST", {})).status, 200);
  const writeKey = await f.createKey(
    "alice",
    ["subscriptions:read", "subscriptions:write", "sources:read"],
    {
      ...f.policy,
      subscriptions: { existing_ids: [sub.id], allow_create: false },
      sources: { existing_ids: [source.id], allow_create: false },
    },
  );
  const validate = SubscriptionService.prototype.validate;
  let revokeId = key.key.id;
  SubscriptionService.prototype.validate = async function (input) {
    const result = await validate.call(this, input);
    if (revokeId === key.key.id) {
      await f.db
        .prepare("UPDATE api_keys SET scopes=? WHERE id=?")
        .bind(
          JSON.stringify(["subscriptions:read", "subscriptions:write"]),
          revokeId,
        )
        .run();
    } else {
      await f.db
        .prepare(
          "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.sources.existing_ids',json('[]')) WHERE id=?",
        )
        .bind(revokeId)
        .run();
    }
    return result;
  };
  try {
    assert.equal((await f.request(preview, key.token, "POST", {})).status, 409);
    revokeId = writeKey.key.id;
    assert.equal(
      (
        await f.request(
          path,
          writeKey.token,
          "PUT",
          { ...input, name: "Must not save" },
          { "If-Match": '"2"' },
        )
      ).status,
      409,
    );
    assert.deepEqual(await (await f.request(path, "alice")).json(), before);
  } finally {
    SubscriptionService.prototype.validate = validate;
  }
  await f.db
    .prepare(
      "UPDATE sources SET distribution_paused=1,revision=revision+1 WHERE id=?",
    )
    .bind(source.id)
    .run();
  const blocked = await (await f.request(preview, "alice", "POST", {})).json();
  assert.deepEqual(blocked.validation, {
    status: "blocked",
    code: "subscription_required_source",
  });
  assert.deepEqual(await (await f.request(path, "alice")).json(), before);
  // Recheck authorization/configuration at the final read boundary, even after validation fails.
  const original = SubscriptionHistoryRepository.prototype.assertCurrent;
  let changed = false;
  SubscriptionHistoryRepository.prototype.assertCurrent = async function (
    p,
    id,
    revision,
    extra,
  ) {
    if (!changed && extra !== undefined) {
      changed = true;
      await f.db
        .prepare("UPDATE subscriptions SET revision=revision+1 WHERE id=?")
        .bind(sub.id)
        .run();
    }
    return original.call(this, p, id, revision, extra);
  };
  t.after(() => {
    SubscriptionHistoryRepository.prototype.assertCurrent = original;
  });
  assert.equal((await f.request(preview, "alice", "POST", {})).status, 409);
  assert.equal(changed, true);
});

test("restore diagnostics enumerate unavailable required/optional sources and fixed assets without exposing metadata", async (t) => {
  const f = await circleFixture(t);
  const { readFile } = await import("node:fs/promises");
  const sources = [];
  for (const name of ["Private A", "Private B"]) {
    const response = await f.request("/sources", "alice", "POST", {
      name, kind: "manual", nodes: [{ name: "Node", protocol: "ss", server: "diagnostic-private.invalid", port: 443, password: "diagnostic-secret", cipher: "aes-128-gcm" }],
    });
    assert.equal(response.status, 201);
    sources.push(await response.json());
  }
  const template = await readFile(new URL("../../../packages/subscriptions/examples/template.json", import.meta.url), "utf8");
  const recipe = await (await f.request("/recipes", "alice", "POST", {
    name: "Private asset", bundle: { sdk_version: "1", target: "clash-meta", payload: { kind: "template", format: "json", source: template } },
  })).json();
  const response = await f.request("/subscriptions", "alice", "POST", {
    name: "Diagnostics", target: "clash-meta", template: { recipe_id: recipe.id, version: 1 },
    inputs: sources.map((source, index) => ({ source_id: source.id, required: index === 0, selector: { mode: "all" } })),
  });
  assert.equal(response.status, 201, await response.clone().text());
  const sub = await response.json(), path = `/subscriptions/${sub.id}`;
  const history = (await (await f.request(path + "/history", "alice")).json()).items[0];
  const preview = path + `/history/${history.id}/restore-preview`;
  await f.db.prepare("UPDATE sources SET distribution_paused=1,revision=revision+1 WHERE id IN (?,?)").bind(...sources.map(s=>s.id)).run();
  await f.db.prepare("UPDATE recipes SET owner_id=(SELECT id FROM members WHERE id<>owner_id LIMIT 1) WHERE id=?").bind(recipe.id).run();
  const blockedResponse = await f.request(preview, "alice", "POST", {});
  assert.equal(blockedResponse.status, 200, await blockedResponse.clone().text());
  const blocked = await blockedResponse.json();
  assert.equal(blocked.validation.status, "blocked");
  assert.equal(blocked.preview_token, null);
  assert.deepEqual(blocked.dependency_issues, [
    ...sources.map(s=>({kind:"source", id:s.id, version:null})),
    {kind:"template", id:recipe.id, version:1},
  ]);
  for (const secret of ["Private A", "Private B", "Private asset", "diagnostic-private.invalid", "diagnostic-secret"])
    assert(!JSON.stringify(blocked).includes(secret));
  assert.equal((await (await f.request(path, "alice")).json()).revision, 1);
  assert.equal(await f.db.prepare("SELECT count(*) AS n FROM source_ip_issues").first("n"), 0);
  assert.equal((await f.request(preview, "bob", "POST", {})).status, 404);
  // Infrastructure failures must remain errors, not be misreported as user-fixable dependencies.
  await f.db.prepare("UPDATE sources SET distribution_paused=0 WHERE id=?").bind(sources[1].id).run();
  await f.db.prepare("UPDATE source_snapshots SET sealed_nodes='invalid' WHERE source_id=?").bind(sources[1].id).run();
  assert.equal((await f.request(preview, "alice", "POST", {})).status, 503);
});
