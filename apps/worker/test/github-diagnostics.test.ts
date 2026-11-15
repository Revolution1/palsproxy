import test from "node:test";
import assert from "node:assert/strict";
import { GithubAdapter } from "../src/adapters/github.ts";

test("GitHub provider failure diagnostics exclude credentials and provider payloads", async () => {
  const logs: string[] = [];
  const previous = console.warn;
  console.warn = (entry: string) => {
    logs.push(entry);
  };
  try {
    const adapter = new GithubAdapter(
      "synthetic-client",
      "secret-must-not-appear",
      "https://panel.example.invalid",
      async () =>
        Response.json({
          error: "incorrect_client_credentials",
          error_description: "provider-payload-must-not-appear",
          access_token: "token-must-not-appear",
        }),
    );
    const flow = await adapter.start();
    await assert.rejects(
      adapter.identity(
        new URL(
          adapter.callback() + "?code=code-must-not-appear&state=" + flow.state,
        ),
        flow.state,
        flow.verifier,
      ),
      { code: "github_login_failed" },
    );
    assert.equal(logs.length, 1);
    const diagnostic = JSON.parse(logs[0]);
    assert.equal(diagnostic.event, "github_identity_failed");
    assert.equal(diagnostic.stage, "token_response");
    assert.equal(diagnostic.provider_error, "incorrect_client_credentials");
    assert.equal(diagnostic.status, 200);
    for (const sensitive of [
      "secret-must-not-appear",
      "provider-payload-must-not-appear",
      "token-must-not-appear",
      "code-must-not-appear",
      flow.state,
      flow.verifier,
    ])
      assert.ok(!logs[0].includes(sensitive));
  } finally {
    console.warn = previous;
  }
});

test("GitHub RFC 9207 issuer is pinned while state and issuer mismatches fail before token exchange", async () => {
  let requests = 0;
  const adapter = new GithubAdapter(
    "fixture-client",
    "fixture-secret",
    "https://panel.example.invalid",
    async (input) => {
      requests++;
      if (String(input).endsWith("/access_token"))
        return Response.json({
          access_token: "fixture-token",
          token_type: "bearer",
          scope: "user:email",
        });
      return Response.json(
        String(input).endsWith("/user/emails")
          ? [{ email: "owner@example.invalid", verified: true, primary: true }]
          : { id: 123, login: "fixture-owner" },
      );
    },
  );
  const flow = await adapter.start();
  const callback = (issuer: string | null, state = flow.state) => {
    const url = new URL(adapter.callback());
    url.searchParams.set("code", "fixture-code");
    url.searchParams.set("state", state);
    if (issuer !== null) url.searchParams.set("iss", issuer);
    return url;
  };
  const identity = {
    id: "123",
    email: "owner@example.invalid",
    name: "fixture-owner",
  };
  assert.deepEqual(
    await adapter.identity(
      callback("https://github.com/login/oauth"),
      flow.state,
      flow.verifier,
    ),
    identity,
  );
  assert.deepEqual(
    await adapter.identity(callback(null), flow.state, flow.verifier),
    identity,
  );
  const before = requests;
  for (const issuer of [
    "https://github.com",
    "https://attacker.example.invalid/login/oauth",
  ])
    await assert.rejects(
      adapter.identity(callback(issuer), flow.state, flow.verifier),
      { code: "github_login_failed" },
    );
  const duplicate = callback("https://github.com/login/oauth");
  duplicate.searchParams.append("iss", "https://github.com/login/oauth");
  await assert.rejects(adapter.identity(duplicate, flow.state, flow.verifier), {
    code: "github_login_failed",
  });
  await assert.rejects(
    adapter.identity(
      callback("https://github.com/login/oauth", "wrong-state"),
      flow.state,
      flow.verifier,
    ),
    { code: "github_login_failed" },
  );
  assert.equal(requests, before);
});
