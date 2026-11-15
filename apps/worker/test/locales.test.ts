import test from "node:test";
import assert from "node:assert/strict";
import { zhCN } from "../../web/src/i18n/zh-CN.ts";
import { en } from "../../web/src/i18n/en.ts";
function flatten(
  value: Record<string, unknown>,
  prefix = "",
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, v]) =>
      typeof v === "string"
        ? [[prefix + key, v]]
        : Object.entries(
            flatten(v as Record<string, unknown>, prefix + key + "."),
          ),
    ),
  );
}
test("Chinese and English dictionaries cover identical messages and interpolation variables", () => {
  const zh = flatten(zhCN),
    english = flatten(en);
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(english).sort());
  for (const [key, text] of Object.entries(zh)) {
    assert.ok(english[key].trim(), key);
    assert.deepEqual(
      [...text.matchAll(/\{\{([^}]+)\}\}/g)].map((m) => m[1]).sort(),
      [...english[key].matchAll(/\{\{([^}]+)\}\}/g)].map((m) => m[1]).sort(),
      key,
    );
  }
});
