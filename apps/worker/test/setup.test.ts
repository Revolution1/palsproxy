import { apiAssets } from "./fixtures/openapi.ts";
import { createTestWorker } from "./fixtures/miniflare.ts";
import { subscriptionTargetSchema } from "@palsproxy/contracts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { D1Database } from "@cloudflare/workers-types";
import {
  apiErrorSchema,
  capabilitiesSchema,
  systemStatusSchema,
  setupResponseSchema,
} from "@palsproxy/contracts";
import app from "../src/index.ts";
const secret = "test-only-setup-secret-not-a-production-credential";
const input = {
  siteName: "Test Circle",
  ownerName: "Owner",
  ownerEmail: "owner@example.invalid",
};
async function fixture(migrate = true) {
  const mf = createTestWorker({
    modules: true,
    script: "export default { fetch() { return new Response('test'); } }",
    compatibilityDate: "2026-08-06",
    d1Databases: { DB: "test-database" },
  });
  const db = await mf.getD1Database("DB");
  if (migrate) {
    let sql = await readFile(
      new URL(
        "../../../packages/database/migrations/0001_instance.sql",
        import.meta.url,
      ),
      "utf8",
    );
    sql += "\n" + await readFile(new URL("../../../packages/database/migrations/0088_site_preferences.sql", import.meta.url), "utf8");
    sql += "\n" + await readFile(new URL("../../../packages/database/migrations/0089_audit_request_reference.sql", import.meta.url), "utf8");
    for (const statement of sql
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean))
      await db.prepare(statement).run();
  }
  const env = { DB: db as unknown as D1Database, SETUP_SECRET: secret };
  const request = (
    body: unknown = input,
    key = "test-idempotency-0001",
    token = secret,
    origin?: string,
  ) =>
    app.request(
      "http://localhost/api/v1/setup",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
          "Idempotency-Key": key,
          ...(origin ? { Origin: origin } : {}),
        },
        body: JSON.stringify(body),
      },
      env,
    );
  return { mf, db, env, request };
}
test("discovery is honest; missing storage and unknown routes fail closed", async () => {
  const cap = await app.request("/api/v1/capabilities", {}, {});
  const body = await cap.json();
  capabilitiesSchema.parse(body);
  assert.equal(body.bundled_agent_version, null);
  const bundled = await app.request("/api/v1/capabilities", {}, { BUNDLED_AGENT_VERSION: "0.1.0-rc.6" });
  assert.equal(capabilitiesSchema.parse(await bundled.json()).bundled_agent_version, "0.1.0-rc.6");
  assert.deepEqual(body.client_targets, subscriptionTargetSchema.options);
  assert.equal(body.authentication.api_keys, true);
  const spec = await (await app.request("/api/v1/openapi.json", {}, { ASSETS: apiAssets("d1") })).json();
  assert.equal(
    spec.paths["/api/v1/setup"].post.operationId,
    "initializeInstance",
  );
  assert.equal(
    spec.paths["/api/v1/setup"].post.requestBody.content["application/json"]
      .schema.additionalProperties,
    false,
  );
  assert.equal((await app.request("/api/v1/me", {}, {})).status, 404);
  assert.equal(
    (await app.request("/api/v1/system/status", {}, {})).status,
    503,
  );
  assert.equal(cap.headers.get("Cache-Control"), "no-store");
});
test("setup validates authorization, origin, shape and body size without persisting", async (t) => {
  const f = await fixture();
  t.after(() => f.mf.dispose());
  assert.equal((await f.request(input, undefined, "wrong")).status, 401);
  assert.equal(
    (await f.request(input, undefined, secret, "https://untrusted.invalid"))
      .status,
    403,
  );
  assert.equal((await f.request({ ...input, ownerEmail: "bad" })).status, 400);
  assert.equal((await f.request({ ...input, role: "owner" })).status, 400);
  assert.equal((await f.request(input, "short")).status, 400);
  assert.equal(
    (await f.request({ ...input, siteName: "a".repeat(5000) })).status,
    413,
  );
  const malformed = await app.request(
    "/api/v1/setup",
    {
      method: "POST",
      headers: {
        Authorization: "Bearer " + secret,
        "Content-Type": "application/json",
      },
      body: "{",
    },
    f.env,
  );
  assert.equal(malformed.status, 400);
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) AS n FROM members")
      .first<{ n: number }>())!.n,
    0,
  );
});
test("setup persists once, replays safely and never exposes owner identity", async (t) => {
  const f = await fixture();
  t.after(() => f.mf.dispose());
  const first = await f.request();
  assert.equal(first.status, 201);
  setupResponseSchema.parse(await first.json());
  const repeat = await f.request();
  assert.equal(repeat.status, 200);
  assert.equal((await repeat.json()).replayed, true);
  const event = await f.db.prepare("SELECT request_id FROM audit_events WHERE action='instance.initialize'").first();
  assert.ok(first.headers.get("X-Request-Id"));
  assert.equal(event?.request_id, first.headers.get("X-Request-Id"));
  assert.notEqual(event?.request_id, repeat.headers.get("X-Request-Id"));
  assert.equal(
    (await f.request({ ...input, siteName: "Changed" })).status,
    409,
  );
  assert.equal((await f.request(input, "another-request-0001")).status, 409);
  const status = await app.request("/api/v1/system/status", {}, f.env);
  const text = await status.text();
  systemStatusSchema.parse(JSON.parse(text));
  assert.equal(JSON.parse(text).initialized, true);
  assert.equal(JSON.parse(text).setup_available, false);
  assert.ok(!text.includes(input.ownerEmail));
  assert.ok(!text.includes(secret));
  const row = await f.db
    .prepare("SELECT status, normalized_email FROM members")
    .first<{ status: string; normalized_email: string }>();
  assert.equal(row!.status, "pending_verification");
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) AS n FROM audit_events")
      .first<{ n: number }>())!.n,
    1,
  );
  await f.db.prepare("DELETE FROM audit_events").run();
  await f.db.prepare("DELETE FROM members").run();
  assert.equal((await f.request(input, "fresh-attempt-0001")).status, 409);
});
test("concurrent setup has one owner and batch failures roll back initialization", async (t) => {
  const f = await fixture();
  t.after(() => f.mf.dispose());
  const results = await Promise.all([
    f.request(input, "parallel-request-0001"),
    f.request(input, "parallel-request-0002"),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) AS n FROM members")
      .first<{ n: number }>())!.n,
    1,
  );
  const g = await fixture();
  t.after(() => g.mf.dispose());
  await g.db
    .prepare(
      "INSERT INTO members(id,normalized_email,display_name,role,status,created_at) VALUES('existing',?,'Existing','member','active','2026-10-30')",
    )
    .bind(input.ownerEmail)
    .run();
  const failed = await g.request();
  assert.equal(failed.status, 503);
  assert.equal(
    (await g.db
      .prepare("SELECT COUNT(*) AS n FROM instance_state")
      .first<{ n: number }>())!.n,
    0,
  );
  assert.equal(
    (await g.db
      .prepare("SELECT COUNT(*) AS n FROM audit_events")
      .first<{ n: number }>())!.n,
    0,
  );
});
test("unmigrated databases return a safe diagnostic", async (t) => {
  const f = await fixture(false);
  t.after(() => f.mf.dispose());
  const startup = await app.request("/api/v1/auth/bootstrap", {}, f.env);
  assert.equal(startup.status, 503);
  assert.equal((await startup.json()).error.code, "storage_unavailable");
  const response = await app.request("/api/v1/system/status", {}, f.env);
  assert.equal(response.status, 503);
  const body = await response.json();
  apiErrorSchema.parse(body);
  assert.equal(body.error.code, "storage_unavailable");
  assert.ok(!JSON.stringify(body).includes("SELECT"));
});
