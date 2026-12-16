import test from "node:test";
import assert from "node:assert/strict";
import {
  configurationText,
  subscriptionTargetSchema,
  subscriptionConfigurationSchema,
  subscriptionFullConfigurationSchema,
  subscriptionMime,
  subscriptionFormat,
} from "@palsproxy/contracts";
import { circleFixture } from "./fixtures/circle.ts";
import { detectClient } from "../src/routes/subscription-download.ts";

test("universal client detection distinguishes macOS and mobile profiles", () => {
  for (const [name, target] of Object.entries({
    "Surge Mac/6": "surge-mac",
    "Surge/5": "surge",
    "Quantumult%20X": "quantumult-x",
    "Stash/2": "stash",
    "sing-box": "sing-box",
    "Clash Verge": "clash-meta",
    Mihomo: "clash-meta",
    Shadowrocket: "shadowrocket",
    Surfboard: "surfboard",
    Egern: "egern",
    Loon: "loon",
    unknown: "v2ray",
  }))
    assert.equal(detectClient(name), target);
  assert.equal(detectClient("unknown", "application/json"), "json");
});
test("all subscription exports use the same authorized live input, redaction, content type and access checks", async (t) => {
  const f = await circleFixture(t, { runtime: true, ipMode: "local" });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      kind: "manual",
      name: "Travel",
      nodes: [
        {
          name: "HK",
          server: "private.invalid",
          port: 443,
          protocol: "anytls",
          client_fingerprint: "firefox",
          idle_session_check_interval: 30,
          idle_session_timeout: 45,
          min_idle_session: 2,
          password: "fixture-password",
          sni: "edge.invalid",
        },
      ],
    })
  ).json();
  const sub = await (
    await f.request("/subscriptions", "alice", "POST", {
      name: "Travel",
      target: "clash-meta",
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
    })
  ).json();
  const path = "/subscriptions/" + sub.id;
  const link = await (await f.request(path + "/link", "alice")).json();
  const get = (target: string, ua = "unknown") =>
    f.dispatch(link.url + "?target=" + target, {
      method: "GET",
      headers: { "user-agent": ua },
    });
  for (const target of subscriptionTargetSchema.options) {
    const preview = await f.request(
      path + "/configuration-preview",
      "alice",
      "POST",
      { target },
    );
    assert.equal(preview.status, 200, target);
    const safe = subscriptionConfigurationSchema.parse(await preview.json());
    assert.equal(safe.target, target);
    assert.equal(safe.routing.nodes, 1);
    const read = (s: string) =>
      target === "v2ray" || target === "auto"
        ? Buffer.from(s, "base64").toString()
        : s;
    assert.doesNotMatch(
      read(configurationText(safe)),
      /private\.invalid|fixture-password|edge\.invalid/,
    );
    const full = await f.request(path + "/configuration", "alice", "POST", {
      target,
    });
    assert.equal(full.status, 200, target);
    const content = configurationText(
      subscriptionFullConfigurationSchema.parse(await full.json()),
    );
    assert.match(read(content), /fixture-password/);
    const result = await get(target);
    assert.equal(result.status, 200, target);
    assert.match(result.headers.get("cache-control")!, /no-store/);
    assert.equal(
      result.headers.get("content-type")!.split(";")[0],
      subscriptionMime(subscriptionFormat(target)),
    );
    const body = await result.text();
    if (target === "surge" || target === "surge-mac") {
      assert.deepEqual(safe.incompatible ?? [], []);
      for (const config of [configurationText(safe), content]) {
        assert.match(config, /= anytls,/);
        assert.doesNotMatch(config, /idle[-_]session|client[-_]fingerprint/);
      }
      assert.ok(body.startsWith("#!MANAGED-CONFIG ") && body.endsWith(content));
    } else assert.equal(body, content);
  }
  assert.match(await (await get("auto", "Loon")).text(), /=anytls,/);
  assert.match(
    await (await get("auto", "Surge Mac")).text(),
    /^#!MANAGED-CONFIG .*\?target=auto /,
  );
  assert.match(await (await get("uri", "Surge Mac")).text(), /^anytls:\/\//);
  assert.equal(
    (
      await f.request(path + "/configuration", "bob", "POST", {
        target: "json",
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await f.request(path + "/configuration", "alice", "POST", {
        target: "unknown",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await f.request(
        "/sources/" + source.id + "/nodes/" + source.nodes[0].id + "/metadata",
        "alice",
        "PUT",
        { region: null, tags: [], blocked_hostnames: ["test.invalid"] },
        { "If-Match": '"1"', "Idempotency-Key": crypto.randomUUID() },
      )
    ).status,
    200,
  );
  assert.equal((await get("json")).status, 409);
  assert.equal((await get("auto", "Loon")).status, 409);
  assert.equal((await get("clash-meta")).status, 200);
});
