import test from "node:test";
import assert from "node:assert/strict";
import {
  machineTab,
  machineTabs,
  machinePath,
} from "../src/features/machine-library/navigation.ts";
test("server task tabs and legacy links resolve to their resource", () => {
  for (const tab of machineTabs) assert.equal(machineTab(tab), tab);
  assert.equal(machineTab("connection"), "nodes");
  assert.equal(machineTab("domains"), "nodes");
  assert.equal(machineTab("monitoring"), "monitoring");
  assert.equal(machineTab(null), "overview");
  assert.equal(machineTab("missing"), "overview");
});

test("switching servers keeps the time range, metric and list context but drops endpoint scope", () => {
  const params = new URLSearchParams(
    "q=foo&connection=connected&cursor=abc&tab=monitoring&metric=resources&hours=6&node=n&presence_node=p",
  );
  assert.equal(
    machinePath("next", params, "monitoring"),
    "/machines/next?q=foo&connection=connected&cursor=abc&tab=monitoring&metric=resources&hours=6",
  );
  assert.equal(
    machinePath("", params),
    "/machines?q=foo&connection=connected&cursor=abc",
  );
});
