import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";

test("a regular member key manages owned sources, machines and DNS while following the current role and revocation", async (t) => {
  const f = await circleFixture(t);
  const issued = await f.request("/api-keys", "alice", "POST", {
    name: "My assistant", expires_in_days: 7,
  });
  assert.equal(issued.status, 201);
  const key = await issued.json();
  assert.equal(Object.hasOwn(key.key, "scopes"), false);
  assert.equal(Object.hasOwn(key.key, "resource_policy"), false);
  const sources = await f.request("/sources", key.token, "POST", {
    name: "Personal source", kind: "manual",
    nodes: [{ name: "Home", protocol: "ss", server: "example.invalid", port: 443,
      cipher: "aes-128-gcm", password: "synthetic-member-key" }],
  });
  assert.equal(sources.status, 201);
  const source = await sources.json();
  assert.equal((await f.request("/sources/" + source.id, key.token)).status, 200);
  const machineResponse = await f.request("/machines", key.token, "POST", { name: "My server" });
  assert.equal(machineResponse.status, 201);
  const machine = await machineResponse.json();
  const path = "/machines/" + machine.id;
  assert.equal((await f.request(path, key.token)).status, 200);
  assert.equal((await f.request(path, "bob")).status, 404);
  assert.equal((await f.request(path, "owner")).status, 404);
  assert.equal((await f.request(path, key.token, "PUT", { name: "Renamed server" }, {
    "If-Match": `"${machine.revision}"`,
  })).status, 200);
  const enrollment = await f.request(path + "/enrollment", key.token, "POST", {}, { "If-Match": '"2"' });
  assert.equal(enrollment.status, 200);
  const pairing = await enrollment.json();
  assert.equal((await f.request("/agent/enroll", "unknown", "POST", {
    machine_token: "pm_" + "c".repeat(64),
  }, { Authorization: "Bearer " + pairing.token })).status, 200);
  const paired = await (await f.request(path, key.token)).json();
  const nodeResponse = await f.request(path + "/nodes", key.token, "POST", {
    name: "Private node", settings: {
      protocol: "shadowsocks", listen: "127.0.0.1", port: 8388,
      server: "node.example.invalid", server_port: 8388, cipher: "aes-128-gcm",
    },
  }, { "If-Match": `"${paired.revision}"` });
  assert.equal(nodeResponse.status, 201, await nodeResponse.clone().text());
  const node = await nodeResponse.json();
  const nodePath = path + "/nodes/" + node.node_id;
  for (const endpoint of ["", "/health", "/dns-expectation", "/dns-check"])
    assert.equal((await f.request(nodePath + endpoint, key.token)).status, 200, endpoint);
  assert.equal((await f.request(path + "/certificates", key.token)).status, 200);
  assert.equal((await f.request(path + "/nodes", key.token)).status, 200);
  assert.equal((await f.request(path + "/presence", key.token)).status, 200);
  for (const endpoint of ["/machines", "/machines/summary", path + "/usage", path + "/usage-summary"])
    assert.equal((await f.request(endpoint, key.token)).status, 200, endpoint);
  const until = new Date(), since = new Date(until.getTime() - 60000);
  const range = "?from=" + since.toISOString() + "&to=" + until.toISOString();
  assert.equal((await f.request(path + "/resources/history" + range, key.token)).status, 200);
  for (const endpoint of ["/presence/history", "/traffic"])
    assert.equal((await f.request(path + endpoint + range + "&node_id=" + node.node_id, key.token)).status, 200, endpoint);
  const dnsResponse = await f.request("/dns-connections", key.token, "POST", {
    name: "Personal DNS", provider: "cloudflare", zone_id: "a".repeat(32),
    zone_name: "example.com", names: ["node.example.com"], token: "synthetic-cloudflare-token-123456789",
  });
  assert.equal(dnsResponse.status, 201);
  const dns = await dnsResponse.json();
  const dnsPath = "/dns-connections/" + dns.id;
  const dnsRead = await f.request(dnsPath, key.token);
  assert.equal(dnsRead.status, 200);
  assert.equal((await dnsRead.text()).includes("synthetic-cloudflare"), false);
  assert.equal((await f.request(dnsPath, "bob")).status, 404);
  assert.equal((await f.request("/admin/audit", key.token)).status, 403);
  await f.db.prepare("UPDATE members SET role='admin' WHERE id=?").bind(f.ids.alice).run();
  assert.equal((await f.request("/admin/audit", key.token)).status, 200);
  await f.db.prepare("UPDATE members SET role='member' WHERE id=?").bind(f.ids.alice).run();
  assert.equal((await f.request("/admin/audit", key.token)).status, 403);
  const before = await (await f.request(path, key.token)).json();
  const actor: Principal = {
    id: f.ids.alice, role: "member", kind: "key", key_id: key.key.id,
    hash: await digest(key.token), created_at: key.key.created_at,
  };
  await f.request("/api-keys/" + key.key.id + "/revoke", "alice", "POST", {});
  await assert.rejects(new MachineRepository(f.db).rename(actor, machine.id, before.revision, { name: "Revoked" }), {
    code: "revision_conflict",
  });
  assert.equal((await f.request(path, key.token)).status, 401);
  assert.equal((await f.request(dnsPath, key.token)).status, 401);
  assert.equal((await f.request("/sources/" + source.id, key.token)).status, 401);
  assert.equal((await (await f.request(path, "alice")).json()).name, "Renamed server");
});
