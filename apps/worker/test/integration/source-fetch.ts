import {requestAfterSourceInterval} from "../fixtures/source-interval.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "../fixtures/circle.ts";
import { sourceSchema } from "@palsproxy/contracts";

test("Worker routes, D1 and native fetch with synthetic upstream complete one import/refresh workflow", async (t) => {
  const upstream = "https://upstream.example.invalid";
  const f = await circleFixture(t, {
    origin: "http://127.0.0.1:8788",
    runtime: true,
    outboundService: async (req: Request) => {
      assert.equal(req.method,"GET"); assert.equal(req.headers.has("Authorization"),false);
      const path=new URL(req.url).pathname;
      if(path==="/blocked")return new Response(null,{status:302,headers:{Location:"https://127.0.0.1/private"}});
      if(path==="/broken")return new Response("private failure",{status:503});
      if(path==="/unsupported")return new Response("vless://synthetic@edge.example.invalid:443");
      return new Response("proxies:\n - name: TLS fixture\n   type: ss\n   server: edge.example.invalid\n   port: 443\n   cipher: aes-128-gcm\n   password: synthetic-integration-password\n");
    },

  });
  const key = { "Idempotency-Key": crypto.randomUUID() },
    input = {
      kind: "subscription_url",
      name: "Real TLS import",
      url: upstream + "/nodes?token=synthetic",
    };
  const created = await requestAfterSourceInterval(f, "/sources", "alice", "POST", input, key);
  assert.equal(created.status, 201, await created.clone().text());
  const pending = sourceSchema.parse(await created.json());
  assert.equal(pending.remote!.sync!.state, "queued");
  assert.equal(pending.nodes.length, 0);
  let s = pending;
  const deadline = Date.now() + 15000;
  while (
    s.remote!.sync!.state === "queued" ||
    s.remote!.sync!.state === "running"
  ) {
    assert.ok(Date.now() < deadline, "background sync must finish");
    await new Promise((resolve) => setTimeout(resolve, 50));
    s = sourceSchema.parse(
      await (await requestAfterSourceInterval(f, "/sources/" + s.id, "alice")).json(),
    );
  }
  assert.equal(s.remote!.sync!.state, "succeeded");
  assert.equal(s.nodes.length, 1);
  assert.equal(s.remote?.format, "clash");
  assert.deepEqual(
    await (await requestAfterSourceInterval(f, "/sources", "alice", "POST", input, key)).json(),
    pending,
  );
  assert.equal(
    (
      await requestAfterSourceInterval(f, 
        "/sources/" + s.id + "/refresh",
        "bob",
        "POST",
        {},
        { "If-Match": '"2"' },
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await requestAfterSourceInterval(f, 
        "/sources/" + s.id + "/refresh",
        "alice",
        "POST",
        {},
        { "If-Match": '"2"' },
      )
    ).status,
    200,
  );
  const good = sourceSchema.parse(
    await (await requestAfterSourceInterval(f, "/sources/" + s.id, "alice")).json(),
  );
  assert.equal(good.nodes[0].id, s.nodes[0].id);
  for (const [path, status, code] of [
    ["broken", 503, "source_http_error"],
    ["blocked", 400, "source_url_blocked"],
    ["unsupported", 400, "source_unsupported_node"],
  ] as const) {
    const response = await requestAfterSourceInterval(f, 
      "/sources/" + s.id + "/upstream",
      "alice",
      "PUT",
      { url: upstream + "/" + path },
      { "If-Match": '"3"' },
    );
    assert.equal(response.status, status);
    const error = await response.text();
    assert.ok(error.includes(code), error);
    assert.ok(!error.includes("synthetic"));
    const current = sourceSchema.parse(
      await (await requestAfterSourceInterval(f, "/sources/" + s.id, "alice")).json(),
    );
    assert.equal(current.snapshot_id, good.snapshot_id);
    assert.equal(current.remote?.last_error, path === "broken" ? "source_http_503" : code);
    assert.equal(current.revision, 3);
  }
});
