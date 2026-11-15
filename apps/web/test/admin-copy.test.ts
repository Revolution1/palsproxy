import test from "node:test";
import assert from "node:assert/strict";
import {en} from "../src/i18n/en.ts";
import {zhCN} from "../src/i18n/zh-CN.ts";

test("administration recovery and impact messages have translated text", () => {
  for (const locale of [en, zhCN]) {
    for (const key of ["joined", "suspendImpact", "restoreImpact", "roleImpact"] as const) assert.ok(locale.memberAdmin[key].trim().length > 0, key);
    for (const key of ["reveal", "link", "recoveryHint"] as const) assert.ok(locale.inviteAdmin[key].trim().length > 0, key);
  }
});
