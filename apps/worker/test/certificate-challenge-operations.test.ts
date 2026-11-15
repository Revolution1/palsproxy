import { readFile } from "node:fs/promises";
import { migrationStatements } from "./fixtures/migration-statements.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { ready } from "./fixtures/certificate-dns.ts";
import { CertificateIssuer } from "./fixtures/external-issuer.ts";
import { CertificateChallengeOperationsService } from "../src/services/certificate-challenge-operations.ts";
import { CertificateTXTOperationsRepository } from "../src/repositories/certificate-txt-operations.ts";
import { DNSConnectionsService } from "../src/services/dns-connections.ts";

async function setup(t: Parameters<typeof ready>[0], actual = false) {
  const x = await ready(t, actual);
  await x.repo.prepare(x.p, x.input.request_id, x.receipt);
  const txt = new CertificateTXTOperationsRepository(x.env.DB);
  const grant = await new DNSConnectionsService(x.env, x.p).providerGrant(
    x.dns.id,
    1,
  );
  await txt.prepare(x.p, x.input.request_id, grant.zone_id);
  await txt.claim(x.p, x.input.request_id);
  await txt.recordPresent(x.input.request_id, {
    id: "b".repeat(32),
    name: x.receipt.proof.name,
    type: "TXT",
    content: x.receipt.proof.value,
    ttl: 60,
    proxied: false,
    version: "v1",
  });
  const flags = {
    valid: false,
    failed: false,
    unavailable: false,
    lost: false,
    undelivered: false,
    visible: true,
    ttl: 60,
    afterVisibility: async () => {},
  };
  let accepted = false,
    calls = 0,
    caAccepts = 0;
  let original: any;
  const issuer = new CertificateIssuer(x.env, (async (url, init) => {
    const method = new URL(String(url)).pathname.split("/").at(-1),
      body = JSON.parse(String(init?.body));
    let receipt: any = x.receipt;
    if (flags.valid) {
      const { challenge_url, challenge_state, name, value, ...proof } =
        receipt.proof;
      receipt = {
        ...receipt,
        proof: { ...proof, authorization_state: "valid" },
      };
    }
    if (method === "dns-visibility") {
      await flags.afterVisibility();
      return Response.json({
        ...receipt,
        visibility: {
          state: flags.valid
            ? "not_required"
            : flags.visible
              ? "visible"
              : "missing",
          ttl: flags.valid || !flags.visible ? 0 : flags.ttl,
          observed_at: Math.floor(Date.now() / 1000),
          dnssec_verified: false,
        },
      });
    }
    if (method === "dns") return Response.json(receipt);
    if (method === "authorization") {
      if (flags.unavailable) return new Response(null, { status: 503 });
      const { proof, ...order } = receipt;
      const { challenge_url, challenge_state, name, value, ...intent } = proof;
      return Response.json({
        ...order,
        authorization: {
          ...intent,
          order_state: "pending",
          authorization_state: flags.failed
            ? "invalid"
            : flags.valid
              ? "valid"
              : "pending",
          observed_at: Math.floor(Date.now() / 1000),
          state: flags.failed ? "failed" : flags.valid ? "valid" : "pending",
          ...(flags.failed ? { reason: "authorization_invalid" } : {}),
        },
      });
    }
    if (method === "challenge-accept") {
      calls++;
      if (original) assert.deepEqual(body, original);
      else original = body;
      if (flags.undelivered) return new Response(null, { status: 503 });
      if (!accepted) {
        accepted = true;
        caAccepts++;
      }
      if (flags.lost) return new Response(null, { status: 503 });
    }
    if (!accepted) return new Response(null, { status: 404 });
    return Response.json({ ...x.receipt, acceptance_state: "processing" });
  }) as typeof fetch);
  const service = () =>
    new CertificateChallengeOperationsService(x.env, issuer);
  const args = [x.p, x.machine, x.node.node_id, x.input.request_id] as const;
  return {
    ...x,
    txt,
    flags,
    service,
    args,
    counts: () => ({ calls, caAccepts }),
  };
}

test("challenge dispatch claims once and TXT cleanup waits for original authorization validity", async (t) => {
  const x = await setup(t);
  const results = await Promise.allSettled([
    x.service().start(...x.args),
    x.service().start(...x.args),
  ]);
  assert.ok(results.some((r) => r.status === "fulfilled"));
  assert.deepEqual(x.counts(), { calls: 1, caAccepts: 1 });
  assert.equal((await x.service().recover(...x.args)).state, "accepted");
  await assert.rejects(x.txt.claim(x.p, x.input.request_id, true));
  await assert.rejects(
    x.f.db
      .prepare(
        "UPDATE certificate_txt_operations SET state='cleanup_submitting'",
      )
      .run(),
  );
  x.flags.valid = true;
  const result = await x.service().recover(...x.args);
  assert.equal(result.state, "authorization_valid");
  assert.equal(
    (await x.txt.claim(x.p, x.input.request_id, true)).state,
    "cleanup_submitting",
  );
  assert.equal(
    (await x.service().start(...x.args)).state,
    "authorization_valid",
  );
  await assert.rejects(
    x.f.db
      .prepare("UPDATE certificate_challenge_operations SET state='prepared'")
      .run(),
  );
  await assert.rejects(
    x.f.db.prepare("DELETE FROM certificate_challenge_operations").run(),
  );
});

test("lost acceptance recovers factual evidence after DNS revocation without restoring write authority", async (t) => {
  const x = await setup(t);
  x.flags.lost = true;
  assert.equal((await x.service().start(...x.args)).state, "submitted");
  await new DNSConnectionsService(x.env, x.p).revoke(
    x.dns.id,
    1,
    "challenge-revoke",
  );
  await assert.rejects(x.service().retry(...x.args));
  x.flags.valid = true;
  assert.equal(
    (await x.service().recover(...x.args)).state,
    "authorization_valid",
  );
  await assert.rejects(x.txt.claim(x.p, x.input.request_id, true));
  assert.deepEqual(x.counts(), { calls: 1, caAccepts: 1 });
});

test("explicit retry reuses original claim while missing public evidence never submits", async (t) => {
  const x = await setup(t);
  x.flags.visible = false;
  await assert.rejects(x.service().start(...x.args));
  assert.equal(x.counts().calls, 0);
  x.flags.visible = true;
  x.flags.ttl = 0;
  await assert.rejects(x.service().start(...x.args));
  assert.equal(x.counts().calls, 0);
  x.flags.ttl = 60;
  x.flags.undelivered = true;
  assert.equal((await x.service().start(...x.args)).state, "submitted");
  assert.equal((await x.service().start(...x.args)).state, "submitted");
  assert.equal(x.counts().calls, 1);
  x.flags.undelivered = false;
  assert.equal((await x.service().retry(...x.args)).state, "accepted");
  assert.deepEqual(x.counts(), { calls: 2, caAccepts: 1 });
});

test("atomic TXT cleanup and challenge claims cannot both succeed", async (t) => {
  const x = await setup(t);
  const repo = x.service().repo;
  await repo.prepare(x.p, x.input.request_id);
  const results = await Promise.allSettled([
    repo.claim(x.p, x.input.request_id),
    x.txt.claim(x.p, x.input.request_id, true),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(x.counts().calls, 0);
});

test("authorization revoked after visibility prevents dispatch and mismatched receipts cannot release cleanup", async (t) => {
  const x = await setup(t);
  x.flags.afterVisibility = async () => {
    await new DNSConnectionsService(x.env, x.p).revoke(
      x.dns.id,
      1,
      "challenge-inflight-revoke",
    );
  };
  await assert.rejects(x.service().start(...x.args));
  assert.equal(x.counts().calls, 0);
  assert.equal(
    (await x.service().repo.read(x.p, x.input.request_id)).state,
    "prepared",
  );
  const { challenge_url, challenge_state, name, value, ...proof } =
    x.receipt.proof;
  await assert.rejects(
    x.service().repo.recordValid(x.input.request_id, {
      ...x.receipt,
      proof: {
        ...proof,
        authorization_state: "valid",
        authorization_url: proof.authorization_url + "2",
      },
    }),
  );
  assert.equal(
    (await x.service().repo.read(x.p, x.input.request_id)).state,
    "prepared",
  );
});

test("challenge automation keeps write-only dispatch and read-only recovery scopes distinct", async (t) => {
  const x = await setup(t);
  const { digest } = await import("../src/services/setup.ts");
  const policy = {
    ...x.f.policy,
    machines: { existing_ids: [x.machine], allow_create: false },
    dns_connections: { existing_ids: [x.dns.id], allow_create: false },
  };
  const writer = await x.f.createKey(
    "alice",
    ["machines:read", "machines:write", "dns:write"],
    policy,
  );
  const wp = {
    ...x.p,
    kind: "key" as const,
    key_id: writer.key.id,
    hash: await digest(writer.token),
  };
  assert.equal(
    (await x.service().start(wp, x.machine, x.node.node_id, x.input.request_id))
      .state,
    "accepted",
  );
  assert.equal(
    (await x.service().start(wp, x.machine, x.node.node_id, x.input.request_id))
      .state,
    "accepted",
  );
  await assert.rejects(
    x.service().recover(wp, x.machine, x.node.node_id, x.input.request_id),
  );
  const reader = await x.f.createKey(
    "alice",
    ["machines:read", "dns:read"],
    policy,
  );
  const rp = {
    ...x.p,
    kind: "key" as const,
    key_id: reader.key.id,
    hash: await digest(reader.token),
  };
  await assert.rejects(
    x.service().retry(rp, x.machine, x.node.node_id, x.input.request_id),
  );
  x.flags.valid = true;
  assert.equal(
    (
      await x
        .service()
        .recover(rp, x.machine, x.node.node_id, x.input.request_id)
    ).state,
    "authorization_valid",
  );
  assert.equal(x.counts().calls, 1);
});

test("only verified CA terminal failure releases TXT; unavailable responses preserve the hold", async (t) => {
  const x = await setup(t);
  await x.service().start(...x.args);
  x.flags.unavailable = true;
  assert.equal((await x.service().recover(...x.args)).state, "accepted");
  await assert.rejects(x.txt.claim(x.p, x.input.request_id, true));
  x.flags.unavailable = false;
  x.flags.failed = true;
  const failed = await x.service().recover(...x.args);
  assert.equal(failed.state, "authorization_failed");
  assert.ok(failed.failure_receipt_json);
  assert.equal(
    (await x.service().recover(...x.args)).state,
    "authorization_failed",
  );
  assert.equal(
    (await x.service().retry(...x.args)).state,
    "authorization_failed",
  );
  assert.equal(
    (await x.txt.claim(x.p, x.input.request_id, true)).state,
    "cleanup_submitting",
  );
  await assert.rejects(
    x.f.db
      .prepare(
        "UPDATE certificate_challenge_operations SET state='prepared',failure_receipt_json=NULL",
      )
      .run(),
  );
  assert.equal(x.counts().calls, 1);
});
test("failed authorization releases task reservations only after confirmed TXT cleanup", async (t) => {
  const x = await setup(t, true);
  const task = await x.svc.repo.read(
    x.p,
    x.machine,
    x.node.node_id,
    x.input.request_id,
  );
  const cancel = () =>
    x.svc.repo.cancel(
      x.p,
      x.machine,
      x.node.node_id,
      x.input.request_id,
      task.revision,
    );
  const next = { ...x.input, request_id: crypto.randomUUID() };
  await x.service().start(...x.args);
  await assert.rejects(cancel(), { code: "revision_conflict" });
  await assert.rejects(x.svc.create(x.p, x.machine, x.node.node_id, next));
  x.flags.unavailable = true;
  await x.service().recover(...x.args);
  await assert.rejects(cancel(), { code: "revision_conflict" });
  x.flags.unavailable = false;
  x.flags.failed = true;
  await x.service().recover(...x.args);
  await assert.rejects(cancel(), { code: "revision_conflict" });
  await assert.rejects(
    x.f.db
      .prepare("UPDATE certificate_tasks SET state='cancelled' WHERE id=?")
      .bind(x.input.request_id)
      .run(),
  );
  await x.txt.claim(x.p, x.input.request_id, true);
  await assert.rejects(cancel(), { code: "revision_conflict" });
  await x.txt.recordCleaned(x.input.request_id);
  // Exercise an upgrade with a populated original failure and cleanup history.
  await x.f.db.prepare("DROP TRIGGER certificate_task_pending_order").run();
  await x.f.db
    .prepare(
      `CREATE TRIGGER certificate_task_pending_order BEFORE UPDATE OF state ON certificate_tasks WHEN NEW.state='cancelled' AND OLD.state<>'cancelled' AND EXISTS(SELECT 1 FROM certificate_orders o WHERE o.request_id=OLD.id AND o.state<>'prepared') BEGIN SELECT RAISE(ABORT,'certificate order requires reconciliation'); END`,
    )
    .run();
  const history = () =>
    x.f.db
      .prepare(
        "SELECT c.state AS task_state,c.revision,h.failure_receipt_json,x.record_json FROM certificate_tasks c JOIN certificate_challenge_operations h ON h.request_id=c.id JOIN certificate_txt_operations x ON x.request_id=c.id WHERE c.id=?",
      )
      .bind(x.input.request_id)
      .first();
  const before = await history();
  await assert.rejects(cancel());
  for (const sql of migrationStatements(
    await readFile(
      new URL(
        "../../../packages/database/migrations/0086_certificate_failed_release.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  ))
    await x.f.db.prepare(sql).run();
  assert.deepEqual(await history(), before);
  const response = await x.f.request(
    `/machines/${x.machine}/nodes/${x.node.node_id}/certificate-tasks/${x.input.request_id}/cancel`,
    "alice",
    "POST",
    undefined,
    { "If-Match": `"${task.revision}"` },
  );
  assert.equal(response.status, 200, await response.clone().text());
  const ended = await x.svc.repo.read(
    x.p,
    x.machine,
    x.node.node_id,
    x.input.request_id,
  );
  assert.equal(ended.state, "cancelled");
  await cancel();
  assert.deepEqual(
    await x.svc.repo.read(x.p, x.machine, x.node.node_id, x.input.request_id),
    ended,
  );
  const created = await x.svc.create(x.p, x.machine, x.node.node_id, next);
  assert.equal(created.request_id, next.request_id);
  assert.equal(created.state, "awaiting_csr");
  assert.equal(
    (await x.service().recover(...x.args)).state,
    "authorization_failed",
  );
  assert.equal(x.counts().calls, 1);
  await assert.rejects(
    x.f.db
      .prepare("DELETE FROM certificate_orders WHERE request_id=?")
      .bind(x.input.request_id)
      .run(),
  );
});
