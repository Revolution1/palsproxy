import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { NodeConfigService } from "../src/services/node-configs.ts";
import { AgentUsageRepository } from "../src/repositories/agent-usage.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";

test("traffic query preserves baseline and sample-time deltas with current owner/key checks", async (t) => {
  const f = await circleFixture(t),
    machine = crypto.randomUUID();
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
  await new MachineRepository(f.db).create(p, machine, { name: "usage" });
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(machine)
    .run();
  const service = new NodeConfigService(f.env, p),
    node = await service.create(machine, 1, {
      name: "node",
      settings: {
        protocol: "trojan",
        listen: "127.0.0.1",
        port: 8443,
        server: "example.invalid",
        server_port: 443,
        server_name: "example.invalid",
        certificate_ref: "main",
      },
      member_ids: [p.id, f.ids.bob],
    });
  const hash = await digest("pm_" + "a".repeat(64));
  await f.db
    .prepare(
      "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)",
    )
    .bind(crypto.randomUUID(), machine, hash)
    .run();

  const usage = new AgentUsageRepository(f.db),
    now = Date.now(),
    start = new Date(now - 60000).toISOString(),
    end = new Date(now + 1000).toISOString();
  for (const [offset, bytes] of [
    [-90000, "9007199254740993"],
    [-60000, "9007199254740999"],
    [-30000, "9007199254741005"],
  ] as const) {
    await usage.receive(hash, {
      batch_id: "b" + Math.abs(offset),
      node_id: node.node_id,
      epoch: "one",
      revision: 1,
      sampled_at: new Date(now + offset).toISOString(),
      members: [
        { member_id: p.id, upload_bytes: bytes, download_bytes: "0" },
        { member_id: f.ids.bob, upload_bytes: "0", download_bytes: "0" },
      ],
    });
  }
  const path =
    "/machines/" +
    machine +
    "/traffic?" +
    new URLSearchParams({ node_id: node.node_id, from: start, to: end });
  const response = await f.request(path, "alice");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const data = await response.json();
  assert.equal(data.points.length, 2);
  assert.equal(data.points[0].upload_bytes, "6");
  assert.equal(data.points[0].duration_ns, "30000000000");
  for (const who of ["owner", "bob"])
    assert.equal((await f.request(path, who)).status, 404);
  assert.equal(
    (await f.request("/machines/" + machine + "/traffic", "alice")).status,
    400,
  );
  const key = await f.createKey("alice", ["machines:read"], {
    ...f.policy,
    machines: { existing_ids: [machine], allow_create: false },
  });
  assert.equal((await f.request(path, key.token)).status, 200);
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.machines.existing_ids',json('[]')) WHERE token_hash=?",
    )
    .bind(await digest(key.token))
    .run();
  assert.equal((await f.request(path, key.token)).status, 404);
  await f.db
    .prepare(
      "WITH RECURSIVE seq(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM seq WHERE x<10001) INSERT INTO node_usage_batches(machine_id,batch_id,node_id,epoch,payload_hash,payload,sampled_at,received_at) SELECT b.machine_id,'limit-'||seq.x,b.node_id,b.epoch,b.payload_hash,b.payload,b.sampled_at,b.received_at FROM seq CROSS JOIN (SELECT * FROM node_usage_batches WHERE machine_id=? LIMIT 1) b",
    )
    .bind(machine)
    .run();
  const limited = await f.request(path, "alice");
  assert.equal(limited.status, 409);
  assert.equal((await limited.json()).error.code, "traffic_range_too_large");
  let boundedReads = 0;
  const tracked = new Proxy(f.db, {
    get(target, key) {
      if (key === "batch")
        return async (statements: Parameters<typeof target.batch>[0]) => {
          const rows = await target.batch(statements);
          boundedReads += rows.reduce((n, r) => n + r.meta.rows_read, 0);
          return rows;
        };
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const { MachineTrafficRepository } =
    await import("../src/repositories/machine-traffic.ts");
  await assert.rejects(
    () =>
      new MachineTrafficRepository(tracked).read(p, machine, {
        node_id: node.node_id,
        from: start,
        to: end,
      }),
    { code: "traffic_range_too_large" },
  );
  assert.ok(
    boundedReads < 10000,
    `output rejection scanned ${boundedReads} rows`,
  );
  const api = await (await f.request("/openapi.json")).json();
  assert.equal(
    api.paths["/api/v1/machines/{id}/traffic"].get.operationId,
    "getMachineTraffic",
  );
});

test("default five-minute usage has an indexed predecessor and exact nanosecond window boundaries", async (t) => {
  const { fixture } = await import("./fixtures/certificate-task.ts");
  const { AgentConfigService } =
    await import("../src/services/agent-configs.ts");
  const x = await fixture(t),
    cfg = await new AgentConfigService(x.f.env).read("Bearer " + x.token),
    node = cfg.nodes[0];
  const fromMs = Math.floor(Date.now() / 1000) * 1000 + 30000,
    toMs = fromMs + 300000;
  const iso = (ms: number) => new Date(ms).toISOString();
  const stamps = [
    iso(fromMs - 300000),
    iso(fromMs).replace(".000Z", ".000000001Z"),
    iso(toMs - 1000).replace(".000Z", ".999999999Z"),
    iso(toMs),
  ];
  for (let i = 0; i < stamps.length; i++)
    await new AgentUsageRepository(x.f.db).receive(
      x.hash,
      {
        batch_id: "five-minute-" + i,
        node_id: node.node_id,
        epoch: "default-cadence",
        revision: node.revision,
        sampled_at: stamps[i],
        members: node.members.map((m, index) => ({
          member_id: m.member_id,
          upload_bytes:
            index === 0
              ? (9007199254740993n + BigInt(i) * 10n).toString()
              : "0",
          download_bytes: "0",
        })),
      },
      iso(toMs),
    );
  const response = await x.f.request(
    `/machines/${x.machine}/traffic?` +
      new URLSearchParams({
        node_id: node.node_id,
        from: iso(fromMs),
        to: iso(toMs),
      }),
    "alice",
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.points.length, 2);
  assert.deepEqual(
    body.points.map((p: any) => p.upload_bytes),
    ["10", "10"],
  );
  assert.deepEqual(
    body.points.map((p: any) => p.duration_ns),
    ["300000000001", "299999999998"],
  );
  assert.deepEqual(
    body.points.map((p: any) => p.sampled_at),
    stamps.slice(1, 3),
  );
});
