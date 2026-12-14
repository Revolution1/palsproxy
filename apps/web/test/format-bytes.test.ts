import assert from "node:assert/strict";
import test from "node:test";
import { formatBytes } from "../src/lib/format-bytes.ts";

test("usage counters use the same binary units as source quotas", () => {
  assert.equal(formatBytes("0", "en"), "0 B");
  assert.equal(formatBytes("1023", "en"), "1,023 B");
  assert.equal(formatBytes(1024, "en"), "1 KiB");
  assert.equal(formatBytes("1048575", "en"), "1 MiB");
  assert.equal(formatBytes("2980321367", "zh-CN"), "2.78 GiB");
  assert.equal(formatBytes("8696673623", "en"), "8.1 GiB");
  assert.equal(formatBytes("1152921504606846976", "en"), "1 EiB");
});
