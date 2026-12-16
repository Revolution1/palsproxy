import test from "node:test";
import assert from "node:assert/strict";
import { z } from "@palsproxy/contracts";
import { api, ApiError, isUnconfirmedMutation } from "../src/lib/api.ts";
const schema = z.object({ ok: z.literal(true) });
test("structured field errors preserve paths and remain compatible with old error responses", async (t) => {
  const error = {
    code: "invalid_input",
    message: "Invalid input",
    retryable: false,
    next_action: "Check fields",
  };
  const fields = [{ path: ["nodes", 0, "server"], code: "invalid_input" }];
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(
      { error: { ...error, fields }, request_id: "synthetic" },
      { status: 400 },
    ),
  );
  await assert.rejects(
    api("/test", schema),
    (failure: unknown) =>
      failure instanceof ApiError &&
      JSON.stringify(failure.fields) === JSON.stringify(fields),
  );
  t.mock.restoreAll();
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error, request_id: "synthetic" }, { status: 400 }),
  );
  await assert.rejects(
    api("/test", schema),
    (failure: unknown) =>
      failure instanceof ApiError && failure.fields.length === 0,
  );
});
test("response body cancellation is distinct from network failure", async (t) => {
  const controller = new AbortController();
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      ({
        ok: true,
        headers: new Headers(),
        json: async () => {
          controller.abort();
          throw new DOMException("aborted", "AbortError");
        },
      }) as unknown as Response,
  );
  await assert.rejects(api("/test", schema, { signal: controller.signal }), {
    code: "request_canceled",
  });
});
test("malformed or incompatible response bodies remain invalid responses", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response("{", { headers: { "Content-Type": "application/json" } }),
  );
  await assert.rejects(api("/test", schema), { code: "invalid_response" });
  t.mock.restoreAll();
  t.mock.method(globalThis, "fetch", async () => Response.json({ ok: false }));
  await assert.rejects(api("/test", schema), { code: "invalid_response" });
});
test("failed requests preserve network classification and valid requests preserve data", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw new TypeError("connection failed");
  });
  await assert.rejects(api("/test", schema), { code: "network_error" });
  t.mock.restoreAll();
  t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true }));
  assert.deepEqual(await api("/test", schema), { ok: true });
});

test("unconfirmed mutations distinguish transport failures from explicit rejections", () => {
  for (const code of [
    "network_error",
    "request_timeout",
    "request_canceled",
    "invalid_response",
    "request_failed",
    "internal_error",
  ])
    assert.equal(isUnconfirmedMutation(new ApiError(code, "synthetic")), true);
  for (const code of [
    "invalid_input",
    "forbidden",
    "revision_conflict",
    "rate_limited",
  ])
    assert.equal(isUnconfirmedMutation(new ApiError(code, "synthetic")), false);
  assert.equal(isUnconfirmedMutation(new Error("network_error")), false);
});

test("request references survive structured and malformed responses without exposing arbitrary values", async (t) => {
  const headerId = crypto.randomUUID();
  const bodyId = crypto.randomUUID();
  const error = {
    code: "internal_error",
    message: "Failed",
    retryable: true,
    next_action: "Retry",
  };
  for (const [response, expected] of [
    [
      Response.json(
        { error, request_id: bodyId },
        { status: 500, headers: { "X-Request-Id": headerId } },
      ),
      bodyId,
    ],
    [
      Response.json(
        { error, request_id: "private-value" },
        { status: 500, headers: { "X-Request-Id": headerId } },
      ),
      headerId,
    ],
    [new Response("{", { headers: { "X-Request-Id": headerId } }), headerId],
    [
      Response.json({ ok: false }, { headers: { "X-Request-Id": headerId } }),
      headerId,
    ],
    [
      Response.json(
        { error, request_id: "private-value" },
        { status: 500, headers: { "X-Request-Id": "private-value" } },
      ),
      undefined,
    ],
  ] as const) {
    t.mock.method(globalThis, "fetch", async () => response);
    await assert.rejects(
      api("/test", schema),
      (failure: unknown) =>
        failure instanceof ApiError && failure.requestId === expected,
    );
    t.mock.restoreAll();
  }
  t.mock.method(globalThis, "fetch", async () => {
    throw new TypeError("offline");
  });
  await assert.rejects(
    api("/test", schema),
    (failure: unknown) =>
      failure instanceof ApiError && failure.requestId === undefined,
  );
});

test("timeouts are distinct and local diagnostics omit request data", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw new DOMException("synthetic", "TimeoutError");
  });
  await assert.rejects(api("/api/v1/sources/private", schema), { code: "request_timeout" });
  assert.equal(performance.getEntriesByName("palsproxy:sources:request_timeout").length, 1);
});
