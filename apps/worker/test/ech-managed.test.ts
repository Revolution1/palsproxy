import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { circleFixture } from "./fixtures/circle.ts";
import { unseal } from "../src/crypto/secrets.ts";
import {
  privateNodeConfigSchema,
  manualNodeSchema,
} from "@palsproxy/contracts";
import { projectManagedNode } from "../../../packages/subscriptions/src/managed.ts";
import {
  renderMihomo,
  renderRedactedMihomo,
} from "../../../packages/subscriptions/src/render.ts";
import { renderSingBox } from "../../../packages/subscriptions/src/sing-box.ts";
import { parseSubscription } from "../../../packages/subscriptions/src/import.ts";

for (const protocol of ["trojan", "vmess", "vless"] as const)
  test(
    protocol +
      " ECH uses sealed node lifecycle, safe metadata and both public client projections",
    async (t) => {
      const f = await circleFixture(t, { runtime: true });
      const machine = await (
        await f.request("/machines", "alice", "POST", { name: "ECH server" })
      ).json();
      await f.db
        .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
        .bind(machine.id)
        .run();
      const base = {
        protocol,
        listen: "127.0.0.1",
        port: 8443,
        server: "node.example.test",
        server_port: 443,
        server_name: "example.com",
        certificate_ref: "main",
      };
      const settings = { ...base, ech: { public_name: "public.example.test" } };
      const response = await f.request(
        `/machines/${machine.id}/nodes`,
        "alice",
        "POST",
        { name: "ECH node", settings },
        { "If-Match": '"1"' },
      );
      assert.equal(response.status, 201, await response.clone().text());
      const created = await response.json();
      const read = async () => {
        const row = await f.db
          .prepare(
            "SELECT revision,config_ciphertext FROM node_config_versions WHERE node_id=? ORDER BY revision DESC LIMIT 1",
          )
          .bind(created.node_id)
          .first<{ revision: number; config_ciphertext: string }>();
        assert(row);
        return privateNodeConfigSchema.parse(
          JSON.parse(
            await unseal(
              f.env.DATA_ENCRYPTION_KEY,
              row.config_ciphertext,
              `node:${created.node_id}:${row.revision}`,
            ),
          ),
        );
      };
      const first = await read();
      assert(first.ech_server_keys && first.ech_config_list);
      const detail = async () =>
        await (
          await f.request(
            `/machines/${machine.id}/nodes/${created.node_id}`,
            "alice",
          )
        ).json();
      for (const publicValue of [created, await detail()]) {
        const encoded = JSON.stringify(publicValue);
        assert(!encoded.includes(first.ech_server_keys));
        assert(!encoded.includes(first.ech_config_list));
      }
      assert.equal(
        (
          await f.request(
            `/machines/${machine.id}/nodes/${created.node_id}`,
            "bob",
          )
        ).status,
        404,
      );
      const projected = projectManagedNode(
        {
          source_id: machine.id,
          node_id: created.node_id,
          machine_id: machine.id,
          revision: 1,
          name: "ECH node",
          config: first,
        },
        f.ids.alice,
      );
      assert(projected);
      assert.equal(
        (projected.node as { ech_config_list?: string }).ech_config_list,
        first.ech_config_list,
      );
      assert(!JSON.stringify(projected).includes(first.ech_server_keys));
      const preview = renderRedactedMihomo([projected]);
      assert(preview.includes("ech-opts"));
      assert(!preview.includes(first.ech_config_list));
      const mihomo = renderMihomo([projected]),
        yaml = parse(mihomo);
      assert.deepEqual(yaml.proxies[0]["ech-opts"], {
        enable: true,
        config: first.ech_config_list,
      });
      const imported = parseSubscription(mihomo, "clash").nodes;
      assert.equal(imported.length, 1);
      assert.equal(
        (imported[0] as { ech_config_list?: string }).ech_config_list,
        first.ech_config_list,
      );
      const sing = JSON.parse(renderSingBox([projected]));
      const outbound = sing.outbounds.find(
        (value: { type: string }) => value.type === protocol,
      );
      assert(outbound.tls.ech.enabled);
      assert(outbound.tls.ech.config.join("\n").includes("BEGIN ECH CONFIGS"));
      assert(!JSON.stringify(sing).includes(first.ech_server_keys));
      assert(
        !manualNodeSchema.safeParse({
          ...projected.node,
          ...(protocol === "vmess" ? { tls: false } : { security: "none" }),
        }).success,
      );
      const update = async (value: unknown) => {
        const current = await detail();
        const r = await f.request(
          `/machines/${machine.id}/nodes/${created.node_id}`,
          "alice",
          "PUT",
          {
            name: "ECH node",
            node_revision: current.node.revision,
            settings: value,
          },
          { "If-Match": `"${current.machine_revision}"` },
        );
        assert.equal(r.status, 200, await r.clone().text());
        return read();
      };
      const retained = await update(settings);
      assert.equal(retained.ech_server_keys, first.ech_server_keys);
      assert.deepEqual(retained.members, first.members);
      const rotated = await update({
        ...settings,
        ech: { public_name: "other.example.test" },
      });
      assert.notEqual(rotated.ech_server_keys, first.ech_server_keys);
      assert.deepEqual(rotated.members, first.members);
      const off = await update(base);
      assert.equal(off.ech_server_keys, undefined);
      assert.equal(off.ech_config_list, undefined);
      const on = await update(settings);
      assert.notEqual(on.ech_server_keys, first.ech_server_keys);
      assert.notEqual(on.ech_server_keys, rotated.ech_server_keys);
      assert.deepEqual(on.members, first.members);
    },
  );
