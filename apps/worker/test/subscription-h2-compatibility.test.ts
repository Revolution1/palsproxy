import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";

test("H2 compatibility fails safely on create and historical preview/full/download, while sing-box stays available", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const sourceResponse = await f.request("/sources", "alice", "POST", {
    name: "H2 compatibility",
    kind: "manual",
    nodes: [
      {
        name: "H2",
        protocol: "vless",
        server: "synthetic-private.invalid",
        port: 443,
        password: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        network: "h2",
        security: "tls",
        sni: "synthetic-private.invalid",
      },
    ],
  });
  assert.equal(sourceResponse.status, 201, await sourceResponse.clone().text());
  const source = await sourceResponse.json(),
    input = {
      name: "H2 subscription",
      target: "clash-meta",
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
    };
  const rejected = await f.request("/subscriptions", "alice", "POST", input);
  assert.equal(rejected.status, 409);
  assert.equal(
    (await rejected.json()).error.code,
    "mihomo_h2_vless_unavailable",
  );
  const response = await f.request("/subscriptions", "alice", "POST", {
    ...input,
    target: "sing-box",
  });
  assert.equal(response.status, 201, await response.clone().text());
  const sub = await response.json();
  const preview = await f.request(
    `/subscriptions/${sub.id}/configuration-preview`,
    "alice",
    "POST",
    {},
  );
  assert.equal(preview.status, 200, await preview.clone().text());
  const link = await (
    await f.request(`/subscriptions/${sub.id}/link`, "alice")
  ).json();
  // Preserve an existing subscription from before this compatibility guard was introduced.
  await f.db
    .prepare("UPDATE subscriptions SET target='clash-meta' WHERE id=?")
    .bind(sub.id)
    .run();
  for (const suffix of ["configuration-preview", "configuration"]) {
    const r = await f.request(
      `/subscriptions/${sub.id}/${suffix}`,
      "alice",
      "POST",
      {},
    );
    assert.equal(r.status, 409, await r.clone().text());
    const body = await r.json();
    assert.equal(body.error.code, "mihomo_h2_vless_unavailable");
    assert(!JSON.stringify(body).includes("synthetic-private.invalid"));
    assert(!JSON.stringify(body).includes("aaaaaaaa-aaaa"));
  }
  const downloaded = await f.dispatch(link.url, { method: "GET", headers: {} });
  assert.equal(downloaded.status, 409, await downloaded.clone().text());
  assert.equal(
    (await downloaded.json()).error.code,
    "mihomo_h2_vless_unavailable",
  );
  assert.equal(
    (await (await f.request(`/subscriptions/${sub.id}`, "alice")).json())
      .revision,
    1,
  );
});
