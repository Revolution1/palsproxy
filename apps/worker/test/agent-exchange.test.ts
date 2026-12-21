import test from "node:test";
import assert from "node:assert/strict";
import { agentTelemetrySchema } from "@palsproxy/contracts";
import { observeRollout } from "../src/services/agent-rollout.ts";
import { AgentConfigRepository } from "../src/repositories/agent-configs.ts";
import { AgentConfigService } from "../src/services/agent-configs.ts";
import { AgentExchangeService } from "../src/services/agent-exchange.ts";
import { fixture } from "./fixtures/certificate-task.ts";
test("a revision change during exchange supersedes only the old presence", async (t) => {
  const { f, token, machine } = await fixture(t);
  const authorization = "Bearer " + token;
  const before = await new AgentConfigService(f.env).readForExchange(
    authorization,
  );
  const sample = {
    boot_id: crypto.randomUUID(),
    sequence: 1,
    sampled_at: new Date().toISOString(),
    applied_revision: before.revision,
  };
  const observation = {
    heartbeat: { ...sample, agent_version: "contract", core_state: "running" },
    presence: {
      ...sample,
      coverage: "core_excludes_loopback",
      nodes: before.nodes.map((node) => ({
        node_id: node.node_id,
        revision: node.revision,
        members: Object.keys(node.access_owners!).map((member_id) => ({
          member_id,
          active_ips: 0,
        })),
      })),
    },
  };
  const exchange = new AgentExchangeService(f.env);
  const lookups = t.mock.method(AgentConfigRepository.prototype, "machineIdentity");
  await exchange.receive(authorization, {
    heartbeat: { ...observation.heartbeat, boot_id: crypto.randomUUID() },
  });
  assert.equal(lookups.mock.callCount(), 0, "exchange reuses the admitted machine");
  await assert.rejects(
    exchange.receive(authorization, {
      ...observation,
      presence: { ...observation.presence, nodes: [] },
    }),
    { code: "presence_conflict" },
  );
  t.mock.method(
    AgentConfigService.prototype,
    "readForExchange",
    async () => {
      await f.db
        .prepare(
          "UPDATE machines SET desired_revision=desired_revision+1 WHERE id=?",
        )
        .bind(machine)
        .run();
      return before;
    },
    { times: 1 },
  );
  const beforeRetry = lookups.mock.callCount();
  const reply = await exchange.receive(authorization, observation);
  assert.equal(lookups.mock.callCount(), beforeRetry + 1, "a conflict forces fresh authorization");
  assert.equal(reply.presence_status, "configuration_changed");
  assert.equal(reply.configuration.revision, before.revision + 1);
  assert.equal(
    await f.db
      .prepare("SELECT count(*) AS n FROM machine_presence_runtime")
      .first("n"),
    0,
  );
});

test("Worker exchange returns current configuration without acknowledging an older applied presence", async (t) => {
  const x = await fixture(t, true, { backgroundRuntime:true, bundledAgentVersion: "0.1.0-rc.3" }),
    f = x.f,
    auth = { Authorization: "Bearer " + x.token };
  const configuration = await (
    await f.request("/agent/configuration", "unknown", "GET", undefined, auth)
  ).json();
  const heartbeat = {
    boot_id: crypto.randomUUID(),
    sequence: 1,
    sampled_at: new Date().toISOString(),
    agent_version: "0.1.0-rc.1",
    auto_update: true,
    last_update: { at: 1793404800, code: "update_rolled_back", version: "0.1.0-rc.2" },
    logs: [{ at: 1793404800, code: "sync_retry", status: 503 }],
    applied_revision: configuration.revision,
    core_state: "running",
  };
  const presence = {
    boot_id: heartbeat.boot_id,
    sequence: 1,
    sampled_at: heartbeat.sampled_at,
    applied_revision: heartbeat.applied_revision,
    coverage: "core_excludes_loopback",
    nodes: configuration.nodes.map((n: any) => ({
      node_id: n.node_id,
      revision: n.revision,
      members: Object.keys(n.access_owners).map(member_id => ({
        member_id,
        active_ips: 0,
      })),
    })),
  };
  const send = (h = heartbeat, p: any = presence) =>
    f.request(
      "/agent/exchange",
      "unknown",
      "POST",
      { heartbeat: h, presence: p },
      auth,
    );
  assert.equal(
    (await send(heartbeat, { ...presence, sequence: 9 })).status,
    400,
  );
  assert.equal(
    await f.db
      .prepare("SELECT count(*) n FROM machine_heartbeat_journal")
      .first("n"),
    0,
  );
  const r = await send();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("Cache-Control"), "no-store");
  assert.equal(r.headers.get("PalsProxy-Agent-Version"), "0.1.0-rc.3");
  const reply = await r.json();
  assert.equal(reply.presence_status, "accepted");
  assert.equal(reply.configuration.revision, configuration.revision);
  // A coordinator can already hold a grant for this server when a new
  // Worker starts serving. Never forward it during asset propagation.
  const input = agentTelemetrySchema.parse({ heartbeat, presence });
  const hintAfter = async (elapsed: number) => {
    const result = await observeRollout(
      { ...f.env, PP_VERSION: { timestamp: new Date(Date.now() - elapsed).toISOString() } },
      input.heartbeat, input.presence, reply, false,
    );
    return result?.grant;
  };
  assert.equal(await hintAfter(30_000), undefined);
  assert.equal(await hintAfter(121_000), "0.1.0-rc.3");
  const path = "/machines/" + x.machine;
  const detail = (await (await f.request(path, "alice")).json()).heartbeat;
  assert.deepEqual(detail.logs, heartbeat.logs);
  assert.deepEqual(await (await f.request(path+"/rollout","alice")).json(),{state:"offered",target:"0.1.0-rc.3"});
  assert.equal((await f.request(path+"/rollout","bob")).status,404);
  const candidate="PalsProxy-Update-Candidate";
  const preflight=async(version:string)=>(await f.request("/agent/control-snapshot","unknown","GET",undefined,{...auth,[candidate]:version})).headers.get(candidate);
  assert.equal(await preflight("0.1.0-rc.4"),null);
  assert.equal(await preflight("0.1.0-rc.3"),"0.1.0-rc.3");
  assert.equal(await preflight("0.1.0-rc.3"),null);
  assert.deepEqual(detail.last_update, heartbeat.last_update);
  assert.equal((await send({ ...heartbeat, last_update: { ...heartbeat.last_update, version: "invalid" } })).status, 400);
  for (const reader of ["bob", "owner"]) {
    assert.equal((await f.request(path, reader)).status, 404);
  }
  assert.equal((await send({ ...heartbeat, logs: [{ ...heartbeat.logs[0], code: "private data" }] })).status, 400);
  const duplicate = await send();
  assert.equal(duplicate.headers.get("PalsProxy-Agent-Version"), null);
  assert.equal((await duplicate.json()).presence_status, "ignored");
  const previewBody = {
    sharing: { visibility: "private", groups: [], excluded_member_ids: [] },
    distribution: null,
  };
  const pre = await f.request(
    `/sources/${x.machine}/sharing/preview`,
    "alice",
    "POST",
    previewBody,
  );
  assert.equal(pre.status, 200);
  const v = await pre.json();
  assert.equal(
    (
      await f.request(
        `/sources/${x.machine}/sharing`,
        "alice",
        "PUT",
        { ...previewBody, preview_token: v.preview_token },
        { "If-Match": `"${v.revision}"` },
      )
    ).status,
    200,
  );
  const h2 = {
      ...heartbeat,
      sequence: 2,
      sampled_at: new Date().toISOString(),
    },
    p2 = { ...presence, sequence: 2, sampled_at: h2.sampled_at };
  const changed = await send(h2, p2);
  assert.equal(changed.status, 200);
  const c = await changed.json();
  assert.equal(c.presence_status, "configuration_changed");
  assert.ok(c.configuration.revision > heartbeat.applied_revision);
  assert.equal(Object.keys(c.configuration.nodes[0].access_owners).length, 1);
  assert.deepEqual(c.configuration.nodes[0].members, []);
  assert.equal(
    await f.db
      .prepare("SELECT sequence FROM machine_presence_runtime WHERE machine_id=?")
      .bind(x.machine)
      .first("sequence"),
    1,
  );
  const observed=await(await f.request(`/machines/${x.machine}/presence`,'alice')).json();
  assert.equal(observed.state,'unavailable');
  const current = {
    ...h2,
    sequence: 3,
    applied_revision: c.configuration.revision,
    sampled_at: new Date().toISOString(),
  };
  const actual = {
    ...p2,
    sequence: 3,
    applied_revision: current.applied_revision,
    sampled_at: current.sampled_at,
    nodes: c.configuration.nodes.map((n: any) => ({
      node_id: n.node_id,
      revision: n.revision,
      members: Object.keys(n.access_owners).map(member_id => ({
        member_id,
        active_ips: 0,
      })),
    })),
  };
  assert.equal(
    (await (await send(current, actual)).json()).presence_status,
    "accepted",
  );
  await f.db
    .prepare("UPDATE machine_credentials SET revoked_at=1 WHERE token_hash=?")
    .bind(x.hash)
    .run();
  assert.equal(
    (await send({ ...current, sequence: 4 }, { ...actual, sequence: 4 }))
      .status,
    401,
  );
  const spec = await (await f.request("/openapi.json")).json();
  assert.equal(
    spec.paths["/api/v1/agent/exchange"].post.responses["200"].headers["PalsProxy-Agent-Version"].schema.type,
    "string",
  );
  assert.equal(
    spec.paths["/api/v1/agent/exchange"].post.operationId,
    "exchangeAgentControl",
  );
});
