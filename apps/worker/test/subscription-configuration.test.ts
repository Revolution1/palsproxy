import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { circleFixture } from "./fixtures/circle.ts";
import { SubscriptionHistoryRepository } from "../src/repositories/subscription-history.ts";

test("generated configuration is redacted, current, read-authorized and does not reserve distribution slots", async (t) => {
  const f = await circleFixture(t);
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Config input",
      kind: "manual",
      nodes: [
        {
          name: "Safe node",
          protocol: "trojan",
          server: "private-host.invalid",
          sni: "private-sni.invalid",
          port: 54321,
          password: "NEVER-EXPOSE-PASSWORD",
        },
      ],
    })
  ).json();
  const created = await f.request("/subscriptions", "alice", "POST", {
    name: "Config",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  });
  assert.equal(created.status, 201);
  const subscription = await created.json();
  const path = `/subscriptions/${subscription.id}/configuration-preview`;
  const response = await f.request(path, "alice", "POST", {});
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const result = await response.json(),
    yaml = parse(result.yaml);
  assert.equal(result.revision, 1);
  assert.equal(result.redacted, true);
  assert.equal(result.distribution_checked, false);
  assert.equal(yaml.proxies[0].password, "REDACTED");
  assert.equal(yaml.proxies[0].server, "redacted.invalid");
  assert.equal(yaml.proxies[0].sni, "redacted.invalid");
  assert.equal(yaml.proxies[0].port, 1);
  for (const secret of [
    "private-host.invalid",
    "private-sni.invalid",
    "54321",
    "NEVER-EXPOSE-PASSWORD",
  ])
    assert(!JSON.stringify(result).includes(secret));
  assert.equal(yaml["proxy-groups"][0].proxies[0], yaml.proxies[0].name);
  assert.equal(
    await f.db.prepare("SELECT count(*) AS n FROM source_ip_issues").first("n"),
    0,
  );
  assert.deepEqual(
    await (
      await f.request(`/subscriptions/${subscription.id}`, "alice")
    ).json(),
    subscription,
  );
  for (const who of ["bob", "owner"])
    assert.equal((await f.request(path, who, "POST", {})).status, 404);
  const key = await f.createKey(
    "alice",
    ["subscriptions:read", "sources:read"],
    {
      ...f.policy,
      subscriptions: { existing_ids: [subscription.id], allow_create: false },
      sources: { existing_ids: [source.id], allow_create: false },
    },
  );
  assert.equal((await f.request(path, key.token, "POST", {})).status, 200);
  const limited = await f.createKey("alice", ["subscriptions:read"], {
    ...f.policy,
    subscriptions: { existing_ids: [subscription.id], allow_create: false },
  });
  assert.equal((await f.request(path, limited.token, "POST", {})).status, 403);
  assert.equal(
    (await f.request(path, "alice", "POST", { redacted: false })).status,
    400,
  );
  const original = SubscriptionHistoryRepository.prototype.assertCurrent;
  t.after(() => {
    SubscriptionHistoryRepository.prototype.assertCurrent = original;
  });
  SubscriptionHistoryRepository.prototype.assertCurrent = async function (
    ...args
  ) {
    await f.db
      .prepare("UPDATE subscriptions SET revision=revision+1 WHERE id=?")
      .bind(subscription.id)
      .run();
    return original.apply(this, args);
  };
  const raced = await f.request(path, "alice", "POST", {});
  assert.equal(raced.status, 409);
  assert.equal((await raced.json()).error.code, "revision_conflict");
});
