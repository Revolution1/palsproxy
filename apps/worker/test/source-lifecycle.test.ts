import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { circleFixture } from "./fixtures/circle.ts";
import {
  sourceSchema,
  sourceImpactSchema,
  type SourceLifecycleAction,
} from "@palsproxy/contracts";
import { SourceLifecycleService } from "../src/services/source-lifecycle.ts";
import { SourceService } from "../src/services/sources.ts";
import { SourceFetcher } from "../src/adapters/source-fetch.ts";
import { SubscriptionOutput } from "../src/services/subscription-output.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { NodeConfigService } from "../src/services/node-configs.ts";
import { AgentConfigService } from "../src/services/agent-configs.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";

type Fixture = Awaited<ReturnType<typeof circleFixture>>;
const manual = {
  name: "Lifecycle",
  kind: "manual",
  sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
  nodes: [
    {
      name: "One",
      protocol: "ss",
      server: "edge.example.invalid",
      port: 443,
      password: "synthetic-lifecycle",
      cipher: "aes-128-gcm",
    },
  ],
};
test("paused or deleted optional sources are pruned while other authorized nodes keep the link usable", async (t) => {
  const f = await circleFixture(t, {
      runtime: true,
      origin: "http://127.0.0.1:8788",
      ipMode: "local",
    }),
    a = await create(f);
  const b = await create(f, {
    ...manual,
    name: "Remaining",
    nodes: [
      {
        ...manual.nodes[0],
        name: "Remaining node",
        server: "other.example.invalid",
        password: "synthetic-remaining",
      },
    ],
  });
  const r = await f.request("/subscriptions", "bob", "POST", {
    name: "Mixed inputs",
    target: "clash-meta",
    inputs: [
      { source_id: a.id, required: false, selector: { mode: "all" } },
      { source_id: b.id, required: true, selector: { mode: "all" } },
    ],
  });
  assert.equal(r.status, 201);
  const sub = await r.json();
  const structured = await f.request("/subscriptions", "bob", "POST", {
    name: "Optional fallback",
    target: "clash-meta",
    inputs: [
      { source_id: a.id, source_alias: "backup", required: false, selector: { mode: "all" } },
      { source_id: b.id, source_alias: "main", required: true, selector: { mode: "all" } },
    ],
    routing: { custom: {
      groups: [{ id: "daily", name: "Daily", type: "fallback",
        members: ["main","backup"].map(source_alias => ({kind:"nodes",source_alias})) }],
      rules: [{type:"MATCH",policy:{kind:"group",id:"daily"}}],
    } },
  });
  assert.equal(structured.status, 201);
  const route = "/subscriptions/" + (await structured.json()).id;
  const fallback = await (await f.request(route + "/link", "bob")).json();
  const link = await (
      await f.request("/subscriptions/" + sub.id + "/link", "bob")
    ).json(),
    path = new URL(link.url).pathname.replace("/api/v1", "");
  assert.ok(
    (await (await f.request(path, "none")).text()).includes(
      "synthetic-lifecycle",
    ),
  );
  for (const action of ["pause_distribution", "delete"] as const) {
    await change(f, a.id, action);
    const response = await f.request(path, "none");
    assert.equal(response.status, 200);
    const text = await response.text();
    assert.ok(text.includes("synthetic-remaining"));
    assert.ok(!text.includes("synthetic-lifecycle"));
    const preview = await f.request(route + "/configuration-preview", "bob", "POST", {});
    assert.equal(preview.status, 200);
    assert.equal((await preview.json()).routing.nodes, 1);
    const download = await f.dispatch(fallback.url, {method:"GET",headers:{}});
    assert.equal(download.status, 200);
    const config = await download.text();
    assert.match(config, /synthetic-remaining/);
    assert.doesNotMatch(config, /synthetic-lifecycle/);
    const profile = parse(config);
    assert.equal(profile.rules.at(-1), "MATCH,PalsProxy");
    assert.deepEqual(profile["proxy-groups"][0].proxies, ["G-daily Daily", "Remaining node"]);
    assert.deepEqual(profile["proxy-groups"][1].proxies, ["Remaining node"]);
    assert.equal(profile["proxy-groups"].length, 2);
  }
});

test("lifecycle APIs are discoverable with safe response and required impact / version contracts", async (t) => {
  const f = await circleFixture(t),
    spec = await (await f.request("/openapi.json", "none")).json();
  const operation = spec.paths["/api/v1/sources/{id}/lifecycle"].put;
  assert.equal(operation.operationId, "updateSourceLifecycle");
  assert.ok(
    operation.parameters.some(
      (p: { name: string; required: boolean }) =>
        p.name === "If-Match" && p.required,
    ),
  );
  const input = operation.requestBody.content["application/json"].schema;
  assert.ok(input.required.includes("impact_token"));
  assert.equal(
    spec.paths["/api/v1/sources/{id}/impact"].get.operationId,
    "getSourceImpact",
  );
  assert.equal(
    spec.components.schemas.Source.properties.distribution_paused.type,
    "boolean",
  );
  assert.ok(
    !JSON.stringify(spec.components.schemas.SourceImpact).includes(
      "authorization_sealed",
    ),
  );
});
async function actor(f: Fixture, who = "alice"): Promise<Principal> {
  return {
    id: f.ids[who],
    kind: "session",
    role: "member",
    hash: await digest(f.cookies[who].split("=")[1]),
    created_at: 100,
  };
}
async function create(f: Fixture, input: unknown = manual, who = "alice") {
  const r = await f.request("/sources", who, "POST", input);
  assert.equal(r.status, 201, await r.clone().text());
  return sourceSchema.parse(await r.json());
}
async function impact(f: Fixture, id: string, who = "alice") {
  const r = await f.request("/sources/" + id + "/impact", who);
  assert.equal(r.status, 200, await r.clone().text());
  return sourceImpactSchema.parse(await r.json());
}
async function change(
  f: Fixture,
  id: string,
  action: SourceLifecycleAction,
  who = "alice",
) {
  const preview = await impact(f, id, who);
  const r = await f.request(
    "/sources/" + id + "/lifecycle",
    who,
    "PUT",
    { action, impact_token: preview.impact_token },
    { "If-Match": '"' + preview.revision + '"' },
  );
  assert.equal(r.status, 200, await r.clone().text());
}
async function subscribe(
  f: Fixture,
  id: string,
  who = "alice",
  name = "Private subscription",
) {
  const r = await f.request("/subscriptions", who, "POST", {
    name,
    target: "clash-meta",
    inputs: [{ source_id: id, required: true, selector: { mode: "all" } }],
  });
  assert.equal(r.status, 201, await r.clone().text());
  return r.json() as Promise<{ id: string }>;
}

test("a contributor returning restores their shared source but preserves independent pauses and friends' links", async (t) => {
  const f = await circleFixture(t, { runtime: true, ipMode: "local" });
  const sourceFor = (who: string, host: string, shared = true) => create(f, {
    ...manual,
    name: host,
    sharing: { ...manual.sharing, visibility: shared ? "circle" : "private" },
    nodes: [{ ...manual.nodes[0], name: host, server: host }],
  }, who);
  const active = await sourceFor("alice", "active.example.invalid");
  const paused = await sourceFor("alice", "paused.example.invalid");
  const other = await sourceFor("bob", "unrelated.example.invalid", false);
  const subscription = await f.request("/subscriptions", "bob", "POST", {
    name: "Friend's combined subscription",
    inputs: [active, paused, other].map((source) => ({
      source_id: source.id, required: source.id === other.id, selector: { mode: "all" },
    })),
  });
  assert.equal(subscription.status, 201);
  const path = "/subscriptions/" + (await subscription.json()).id + "/link";
  const link = await f.request(path, "bob");
  assert.equal(link.status, 200);
  const downloadPath = new URL((await link.json()).url).pathname.replace("/api/v1", "");
  const verifyNodes = async (expected: string[]) => {
    const response = await f.request(downloadPath, "unknown");
    assert.equal(response.status, 200);
    const body = await response.text();
    for (const source of [active, paused, other])
      assert.equal(body.includes(source.name), expected.includes(source.name), source.name);
  };
  const memberPath = "/admin/members/" + f.ids.alice;
  const changeStatus = async (status: "active" | "suspended") => {
    const current = await f.request(memberPath, "admin");
    assert.equal(current.status, 200);
    const result = await f.request(memberPath, "admin", "PATCH", { role: "member", status }, {
      "If-Match": '"' + (await current.json()).revision + '"',
    });
    assert.equal(result.status, 200);
  };
  const key = await f.createKey("alice");
  assert.equal((await f.request("/sources/" + active.id, "admin")).status, 200);
  assert.equal((await f.request("/sources/" + other.id, "admin")).status, 404);
  assert.equal((await f.request(path, "admin")).status, 404);
  await verifyNodes([active.name, paused.name, other.name]);
  await change(f, paused.id, "pause_distribution");
  await verifyNodes([active.name, other.name]);
  await changeStatus("suspended");
  await verifyNodes([other.name]);
  assert.equal((await f.request("/sources/" + active.id, "bob")).status, 404);
  await changeStatus("active");
  await verifyNodes([active.name, other.name]);
  const remembered = await f.request("/sources/" + paused.id, "bob");
  assert.equal(remembered.status, 200);
  assert.equal((await remembered.json()).distribution_paused, true);
  assert.equal((await f.request("/sources", key.token)).status, 401);
  assert.equal((await f.request("/sources", "alice")).status, 401);
});

test("distribution pause blocks owner and friend downloads, including conditional requests, while metadata stays readable", async (t) => {
  const f = await circleFixture(t, {
      runtime: true,
      origin: "http://127.0.0.1:8788",
      ipMode: "local",
    }),
    s = await create(f);
  const subs = await Promise.all(
    ["alice", "bob"].map(async (who) => {
      const sub = await subscribe(f, s.id, who);
      const link = await (
        await f.request("/subscriptions/" + sub.id + "/link", who)
      ).json();
      return { who, path: new URL(link.url).pathname.replace("/api/v1", "") };
    }),
  );
  for (const sub of subs)
    assert.equal((await f.request(sub.path, "none")).status, 200);
  await change(f, s.id, "pause_distribution");
  assert.equal(
    sourceSchema.parse(
      await (await f.request("/sources/" + s.id, "bob")).json(),
    ).distribution_paused,
    true,
  );
  for (const sub of subs) {
    const r = await f.request(sub.path, "none", "GET", undefined, {
      "If-None-Match": '"old"',
    });
    assert.equal(r.status, 409);
    assert.equal(
      r.headers.get("Cache-Control"),
      "private, no-store, max-age=0",
    );
    assert.ok(!(await r.text()).includes("synthetic-lifecycle"));
  }
  await change(f, s.id, "resume_distribution");
  for (const sub of subs)
    assert.equal((await f.request(sub.path, "none")).status, 200);
});

test("impact discloses only authorized own names and catches reference changes at both service and commit", async (t) => {
  const f = await circleFixture(t),
    s = await create(f),
    own = await subscribe(f, s.id),
    other = await subscribe(f, s.id, "bob", "Secret Bob title");
  const before = await impact(f, s.id);
  assert.equal(before.active_subscriptions, 2);
  assert.equal(before.other_subscriptions, 1);
  assert.equal(before.members, 2);
  assert.deepEqual(new Set(before.affected_members.map((member) => member.id)), new Set([f.ids.alice, f.ids.bob]));
  assert.deepEqual(
    before.own_subscriptions.map((s) => s.id),
    [own.id],
  );
  assert.ok(!JSON.stringify(before).includes(other.id));
  assert.ok(!JSON.stringify(before).includes("Secret Bob"));
  const key = await f.createKey("alice");
  const limited = await impact(f, s.id, key.token);
  assert.deepEqual(limited.own_subscriptions.map((subscription) => subscription.id), [own.id]);
  assert.equal(limited.own_subscriptions_total, 1);
  const service = new SourceLifecycleService(f.env, await actor(f)),
    snapshot = (await service.inspect(s.id)).snapshot;
  await subscribe(f, s.id, "bob", "Another private title");
  const stale = await f.request(
    "/sources/" + s.id + "/lifecycle",
    "alice",
    "PUT",
    { action: "delete", impact_token: before.impact_token },
    { "If-Match": '"1"' },
  );
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).error.code, "source_impact_changed");
  await assert.rejects(
    () => service.repo.lifecycle(service.p, s.id, 1, "delete", snapshot),
    { code: "revision_conflict" },
  );
  assert.equal((await f.request("/sources/" + s.id, "alice")).status, 200);
  assert.equal(
    (await f.request("/sources/" + s.id + "/impact", "bob")).status,
    403,
  );
});

test("archive and restore preserve independent pause flags; deleted sources cannot be restored through old APIs or receipts", async (t) => {
  const f = await circleFixture(t),
    key = { "Idempotency-Key": crypto.randomUUID() };
  const s = sourceSchema.parse(
    await (await f.request("/sources", "alice", "POST", manual, key)).json(),
  );
  const sub = await subscribe(f, s.id, "bob");
  const group = await f.db
    .prepare("SELECT group_id FROM source_limit_bindings WHERE source_id=?")
    .bind(s.id)
    .first("group_id");
  await f.db
    .prepare(
      "UPDATE source_limit_groups SET enabled=1,max_unique_ips=1 WHERE id=?",
    )
    .bind(group)
    .run();
  await f.db
    .prepare(
      "INSERT INTO source_ip_issues(group_id,ip_key,last_issued_at) VALUES(?,?,?)",
    )
    .bind(group, "synthetic-ip-hmac", Math.floor(Date.now() / 1000))
    .run();
  await change(f, s.id, "pause_distribution");
  await change(f, s.id, "archive");
  await change(f, s.id, "restore");
  const current = sourceSchema.parse(
    await (await f.request("/sources/" + s.id, "alice")).json(),
  );
  assert.equal(current.distribution_paused, true);
  assert.equal(current.status, "active");
  await change(f, s.id, "delete");
  for (const who of ["alice", "bob"])
    assert.equal((await f.request("/sources/" + s.id, who)).status, 404);
  assert.equal(
    (await f.request("/subscriptions/" + sub.id, "bob")).status,
    200,
  );
  assert.equal(
    (await f.request("/sources", "alice", "POST", manual, key)).status,
    409,
  );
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
          status: "active",
        },
        { "If-Match": '"5"' },
      )
    ).status,
    404,
  );
  const copy = await create(f);
  const merged = await f.db
    .prepare("SELECT group_id FROM source_limit_bindings WHERE source_id=?")
    .bind(copy.id)
    .first("group_id");
  assert.equal(
    await f.db
      .prepare("SELECT group_id FROM source_limit_bindings WHERE source_id=?")
      .bind(s.id)
      .first("group_id"),
    merged,
  );
  assert.equal(
    (await f.db
      .prepare(
        "SELECT enabled,max_unique_ips FROM source_limit_groups WHERE id=?",
      )
      .bind(merged)
      .first())!.max_unique_ips,
    1,
  );
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) AS n FROM source_ip_issues WHERE group_id=?")
      .bind(merged)
      .first())!.n,
    1,
  );
  assert.equal(
    (await f.db.prepare("PRAGMA foreign_key_check").all()).results.length,
    0,
  );
});

test("pause refresh cancels in-flight results and preserves snapshot; resume does not start or enable distribution", async (t) => {
  const f = await circleFixture(t),
    s = await create(f, {
      name: "URL",
      kind: "subscription_url",
      url: "https://upstream.example.invalid/sub?token=synthetic",
    });
  let release!: () => void, started!: () => void;
  const gate = new Promise<void>((r) => {
      release = r;
    }),
    ready = new Promise<void>((r) => {
      started = r;
    });
  const fetcher = new SourceFetcher(f.env);
  fetcher.fetch = async () => {
    started();
    await gate;
    return (
      "ss://" + btoa("aes-128-gcm:synthetic") + "@edge.example.invalid:443#New"
    );
  };
  const run = SourceService.runSyncJob(f.env, s.remote!.sync!.id, fetcher);
  await ready;
  await change(f, s.id, "pause_refresh");
  release();
  await assert.rejects(run, { code: "revision_conflict" });
  const p = sourceSchema.parse(
    await (await f.request("/sources/" + s.id, "alice")).json(),
  );
  assert.equal(p.refresh_paused, true);
  assert.equal(p.snapshot_id, s.snapshot_id);
  assert.equal(p.remote!.sync!.state, "cancelled");
  const event = await f.db
    .prepare("SELECT actor_id,action FROM audit_events WHERE id=?")
    .bind(s.remote!.sync!.id)
    .first();
  assert.deepEqual(event, {
    actor_id: f.ids.alice,
    action: "source.sync_cancelled",
  });
  const failed = await f.request(
    "/sources/" + s.id + "/refresh",
    "alice",
    "POST",
    {},
    { "If-Match": '"2"' },
  );
  assert.equal(failed.status, 409);
  assert.equal((await failed.json()).error.code, "source_refresh_paused");
  await change(f, s.id, "pause_distribution");
  await change(f, s.id, "resume_refresh");
  const resumed = sourceSchema.parse(
    await (await f.request("/sources/" + s.id, "alice")).json(),
  );
  assert.equal(resumed.refresh_paused, false);
  assert.equal(resumed.distribution_paused, true);
  assert.equal(resumed.remote!.sync!.state, "cancelled");
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) AS n FROM source_sync_jobs").first())!
      .n,
    1,
  );
});

test("distribution revoked after admission cannot return rendered credentials or record successful usage", async (t) => {
  const f = await circleFixture(t),
    s = await create(f),
    output = new SubscriptionOutput(f.env, await actor(f));
  const reserve = output.admission.reserve.bind(output.admission);
  t.mock.method(
    output.admission,
    "reserve",
    async (...args: Parameters<typeof reserve>) => {
      const result = await reserve(...args);
      await change(f, s.id, "pause_distribution");
      return result;
    },
  );
  await assert.rejects(
    () =>
      output.generate(
        [{ source_id: s.id, required: true, selector: { mode: "all" } }],
        "203.0.113.7",
        true,
      ),
    { code: "revision_conflict" },
  );
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) AS n FROM source_usage_summaries")
      .first())!.n,
    0,
  );
});

test("source lifecycle enforces current ownership and key revocation", async (t) => {
  const f = await circleFixture(t),
    s = await create(f),
    preview = await impact(f, s.id);
  const read = await f.createKey("bob");
  const input = {
      action: "pause_distribution",
      impact_token: preview.impact_token,
    },
    h = { "If-Match": '"1"' };
  assert.equal(
    (
      await f.request(
        "/sources/" + s.id + "/lifecycle",
        read.token,
        "PUT",
        input,
        h,
      )
    ).status,
    403,
  );
  const write = await f.createKey("alice");
  assert.equal(
    (
      await f.request(
        "/sources/" + s.id + "/lifecycle",
        write.token,
        "PUT",
        input,
        h,
      )
    ).status,
    200,
  );
  const service = new SourceLifecycleService(f.env, {
    id: f.ids.alice,
    kind: "key",
    role: "member",
    hash: await digest(write.token),
    key_id: write.key.id,
    created_at: 100,


  });
  await f.db
    .prepare("UPDATE api_keys SET revoked_at=unixepoch() WHERE id=?")
    .bind(write.key.id)
    .run();
  await assert.rejects(
    () => service.update(s.id, 2, "resume_distribution", preview.impact_token),
    { code: "forbidden" },
  );
  assert.equal(
    (await f.db
      .prepare("SELECT distribution_paused FROM sources WHERE id=?")
      .bind(s.id)
      .first())!.distribution_paused,
    1,
  );
});

test("managed source pause removes desired identities on Agent pull and cannot delete the server projection", async (t) => {
  const f = await circleFixture(t),
    p = await actor(f),
    machine = crypto.randomUUID();
  await new MachineRepository(f.db).create(p, machine, { name: "Server" });
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(machine)
    .run();
  const service = new NodeConfigService(f.env, p),
    node = await service.create(machine, 1, {
      name: "Node",
      settings: {
        protocol: "trojan",
        listen: "127.0.0.1",
        port: 8443,
        server: "example.invalid",
        server_port: 443,
        server_name: "example.invalid",
        certificate_ref: "main",
      },
      member_ids: [p.id],
    });
  await service.reconcileMembers(machine, node.node_id, 2);
  const token = "pm_" + "a".repeat(64);
  await f.db
    .prepare(
      "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)",
    )
    .bind(crypto.randomUUID(), machine, await digest(token))
    .run();
  const read = () => new AgentConfigService(f.env).read("Bearer " + token);
  assert.equal(Object.keys((await read()).nodes[0].access_owners!).length, 1);
  await change(f, machine, "pause_distribution");
  assert.equal(Object.keys((await read()).nodes[0].access_owners!).length, 0);
  const preview = await impact(f, machine);
  const del = await f.request(
    "/sources/" + machine + "/lifecycle",
    "alice",
    "PUT",
    { action: "delete", impact_token: preview.impact_token },
    { "If-Match": '"' + preview.revision + '"' },
  );
  assert.equal(del.status, 409);
  assert.equal((await del.json()).error.code, "source_managed_lifecycle");
  await change(f, machine, "resume_distribution");
  assert.equal(Object.keys((await read()).nodes[0].access_owners!).length, 1);
});
