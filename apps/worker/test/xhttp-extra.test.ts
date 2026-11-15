import { projectManagedNode } from "../../../packages/subscriptions/src/managed.ts";
import { renderMihomo } from "../../../packages/subscriptions/src/render.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { circleFixture } from "./fixtures/circle.ts";
import { unseal } from "../src/crypto/secrets.ts";
import { AgentConfigService } from "../src/services/agent-configs.ts";
import { digest } from "../src/services/setup.ts";
const secret = "synthetic-extra-header-secret";
const extra = {
  headers: { Authorization: "Bearer " + secret },
  xPaddingBytes: "200-300",
  xPaddingObfsMode: true,
  xPaddingPlacement: "cookie",
  xPaddingMethod: "tokenish",
  sessionPlacement: "header",
  sessionKey: "X-Pals-Session",
  uplinkDataPlacement: "header",
  uplinkDataKey: "X-Pals-Data",
  uplinkChunkSize: 512,
  noGRPCHeader: true,
  scMaxEachPostBytes: 2048,
  scMinPostsIntervalMs: 1,
  scMaxBufferedPosts: 20,
  xmux: { maxConcurrency: 2, hMaxRequestTimes: "20-30" },
};

test("XHTTP advanced content is encrypted, hidden from ordinary metadata, retained on edit and explicitly cleared", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const machine = await (
    await f.request("/machines", "alice", "POST", {
      name: "XHTTP extra lifecycle",
    })
  ).json();
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(machine.id)
    .run();
  const settings = {
    protocol: "vless",
    listen: "127.0.0.1",
    port: 8443,
    server: "node.example.invalid",
    server_port: 443,
    server_name: "node.example.invalid",
    certificate_ref: "main",
    network: "xhttp",
    xhttp_mode: "packet-up",
    xhttp_extra: extra,
  };
  const response = await f.request(
    `/machines/${machine.id}/nodes`,
    "alice",
    "POST",
    { name: "Advanced", settings },
    { "If-Match": '"1"' },
  );
  assert.equal(response.status, 201, await response.clone().text());
  const created = await response.json();
  assert.equal(created.xhttp_extra_configured, true);
  assert.equal(created.settings.xhttp_extra, undefined);
  assert(!JSON.stringify(created).includes(secret));
  const read = async () => {
    const row = await f.db
      .prepare(
        "SELECT revision,config_ciphertext FROM node_config_versions WHERE node_id=? ORDER BY revision DESC LIMIT 1",
      )
      .bind(created.node_id)
      .first<{ revision: number; config_ciphertext: string }>();
    assert(!row!.config_ciphertext.includes(secret));
    return JSON.parse(
      await unseal(
        f.env.DATA_ENCRYPTION_KEY,
        row!.config_ciphertext,
        `node:${created.node_id}:${row!.revision}`,
      ),
    );
  };
  const before = await read();
  assert.deepEqual(before.settings.xhttp_extra, extra);
  const detail = async () => {
    const r = await f.request(
      `/machines/${machine.id}/nodes/${created.node_id}`,
      "alice",
    );
    assert.equal(r.status, 200);
    const data = await r.json();
    assert(!JSON.stringify(data).includes(secret));
    assert.equal(data.node.settings.xhttp_extra, undefined);
    return data;
  };
  const update = async (patch: Record<string, unknown>, expected = 200) => {
    const d = await detail();
    const r = await f.request(
      `/machines/${machine.id}/nodes/${created.node_id}`,
      "alice",
      "PUT",
      {
        name: "Edited",
        node_revision: d.node.revision,
        settings: { ...d.node.settings, ...patch },
      },
      { "If-Match": `"${d.machine_revision}"` },
    );
    assert.equal(r.status, expected);
    assert(!(await r.text()).includes(secret));
  };
  assert.equal((await detail()).node.xhttp_extra_configured, true);
  const token = "pm_" + "d".repeat(64);
  await f.db
    .prepare(
      "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)",
    )
    .bind(crypto.randomUUID(), machine.id, await digest(token))
    .run();
  const wire = await new AgentConfigService(f.env).read("Bearer " + token);
  assert(wire.nodes[0].settings.protocol === "vless");
  const server = wire.nodes[0].settings.xhttp_extra!;
  assert.equal(server.xPaddingMethod, "tokenish");
  assert.equal(server.headers, undefined);
  assert.equal(server.xmux, undefined);
  assert.equal(server.scMinPostsIntervalMs, undefined);
  assert.equal(server.noGRPCHeader, undefined);
  assert(!JSON.stringify(wire).includes(secret));
  const projected = projectManagedNode(
    {
      source_id: machine.id,
      node_id: created.node_id,
      machine_id: machine.id,
      revision: before.revision,
      name: "Advanced",
      config: before,
    },
    f.ids.alice,
  );
  assert(projected);
  const proxy = parse(renderMihomo([projected])).proxies[0];
  assert.equal(proxy["xhttp-opts"].headers.Authorization, "Bearer " + secret);
  assert.equal(proxy["xhttp-opts"]["uplink-data-placement"], "header");
  assert.equal(proxy["xhttp-opts"]["sc-max-buffered-posts"], undefined);
  await update({ server_port: 8443 });
  assert.deepEqual((await read()).settings.xhttp_extra, extra);
  assert.equal((await read()).members[0].password, before.members[0].password);
  const revision = (await read()).revision;
  await update({ xhttp_mode: "stream-up" }, 400);
  assert.equal((await read()).revision, revision);
  await update({ xhttp_extra: {} });
  assert.equal((await detail()).node.xhttp_extra_configured, undefined);
  assert.deepEqual((await read()).settings.xhttp_extra, {});
  assert.equal((await read()).members[0].password, before.members[0].password);
  assert.equal(
    (await f.request(`/machines/${machine.id}/nodes/${created.node_id}`, "bob"))
      .status,
    404,
  );
});

test("manual XHTTP source edits preserve hidden advanced parameters and source metadata never exposes their contents", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const input = {
    name: "Advanced source",
    kind: "manual",
    nodes: [
      {
        name: "Advanced VLESS",
        protocol: "vless",
        server: "node.example.invalid",
        port: 443,
        password: crypto.randomUUID(),
        sni: "node.example.invalid",
        network: "xhttp",
        xhttp_mode: "packet-up",
        xhttp_extra: extra,
      },
    ],
  };
  const response = await f.request("/sources", "alice", "POST", input);
  assert.equal(response.status, 201);
  const source = await response.json();
  assert(!JSON.stringify(source).includes(secret));
  let id = source.nodes[0].id;
  const privateNodes = async () => {
    const current = await (
      await f.request("/sources/" + source.id, "alice")
    ).json();
    const row = await f.db
      .prepare(
        "SELECT sealed_nodes FROM source_snapshots WHERE id=? AND source_id=?",
      )
      .bind(current.snapshot_id, source.id)
      .first<{ sealed_nodes: string }>();
    return JSON.parse(
      await unseal(
        f.env.DATA_ENCRYPTION_KEY,
        row!.sealed_nodes,
        JSON.stringify(["source", source.id, current.snapshot_id]),
      ),
    );
  };
  const view = async () => {
    const r = await f.request(`/sources/${source.id}/nodes/${id}`, "alice");
    assert.equal(r.status, 200);
    const data = await r.json();
    assert.equal(data.node.xhttp_extra, undefined);
    assert(!JSON.stringify(data).includes(secret));
    return data;
  };
  const change = async (patch: Record<string, unknown>) => {
    const current = await view(),
      impact = await (
        await f.request(`/sources/${source.id}/nodes/${id}/impact`, "alice")
      ).json();
    const r = await f.request(
      `/sources/${source.id}/nodes/${id}`,
      "alice",
      "PUT",
      {
        node: { ...current.node, ...patch },
        impact_token: impact.impact_token,
      },
      { "If-Match": `"${current.revision}"` },
    );
    assert.equal(r.status, 200, await r.clone().text());
    id = (await r.json()).node_id;
  };
  assert.equal((await view()).xhttp_extra_configured, true);
  const receipts = await f.db
    .prepare(
      "SELECT COUNT(*) AS count FROM operation_receipts WHERE response_json LIKE ?",
    )
    .bind("%" + secret + "%")
    .first<{ count: number }>();
  assert.equal(
    receipts!.count,
    0,
    "ordinary idempotency receipts must not contain advanced headers",
  );
  await change({ name: "Edited" });
  assert.deepEqual((await privateNodes())[0].xhttp_extra, extra);
  assert.equal((await privateNodes())[0].password, input.nodes[0].password);
  await change({ xhttp_extra: {} });
  assert.equal((await view()).xhttp_extra_configured, undefined);
  assert.deepEqual((await privateNodes())[0].xhttp_extra, {});
});
