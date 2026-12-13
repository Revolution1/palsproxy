import test from "node:test";
import assert from "node:assert/strict";
import {
  toggleCandidate,
  previewSourceNodes,
  subscriptionChanges,
  subscriptionNodeChanges,
} from "../src/features/subscription-library/node-preview.ts";
import type { OutputInputs, SubscriptionInput } from "@palsproxy/contracts";

const sourceId = crypto.randomUUID();
const a = crypto.randomUUID(),
  b = crypto.randomUUID(),
  missing = crypto.randomUUID();
const source = {
  id: sourceId,
  name: "Source",
  status: "active" as const,
  distribution_paused: false,
  nodes: [
    { id: a, name: "A", protocol: "ss" as const },
    { id: b, name: "B", protocol: "trojan" as const },
  ],
};
const binding: OutputInputs[number] = {
  source_id: sourceId,
  required: false,
  selector: { mode: "all" },
};

test("automatic rule previews use original names and detect rule changes", () => {
  const rules: OutputInputs[number] = {
    ...binding,
    selector: { mode: "rules", name_contains: "a", protocols: ["ss"] },
    output_aliases: { [a]: "Home" },
  };
  const nodes = previewSourceNodes(rules, source);
  assert.deepEqual(
    nodes.map((node) => node.reason),
    ["included", "ruleExcluded"],
  );
  assert.equal(nodes[0].name, "Home");
  const saved: SubscriptionInput = {
    name: "Daily",
    target: "clash-meta",
    inputs: [rules],
  };
  assert.deepEqual(
    subscriptionChanges(saved, {
      ...saved,
      inputs: [
        {
          ...rules,
          selector: { mode: "rules", name_contains: "b", protocols: ["ss"] },
        },
      ],
    }).changed,
    [sourceId],
  );
  assert.deepEqual(
    subscriptionChanges(saved, {
      ...saved,
      inputs: [
        {
          ...rules,
          selector: { mode: "rules", name_contains: " A ", protocols: ["ss"] },
        },
      ],
    }).changed,
    [],
  );
});

test("safe node preview distinguishes selection, unavailable sources, aliases and missing fixed IDs", () => {
  const all = previewSourceNodes(
    { ...binding, output_aliases: { [a]: " Alias " } },
    source,
  );
  assert.deepEqual(
    all.map((row) => row.reason),
    ["included", "included"],
  );
  assert.equal(all[0].name, "Alias");
  assert.equal(all[0].originalName, "A");
  assert.equal(source.nodes[0].name, "A");
  assert.deepEqual(
    previewSourceNodes(
      { ...binding, selector: { mode: "fixed", node_ids: [a] } },
      source,
    ).map((row) => row.reason),
    ["included", "notSelected"],
  );
  assert.deepEqual(
    previewSourceNodes(
      { ...binding, selector: { mode: "fixed", node_ids: [a, missing] } },
      source,
    ).map((row) => row.reason),
    ["selectionUnavailable", "notSelected", "missing"],
  );
  for (const unavailable of [
    { ...source, status: "archived" as const },
    { ...source, distribution_paused: true },
  ]) {
    assert(
      previewSourceNodes(binding, unavailable).every(
        (row) => row.reason === "sourceUnavailable",
      ),
    );
  }
});

test("node changes retain source identity and compare selection and aliases on one current snapshot", () => {
  const sources = new Map([[sourceId, source]]);
  const before: OutputInputs = [
    { ...binding, selector: { mode: "fixed", node_ids: [a] } },
  ];
  const draft: OutputInputs = [
    { ...binding, output_aliases: { [a]: " New A " } },
  ];
  const result = subscriptionNodeChanges(before, draft, sources);
  assert.deepEqual(
    result.changes.map((change) => [
      change.kind,
      change.node.id,
      change.node.name,
      change.previousName,
    ]),
    [
      ["renamed", a, "New A", "A"],
      ["added", b, "B", undefined],
    ],
  );
  assert.deepEqual(result.unavailable, []);
  assert.deepEqual(
    subscriptionNodeChanges(draft, before, sources).changes.map(
      (change) => change.kind,
    ),
    ["renamed", "removed"],
  );
  const duplicateIdSource = {
    ...source,
    id: crypto.randomUUID(),
    name: "Another source",
  };
  sources.set(duplicateIdSource.id, duplicateIdSource);
  const moved = subscriptionNodeChanges(
    [binding],
    [{ ...binding, source_id: duplicateIdSource.id }],
    sources,
  );
  assert.deepEqual(
    moved.changes.map((change) => change.kind),
    ["removed", "removed", "added", "added"],
  );
});

test("upstream changes are not misreported as draft changes and missing data stays incomplete", () => {
  const newer = {
    ...source,
    nodes: [
      ...source.nodes,
      { id: missing, name: "New upstream node", protocol: "ss" as const },
    ],
  };
  assert.deepEqual(
    subscriptionNodeChanges([binding], [binding], new Map([[sourceId, newer]])),
    { changes: [], unavailable: [] },
  );
  const unavailable = subscriptionNodeChanges([binding], [], new Map());
  assert.deepEqual(unavailable, { changes: [], unavailable: [sourceId] });
  const fixed: OutputInputs = [
    { ...binding, selector: { mode: "fixed", node_ids: [a, missing] } },
  ];
  assert.deepEqual(
    subscriptionNodeChanges(fixed, fixed, new Map([[sourceId, source]])),
    { changes: [], unavailable: [sourceId] },
  );
  assert.deepEqual(
    subscriptionNodeChanges(
      [binding],
      [],
      new Map([[sourceId, { ...source, distribution_paused: true }]]),
    ),
    { changes: [], unavailable: [sourceId] },
  );
});

test("change summary compares saved configuration with draft, independent of object or fixed-ID order", () => {
  const saved: SubscriptionInput = {
    name: "Daily",
    target: "clash-meta",
    inputs: [
      {
        ...binding,
        selector: { mode: "fixed", node_ids: [a, b] },
        output_aliases: { [a]: "A", [b]: "B" },
      },
    ],
  };
  const reordered: SubscriptionInput = {
    ...saved,
    template: null,
    inputs: [
      {
        ...saved.inputs[0],
        selector: { mode: "fixed", node_ids: [b, a] },
        output_aliases: { [b]: " B ", [a]: "A" },
      },
    ],
  };
  assert.deepEqual(subscriptionChanges(saved, reordered), {
    added: [],
    removed: [],
    changed: [],
    order: false,
    name: false,
    target: false,
    template: false,
    parameters: false,
  });
  const next = crypto.randomUUID();
  const draft: SubscriptionInput = {
    ...saved,
    name: "Trip",
    inputs: [
      { ...binding, required: true },
      { ...binding, source_id: next },
    ],
    template: { recipe_id: crypto.randomUUID(), version: 1 },
  };
  const changes = subscriptionChanges(saved, draft);
  assert.deepEqual(changes.added, [next]);
  assert.deepEqual(changes.changed, [sourceId]);
  assert.equal(changes.name, true);
  assert.equal(changes.template, true);
  assert.deepEqual(subscriptionChanges(draft, saved).removed, [next]);
  assert.equal(
    subscriptionChanges(draft, {
      ...draft,
      inputs: [...draft.inputs].reverse(),
    }).order,
    true,
  );
});

test("processing summary detects independent parameter changes and ignores map ordering", () => {
  const saved: SubscriptionInput = {
    name: "Parameters",
    target: "clash-meta",
    inputs: [binding],
    template: {
      recipe_id: crypto.randomUUID(),
      version: 1,
      params: { port: 7894, lan: false },
    },
    script: {
      recipe_id: crypto.randomUUID(),
      version: 1,
      params: { label: "" },
    },
  };
  const draft = structuredClone(saved);
  draft.template!.params = { lan: false, port: 7894 };
  assert.equal(subscriptionChanges(saved, draft).parameters, false);
  draft.script!.params = { label: "New" };
  assert.equal(subscriptionChanges(saved, draft).parameters, true);
  assert.equal(subscriptionChanges(saved, draft).template, false);
  draft.script = structuredClone(saved.script);
  draft.template!.params = {};
  assert.equal(subscriptionChanges(saved, draft).parameters, true);
});

test("dynamic exclusions preserve future matches, follow the original name and can be removed", () => {
  const updated = {
    ...source,
    nodes: [
      ...source.nodes,
      { id: missing, name: "Tokyo 02", protocol: "ss" as const },
    ],
  };
  for (const selector of [
    binding.selector,
    { mode: "rules" as const, name_contains: "", protocols: ["ss" as const] },
  ]) {
    const input = { ...binding, selector };
    const excluded = toggleCandidate(input, a);
    const rows = previewSourceNodes(excluded, updated);
    assert.equal(rows[0].reason, "excluded");
    assert.equal(rows[2].reason, "included");
    assert.equal(rows[2].metadata?.region, "JP");
    assert.deepEqual(toggleCandidate(excluded, a), input);
    assert.deepEqual(
      subscriptionNodeChanges(
        [input],
        [excluded],
        new Map([[sourceId, updated]]),
      ).changes.map((c) => c.kind),
      ["removed"],
    );
  }
});
