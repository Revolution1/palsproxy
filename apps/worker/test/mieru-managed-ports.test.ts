import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { NodeConfigService } from "../src/services/node-configs.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";
import { readFile } from "node:fs/promises";
import { migrationStatements } from "./fixtures/migration-statements.ts";
test("Mieru publication reserves the complete mapped interval atomically", async (t) => {
  const f = await circleFixture(t),
    machineId = crypto.randomUUID();
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
  await new MachineRepository(f.db).create(p, machineId, { name: "range" });
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(machineId)
    .run();
  const service = new NodeConfigService(f.env, p);
  const input = {
    name: "Mieru range",
    settings: {
      protocol: "mieru",
      transport: "tcp",
      listen: "127.0.0.1",
      port: 20000,
      listen_port_end: 20003,
      server: "example.invalid",
      server_port: 30000,
      server_port_end: 30003,
    },
    member_ids: [p.id],
  };
  const first = await service.create(machineId, 1, input);
  assert.deepEqual(
    await f.db
      .prepare("SELECT port,port_end FROM node_listeners WHERE node_id=?")
      .bind(first.node_id)
      .first(),
    { port: 20000, port_end: 20003 },
  );
  for (const port of [20000, 20001, 20003])
    await assert.rejects(() =>
      service.create(machineId, 2, {
        ...input,
        settings: {
          ...input.settings,
          port,
          listen_port_end: port,
          server_port_end: 30000,
        },
      }),
    );
  await assert.rejects(() =>
    service.create(machineId, 2, {
      ...input,
      settings: {
        ...input.settings,
        listen: "0.0.0.0",
        port: 19999,
        listen_port_end: 20000,
        server_port_end: 30001,
      },
    }),
  );
  assert.equal(
    (await f.db
      .prepare(
        "SELECT count(*) AS count FROM node_instances WHERE machine_id=?",
      )
      .bind(machineId)
      .first<{ count: number }>())!.count,
    1,
  );
  await service.create(machineId, 2, {
    ...input,
    settings: {
      ...input.settings,
      port: 20004,
      listen_port_end: 20004,
      server_port_end: 30000,
    },
  });
});

test("Mieru interval migration preserves existing single-port reservations", async (t) => {
  const f = await circleFixture(t),
    machineId = crypto.randomUUID();
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
  await new MachineRepository(f.db).create(p, machineId, {
    name: "legacy ports",
  });
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(machineId)
    .run();
  const service = new NodeConfigService(f.env, p);
  const first = await service.create(machineId, 1, {
    name: "Existing",
    settings: {
      protocol: "mieru",
      transport: "tcp",
      listen: "127.0.0.1",
      port: 20400,
      server: "example.invalid",
      server_port: 30400,
    },
    member_ids: [p.id],
  });
  const before = await f.db
    .prepare("SELECT * FROM node_listeners WHERE node_id=?")
    .bind(first.node_id)
    .first();
  // Reconstruct the pre-0121 table shape with a populated real reservation.
  await f.db.prepare("ALTER TABLE node_listeners DROP COLUMN port_end").run();
  const migration = await readFile(
    new URL(
      "../../../packages/database/migrations/0121_managed_mieru_ports.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migrationStatements(migration))
    await f.db.prepare(statement).run();
  assert.deepEqual(
    await f.db
      .prepare("SELECT * FROM node_listeners WHERE node_id=?")
      .bind(first.node_id)
      .first(),
    before,
  );
  assert.equal(
    (await f.db.prepare("PRAGMA foreign_key_check").all()).results.length,
    0,
  );
});
