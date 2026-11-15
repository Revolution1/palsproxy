import test from "node:test";
import assert from "node:assert/strict";
import {
  agentConfigurationSchema,
  nodeProvisionSchema,
} from "@palsproxy/contracts";
test("issued certificate selection is a bounded private runtime binding, not a member-supplied path", () => {
  const machine = "11111111-1111-4111-8111-111111111111";
  const settings = {
    protocol: "trojan",
    listen: "127.0.0.1",
    port: 8443,
    server: "node.example.invalid",
    server_port: 443,
    server_name: "node.example.invalid",
    certificate_ref: "main",
  };
  const binding = {
    request_id: "33333333-3333-4333-8333-333333333333",
    csr_sha256: "a".repeat(64),
    fingerprint_sha256: "b".repeat(64),
  };
  const node = {
    node_id: "22222222-2222-4222-8222-222222222222",
    machine_id: machine,
    revision: 1,
    settings,
    members: [],
    issued_certificate: binding,
  };
  const snapshot = { machine_id: machine, revision: 1, nodes: [node] };
  assert.ok(agentConfigurationSchema.safeParse(snapshot).success);
  for (const bad of [
    { ...binding, request_id: "/tmp/private.pem" },
    { ...binding, csr_sha256: "bad" },
    { ...binding, fingerprint_sha256: "bad" },
    { ...binding, private_key: "secret" },
    null,
  ]) {
    assert.equal(
      agentConfigurationSchema.safeParse({
        ...snapshot,
        nodes: [{ ...node, issued_certificate: bad }],
      }).success,
      false,
    );
  }
  assert.equal(
    nodeProvisionSchema.safeParse({
      name: "Node",
      settings,
      issued_certificate: binding,
    }).success,
    false,
  );
  assert.equal(
    nodeProvisionSchema.safeParse({
      name: "Node",
      settings: { ...settings, issued_certificate: binding },
    }).success,
    false,
  );
});
