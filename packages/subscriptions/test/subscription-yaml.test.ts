import assert from "node:assert/strict";
import test from "node:test";
import {
  formatSubscriptionYaml,
  parseSubscriptionYaml,
  type DocumentDraft,
} from "../src/subscription-yaml.ts";

const ref = "10000000-0000-4000-8000-000000000001";
const id = "10000000-0000-4000-8000-000000000002";
const draft: DocumentDraft = {
  inputs: [
    {
      source_id: ref,
      required: true,
      source_alias: "main",
      selector: { mode: "all", excluded_node_ids: [id] },
    },
    {
      source_id: id,
      required: false,
      selector: { mode: "fixed", node_ids: [ref] },
      output_aliases: { [ref]: "Tokyo" },
    },
  ],
  plan: {
    groups: [
      {
        id: "first",
        name: "Daily",
        type: "fallback",
        members: [
          { kind: "node", ref: id + ":" + ref },
          { kind: "nodes", source_alias: "main", region: "US" },
          { kind: "group", id: "jp" },
        ],
      },
      {
        id: "jp",
        name: "Japan",
        type: "select",
        members: [
          { kind: "nodes", source_id: id },
          { kind: "builtin", name: "DIRECT" },
        ],
      },
    ],
    rules: [
      {
        type: "DOMAIN-SUFFIX",
        value: "example.jp",
        policy: { kind: "group", id: "jp" },
        comment: "Keep this note",
      },
      { type: "MATCH", policy: { kind: "group", id: "first" } },
    ],
  },
};
const text = formatSubscriptionYaml(draft);
test("subscription YAML preserves ordered mixed members, selections, notes and anonymous sources", () => {
  assert.deepEqual(parseSubscriptionYaml(text, true), { draft });
  const inputs = { inputs: draft.inputs };
  assert.deepEqual(
    parseSubscriptionYaml(formatSubscriptionYaml(inputs), false),
    { draft: inputs },
  );
});
test("draft rejects broken references, cycles, unsafe YAML and uneditable keys at the problem line", () => {
  for (const [old, next, error] of [
    ["group: jp", "group: first", "cycle"],
    ["source: main", "source: ghost", "binding"],
    ["MATCH,Daily", "MATCH,Unknown", "outlet"],
    ["type: fallback", "type: bogus", "group"],
    ["sources:", "sources: &s", "yaml"],
    ["required: true", "url: example", "input"],
    ["required: true", "required: true # lost", "annotation"],
    ["groups:", "proxy-groups:", "unknown"],
  ]) {
    const result = parseSubscriptionYaml(text.replace(old, next), true);
    assert.ok("error" in result, old);
    assert.equal(result.error, error);
    assert.ok(result.line >= 1);
  }
  assert.ok("error" in parseSubscriptionYaml(text, false));
});
