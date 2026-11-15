import test from "node:test";
import assert from "node:assert/strict";
import {
  machineSchema,
  nodesResponseSchema,
  machineCertificatesSchema,
} from "@palsproxy/contracts";
import { machineAttention, machineControlAttention } from "../src/features/machine-library/attention-model.ts";
const now = Date.parse("2026-11-05T00:00:00Z"),
  iso = (offset = 0) => new Date(now + offset).toISOString();
function fixture() {
  const id = crypto.randomUUID(),
    nodeId = crypto.randomUUID();
  const machine = machineSchema.parse({
    id,
    owner_id: crypto.randomUUID(),
    name: "Server",
    revision: 1,
    desired_revision: 2,
    enrollment_state: "paired",
    created_at: iso(),
    last_received_at: iso(),
    heartbeat: {
      boot_id: crypto.randomUUID(),
      sequence: 1,
      sampled_at: iso(),
      agent_version: "test",
      applied_revision: 2,
      core_state: "running",
    },
  });
  const nodes = nodesResponseSchema.parse({
    machine_id: id,
    machine_revision: 1,
    desired_revision: 2,
    items: [
      {
        node_id: nodeId,
        name: "Node",
        revision: 1,
        paused: false,
        settings: {
          protocol: "trojan",
          listen: "0.0.0.0",
          port: 443,
          server: "example.com",
          server_port: 443,
          server_name: "example.com",
          certificate_ref: "main",
        },
        member_ids: [],
        inactive_member_ids: [],
      },
    ],
  });
  const certificates = machineCertificatesSchema.parse({
    machine_id: id,
    sampled_at: iso(),
    valid_until: iso(90000),
    observation_state: "current",
    items: [
      {
        node_id: nodeId,
        node_name: "Node",
        revision: 1,
        observation_state: "current",
        validity: "valid",
        certificate: {
          fingerprint_sha256: "a".repeat(64),
          server_name: "example.com",
          not_before: iso(-86400000),
          not_after: iso(3 * 86400000),
          trust_store: "system",
        },
      },
    ],
  });
  return { machine, nodes, certificates };
}
test("attention routes certificate problems to the node and suppresses stale conclusions", () => {
  const f = fixture(),
    issues = () => machineAttention(f.machine, f.nodes, f.certificates, now);
  assert.equal(issues()[0].reason, "certificateExpiring");
  assert(issues()[0].path.endsWith("?tab=connection"));
  f.certificates.items[0].certificate!.reload_state = "retained_previous";
  assert.equal(issues()[0].reason, "certificateRetained");
  f.certificates.items[0].certificate!.not_after = iso(-1);
  assert.equal(issues()[0].reason, "certificateExpired");
  f.certificates.valid_until = iso();
  assert.equal(issues()[0].reason, "certificateUnknown");
  f.certificates.valid_until = iso(90000);
  f.certificates.items[0].revision = 2;
  assert.equal(issues()[0].reason, "certificateUnknown");
  f.machine.last_received_at = iso(-90001);
  assert.deepEqual(
    issues().map((i) => i.reason),
    ["stale"],
  );
});
test("pause intent and empty stopped fleet cannot be mistaken for a runtime failure", () => {
  const f = fixture(),
    issues = () => machineAttention(f.machine, f.nodes, f.certificates, now);
  f.nodes.items[0].paused = true;
  f.machine.heartbeat!.core_state = "stopped";
  assert.deepEqual(issues(), []);
  f.machine.heartbeat!.applied_revision = 1;
  assert.deepEqual(
    issues().map((i) => i.reason),
    ["applying", "pausePending"],
  );
  f.nodes.items = [];
  f.machine.heartbeat!.applied_revision = 2;
  assert.deepEqual(issues(), []);
  f.machine.heartbeat!.core_state = "failed";
  assert.equal(issues()[0].reason, "failed");
});

test("non-TLS nodes do not require certificates in attention summaries",()=>{
  const f=fixture();
  f.nodes.items[0].settings={protocol:"shadowsocks",listen:"127.0.0.1",port:443,server:"example.com",server_port:443,cipher:"aes-128-gcm"};
  f.certificates.items=[];
  assert.deepEqual(machineAttention(f.machine,f.nodes,f.certificates,now),[]);
  f.nodes.items[0].settings={protocol:"socks",tls_enabled:false,listen:"127.0.0.1",port:443,server:"example.com",server_port:443};
  assert.deepEqual(machineAttention(f.machine,f.nodes,f.certificates,now),[]);
  f.nodes.items[0].settings={...f.nodes.items[0].settings,tls_enabled:true,server_name:"example.com",certificate_ref:"main"};
  assert.equal(machineAttention(f.machine,f.nodes,f.certificates,now)[0].reason,"certificateUnknown");
});

test("inventory and detail share the same control issue and recovery destination",()=>{
 const f=fixture();
 for(const state of ["pending","revoked"] as const){f.machine.enrollment_state=state;const issue=machineControlAttention(f.machine,now);assert.equal(issue?.reason,state);assert.equal(issue?.path,"/machines/"+f.machine.id+"?tab=settings");assert.deepEqual(machineAttention(f.machine,f.nodes,f.certificates,now)[0],issue);}
 f.machine.enrollment_state="paired";f.machine.last_received_at=iso(-90001);assert.equal(machineControlAttention(f.machine,now)?.reason,"stale");
});
