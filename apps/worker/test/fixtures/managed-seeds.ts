import assert from "node:assert/strict";
import { privateNodeConfigSchema } from "@palsproxy/contracts";
import type { Bindings } from "../../src/types.ts";
import { unseal } from "../../src/crypto/secrets.ts";
import { AgentConfigService } from "../../src/services/agent-configs.ts";

// Verify the actual agent projection first, then inspect sealed membership seeds
// independently for the source-audience reconciliation tests.
export async function reconciledSeeds(env: Bindings, token: string) {
  const wire = await new AgentConfigService(env).read("Bearer " + token);
  const nodes = await Promise.all(
    wire.nodes.map(async (n) => {
      if (!n.access_owners) return n;
      assert.equal(n.members.length, 0);
      const row = await env
        .DB!.prepare(
          "SELECT config_ciphertext FROM node_config_versions WHERE node_id=? AND revision=?",
        )
        .bind(n.node_id, n.revision)
        .first<{ config_ciphertext: string }>();
      const config = privateNodeConfigSchema.parse(
        JSON.parse(
          await unseal(
            env.DATA_ENCRYPTION_KEY,
            row!.config_ciphertext,
            `node:${n.node_id}:${n.revision}`,
          ),
        ),
      );
      assert.deepEqual(
        Object.keys(n.access_owners!).sort(),
        config.members.map((m) => m.member_id).sort(),
      );
      return { ...n, members: config.members };
    }),
  );
  return { ...wire, nodes };
}
