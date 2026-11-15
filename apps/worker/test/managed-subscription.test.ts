import { seedHeartbeat } from "./fixtures/observation.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { NodeConfigService } from "../src/services/node-configs.ts";
import { AgentConfigService } from "../src/services/agent-configs.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";

test("public managed source sharing drives member-specific subscription downloads and revocation", async (t) => {
  const f = await circleFixture(t),
    machine = crypto.randomUUID();
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
  await new MachineRepository(f.db).create(p, machine, { name: "server" });
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(machine)
    .run();
  await new NodeConfigService(f.env, p).create(machine, 1, {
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
  });
  const get = () => f.request("/sources/" + machine, "alice");
  const response = await get();
  assert.equal(response.status, 200);
  const source = await response.json();
  assert.equal(source.kind, "managed");
  assert.equal(source.nodes.length, 1);
  assert.deepEqual(Object.keys(source.nodes[0]).sort(), [
    "id",
    "name",
    "protocol",
  ]);
  assert.equal((await f.request("/sources/" + machine, "bob")).status, 404);
  const edit = {
    name: source.name,
    record: source.record,
    status: "active",
    sharing: {
      visibility: "circle",
      groups: [],
      excluded_member_ids: [f.ids.owner],
    },
  };
  assert.equal(
    (
      await f.request("/sources/" + machine, "alice", "PATCH", edit, {
        "If-Match": '"' + source.revision + '"',
      })
    ).status,
    200,
  );
  const beforeLabels = await (await get()).json();
  const labels = await f.request(
    `/sources/${machine}/nodes/${source.nodes[0].id}/metadata`,
    "alice",
    "PUT",
    { region: "JP", tags: ["managed"] },
    { "If-Match": '"' + beforeLabels.revision + '"' },
  );
  assert.equal(labels.status, 200, await labels.clone().text());
  assert.deepEqual((await (await get()).json()).nodes[0].metadata, {
    region: "JP",
    tags: ["managed"],
  });
  const token = "pm_" + "e".repeat(64);
  await f.db
    .prepare(
      "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)",
    )
    .bind(crypto.randomUUID(), machine, await digest(token))
    .run();
  const config = await new AgentConfigService(f.env).read("Bearer " + token);
  await seedHeartbeat(f.db,machine,JSON.stringify({
        boot_id:crypto.randomUUID(),sequence:1,sampled_at:new Date().toISOString(),agent_version:"test",
        core_state: "running",
        applied_revision: config.revision,
      }),new Date().toISOString());
  const paths: Record<string, string> = {};
  for (const name of ["alice", "bob"]) {
    const subResponse = await f.request("/subscriptions", name, "POST", {
      name: "Managed",
      target: "clash-meta",
      inputs: [
        {
          source_id: machine,
          required: true,
          selector:
            name === "alice"
              ? { mode: "all" }
              : {
                  mode: "rules",
                  name_contains: "NODE",
                  protocols: ["trojan"],
                  regions: ["JP"],
                  tags: ["managed"],
                },
          output_aliases: { [source.nodes[0].id]: "Managed " + name },
        },
      ],
    });
    assert.equal(subResponse.status, 201, await subResponse.clone().text());
    const sub = await subResponse.json(),
      link = await (
        await f.request("/subscriptions/" + sub.id + "/link", name)
      ).json();
    paths[name] = new URL(link.url).pathname.replace("/api/v1", "");
    const download = await f.request(paths[name], "unknown");
    assert.equal(download.status, 200, await download.clone().text());
    const text = await download.text(),
      own = config.nodes[0].members.find((m) => m.member_id === f.ids[name])!;
    assert(text.includes(own.password));
    assert(text.includes("Managed " + name));
    assert(
      config.nodes[0].members
        .filter((m) => m.member_id !== own.member_id)
        .every((m) => !text.includes(m.password)),
    );
  }
  const current = await (await get()).json();
  assert.equal(
    (
      await f.request(
        "/sources/" + machine,
        "alice",
        "PATCH",
        {
          ...edit,
          sharing: {
            visibility: "private",
            groups: [],
            excluded_member_ids: [],
          },
        },
        { "If-Match": '"' + current.revision + '"' },
      )
    ).status,
    200,
  );
  assert.equal((await f.request(paths.bob, "unknown")).status, 409);
  const usage = await (
    await f.request("/sources/" + machine + "/usage", "alice")
  ).json();
  assert.equal(usage.items.length, 2);
  assert.equal(
    await f.db.prepare("SELECT COUNT(*) AS n FROM source_ip_issues").first("n"),
    0,
  );
});
