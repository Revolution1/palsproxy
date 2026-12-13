import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
const bundle = {
  sdk_version: "1",
  target: "clash-meta",
  payload: {
    kind: "script",
    language: "javascript",
    source: "export default ()=>({})",
  },
};
test("recipe HTTP API supports member upload/list/version reads, rejects cross-owner access and documents required headers", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const key = await f.createKey("alice");
  const created = await f.request("/recipes", key.token, "POST", {
    name: "Private recipe",
    bundle,
  });
  assert.equal(created.status, 201);
  assert.equal(created.headers.get("cache-control"), "no-store");
  const recipe = await created.json();
  const listing = await (await f.request("/recipes", key.token)).json();
  assert.equal(listing.items[0].id, recipe.id);
  assert(!JSON.stringify(listing).includes("export default"));
  const path = "/recipes/" + recipe.id + "/versions/1";
  const read = await f.request(path, key.token);
  assert.equal(read.status, 200);
  assert.deepEqual((await read.json()).bundle, bundle);
  for (const user of ["bob", "owner"])
    assert.equal((await f.request(path, user)).status, 404);
  const other = await f.createKey("bob");
  assert.equal((await f.request(path, other.token)).status, 404);
  assert.deepEqual((await (await f.request("/recipes", other.token)).json()).items, []);
  const versionPath = "/recipes/" + recipe.id + "/versions";
  assert.equal(
    (await f.request(versionPath, key.token, "POST", bundle)).status,
    400,
  );
  const headers = { "If-Match": '"1"', "Idempotency-Key": crypto.randomUUID() };
  const appended = await f.request(
    versionPath,
    key.token,
    "POST",
    bundle,
    headers,
  );
  assert.equal(appended.status, 201);
  const second = await appended.json();
  assert.equal(second.version, 2);
  const historical = await (await f.request(path, key.token)).json();
  assert.equal(historical.version, 1);
  assert.equal(historical.latest_version, 2);
  assert.deepEqual(historical.bundle, bundle);
  assert.deepEqual(
    await (
      await f.request(versionPath, key.token, "POST", bundle, headers)
    ).json(),
    second,
  );
  assert.equal(
    (await f.request("/recipes/" + recipe.id + "/versions/01", key.token))
      .status,
    400,
  );
  await f.request("/api-keys/" + key.key.id + "/revoke", "alice", "POST", {});
  assert.equal((await f.request(path, key.token)).status, 401);
  assert.equal((await f.request(versionPath, key.token, "POST", bundle, headers)).status, 401);
  const api = await (await f.request("/openapi.json")).json();
  for (const [path, method] of [
    ["/api/v1/recipes", "post"],
    ["/api/v1/recipes/{id}/versions", "post"],
  ]) {
    const op = api.paths[path][method];
    assert.equal(op["x-required-scope"], undefined);
    assert(
      op.parameters.some((v: { name: string }) => v.name === "Idempotency-Key"),
    );
    assert(op.responses["201"]);
    assert(op.requestBody);
  }
  assert(
    api.paths["/api/v1/recipes/{id}/versions/{version}"].get.parameters.some(
      (v: { name: string }) => v.name === "version",
    ),
  );
  const caps = await (await f.request("/capabilities")).json();
  assert(caps.operations.some((v: { id: string }) => v.id === "createRecipe"));
  assert.deepEqual(caps.script_sdk_versions, []);
});
