import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { agentCapacitySchema,estimatedFreeAgentLimit,agentDailyBudget } from "@palsproxy/contracts";
test("Free pairing reservations are global, atomic, conservative for offline Agents, and released only by revocation", async (t) => {
  const f = await circleFixture(t);
  f.env.DEPLOYMENT_RESOURCE_PROFILE = "free";
  const create = async (who: string) => {
    const r = await f.request("/machines", who, "POST", {
      name: "Budget test",
    });
    assert.equal(r.status, 201);
    return r.json();
  };
  const a = await create("alice"),
    b = await create("bob");
  const read = async () => {
    const r = await f.request("/machines/capacity", "alice");
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
    return agentCapacitySchema.parse(await r.json());
  };
  assert.equal((await read()).recommended_max_agents, estimatedFreeAgentLimit);
 assert.equal((await read()).reference_daily_write_rows,agentDailyBudget.writes);
  const issue = (id: string, who: string) =>
    f.request(
      `/machines/${id}/enrollment`,
      who,
      "POST",
      {},
      { "If-Match": '"1"' },
    );
  for(let i=0;i<estimatedFreeAgentLimit-1;i++) {
    const m=await create("alice"); assert.equal((await issue(m.id,"alice")).status,200);
  }
  const attempts = await Promise.all([
    issue(a.id, "alice"),
    issue(b.id, "bob"),
  ]);
  assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 409]);
  const winner =
    attempts[0].status === 200
      ? { m: a, who: "alice", r: attempts[0] }
      : { m: b, who: "bob", r: attempts[1] };
  const loser = attempts[0].status === 409 ? attempts[0] : attempts[1];
  const error = await loser.json();
  assert.equal(error.error.code, "agent_capacity_exceeded");
  assert.equal((await read()).reserved_agents, estimatedFreeAgentLimit);
  assert.equal((await read()).remaining_agents, 0);
  const credential = "pm_" + "c".repeat(64),
    token = (await winner.r.json()).token;
  const enrolled = await f.request(
    "/agent/enroll",
    winner.who,
    "POST",
    { machine_token: credential },
    { Authorization: "Bearer " + token },
  );
  assert.equal(enrolled.status, 200);
  assert.equal((await read()).paired_agents, 1);
  assert.equal((await read()).remaining_agents, 0);
  const repeated = await f.request(
    "/agent/enroll",
    winner.who,
    "POST",
    { machine_token: credential },
    { Authorization: "Bearer " + token },
  );
  assert.equal(repeated.status, 200);
  assert.equal((await repeated.json()).replayed, true);
  const m = await (
    await f.request("/machines/" + winner.m.id, winner.who)
  ).json();
  assert.equal(
    (
      await f.request(
        "/machines/" + winner.m.id + "/revoke",
        winner.who,
        "POST",
        {},
        { "If-Match": `"${m.revision}"` },
      )
    ).status,
    200,
  );
  assert.equal((await read()).remaining_agents, 1);
  assert.equal((await read()).paired_agents, 0);
  f.env.DEPLOYMENT_RESOURCE_PROFILE = "paid";
  assert.equal((await read()).recommended_max_agents, null);
  assert(!JSON.stringify(await read()).includes("Budget test"));
});
