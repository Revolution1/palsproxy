import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { SourceUsageRepository } from "../src/repositories/source-usage.ts";
import { SubscriptionConfigurationService } from "../src/services/subscription-configuration.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";

test("full configuration uses secret authority, current principal guards and shared IP admission", async (t) => {
  const f = await circleFixture(t);
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Full config",
      kind: "manual",
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "credential.invalid",
          port: 443,
          password: "full-secret-canary",
          cipher: "aes-128-gcm",
        },
      ],
    })
  ).json();
  const sub = await (
    await f.request("/subscriptions", "alice", "POST", {
      name: "Full",
      target: "clash-meta",
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
    })
  ).json();
  const path = `/subscriptions/${sub.id}/configuration`;
  const policy = {
    ...f.policy,
    subscriptions: { existing_ids: [sub.id], allow_create: false },
  };
  const read = await f.createKey("alice", ["subscriptions:read"], policy);
  const secret = await f.createKey("alice", ["subscriptions:links"], policy);
  assert.equal((await f.request(path, read.token, "POST", {})).status, 403);
  for (const who of ["owner", "bob"])
    assert.equal((await f.request(path, who, "POST", {})).status, 404);
  const allowed = await f.request(path, secret.token, "POST", {});
  assert.equal(allowed.status, 200, await allowed.clone().text());
  assert(allowed.headers.get("Cache-Control")?.includes("no-store"));
  const full = await allowed.json();
  assert.equal(full.redacted, false);
  assert.equal(full.distribution_checked, true);
  assert(full.yaml.includes("full-secret-canary"));
  assert(full.yaml.includes("credential.invalid"));
  assert(!JSON.stringify(full).includes("ps_"));
  const count = () =>
    f.db
      .prepare(
        "SELECT distribution_count FROM source_usage_summaries WHERE source_id=? AND member_id=?",
      )
      .bind(source.id, f.ids.alice)
      .first("distribution_count");
  assert.equal(await count(), 1);
  const original = SourceUsageRepository.prototype.recordDistribution;
  t.after(() => {
    SourceUsageRepository.prototype.recordDistribution = original;
  });
  SourceUsageRepository.prototype.recordDistribution = async function (
    ...args
  ) {
    await f.db
      .prepare("UPDATE api_keys SET scopes='[]' WHERE id=?")
      .bind(secret.key.id)
      .run();
    return original.apply(this, args);
  };
  const revoked = await f.request(path, secret.token, "POST", {});
  assert.equal(revoked.status, 409);
  assert(!(await revoked.text()).includes("full-secret-canary"));
  assert.equal(await count(), 1);
  SourceUsageRepository.prototype.recordDistribution = original;
  assert.equal(
    (
      await f.request(
        `/sources/${source.id}/distribution`,
        "alice",
        "PUT",
        { enabled: true, max_unique_ips: 1, window_seconds: 21600 },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
  const service = new SubscriptionConfigurationService(f.env, p);
  assert.equal(
    (await service.full(sub.id, "192.0.2.1")).distribution_checked,
    true,
  );
  await assert.rejects(() => service.full(sub.id, "192.0.2.2"), {
    code: "subscription_required_source",
  });
  const spoof = await f.request(
    path,
    "alice",
    "POST",
    {},
    { "CF-Connecting-IP": "192.0.2.1", "X-Forwarded-For": "192.0.2.1" },
  );
  assert.equal(spoof.status, 409);
  assert(!(await spoof.text()).includes("full-secret-canary"));
  assert.equal(await count(), 2);
  assert.equal(
    (
      await f.request(
        `/subscriptions/${sub.id}/status`,
        "alice",
        "PUT",
        { status: "paused" },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  await assert.rejects(() => service.full(sub.id, "192.0.2.1"), {
    code: "not_found",
  });
});
