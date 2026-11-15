import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { outputInputsSchema } from "@palsproxy/contracts";

test("source aliases survive preview, saved configuration and download without changing authorization", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Alias source",
      kind: "manual",
      nodes: [
        {
          name: "Tokyo",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic",
        },
      ],
    })
  ).json();
  const asset = await (
    await f.request("/recipes", "alice", "POST", {
      name: "Alias template",
      bundle: {
        sdk_version: "1",
        target: "clash-meta",
        payload: {
          kind: "template",
          format: "json",
          source: JSON.stringify({
            schema_version: 1,
            groups: [
              {
                id: "main",
                name: "Main",
                type: "select",
                members: [{ kind: "nodes", source_alias: "daily" }],
              },
            ],
            rules: [{ type: "MATCH", policy: { kind: "group", id: "main" } }],
          }),
        },
      },
    })
  ).json();
  const inputs = [
    {
      source_id: source.id,
      source_alias: "daily",
      required: true,
      selector: { mode: "all" },
    },
  ];
  assert.equal(
    outputInputsSchema.safeParse([
      ...inputs,
      { ...inputs[0], source_id: crypto.randomUUID() },
    ]).success,
    false,
  );
  const preview = await f.request(
    `/recipes/${asset.id}/versions/1/preview`,
    "alice",
    "POST",
    { inputs },
  );
  assert.equal(preview.status, 200);
  assert.equal((await preview.json()).nodes[0].source_alias, "daily");
  const created = await f.request("/subscriptions", "alice", "POST", {
    name: "Daily",
    target: "clash-meta",
    inputs,
    template: { recipe_id: asset.id, version: 1 },
  });
  assert.equal(created.status, 201);
  const subscription = await created.json();
  const saved = await (
    await f.request("/subscriptions/" + subscription.id, "alice")
  ).json();
  assert.equal(saved.inputs[0].source_alias, "daily");
  const link = await (
    await f.request("/subscriptions/" + subscription.id + "/link", "alice")
  ).json();
  assert.equal(
    (await f.request(new URL(link.url).pathname.replace("/api/v1", ""), "none"))
      .status,
    200,
  );
  const history = await (
    await f.request("/subscriptions/" + subscription.id + "/history", "alice")
  ).json();
  const detail = await (
    await f.request(
      "/subscriptions/" + subscription.id + "/history/" + history.items[0].id,
      "alice",
    )
  ).json();
  assert.equal(detail.input.inputs[0].source_alias, "daily");
  const copyResponse = await f.request(
    `/subscriptions/${subscription.id}/clone`,
    "alice",
    "POST",
    { name: "Alias copy" },
    { "If-Match": '"1"', "Idempotency-Key": crypto.randomUUID() },
  );
  assert.equal(copyResponse.status, 201, await copyResponse.clone().text());
  const copy = await copyResponse.json();
  const copied = await (
    await f.request("/subscriptions/" + copy.id, "alice")
  ).json();
  assert.equal(copied.inputs[0].source_alias, "daily");
  const copyLink = await (
    await f.request("/subscriptions/" + copy.id + "/link", "alice")
  ).json();
  assert.notEqual(copyLink.url, link.url);
  // Removing the named template permits changing the alias. Restoring the old
  // snapshot must restore both the binding and the selected template together.
  const update = await f.request(
    "/subscriptions/" + subscription.id,
    "alice",
    "PUT",
    {
      name: "Changed",
      target: "clash-meta",
      inputs: [{ ...inputs[0], source_alias: "work" }],
      template: null,
    },
    { "If-Match": '"1"' },
  );
  assert.equal(update.status, 200, await update.clone().text());
  const root = `/subscriptions/${subscription.id}/history/${history.items[0].id}`;
  const proposed = await f.request(
    root + "/restore-preview",
    "alice",
    "POST",
    {},
  );
  assert.equal(proposed.status, 200, await proposed.clone().text());
  const proposal = await proposed.json();
  assert.equal(proposal.validation.status, "valid");
  const restored = await f.request(
    root + "/restore",
    "alice",
    "POST",
    { preview_token: proposal.preview_token },
    { "If-Match": '"2"', "Idempotency-Key": crypto.randomUUID() },
  );
  assert.equal(restored.status, 200, await restored.clone().text());
  const final = await (
    await f.request("/subscriptions/" + subscription.id, "alice")
  ).json();
  assert.equal(final.inputs[0].source_alias, "daily");
  assert.equal(final.template.recipe_id, asset.id);
  assert.equal(
    (
      await (
        await f.request("/subscriptions/" + subscription.id + "/link", "alice")
      ).json()
    ).url,
    link.url,
  );
  assert.equal(
    (await f.request(new URL(link.url).pathname.replace("/api/v1", ""), "none"))
      .status,
    200,
  );
  assert.equal(
    (
      await f.request(
        `/recipes/${asset.id}/versions/1/preview`,
        "alice",
        "POST",
        { inputs: [{ ...inputs[0], source_alias: "other" }] },
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await f.request(
        `/recipes/${asset.id}/versions/1/preview`,
        "bob",
        "POST",
        { inputs },
      )
    ).status,
    404,
  );
});
