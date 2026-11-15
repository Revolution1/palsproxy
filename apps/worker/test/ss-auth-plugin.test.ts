import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { circleFixture } from "./fixtures/circle.ts";

test("SS auth-plugin secrets never return in settings and only the same type retains a saved password", async (t) => {
  const f = await circleFixture(t),
    password = "synthetic-ss-secret",
    pluginPassword = "synthetic-shadow-secret";
  const created = await f.request("/sources", "alice", "POST", {
    name: "Auth plugin",
    kind: "manual",
    nodes: [
      {
        name: "SS",
        protocol: "ss",
        server: "node.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password,
        plugin_password: pluginPassword,
        plugin: { type: "shadow-tls", version: 3, host: "mask.invalid" },
      },
    ],
  });
  assert.equal(created.status, 201);
  const source = await created.json();
  let id = source.nodes[0].id;
  const view = async () => {
    const r = await f.request(`/sources/${source.id}/nodes/${id}`, "alice");
    assert.equal(r.status, 200);
    const text = await r.text();
    for (const secret of [password, pluginPassword, "synthetic-restls-secret"])
      assert(!text.includes(secret));
    const v = JSON.parse(text);
    assert.equal(v.node.plugin_password, undefined);
    return v;
  };
  let settings = await view();
  assert.equal(settings.plugin_password_configured, true);
  assert.equal(
    (await f.request(`/sources/${source.id}/nodes/${id}`, "bob")).status,
    404,
  );
  const update = async (node: unknown, revision: number) => {
    const impact = await (
      await f.request(`/sources/${source.id}/nodes/${id}/impact`, "alice")
    ).json();
    return f.request(
      `/sources/${source.id}/nodes/${id}`,
      "alice",
      "PUT",
      { node, impact_token: impact.impact_token },
      { "If-Match": `"${revision}"` },
    );
  };
  let result = await update({ ...settings.node, name: "Renamed" }, 1);
  assert.equal(result.status, 200);
  assert.equal((await result.json()).node_id, id);
  const subResponse = await f.request("/subscriptions", "alice", "POST", {
    name: "Auth output",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  });
  assert.equal(subResponse.status, 201);
  const sub = await subResponse.json(),
    link = await (
      await f.request(`/subscriptions/${sub.id}/link`, "alice")
    ).json();
  const proxy = async () =>
    parse(
      await (
        await f.request(
          new URL(link.url).pathname.replace("/api/v1", ""),
          "unknown",
        )
      ).text(),
    ).proxies[0];
  assert.equal((await proxy())["plugin-opts"].password, pluginPassword);
  settings = await view();
  const next = {
    ...settings.node,
    plugin: {
      type: "restls",
      host: "mask.invalid",
      version_hint: "tls13",
      restls_script: "123",
    },
  };
  result = await update(next, 2);
  assert.equal(result.status, 400);
  const error = await result.json();
  assert(
    error.error.fields.some(
      (f: any) => f.path.join(".") === "node.plugin_password",
    ),
  );
  assert.equal((await view()).revision, 2);
  result = await update(
    { ...next, plugin_password: "synthetic-restls-secret" },
    2,
  );
  assert.equal(result.status, 200);
  id = (await result.json()).node_id;
  assert.equal(
    (await proxy())["plugin-opts"].password,
    "synthetic-restls-secret",
  );
  assert.equal((await proxy()).password, password);
  settings = await view();
  assert.equal(settings.plugin_password_configured, true);
  const { plugin, ...plain } = settings.node;
  result = await update(plain, 3);
  assert.equal(result.status, 200);
  id = (await result.json()).node_id;
  settings = await view();
  assert.equal(settings.plugin_password_configured, undefined);
  assert.equal((await proxy()).plugin, undefined);
  assert.equal((await proxy()).password, password);
});
