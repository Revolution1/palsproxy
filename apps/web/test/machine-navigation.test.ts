import test from "node:test";
import assert from "node:assert/strict";
import {
  machineTab,
  machineTabs,
} from "../src/features/machine-library/navigation.ts";
test("server task tabs and legacy links resolve to their resource", () => {
  for (const tab of machineTabs) assert.equal(machineTab(tab), tab);
  assert.equal(machineTab("connection"), "nodes");
  assert.equal(machineTab("domains"), "nodes");
  assert.equal(machineTab("monitoring"), "overview");
  assert.equal(machineTab(null), "overview");
  assert.equal(machineTab("missing"), "overview");
});
