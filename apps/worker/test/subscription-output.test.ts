import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import {
  SubscriptionOutput,
  type OutputInputs,
} from "../src/services/subscription-output.ts";
import { digest } from "../src/services/setup.ts";
import { nowSeconds } from "../src/services/auth.ts";
import type { Principal } from "../src/services/principal.ts";
import { compileStoredRecipe } from "../src/services/recipe-compiler.ts";
import { parseSubscription } from "@palsproxy/subscriptions/import";
async function fixture(t: any) {
  const f = await circleFixture(t);
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: nowSeconds(),
  };
  const output = new SubscriptionOutput(f.env, p);
  const create = async (name: string, actor = "alice") => {
    const r = await f.request("/sources", actor, "POST", {
      name,
      kind: "manual",
      nodes: [
        {
          name,
          protocol: "ss",
          server: "edge.example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic-" + name,
        },
      ],
    });
    assert.equal(r.status, 201);
    return r.json();
  };
  return { ...f, p, output, create };
}
const choose = (id: string, required = false): OutputInputs[number] => ({
  source_id: id,
  required,
  selector: { mode: "all" },
});
test("real encrypted sources feed generation; a full account is omitted without leaking its credentials or changing the proxy fallback", async (t) => {
  const f = await fixture(t),
    limited = await f.create("limited"),
    free = await f.create("free");
  assert.equal(
    (
      await f.request(
        "/sources/" + limited.id + "/distribution",
        "alice",
        "PUT",
        { enabled: true, max_unique_ips: 1, window_seconds: 21600 },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const inputs = [choose(limited.id), choose(free.id)];
  const first = await f.output.generate(inputs, "192.0.2.1");
  assert.equal(parseSubscription(first.text).nodes.length, 2);
  const second = await f.output.generate(inputs, "192.0.2.2");
  assert.equal(second.node_count, 1);
  assert.equal(
    parseSubscription(second.text).nodes[0].password,
    "synthetic-free",
  );
  assert.ok(!second.text.includes("synthetic-limited"));
  const routes = (text: string) => text.slice(text.indexOf("\nrules:"));
  assert.deepEqual(routes(second.text), routes(first.text));
  assert.match(routes(second.text), /MATCH,PalsProxy\s*$/);
  assert.doesNotMatch(second.text, /MATCH,DIRECT/);
  assert.deepEqual(second.omitted, [
    { source_id: limited.id, reason: "ip_limit" },
  ]);
  await assert.rejects(
    () =>
      f.output.generate(
        [choose(limited.id, true), choose(free.id)],
        "192.0.2.3",
      ),
    { code: "subscription_required_source" },
  );
  await assert.rejects(
    () => f.output.generate([choose(limited.id)], "192.0.2.4"),
    { code: "subscription_empty" },
  );
});
test("private inaccessible sources and removed fixed nodes are never silently substituted", async (t) => {
  const f = await fixture(t),
    own = await f.create("own"),
    privateBob = await f.create("bob-secret", "bob");
  const result = await f.output.generate(
    [choose(own.id), choose(privateBob.id)],
    undefined,
  );
  assert.equal(result.node_count, 1);
  assert.ok(!result.text.includes("bob-secret"));
  await assert.rejects(
    () =>
      f.output.generate(
        [choose(own.id), choose(privateBob.id, true)],
        undefined,
      ),
    { code: "subscription_required_source" },
  );
  const fixed: OutputInputs = [
    {
      source_id: own.id,
      required: true,
      selector: { mode: "fixed", node_ids: [own.nodes[0].id] },
    },
  ];
  assert.equal((await f.output.generate(fixed, undefined)).node_count, 1);
  assert.equal(
    (
      await f.request(
        "/sources/" + own.id + "/nodes",
        "alice",
        "PUT",
        {
          nodes: [
            {
              name: "rotated",
              protocol: "ss",
              server: "edge.example.invalid",
              port: 443,
              cipher: "aes-128-gcm",
              password: "rotated-secret",
            },
          ],
        },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  await assert.rejects(() => f.output.generate(fixed, undefined), {
    code: "subscription_required_source",
  });
  assert.equal(
    parseSubscription(
      (await f.output.generate([choose(own.id)], undefined)).text,
    ).nodes[0].password,
    "rotated-secret",
  );
});
test("source mutation after decryption aborts the entire output at atomic admission", async (t) => {
  const f = await fixture(t),
    s = await f.create("race");
  const reserve = f.output.admission.reserve.bind(f.output.admission);
  t.mock.method(
    f.output.admission,
    "reserve",
    async (...args: Parameters<typeof reserve>) => {
      assert.equal(
        (
          await f.request(
            "/sources/" + s.id,
            "alice",
            "PATCH",
            {
              name: s.name,
              sharing: s.sharing,
              record: s.record,
              status: "archived",
            },
            { "If-Match": '"1"' },
          )
        ).status,
        200,
      );
      return reserve(...args);
    },
  );
  await assert.rejects(() => f.output.generate([choose(s.id)], "192.0.2.1"), {
    code: "revision_conflict",
  });
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) n FROM source_ip_issues").first())!.n,
    0,
  );
});

test("label changes after rule selection reject stale output before allocating IP slots", async (t) => {
  const f = await fixture(t);
  const source = await f.create("Label race");
  const path = `/sources/${source.id}/nodes/${source.nodes[0].id}/metadata`;
  assert.equal(
    (
      await f.request(
        path,
        "alice",
        "PUT",
        { region: "JP", tags: ["fast"] },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const inputs: OutputInputs = [
    {
      source_id: source.id,
      required: true,
      selector: {
        mode: "rules",
        name_contains: "",
        protocols: [],
        regions: ["JP"],
        tags: ["fast"],
      },
    },
  ];
  const reserve = f.output.admission.reserve.bind(f.output.admission);
  t.mock.method(
    f.output.admission,
    "reserve",
    async (...args: Parameters<typeof reserve>) => {
      assert.equal(
        (
          await f.request(
            path,
            "alice",
            "PUT",
            { region: "US", tags: [] },
            { "If-Match": '"2"' },
          )
        ).status,
        200,
      );
      return reserve(...args);
    },
  );
  await assert.rejects(() => f.output.generate(inputs, "192.0.2.9"), {
    code: "revision_conflict",
  });
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) n FROM source_ip_issues").first())!.n,
    0,
  );
  // A fresh request must evaluate the new labels rather than reuse the old match.
  await assert.rejects(() => f.output.generate(inputs, "192.0.2.9"), {
    code: "subscription_required_source",
  });
});

test("only deterministic recipes reuse a render and admission changes force a fresh plan", async (t) => {
  const f = await fixture(t);
  const inputs = [choose((await f.create("first")).id), choose((await f.create("second")).id)];
  const policy = { kind: "group", id: "daily" } as const;
  const calls: number[] = [];
  const generate = (deterministic: boolean) => f.output.generate(inputs, "192.0.2.1", false, undefined, {
    deterministic,
    compile(nodes, sets) {
      calls.push(nodes.length);
      return compileStoredRecipe(f.env, undefined, nodes, undefined, {}, {}, {
        target: "clash-meta", inputs, sets,
        custom: {
          groups: [{ id: "daily", name: "Daily", type: "select", members: [{ kind: "nodes" }] }],
          rules: [{ type: "MATCH", policy }],
        },
      });
    },
  });
  const first = await generate(true);
  assert.deepEqual(calls.splice(0), [2]);
  assert.equal((await generate(false)).text, first.text);
  assert.deepEqual(calls.splice(0), [2, 2]);
  const reserve = f.output.admission.reserve.bind(f.output.admission);
  t.mock.method(f.output.admission, "reserve", async (...args: Parameters<typeof reserve>) => ({
    ...await reserve(...args), accepted_ids: [inputs[1].source_id],
  }));
  const clipped = await generate(true);
  assert.deepEqual(calls, [2, 1]);
  assert.equal(clipped.node_count, 1);
  assert.doesNotMatch(clipped.text, /synthetic-first/);
});
