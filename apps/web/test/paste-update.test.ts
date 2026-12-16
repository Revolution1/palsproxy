import test from "node:test";
import assert from "node:assert/strict";
import {
  applyRenameRules,
  numberedRows,
} from "../src/features/source-library/rename-rules.ts";

const rows = [
  { name: "香港 01", protocol: "ss" },
  { name: "香港 02", protocol: "ss" },
  { name: "香港 03", protocol: "trojan" },
  { name: "香港 02", protocol: "ss" },
] as const;
const base = {
  find: "",
  replacement: "",
  regex: false,
  prefix: "",
  suffix: "",
};
test("paste replays filters, regex captures and literal replacements on fresh names in order", () => {
  const job = {
    rows: [...rows],
    rules: [
      {
        ...base,
        query: "香港",
        protocol: "ss" as const,
        regex: true,
        find: "香港 (\\d+)",
        replacement: "HK-$1",
        prefix: "A ",
      },
      { ...base, query: "hk-", find: "HK", replacement: "$1", suffix: " B" },
    ],
  };
  const expected = ["A $1-01 B", "A $1-02 B", "香港 03", "A $1-02 B"];
  assert.deepEqual(applyRenameRules(job), expected);
  assert.deepEqual(applyRenameRules(job), expected);
});
test("paste respects a checked subset and stops expanding names", () => {
  const only = [numberedRows([...rows])[3]];
  assert.deepEqual(
    applyRenameRules({
      rows: [...rows],
      rules: [{ ...base, only, prefix: "Selected " }],
    }),
    ["香港 01", "香港 02", "香港 03", "Selected 香港 02"],
  );
  assert.equal(
    applyRenameRules({
      rows: [...rows],
      rules: [{ ...base, prefix: "a".repeat(80) }, base],
    }),
    "invalidName",
  );
});
