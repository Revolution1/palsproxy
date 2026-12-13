import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import {
  SubscriptionRepository,
  type SubscriptionRow,
} from "../src/repositories/subscriptions.ts";
import { digest } from "../src/services/setup.ts";
import { nowSeconds } from "../src/services/auth.ts";
import type { Principal } from "../src/services/principal.ts";
import {
  subscriptionInputSchema,
  type SubscriptionInput,
} from "@palsproxy/contracts";
async function fixture(t: any) {
  const f = await circleFixture(t),
    repo = new SubscriptionRepository(f.env.DB);
  const actor = async (name: string): Promise<Principal> => ({
    id: f.ids[name],
    role: name === "owner" ? "owner" : "member",
    kind: "session",
    hash: await digest(f.cookies[name].split("=")[1]),
    created_at: nowSeconds(),
  });
  const alice = await actor("alice");
  const input = {
    name: "Daily",
    target: "clash-meta",
    inputs: [
      {
        source_id: crypto.randomUUID(),
        required: true,
        selector: { mode: "all" },
      },
    ],
  } satisfies SubscriptionInput;
  const row: SubscriptionRow = {
    id: crypto.randomUUID(),
    owner_id: alice.id,
    ...input,
    inputs: JSON.stringify(input.inputs),
    status: "active",
    revision: 1,
    token_hash: await digest("synthetic-link-one"),
    sealed_token: "synthetic-ciphertext",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  await repo.create(alice, row);
  return { ...f, repo, alice, actor, input, row };
}
test("subscription writes use compare-and-swap; conflicting edits leave one complete result", async (t) => {
  const f = await fixture(t);
  const results = await Promise.allSettled(
    ["First", "Second"].map((name) =>
      f.repo.update(f.alice, f.row.id, 1, { ...f.input, name }),
    ),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const rejected = results.find(
    (r) => r.status === "rejected",
  ) as PromiseRejectedResult;
  assert.equal(rejected.reason.code, "revision_conflict");
  const stored = await f.repo.getOwned(f.alice.id, f.row.id);
  assert.equal(stored?.revision, 2);
  assert.ok(["First", "Second"].includes(stored!.name));
  assert.equal(stored?.token_hash, f.row.token_hash);
  const audits = await f.env
    .DB!.prepare(
      "SELECT COUNT(*) AS count FROM audit_events WHERE action='subscription.updated'",
    )
    .first<{ count: number }>();
  assert.equal(audits?.count, 1);
  const listed = await f.repo.listOwned(f.alice.id);
  assert.equal(listed.length, 1);
  assert.ok(!JSON.stringify(listed).includes("token"));
});
test("owner role cannot access another member subscription; revoked sessions cannot mutate", async (t) => {
  const f = await fixture(t),
    owner = await f.actor("owner");
  assert.equal(await f.repo.getOwned(owner.id, f.row.id), null);
  await assert.rejects(() => f.repo.setStatus(owner, f.row.id, 1, "paused"), {
    code: "revision_conflict",
  });
  await f.env
    .DB!.prepare("UPDATE sessions SET revoked_at=? WHERE token_hash=?")
    .bind(nowSeconds(), f.alice.hash)
    .run();
  await assert.rejects(
    () => f.repo.rotate(f.alice, f.row.id, 1, "new-hash", "new-sealed"),
    { code: "revision_conflict" },
  );
  assert.equal((await f.repo.getOwned(f.alice.id, f.row.id))?.revision, 1);
});
test("pause, resume and rotation invalidate resolution and cannot resurrect an old link", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.repo.resolve(f.row.token_hash))?.id, f.row.id);
  await f.repo.setStatus(f.alice, f.row.id, 1, "paused");
  assert.equal(await f.repo.resolve(f.row.token_hash), null);
  const nextHash = await digest("synthetic-link-two");
  await f.repo.rotate(f.alice, f.row.id, 2, nextHash, "new-sealed");
  assert.equal(await f.repo.resolve(nextHash), null);
  await assert.rejects(() => f.repo.setStatus(f.alice, f.row.id, 2, "active"), {
    code: "revision_conflict",
  });
  await f.repo.setStatus(f.alice, f.row.id, 3, "active");
  assert.equal(await f.repo.resolve(f.row.token_hash), null);
  assert.equal((await f.repo.resolve(nextHash))?.revision, 4);
  await f.env
    .DB!.prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(f.alice.id)
    .run();
  assert.equal(await f.repo.resolve(nextHash), null);
});
test("shared subscription input rejects duplicate sources, nodes and unsupported targets", () => {
  const id = crypto.randomUUID(),
    node = crypto.randomUUID();
  const input = { source_id: id, required: false, selector: { mode: "all" } };
  const base = { name: " Daily ", target: "clash-meta", inputs: [input] };
  assert.equal(subscriptionInputSchema.parse(base).name, "Daily");
  assert.equal(subscriptionInputSchema.parse({...base,target:"surge"}).target,"surge");
  assert.equal(
    subscriptionInputSchema.safeParse({ ...base, inputs: [input, input] })
      .success,
    false,
  );
  assert.equal(
    subscriptionInputSchema.safeParse({ ...base, target: "unsupported-client" }).success,
    false,
  );
  assert.equal(
    subscriptionInputSchema.safeParse({
      ...base,
      inputs: [
        { ...input, selector: { mode: "fixed", node_ids: [node, node] } },
      ],
    }).success,
    false,
  );
});
