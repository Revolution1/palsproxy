import {requestAfterSourceInterval} from "../fixtures/source-interval.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "../fixtures/circle.ts";
import { sourceSchema } from "@palsproxy/contracts";

test("real Worker native fetch with synthetic upstream apply sealed headers, replace/clear them and require explicit consent for another upstream origin", async (t) => {
  const upstream = "https://upstream.example.invalid";
  const f = await circleFixture(t, {
      origin: "http://127.0.0.1:8788",
      runtime: true,
      outboundService: async (req: Request) => {
        assert.equal(req.headers.has("Cookie"),false);assert.equal(req.headers.has("X-Forwarded-For"),false);
        const auth=req.headers.get("Authorization");
        if(new URL(req.url).pathname==="/public") {assert.equal(auth,null);assert.equal(req.headers.get("User-Agent"),"PalsProxy/0.1");}
        else if(auth==="Bearer synthetic-origin-1") {assert.equal(req.headers.get("User-Agent"),"SourceFixture/1");assert.equal(req.headers.get("Accept"),"text/plain");}
        else {assert.equal(auth,"Bearer synthetic-origin-2");assert.equal(req.headers.get("User-Agent"),"PalsProxy/0.1");}
        return new Response("ss://YWVzLTEyOC1nY206c3ludGhldGlj@edge.example.invalid:443#Node");
      },

    }),
    headers = {
      Authorization: "Bearer synthetic-origin-1",
      "User-Agent": "SourceFixture/1",
      Accept: "text/plain",
    };
  const r = await requestAfterSourceInterval(f, "/sources", "alice", "POST", {
    name: "TLS headers",
    kind: "subscription_url",
    url: upstream + "/protected",
    upstream_headers: headers,
  });
  assert.equal(r.status, 201);
  let s = sourceSchema.parse(await r.json());
  const current = async () =>
    sourceSchema.parse(
      await (await requestAfterSourceInterval(f, `/sources/${s.id}`, "alice")).json(),
    );
  const until = Date.now() + 15000;
  while (
    s.remote!.sync!.state === "queued" ||
    s.remote!.sync!.state === "running"
  ) {
    assert.ok(Date.now() < until);
    await new Promise((r) => setTimeout(r, 50));
    s = await current();
  }
  assert.equal(s.remote!.sync!.state, "succeeded");
  assert.equal(s.nodes.length, 1);
  assert.ok(!JSON.stringify(s).includes("synthetic-origin"));
  const replace = await requestAfterSourceInterval(f, 
    `/sources/${s.id}/import-settings`,
    "alice",
    "PUT",
    {
      input_format: "auto",
      upstream_headers: { Authorization: "Bearer synthetic-origin-2" },
    },
    { "If-Match": `"${s.revision}"` },
  );
  assert.equal(replace.status, 200);
  s = await current();
  assert.deepEqual(s.remote!.header_names, ["Authorization"]);
  assert.equal(
    (
      await requestAfterSourceInterval(f, 
        `/sources/${s.id}/refresh`,
        "alice",
        "POST",
        {},
        { "If-Match": `"${s.revision}"` },
      )
    ).status,
    200,
  );
  s = await current();
  const other = new URL(upstream + "/protected");
  other.port = "444";
  const change = (body: unknown) =>
    requestAfterSourceInterval(f, `/sources/${s.id}/upstream`, "alice", "PUT", body, {
      "If-Match": `"${s.revision}"`,
    });
  const denied = await change({ url: other.href });
  assert.equal(denied.status, 400);
  assert.equal(
    (await denied.json()).error.code,
    "source_headers_origin_changed",
  );
  assert.equal(
    (await change({ url: other.href, upstream_headers: headers })).status,
    200,
  );
  s = await current();
  const publicURL = new URL("/public", other);
  assert.equal(
    (await change({ url: publicURL.href, upstream_headers: {} })).status,
    200,
  );
  s = await current();
  assert.deepEqual(s.remote!.header_names, []);
  assert.equal(s.nodes.length, 1);
});
