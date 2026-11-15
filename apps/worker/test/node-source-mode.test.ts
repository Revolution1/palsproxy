import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { NodeConfigService } from "../src/services/node-configs.ts";
import { AgentConfigService } from "../src/services/agent-configs.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";
import { migrationStatements } from "./fixtures/migration-statements.ts";

test("existing explicit nodes migrate to source sharing and remove grants outside their private source", async (t) => {
  const f = await circleFixture(t),
    machine = crypto.randomUUID();
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
  await new MachineRepository(f.db).create(p, machine, { name: "legacy" });
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(machine)
    .run();
  const node = await new NodeConfigService(f.env, p).create(machine, 1, {
    name: "legacy node",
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
  const sql = await readFile(
    new URL(
      "../../../packages/database/migrations/0027_source_managed_nodes.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await f.db.batch(migrationStatements(sql).map((s) => f.db.prepare(s)));
  assert.equal(
    await f.db
      .prepare("SELECT sharing_managed FROM node_instances WHERE id=?")
      .bind(node.node_id)
      .first("sharing_managed"),
    1,
  );
  assert.equal(
    await f.db
      .prepare("SELECT desired_revision FROM machines WHERE id=?")
      .bind(machine)
      .first("desired_revision"),
    2,
  );
  const token = "pm_" + "f".repeat(64);
  await f.db
    .prepare(
      "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)",
    )
    .bind(crypto.randomUUID(), machine, await digest(token))
    .run();
  const config = await new AgentConfigService(f.env).read("Bearer " + token);
  assert.deepEqual(
    config.nodes[0].members.map((m) => m.member_id),
    [p.id],
  );
  assert.equal(config.revision, 3);
  assert.equal(
    await f.db
      .prepare(
        "SELECT COUNT(*) AS n FROM node_version_members WHERE node_id=? AND revision=1",
      )
      .bind(node.node_id)
      .first("n"),
    2,
  );
});
