import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { scheduled } from "../src/scheduled.ts";
import { backgroundCrons } from "../src/domain/background-schedule.ts";

test("existing background DO executes the same isolated script and produces the filtered subscription", async (t) => {
  const f = await circleFixture(t, {
    backgroundRuntime: true,
    scriptExecution: true,
  });
  const create = async (path: string, input: unknown) => {
    const r = await f.request(path, "alice", "POST", input);
    assert.equal(r.status, 201, await r.clone().text());
    return r.json();
  };
  const source = await create("/sources", {
    name: "Script background source",
    kind: "manual",
    nodes: ["Tokyo", "Paris"].map((name, i) => ({
      name,
      protocol: "trojan",
      server: "synthetic.invalid",
      sni: "synthetic.invalid",
      port: 443 + i,
      password: "synthetic-background-password",
    })),
  });
  const script = await create("/builtin-recipes/name-filter/copies", {
    name: "Filter",
    version: 1,
  });
  const template = await create("/builtin-recipes/script-layout/copies", {
    name: "Layout",
    version: 1,
  });
  const sub = await create("/subscriptions", {
    name: "Scheduled script",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
    script: { recipe_id: script.id, version: 1, params: { keyword: "Tokyo" } },
    template: { recipe_id: template.id, version: 1 },
  });
  const path = `/subscriptions/${sub.id}/generations`;
  assert.equal(
    (await (await f.request(path, "alice")).json()).status,
    "pending",
  );
  // Simulate a durable manual request whose immediate dispatch was interrupted.
  await f.db.prepare("INSERT INTO subscription_generation_state(requested_at,requested_revision,subscription_id) VALUES(?,1,?) ON CONFLICT(subscription_id) DO UPDATE SET requested_at=excluded.requested_at,requested_revision=1")
    .bind(new Date().toISOString(), sub.id).run();
  await scheduled(
    { cron: backgroundCrons.subscriptions, scheduledTime: 0 } as any,
    f.env,
  );
  const history = await (await f.request(path, "alice")).json();
  assert.equal(history.status, "succeeded", JSON.stringify(history));
  assert.equal(history.items[0].node_count, 1);
  const link = await (
    await f.request(`/subscriptions/${sub.id}/link`, "alice")
  ).json();
  const response = await f.dispatch(link.url, { method: "GET", headers: {} });
  assert.equal(response.status, 200);
  const output = await response.text();
  assert(output.includes("Tokyo"));
  assert(!output.includes("Paris"));
});
