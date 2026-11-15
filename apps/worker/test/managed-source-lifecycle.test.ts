import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { migrationStatements } from "./fixtures/migration-statements.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { NodeConfigService } from "../src/services/node-configs.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";

test("node lifecycle maintains one private machine source atomically and migration backfills existing nodes", async (t) => {
  const f = await circleFixture(t),
    machine = crypto.randomUUID();
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
  await new MachineRepository(f.db).create(p, machine, { name: "My server" });
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(machine)
    .run();
  const service = new NodeConfigService(f.env, p);
  const input = {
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
    member_ids: [p.id],
  };
  const first = await service.create(machine, 1, input);
  const source = await f.db
    .prepare("SELECT * FROM sources WHERE id=?")
    .bind(machine)
    .first<any>();
  assert.equal(source.kind, "managed");
  assert.equal(source.visibility, "private");
  assert.equal(source.owner_id, p.id);
  assert.equal(source.name, "My server");
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) AS n FROM source_snapshots WHERE source_id=?")
      .bind(machine)
      .first("n"),
    0,
  );
  await assert.rejects(() => service.create(machine, 2, input)); // listener conflict rolls back source/binding too
  assert.equal(
    await f.db
      .prepare(
        "SELECT COUNT(*) AS n FROM source_managed_nodes WHERE source_id=?",
      )
      .bind(machine)
      .first("n"),
    1,
  );
  const second = await service.create(machine, 2, {
    ...input,
    settings: { ...input.settings, port: 8444 },
  });
  assert.equal(
    await f.db
      .prepare(
        "SELECT COUNT(*) AS n FROM machine_managed_sources WHERE machine_id=?",
      )
      .bind(machine)
      .first("n"),
    1,
  );
  assert.equal(
    await f.db
      .prepare(
        "SELECT COUNT(*) AS n FROM source_managed_nodes WHERE source_id=?",
      )
      .bind(machine)
      .first("n"),
    2,
  );
  const before = Number(
    await f.db
      .prepare("SELECT revision FROM sources WHERE id=?")
      .bind(machine)
      .first("revision"),
  );
  await service.update(machine, first.node_id, 3, {
    ...input,
    name: "updated",
    node_revision: 1,
  });
  assert.equal(
    await f.db
      .prepare("SELECT revision FROM sources WHERE id=?")
      .bind(machine)
      .first("revision"),
    before + 1,
  );
  await service.archive(machine, first.node_id, 4, { node_revision: 2 });
  assert.equal(
    await f.db
      .prepare(
        "SELECT COUNT(*) AS n FROM source_managed_nodes WHERE source_id=?",
      )
      .bind(machine)
      .first("n"),
    1,
  );
  assert.equal(
    await f.db
      .prepare("SELECT revision FROM sources WHERE id=?")
      .bind(machine)
      .first("revision"),
    before + 2,
  );
  // Reproduce the pre-migration state: an active and an archived node, no automatic source.
  await f.db
    .prepare("DELETE FROM source_managed_nodes WHERE source_id=?")
    .bind(machine)
    .run();
  await f.db.prepare("DROP TABLE machine_managed_sources").run();
  await f.db.prepare("DELETE FROM sources WHERE id=?").bind(machine).run();
  const sql = await readFile(
    new URL(
      "../../../packages/database/migrations/0024_machine_sources.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await f.db.batch(migrationStatements(sql).map((s) => f.db.prepare(s)));
  assert.deepEqual(
    (
      await f.db
        .prepare("SELECT node_id FROM source_managed_nodes WHERE source_id=?")
        .bind(machine)
        .all()
    ).results,
    [{ node_id: second.node_id }],
  );
  assert.equal(
    await f.db
      .prepare("SELECT visibility FROM sources WHERE id=?")
      .bind(machine)
      .first("visibility"),
    "private",
  );
});
