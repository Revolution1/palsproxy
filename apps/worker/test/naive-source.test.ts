import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { manualNodeSchema } from "@palsproxy/contracts";
import { sourceIdentities } from "../src/services/source-identities.ts";

test("Naive source accounts share IP budgets across endpoint/SNI changes while separating usernames", async () => {
  const raw = {
    name: "Naive",
    protocol: "naive",
    server: "NODE.example.invalid",
    port: 443,
    username: "alice",
    password: "private",
    sni: "tls.example.invalid",
  };
  const secret = "a".repeat(64),
    owner = crypto.randomUUID();
  const first = await sourceIdentities(secret, owner, [
    manualNodeSchema.parse(raw),
  ]);
  assert.deepEqual(
    first,
    await sourceIdentities(secret, owner, [
      manualNodeSchema.parse({
        ...raw,
        server: "node.example.invalid",
        port: 8443,
        sni: "other.example.invalid",
        quic: true,
        udp: true,
      }),
    ]),
  );
  assert.notDeepEqual(
    first,
    await sourceIdentities(secret, owner, [
      manualNodeSchema.parse({ ...raw, username: "bob" }),
    ]),
  );
});

test("Naive formal source API hides secrets, requires compatible output and uses existing distribution guards", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const response = await f.request("/sources", "alice", "POST", {
    name: "Naive source",
    kind: "manual",
    nodes: [
      {
        name: "Naive",
        protocol: "naive",
        server: "example.invalid",
        port: 443,
        username: "private-user",
        password: "naive-secret-canary",
        sni: "example.invalid",
      },
    ],
  });
  assert.equal(response.status, 201, await response.clone().text());
  const source = await response.json();
  assert(!JSON.stringify(source).includes("naive-secret-canary"));
  const spec = {
    name: "Naive subscription",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  };
  const unsupported = await f.request("/subscriptions", "alice", "POST", spec);
  assert.equal(unsupported.status, 409, await unsupported.clone().text());
  assert.equal(
    await f.db.prepare("SELECT count(*) AS n FROM source_ip_issues").first("n"),
    0,
  );
  const created = await f.request("/subscriptions", "alice", "POST", {
    ...spec,
    target: "sing-box",
  });
  assert.equal(created.status, 201, await created.clone().text());
  const sub = await created.json(),
    path = `/subscriptions/${sub.id}`;
  const preview = await (
    await f.request(path + "/configuration-preview", "alice", "POST", {})
  ).json();
  assert.equal(preview.format, "json");
  assert(!preview.json.includes("naive-secret-canary"));
  assert(!preview.json.includes("private-user"));
  const link = await (await f.request(path + "/link", "alice")).json();
  const downloaded = await f.dispatch(link.url, { method: "GET", headers: {} });
  assert.equal(downloaded.status, 200, await downloaded.clone().text());
  const outbound = (await downloaded.json()).outbounds.find(
    (value: any) => value.type === "naive",
  );
  assert.equal(outbound.password, "naive-secret-canary");
  assert.equal(outbound.username, "private-user");
  assert.equal(
    (await f.request(path + "/configuration", "bob", "POST", {})).status,
    404,
  );
});
