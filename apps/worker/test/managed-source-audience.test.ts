import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { NodeConfigService } from "../src/services/node-configs.ts";
import { ManagedSourceAudienceRepository } from "../src/repositories/managed-source-audience.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";

test("desired node members union all visible sources and reject stale sharing/group snapshots", async (t) => {
  const f = await circleFixture(t),
    repo = new ManagedSourceAudienceRepository(f.db),
    machine = crypto.randomUUID();
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
  await new MachineRepository(f.db).create(p, machine, {
    name: "shared server",
  });
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(machine)
    .run();
  const node = await new NodeConfigService(f.env, p).create(machine, 1, {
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
    member_ids: [],
  });
  assert.deepEqual(await repo.desiredMembers(node.node_id), [p.id]); // owner is included by private source, not role
  const sharing = async (
    source: string,
    visibility: string,
    excluded: string[] = [],
  ) =>
    f.db
      .prepare("UPDATE sources SET visibility=?,sharing=? WHERE id=?")
      .bind(
        visibility,
        JSON.stringify({
          visibility,
          groups: [],
          excluded_member_ids: excluded,
        }),
        source,
      )
      .run();
  await sharing(machine, "circle", [f.ids.owner]);
  const circle = await repo.desiredMembers(node.node_id);
  assert(circle.includes(f.ids.bob));
  assert(!circle.includes(f.ids.owner));
  await f.db.batch(repo.audienceGuard(node.node_id, [...circle].reverse()));
  const second = crypto.randomUUID(),
    group = crypto.randomUUID();
  await f.db
    .prepare(
      'INSERT INTO sources(id,owner_id,name,kind,visibility,sharing,record,snapshot_id,created_at) SELECT ?,owner_id,\'group share\',kind,\'groups\',\'{"visibility":"groups","groups":[],"excluded_member_ids":[]}\',record,?,created_at FROM sources WHERE id=?',
    )
    .bind(second, second, machine)
    .run();
  await f.db
    .prepare("INSERT INTO source_managed_nodes VALUES(?,?)")
    .bind(second, node.node_id)
    .run();
  await f.db
    .prepare(
      "INSERT INTO member_groups(id,name,created_by,created_at) VALUES(?,'group',?,?)",
    )
    .bind(group, p.id, new Date().toISOString())
    .run();
  await f.db
    .prepare("INSERT INTO member_group_members VALUES(?,?)")
    .bind(group, f.ids.bob)
    .run();
  await f.db
    .prepare("UPDATE sources SET sharing=json_set(sharing,'$.groups',json_array(json_object('id',?))) WHERE id=?")
    .bind(group, second)
    .run();
  await sharing(machine, "private");
  assert.deepEqual(
    await repo.desiredMembers(node.node_id),
    [p.id, f.ids.bob].sort(),
  );
  await assert.rejects(() => f.db.batch(repo.audienceGuard(node.node_id, circle)));
  const members = await repo.desiredMembers(node.node_id);
  await f.db
    .prepare("DELETE FROM member_group_members WHERE group_id=?")
    .bind(group)
    .run();
  await assert.rejects(() => f.db.batch(repo.audienceGuard(node.node_id, members)));
  assert.deepEqual(await repo.desiredMembers(node.node_id), [p.id]);
  await f.db
    .prepare("INSERT INTO member_group_members VALUES(?,?)")
    .bind(group, f.ids.bob)
    .run();
  await sharing(machine, "circle");
  await f.db
    .prepare("UPDATE sources SET status='archived' WHERE id=?")
    .bind(second)
    .run();
  assert((await repo.desiredMembers(node.node_id)).includes(f.ids.bob)); // another source still permits Bob
  await sharing(machine, "private");
  assert.deepEqual(await repo.desiredMembers(node.node_id), [p.id]);
  await f.db
    .prepare("UPDATE machines SET enrollment_state='revoked' WHERE id=?")
    .bind(machine)
    .run();
  assert.deepEqual(await repo.desiredMembers(node.node_id), []);
  await f.db.batch(repo.audienceGuard(node.node_id, []));
  assert.throws(() => repo.audienceGuard(node.node_id, [p.id, p.id]), {
    code: "invalid_input",
  });
});
