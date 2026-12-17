import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { logQueryHeader } from "@palsproxy/contracts";
import { fixture } from "./fixtures/certificate-task.ts";
import { pendingDiagnostics } from "../src/services/agent-diagnostics.ts";

test(
  "on-demand diagnostics relay is owner-only, bound to one machine boot, and rechecks permission",
  { timeout: 35000 },
  async (t) => {
    const { f, token, machine } = await fixture(t, true, {
      backgroundRuntime: true,
    });
    const boot_id = crypto.randomUUID(),
      path = "/machines/" + machine + "/diagnostics";
    const auth = { Authorization: "Bearer " + token };
    const query = { filter: "problems", from: 1000, until: 2000 };
    const beat = (sequence: number) =>
      f.request(
        "/agent/exchange",
        "unknown",
        "POST",
        {
          heartbeat: {
            boot_id,
            sequence,
            sampled_at: new Date().toISOString(),
            agent_version: "0.1.0-rc.4",
            applied_revision: 0,
            core_state: "starting",
          },
        },
        { ...auth, [logQueryHeader]: "1" },
      );
    const first = await beat(1);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get(logQueryHeader), null);
    for (const actor of ["owner", "bob"])
      assert.equal((await f.request(path, actor, "POST", query)).status, 404);
    for (const extra of [
      { sql: "SELECT 1" },
      { until: 90000 },
      { before: { id: 2, at: 100 } },
    ])
      assert.equal(
        (await f.request(path, "alice", "POST", { ...query, ...extra })).status,
        400,
      );
    const read = f.request(path, "alice", "POST", query);
    for (
      let i = 0;
      i < 40 && !(await pendingDiagnostics(f.env, machine, boot_id));
      i++
    )
      await delay(50);
    const reply = await beat(2);
    assert.equal(reply.status, 200);
    const task = JSON.parse(reply.headers.get(logQueryHeader) ?? "null");
    assert.ok(task);
    assert.deepEqual(task, { ...query, id: task.id });
    assert.equal((await f.request(path, "alice", "POST", query)).status, 409);
    const item = {
      at: 1500,
      id: 2,
      code: "sync_retry",
      reason: "interrupted",
      count: 1,
    };
    const page = { items: [item], next: null, unavailable: false };
    const answer = { id: task.id, boot_id, page };
    const post = (body: unknown) =>
      f.request("/agent/diagnostics", "unknown", "POST", body, auth);
    assert.equal(
      (await f.request("/agent/diagnostics", "alice", "POST", answer)).status,
      401,
    );
    assert.equal(
      (await post({ ...answer, id: crypto.randomUUID() })).status,
      409,
    );
    assert.equal(
      (await post({ ...answer, boot_id: crypto.randomUUID() })).status,
      409,
    );
    assert.equal(
      (
        await post({
          ...answer,
          page: { ...page, items: [{ ...item, address: "private" }] },
        })
      ).status,
      400,
    );
    const ack = post(answer);
    const response = await read;
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(await response.json(), page);
    assert.equal((await post(answer)).status, 409);
    assert.doesNotMatch(
      await (await f.request("/machines/" + machine, "alice")).text(),
      /interrupted/,
    );
    const key = await f.createKey("alice");
    const again = f.request(path, key.token, "POST", query);
    const next = (await (await ack).json()).next;
    assert.ok(next && next.id !== task.id);
    await f.db
      .prepare("UPDATE api_keys SET revoked_at=unixepoch() WHERE id=?")
      .bind(key.key.id)
      .run();
    const last = post({ ...answer, id: next.id });
    assert.equal((await again).status, 403);
    assert.deepEqual(await (await last).json(), { next: null });
  },
);
