import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { apiErrorSchema, validationIssues } from "@palsproxy/contracts";

test("validation responses identify bounded fields without echoing values or validator messages", async (t) => {
  const f = await circleFixture(t);
  const secret = "synthetic-secret-not-for-errors";
  const response = await f.request("/sources", "alice", "POST", {
    name: "",
    kind: "manual",
    nodes: [
      {
        name: "Test",
        protocol: "ss",
        server: `https://${secret}/`,
        port: -1,
        cipher: "aes-128-gcm",
        password: secret,
      },
    ],
  });
  assert.equal(response.status, 400);
  const raw = await response.text();
  assert.ok(!raw.includes(secret));
  const error = apiErrorSchema.parse(JSON.parse(raw)).error;
  assert.equal(error.code, "invalid_input");
  assert.ok(
    error.fields?.some(
      (issue) => JSON.stringify(issue.path) === '["nodes",0,"server"]',
    ),
  );
  assert.ok(
    error.fields?.some(
      (issue) => JSON.stringify(issue.path) === '["nodes",0,"port"]',
    ),
  );
  assert.ok(
    error.fields?.some((issue) => JSON.stringify(issue.path) === '["name"]'),
  );
  assert.ok(error.fields?.every((issue) => issue.code === "invalid_input"));
  const invalidPaths = [
    { path: [secret + "://"] },
    { path: Array(13).fill("name") },
    { path: [1000001] },
    { path: ["__proto__"] },
  ];
  assert.deepEqual(validationIssues(invalidPaths), []);
  assert.equal(
    validationIssues(
      Array.from({ length: 100 }, (_, index) => ({
        path: ["nodes", index, "name"],
      })),
    ).length,
    50,
  );
});
