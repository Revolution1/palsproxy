import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { NodeConfigService } from "../src/services/node-configs.ts";
import { NodeDNSService } from "../src/services/node-dns.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";

test("DNS checks enforce ownership, literal inputs and revalidate node versions after resolution", async (t) => {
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

  const fake = {
    resolve: async (host: string) => {
      assert.equal(host, "example.invalid");
      return [
        {
          type: "A" as const,
          state: "resolved" as const,
          dnssec_verified: false,
          records: [{ address: "192.0.2.1", ttl: 30 }],
          error: null,
        },
        {
          type: "AAAA" as const,
          state: "no_records" as const,
          dnssec_verified: false,
          records: [],
          error: null,
        },
      ];
    },
  };
  const result = await new NodeDNSService(f.env, p, fake).check(
    machine,
    node.node_id,
  );
  assert.equal(result.mode, "dns");
  assert.equal(result.results[0].records[0].address, "192.0.2.1");
  const literal = await service.create(machine, 2, {
    name: "literal",
    settings: {
      ...node.settings,
      listen: "127.0.0.1",
      port: 8444,
      server: "192.0.2.10",
    },
    member_ids: [p.id],
  });
  const path =
    "/machines/" + machine + "/nodes/" + literal.node_id + "/dns-check";
  const response = await f.request(path, "alice", "POST", {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const body = await response.json();
  assert.equal(body.mode, "literal");
  assert.equal(body.literal_ip, "192.0.2.10");
  assert.deepEqual(body.results, []);
  for (const who of ["bob", "owner"])
    assert.equal((await f.request(path, who, "POST", {})).status, 404);
  assert.equal(
    (await f.request(path, "alice", "POST", { host: "other.invalid" })).status,
    400,
  );
  const key = await f.createKey("alice", ["machines:read"], {
    ...f.policy,
    machines: { existing_ids: [machine], allow_create: false },
  });
  assert.equal((await f.request(path, key.token, "POST", {})).status, 200);
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.machines.existing_ids',json('[]')) WHERE token_hash=?",
    )
    .bind(await digest(key.token))
    .run();
  assert.equal((await f.request(path, key.token, "POST", {})).status, 404);
  await assert.rejects(
    new NodeDNSService(f.env, p, {
      resolve: async (host) => {
        await service.updateFromSharing(machine, node.node_id, 3, {
          name: "updated",
          settings: node.settings,
          node_revision: 1,
        });
        return fake.resolve(host);
      },
    }).check(machine, node.node_id),
    { code: "revision_conflict" },
  );
  const api = await (await f.request("/openapi.json")).json();
  const operation =
    api.paths["/api/v1/machines/{id}/nodes/{nodeId}/dns-check"].post;
  assert.equal(operation.operationId, "checkNodeDNS");
  assert(operation.requestBody);
  assert(
    operation.parameters.some((p: { name: string }) => p.name === "nodeId"),
  );
});
