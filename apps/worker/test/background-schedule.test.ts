import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  backgroundCrons,
  backgroundLane,
  maintenanceTask,
} from "../src/domain/background-schedule.ts";
import { scheduled } from "../src/scheduled.ts";

test("deployment variants use the same four distinct background lanes", () => {
  const crons = Object.values(backgroundCrons);
  assert.equal(new Set(crons).size, 4);
  for (const name of [
    "wrangler.jsonc",
    "wrangler.local.jsonc",
    "../../wrangler.jsonc",
    ...(existsSync(new URL("../wrangler.deploy.jsonc", import.meta.url))
      ? ["wrangler.deploy.jsonc"]
      : []),
    "wrangler.deploy.example.jsonc",
  ]) {
    const text = readFileSync(new URL("../" + name, import.meta.url), "utf8");
    assert.match(
      text,
      /"BackgroundTaskRunner"\s*:\s*\{\s*"type"\s*:\s*"durable-object",\s*"storage"\s*:\s*"sqlite"/,
    );
    if (name === "../../wrangler.jsonc") {
      const root = JSON.parse(text);
      assert.equal(root.vars.DATABASE_WRITE_BUDGET_MODE,"off");
      assert.equal(root.vars.DATABASE_PROVIDER,"postgres");
      assert.equal(root.d1_databases,undefined);
      assert.doesNotMatch(text, /"DATABASE_BUDGET"/);
      // Cloudflare requires previously provisioned classes to stay declared on upgrades.
      assert.equal(root.exports.DatabaseBudget.storage, "sqlite");
    } else if (name.endsWith("wrangler.jsonc") || name === "wrangler.deploy.example.jsonc") {
      assert.match(text, /"name"\s*:\s*"DATABASE_BUDGET"/);
      assert.match(
        text,
        /"DatabaseBudget"\s*:\s*\{\s*"type"\s*:\s*"durable-object",\s*"storage"\s*:\s*"sqlite"/,
      );
      assert.match(text, /"DATABASE_WRITE_BUDGET_MODE"\s*:\s*"enforce"/);
    }
    assert.doesNotMatch(text, /"migrations"\s*:/);
    assert.match(text, /"BACKGROUND_EXECUTION_MODE"\s*:\s*"durable"/);
    assert.deepEqual(
      JSON.parse(text.match(/"crons"\s*:\s*(\[[^\]]+\])/)![1]!),
      crons,
    );
  }
  for (const [key, cron] of Object.entries(backgroundCrons))
    assert.equal(backgroundLane(cron), key);
});

test("maintenance rotates independently of delivery delay and never starves a lane across hour boundaries", () => {
  const counts = { sources: 0, renewals: 0, retention: 0 };
  const start = Date.UTC(2026, 10, 11, 23, 4);
  for (let i = 0; i < 24; i++) counts[maintenanceTask(start + i * 300_000)]++;
  assert.deepEqual(counts, { sources: 8, renewals: 8, retention: 8 });
  assert.equal(maintenanceTask(240_000), "sources");
  assert.equal(maintenanceTask(540_000), "renewals");
  assert.equal(maintenanceTask(840_000), "retention");
  for (const time of [NaN, -1, Infinity])
    assert.throws(() => maintenanceTask(time));
});

test("an unknown trigger fails before accessing data rather than executing every job", async () => {
  const env = Object.defineProperty({}, "DB", {
    get() {
      assert.fail("DB must not be accessed");
    },
  });
  await assert.rejects(
    scheduled({ cron: "unexpected" } as any, env as any),
    /Unrecognized background schedule/,
  );
});
