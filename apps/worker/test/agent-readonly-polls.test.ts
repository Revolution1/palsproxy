import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixtures/certificate-task.ts";
import { AgentConfigService } from "../src/services/agent-configs.ts";
import { AgentConfigRepository } from "../src/repositories/agent-configs.ts";
import { AgentAudienceRepository } from "../src/repositories/agent-audience.ts";
import { CertificateTasksRepository } from "../src/repositories/certificate-tasks.ts";
import { AgentIssuedCertificatesRepository } from "../src/repositories/agent-issued-certificates.ts";

test("unchanged Agent config and certificate polls use readonly transactions and still reject revocation at the final snapshot", async (t) => {
  const { f, hash, token, machine } = await fixture(t);
  const config = await new AgentConfigService(f.env).read("Bearer " + token);
  let writes = 0,
    revokeBeforeBatch = false;
  const db = new Proxy(f.db, {
    get(target, key) {
      if (key === "batch")
        return async (statements: Parameters<typeof target.batch>[0]) => {
          if (revokeBeforeBatch) {
            revokeBeforeBatch = false;
            await target
              .prepare(
                "UPDATE machine_credentials SET revoked_at=100 WHERE token_hash=?",
              )
              .bind(hash)
              .run();
          }
          const result = await target.batch(statements);
          writes += result.reduce((sum, r) => sum + r.meta.rows_written, 0);
          return result;
        };
      const v = Reflect.get(target, key);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
  const snapshots = new AgentConfigRepository(db),
    audiences = new AgentAudienceRepository(db),
    tasks = new CertificateTasksRepository(db),
    issued = new AgentIssuedCertificatesRepository(db);
  const snapshot = await snapshots.snapshot(hash);
  const current = () =>
    audiences.assertCurrent(
      hash,
      machine,
      snapshot.revision,
      config.nodes.map((n) => ({
        node_id: n.node_id,
        members: n.members.map((m) => m.member_id),
      })),
      config.nodes.map((n) => ({
        node_id: n.node_id,
        revision: n.revision,
        tls_required: true,
      })),
    );
  assert.equal((await snapshots.snapshot(hash)).id, machine);
  await current();
  await tasks.pending(hash, machine);
  await issued.pending(hash, machine);
  assert.equal(
    writes,
    0,
    "no temporary authorization rows or duplicate metadata writes",
  );
  revokeBeforeBatch = true;
  await assert.rejects(() => snapshots.snapshot(hash), {
    code: "authentication_required",
  });
  await assert.rejects(current, { code: "revision_conflict" });
  await assert.rejects(() => tasks.pending(hash, machine), {
    code: "authentication_required",
  });
  await assert.rejects(() => issued.pending(hash, machine), {
    code: "authentication_required",
  });
  assert.equal(writes, 0);
});
