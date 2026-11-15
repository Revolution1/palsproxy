import test from "node:test";
import assert from "node:assert/strict";
import {
  parseRecord,
  recordDraft,
  recordSummary,
  sourceConfigurationChanged,
} from "../../../apps/web/src/features/resource-records/model.ts";
import { initialData, demoNodes } from "../../../apps/web/src/demo/store.ts";
import { syncHostedSources } from "../../../apps/web/src/demo/infrastructure.ts";

test("optional records distinguish blank from zero and reject invalid numbers", () => {
  const draft = recordDraft();
  assert.equal(parseRecord(draft), undefined);
  const zero = parseRecord({
    ...draft,
    monthlyCost: "0",
    monthlyTrafficGb: "0",
  });
  assert.equal(zero?.monthlyCost, 0);
  assert.equal(recordSummary(zero).traffic, "0 GB / 月");
  for (const value of ["-1", "Infinity", "1e3", "1.001", "1000000001"]) {
    assert.throws(() => parseRecord({ ...draft, monthlyCost: value }));
    assert.throws(() => parseRecord({ ...draft, monthlyTrafficGb: value }));
  }
  assert.throws(() => parseRecord({ ...draft, currency: "bogus" }));
  assert.throws(() => parseRecord({ ...draft, trafficNote: "a".repeat(161) }));
  const valid = parseRecord({
    ...draft,
    monthlyCost: "4.99",
    currency: "USD",
    monthlyTrafficGb: "1000",
    trafficNote: " 出站，每月15日重置 ",
  });
  assert.equal(valid?.trafficNote, "出站，每月15日重置");
  assert.deepEqual(parseRecord(recordDraft(valid)), valid);
});
test("record changes do not alter source configuration, node projection or release", () => {
  const data = structuredClone(initialData);
  const before = structuredClone(data.sources[0]);
  const nodes = demoNodes(data.sources);
  const profiles = structuredClone(data.profiles);
  data.sources[0].record = {
    currency: "CNY",
    monthlyCost: 39,
    monthlyTrafficGb: 150,
  };
  data.infrastructure.machines[0].record = {
    currency: "USD",
    monthlyCost: 5,
    monthlyTrafficGb: 1000,
  };
  syncHostedSources(data);
  assert.equal(sourceConfigurationChanged(before, data.sources[0]), false);
  assert.deepEqual(demoNodes(data.sources), nodes);
  assert.deepEqual(data.profiles, profiles);
  assert.equal(
    sourceConfigurationChanged(before, {
      ...data.sources[0],
      sharing: "circle",
    }),
    true,
  );
  assert.equal(
    sourceConfigurationChanged(before, {
      ...data.sources[0],
      distribution: { maxIps: 5, windowHours: 6 },
    }),
    true,
  );
});
