import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { circleFixture } from "./fixtures/circle.ts";
for (const mode of ["legacy", "script", "combined"] as const)
  test(
    "real Worker subscriptions pin scripts and preserve links: " + mode,
    async (t) => {
      const f = await circleFixture(t, {
        runtime: true,
        scriptExecution: true,
        origin: "http://127.0.0.1:8788",
        ipMode: "local",
      });
      const sources = [];
      for (const name of ["A", "B"]) {
        const r = await f.request("/sources", "alice", "POST", {
          name,
          kind: "manual",
          nodes: [
            {
              name,
              protocol: "ss",
              server: "example.invalid",
              port: 443,
              password: "synthetic-" + name,
              cipher: "aes-128-gcm",
            },
          ],
        });
        assert.equal(r.status, 201);
        sources.push((await r.json()) as any);
      }
      const bundle = (name: string) => ({
        sdk_version: "1",
        target: "clash-meta",
        payload: {
          kind: "script",
          language: "javascript",
          source: `export default async ctx=>{await Promise.resolve();return {sdk_version:'1',target:'clash-meta',nodes:ctx.nodes.map(n=>({ref:n.ref})),groups:[{id:'main',name:${JSON.stringify(name)},type:'select',members:ctx.nodes.map(n=>({kind:'node',ref:n.ref}))}],rules:[{type:'MATCH',policy:{kind:'group',id:'main'}}]}}`,
        },
      });
      const uploaded = await f.request("/recipes", "alice", "POST", {
        name: "Script",
        bundle: bundle("First"),
      });
      assert.equal(uploaded.status, 201);
      const recipe = (await uploaded.json()) as any;
      const layoutResponse = await f.request("/recipes", "alice", "POST", {
        name: "Layout",
        bundle: {
          sdk_version: "1",
          target: "clash-meta",
          payload: {
            kind: "template",
            format: "json",
            source: JSON.stringify({
              schema_version: 2,
              base: { "mixed-port": 7895 },
              bindings: {
                nodes: "script.nodes",
                groups: "script.groups",
                rules: "script.rules",
              },
            }),
          },
        },
      });
      assert.equal(layoutResponse.status, 201);
      const layout = await layoutResponse.json();
      const input = {
        name: "Script subscription",
        target: "clash-meta",
        template:
          mode === "legacy"
            ? { recipe_id: recipe.id, version: 1 }
            : mode === "combined"
              ? { recipe_id: layout.id, version: 1 }
              : null,
        script: mode === "legacy" ? null : { recipe_id: recipe.id, version: 1 },
        inputs: sources.map((source) => ({
          source_id: source.id,
          required: false,
          selector: { mode: "all" },
        })),
      };
      const created = await f.request("/subscriptions", "alice", "POST", input);
      assert.equal(created.status, 201, await created.clone().text());
      const sub = (await created.json()) as any;
      assert.deepEqual(sub.script, input.script);
      assert.deepEqual(sub.template, input.template);
      const clone = await f.request(
        "/subscriptions/" + sub.id + "/clone",
        "alice",
        "POST",
        { name: "Copy" },
        { "If-Match": '"1"' },
      );
      assert.equal(clone.status, 201, await clone.clone().text());
      const copied = await clone.json();
      assert.deepEqual(copied.script, input.script);
      assert.deepEqual(copied.template, input.template);
      const ordinary = await f.request(
        "/subscriptions/" + sub.id,
        "alice",
        "PUT",
        { name: "Renamed", target: input.target, inputs: input.inputs },
        { "If-Match": '"1"' },
      );
      assert.equal(ordinary.status, 200);
      const retained = await (
        await f.request("/subscriptions/" + sub.id, "alice")
      ).json();
      assert.deepEqual(retained.script, input.script);
      assert.deepEqual(retained.template, input.template);
      assert.equal(sub.base_node_count, 2);
      assert.ok(sub.base_generated_at);
      const link = (await (
        await f.request(`/subscriptions/${sub.id}/link`, "alice")
      ).json()) as any;
      const download = async () => {
        const response = await f.request(
          new URL(link.url).pathname.replace("/api/v1", ""),
          "none",
        );
        assert.equal(response.status, 200, await response.clone().text());
        return parse(await response.text());
      };
      let output = await download();
      assert.equal(output.proxies.length, 2);
      if (mode === "combined") assert.equal(output["mixed-port"], 7895);
      assert.equal(output["proxy-groups"][0].name, "G-main First");
      assert.equal(
        (
          await f.request(
            `/recipes/${recipe.id}/versions`,
            "alice",
            "POST",
            bundle("Second"),
            { "If-Match": '"1"' },
          )
        ).status,
        201,
      );
      assert.equal((await download())["proxy-groups"][0].name, "G-main First");
      await f.db
        .prepare(
          "UPDATE sources SET status='archived',revision=revision+1 WHERE id=?",
        )
        .bind(sources[1].id)
        .run();
      output = await download();
      assert.equal(output.proxies.length, 1);
      assert.equal(
        (await (await f.request(`/subscriptions/${sub.id}`, "alice")).json())
          .base_node_count,
        2,
        "dynamic download does not rewrite the last saved summary",
      );
      assert.deepEqual(output["proxy-groups"][0].proxies, [
        output.proxies[0].name,
      ]);
      const update = {
        ...input,
        inputs: [input.inputs[0]],
        template:
          mode === "legacy"
            ? { recipe_id: recipe.id, version: 2 }
            : input.template,
        script: mode === "legacy" ? null : { recipe_id: recipe.id, version: 2 },
      };
      assert.equal(
        (
          await f.request(`/subscriptions/${sub.id}`, "alice", "PUT", update, {
            "If-Match": '"2"',
          })
        ).status,
        200,
      );
      assert.equal((await download())["proxy-groups"][0].name, "G-main Second");
      assert.equal(
        (
          await f.request(
            `/subscriptions/${sub.id}`,
            "alice",
            "PUT",
            { ...update, template: null, script: null },
            { "If-Match": '"3"' },
          )
        ).status,
        200,
      );
      assert.notEqual(
        (await download())["proxy-groups"][0].name,
        "G-main Second",
      );
      const bobSource = (await (
        await f.request("/sources", "bob", "POST", {
          name: "Bob",
          kind: "manual",
          nodes: [
            {
              name: "Bob",
              protocol: "ss",
              server: "example.invalid",
              port: 443,
              password: "synthetic-bob",
              cipher: "aes-128-gcm",
            },
          ],
        })
      ).json()) as any;
      assert.equal(
        (
          await f.request("/subscriptions", "bob", "POST", {
            ...input,
            inputs: [
              {
                source_id: bobSource.id,
                required: false,
                selector: { mode: "all" },
              },
            ],
          })
        ).status,
        404,
      );
    },
  );
