import { apiAssets } from "./fixtures/openapi.ts";
import { backendAllows } from "../src/database/backend-capabilities.ts";
import test from "node:test";
import assert from "node:assert/strict";
import app from "../src/index.ts";
import { postgresOptions } from "../src/database/postgres-config.ts";
import type { Bindings } from "../src/types.ts";
import { apiRelease, capabilitiesSchema } from "@palsproxy/contracts";
const env: Bindings = {
  DATABASE_PROVIDER: "postgres",
  POSTGRES_FEATURE_SET: "identity-preview",
  DATABASE_WRITE_BUDGET_MODE: "off",
};
test("PG capabilities expose adapted node workflows and reject unknown operations", async () => {
  const noDatabase = {
    ...env,
    ASSETS: apiAssets("postgres"),
    PP_VERSION: { timestamp: "2026-12-16T00:01:02.000Z" },
    get DB() {
      throw Error("D1 must not be touched");
    },
  };
  const cap = await app.request("/api/v1/capabilities", {}, noDatabase);
  assert.equal(cap.status, 200);
  const data = capabilitiesSchema.parse(await cap.json());
  assert.equal(data.authentication.api_keys, true);
  assert.ok(data.operations.some((o) => o.path === "/api/v1/setup"));
  assert.equal(
    data.operations.some((o) => o.path === "/api/v1/machines"),
    true,
  );
  assert.equal(backendAllows(env, "POST", "/api/v1/unsupported"), false);
  const spec = await (
    await app.request("/api/v1/openapi.json", {}, noDatabase)
  ).json();
  assert.equal(data.release, apiRelease);
  assert.equal(data.uploaded_at, noDatabase.PP_VERSION.timestamp);
  assert.equal(spec.info.version, apiRelease);
  assert.equal(data.api_version, "v1");
  assert.ok(spec.paths["/api/v1/machines"]);
  assert.ok(spec.paths["/api/v1/agent/exchange"]);
  assert.ok(spec.paths["/api/v1/dns-connections"]);
  assert.ok(spec.paths["/api/v1/sources"]);
  assert.ok(spec.paths["/api/v1/subscriptions"]);
  assert.ok(spec.paths["/api/v1/setup"]);
  assert.deepEqual(
    spec.paths["/api/v1/invitations/{id}/reveal"].post.security,
    [{ SessionCookie: [] }],
  );
  assert.equal(
    data.operations.some((o) => o.authentication === "session_or_key"),
    true,
  );
});
test("OpenAPI never forwards credentials or serves the SPA when the asset is missing", async () => {
  let received: Request | undefined;
  const response = await app.request(
    "/api/v1/openapi.json?provider=d1",
    { headers: { authorization: "Bearer synthetic", range: "bytes=0-1" } },
    {
      ...env,
      ASSETS: {
        async fetch(request: Request) {
          received = request;
          return new Response("<html></html>", { headers: { "content-type": "text/html" } });
        },
      },
    },
  );
  assert.ok(received);
  assert.equal(new URL(received.url).pathname, `/api/_openapi/${apiRelease}/postgres.json`);
  assert.equal(new URL(received.url).search, "");
  assert.equal(received.headers.has("authorization"), false);
  assert.equal(received.headers.has("range"), false);
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal((await response.json()).error.code, "internal_error");
});
test("PG transport and schema configuration fail closed before any connection", () => {
  for (const overrides of [
    {},
    {
      POSTGRES_FEATURE_SET: undefined,
    },
    {
      POSTGRES_OPTIONS_JSON: '{"schema":"public"}',
    },
    {
      POSTGRES_OPTIONS_JSON: '{"serialization_retries":100}',
    },
    {
      POSTGRES_OPTIONS_JSON: '{"typo":true}',
    },
    { POSTGRES_OPTIONS_JSON: '{"transport":"hyperdrive"}' },
  ]) {
    assert.throws(() => postgresOptions({ ...env, ...overrides }), {
      code: "database_configuration_invalid",
    });
  }
  const rpc = {
    ...env,
    SUPABASE_URL: "https://test.supabase.co",
    SUPABASE_SECRET_KEY: "sb_secret_synthetic",
  };
  assert.equal(postgresOptions(rpc).transport, "supabase_rpc");
  for (const transport of ["direct", "hyperdrive"])
    assert.throws(
      () =>
        postgresOptions({
          ...rpc,
          POSTGRES_OPTIONS_JSON: JSON.stringify({ transport }),
        }),
      { code: "database_configuration_invalid" },
    );
});
