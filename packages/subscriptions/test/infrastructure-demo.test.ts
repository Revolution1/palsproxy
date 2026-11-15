import test from "node:test";
import assert from "node:assert/strict";
import { initialData, demoNodes } from "../../../apps/web/src/demo/store.ts";
import {
  knownOnline,
  nodeHealth,
  syncHostedSources,
  validateNodeDraft,
} from "../../../apps/web/src/demo/infrastructure.ts";
test("online members deduplicate across nodes and exclude stale and paused snapshots", () => {
  const d = structuredClone(initialData),
    infra = d.infrastructure;
  assert.deepEqual([...knownOnline(infra, infra.nodes)].sort(), [
    "lily",
    "sam",
    "you",
  ]);
  infra.nodes.find((n) => n.id === "tokyo-home")!.enabled = false;
  assert.deepEqual([...knownOnline(infra, infra.nodes)].sort(), ["sam", "you"]);
  infra.machines.find((m) => m.id === "tokyo")!.state = "offline";
  assert.equal(knownOnline(infra, infra.nodes).size, 0);
  assert.equal(nodeHealth(infra.nodes[0], infra.machines[0]).label, "未知");
});
test("source projection removes unavailable nodes, preserves sharing and stable identities", () => {
  const d = structuredClone(initialData),
    source = d.sources.find((s) => s.id === "hosted-tokyo")!;
  source.sharing = "groups";
  source.groupIds = ["close"];
  const prior = demoNodes([source]).map((n) => n.id);
  assert.deepEqual(prior, ["tokyo-daily", "tokyo-home"]);
  d.infrastructure.nodes.find((n) => n.id === "tokyo-daily")!.enabled = false;
  syncHostedSources(d);
  assert.deepEqual(
    demoNodes([source]).map((n) => n.id),
    ["tokyo-home"],
  );
  assert.equal(source.sharing, "groups");
  assert.deepEqual(source.groupIds, ["close"]);
  d.infrastructure.nodes.find((n) => n.id === "tokyo-home")!.dns = "mismatch";
  syncHostedSources(d);
  assert.equal(source.status, "pending");
  assert.equal(demoNodes([source]).length, 0);
});
test("certificate warnings preserve still-valid nodes and quarantine is not cleared by projection", () => {
  const d = structuredClone(initialData),
    source = d.sources.find((s) => s.id === "hosted-tokyo")!;
  const node = d.infrastructure.nodes.find((n) => n.id === "tokyo-home")!;
  assert.equal(nodeHealth(node, d.infrastructure.machines[0]).label, "需关注");
  source.status = "quarantined";
  syncHostedSources(d);
  assert.equal(source.status, "quarantined");
  assert.equal(demoNodes([source]).length, 0);
});
test("node setup rejects conflicting transport ports, duplicate domains and invalid hosts", () => {
  const infra = structuredClone(initialData.infrastructure);
  const draft = {
    name: "新节点",
    host: "new.example.invalid",
    port: 443,
    protocol: "Trojan",
  };
  assert.match(
    validateNodeDraft(infra.machines[0], infra.nodes, draft),
    /占用/,
  );
  assert.equal(
    validateNodeDraft(infra.machines[0], infra.nodes, { ...draft, port: 9443 }),
    "",
  );
  assert.match(
    validateNodeDraft(infra.machines[0], infra.nodes, {
      ...draft,
      host: "127.0.0.1",
      port: 9443,
    }),
    /演示域名/,
  );
  assert.match(
    validateNodeDraft(infra.machines[0], infra.nodes, {
      ...draft,
      host: "tokyo.example.invalid",
      port: 9443,
    }),
    /已绑定/,
  );
  assert.match(
    validateNodeDraft(infra.machines[1], infra.nodes, { ...draft, port: 9443 }),
    /接入/,
  );
});
