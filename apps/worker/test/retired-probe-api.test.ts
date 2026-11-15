import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { implementedOperations } from "@palsproxy/contracts";
import { openapi } from "../src/openapi.ts";
import { backgroundCrons } from "../src/domain/background-schedule.ts";

test("retired central probe APIs are unavailable and absent from published capabilities", async (t) => {
  const f = await circleFixture(t);
  const node = `/machines/${crypto.randomUUID()}/nodes/${crypto.randomUUID()}/probes`;
  for (const [path, method] of [
    [node, "GET"],
    [node, "POST"],
    [node + `/${crypto.randomUUID()}/cancel`, "POST"],
    ["/agent/probes", "GET"],
    ["/agent/probes/ack", "POST"],
  ] as const) {
    const r = await f.request(
      path,
      "alice",
      method,
      method === "POST" ? {} : undefined,
    );
    assert.equal(r.status, 404, `${method} ${path}`);
  }
  assert.equal(
    implementedOperations.some((op) => op.path.includes("/probes")),
    false,
  );
  assert.equal(
    Object.keys(openapi.paths).some((path) => path.includes("/probes")),
    false,
  );
  assert.equal("probes" in backgroundCrons, false);
});
