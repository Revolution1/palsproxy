import { readFile } from "node:fs/promises";
import { MachineUsageRepository } from "../src/repositories/machine-usage.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { NodeConfigService } from "../src/services/node-configs.ts";
import { AgentUsageRepository } from "../src/repositories/agent-usage.ts";
import { digest } from "../src/services/setup.ts";
import { machineUsageSchema } from "@palsproxy/contracts";
import type { Principal } from "../src/services/principal.ts";

test("machine usage totals retain precision across epochs, deduplicate samples and enforce current owner/key access", async (t) => {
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
    sample = {
      node_id: node.node_id,
      revision: 1,
      sampled_at: new Date().toISOString(),
      members: [
        {
          member_id: p.id,
          upload_bytes: "9223372036854775807",
          download_bytes: "9007199254740993",
        },
        { member_id: f.ids.bob, upload_bytes: "1", download_bytes: "0" },
      ],
    };
  for (const epoch of ["one", "two"]) {
    const batch = { ...sample, epoch, batch_id: epoch };
    await usage.receive(hash, batch);
    await usage.receive(hash, batch);
  }
  const path = "/machines/" + machine + "/usage",
    response = await f.request(path, "alice");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const data = machineUsageSchema.parse(await response.json()),
    alice = data.items.find((i) => i.member_id === p.id)!;
  assert.equal(alice.upload_bytes, "18446744073709551614");
  assert.equal(alice.download_bytes, "18014398509481986");
  assert.equal(
    data.items.find((i) => i.member_id === f.ids.bob)!.upload_bytes,
    "2",
  );
  // Reapply the index-only upgrade around populated usage; no history changes.
  await f.db.exec('DROP INDEX node_usage_received');
  const beforeUpgrade=(await f.db.prepare('SELECT * FROM node_usage_delta_observations ORDER BY batch_id,member_id').all()).results;
  await f.db.exec(await readFile(new URL('../../../packages/database/migrations/0064_usage_received_index.sql',import.meta.url),'utf8'));
  assert.deepEqual((await f.db.prepare('SELECT * FROM node_usage_delta_observations ORDER BY batch_id,member_id').all()).results,beforeUpgrade);
  const summaryPath = "/machines/" + machine + "/usage-summary";
  const summary = await (await f.request(summaryPath, "alice")).json();
  assert.equal(summary.basis, "received_deduplicated_deltas");
  assert.equal(summary.day.upload_bytes, "18446744073709551616");
  assert.equal(summary.month.batch_count, 2);
  assert.equal(
    summary.day.total_bytes,
    (18446744073709551616n + 18014398509481986n).toString(),
  );
  for (const who of ["bob", "owner"])
    assert.equal((await f.request(summaryPath, who)).status, 404);
  assert.equal(data.next_cursor, null);
  const first = data.items[0];
  const next = machineUsageSchema.parse(
    await (
      await f.request(
        path +
          "?cursor=" +
          encodeURIComponent(first.node_id + "/" + first.member_id),
        "alice",
      )
    ).json(),
  );
  assert.deepEqual(next.items, data.items.slice(1));
  assert.equal(next.next_cursor, null);
  assert.deepEqual(
    (await (await f.request(path + "?node_id=" + node.node_id, "alice")).json())
      .items,
    data.items,
  );
  assert.deepEqual(
    (
      await (
        await f.request(path + "?node_id=" + crypto.randomUUID(), "alice")
      ).json()
    ).items,
    [],
  );
  assert.equal(
    (await f.request(path + "?node_id=invalid", "alice")).status,
    400,
  );
  assert.deepEqual(
    (
      await (
        await f.request(
          path +
            "?node_id=" +
            node.node_id +
            "&cursor=" +
            encodeURIComponent(first.node_id + "/" + first.member_id),
          "alice",
        )
      ).json()
    ).items,
    data.items.slice(1),
  );
  for (const who of ["bob", "owner"])
    assert.equal((await f.request(path, who)).status, 404);
  assert.equal(
    (await f.request(path + "?cursor=invalid", "alice")).status,
    400,
  );
  const policy = {
      ...f.policy,
      machines: { existing_ids: [machine], allow_create: false },
    },
    key = await f.createKey("alice", ["machines:read"], policy);
  assert.equal((await f.request(path, key.token)).status, 200);
  assert.equal((await f.request(summaryPath, key.token)).status, 200);
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.machines.existing_ids',json('[]')) WHERE token_hash=?",
    )
    .bind(await digest(key.token))
    .run();
  assert.equal((await f.request(path, key.token)).status, 404);
  assert.equal((await f.request(summaryPath, key.token)).status, 404);
  await service.archive(machine, node.node_id, 2, { node_revision: 1 });
  const archived = machineUsageSchema.parse(
    await (await f.request(path, "alice")).json(),
  );
  assert(archived.items.every((i) => i.archived));
  assert.equal(
    archived.items.find((i) => i.member_id === p.id)!.upload_bytes,
    alice.upload_bytes,
  );
  assert.deepEqual(
    (await (await f.request(summaryPath, "alice")).json()).month,
    summary.month,
  );
  // Independent immutable receipts straddling a day boundary; never rewrite
  // production receipt times merely to move an existing batch between windows.
  const originals=(await f.db.prepare("SELECT * FROM node_usage_batches WHERE machine_id=?").bind(machine).all()).results as any[];
  for(const row of originals){
    const body={...JSON.parse(row.payload),batch_id:"boundary-"+row.batch_id};
    const payload=JSON.stringify(body),receipt=row.batch_id==='one'?'2030-05-14T23:59:59.999Z':'2030-05-15T00:00:00.000Z';
    await f.db.prepare("INSERT INTO node_usage_batches(machine_id,batch_id,node_id,epoch,payload_hash,payload,sampled_at,received_at,delta_payload) VALUES(?,?,?,?,?,?,?,?,?)").bind(machine,body.batch_id,row.node_id,row.epoch,await digest(payload),payload,row.sampled_at,receipt,row.delta_payload).run();
  }
  const repo = new MachineUsageRepository(f.db);
  const boundary = await repo.summary(
    p,
    machine,
    new Date("2030-05-15T00:00:00.000Z"),
  );
  assert.equal(boundary.day.batch_count, 1);
  assert.equal(boundary.month.batch_count, 2);
  assert.equal(boundary.day.upload_bytes, "9223372036854775808");
  const nextMonth = await repo.summary(
    p,
    machine,
    new Date("2030-06-01T00:00:00.000Z"),
  );
  assert.equal(nextMonth.day.batch_count, 0);
  assert.equal(nextMonth.month.total_bytes, "0");
  const api = await (await f.request("/openapi.json")).json();
  assert.equal(api.paths["/api/v1/machines/{id}/usage-summary"].get.operationId,"getMachineUsageSummary");
  assert(api.components.schemas.MachineUsageSummary);
  for (const endpoint of ["usage", "presence"])
    assert(
      api.paths[`/api/v1/machines/{id}/${endpoint}`].get.parameters.some(
        (v: { name: string; schema: { format?: string } }) =>
          v.name === "node_id" && v.schema.format === "uuid",
      ),
    );
  assert.equal(
    api.paths["/api/v1/machines/{id}/usage"].get.operationId,
    "getMachineUsage",
  );
  assert(
    api.paths["/api/v1/machines/{id}/usage"].get.parameters.some(
      (v: { name: string }) => v.name === "cursor",
    ),
  );
});
