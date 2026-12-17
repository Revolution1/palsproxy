import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { logQueryHeader } from "@palsproxy/contracts";
import { fixture } from "./fixtures/certificate-task.ts";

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
    let reply = await beat(2);
    for (let i = 3; i <= 8 && !reply.headers.get(logQueryHeader); i++) {
      await delay(150);
      reply = await beat(i);
    }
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

test(
  "socket delivery is boot scoped, single-use and returns the authenticated page without waiting for a heartbeat",
  { timeout: 25000 },
  async (t) => {
    const { f, machine, token } = await fixture(t, true, {
      backgroundRuntime: true,
    });
    const boot_id = crypto.randomUUID();
    const auth = { Authorization: "Bearer " + token };
    const heartbeat = {
      boot_id,
      sequence: 1,
      sampled_at: new Date().toISOString(),
      agent_version: "0.1.0-rc.5",
      applied_revision: 0,
      core_state: "starting",
    };
    const beat = () =>
      f.request(
        "/agent/exchange",
        "unknown",
        "POST",
        { heartbeat },
        { ...auth, [logQueryHeader]: "1" },
      );
    const response = await beat();
    assert.equal(response.headers.get("PalsProxy-Notifications"), "1");
    const query = {
      from: 10,
      until: 20,
      filter: "problems",
      wait_for_agent: false,
    };
    const read = () =>
      f.request(
        "/machines/" + machine + "/diagnostics",
        "alice",
        "POST",
        query,
      );
    const connect = (boot: string, who = "unknown") =>
      f.request("/agent/notifications", who, "GET", undefined, {
        Upgrade: "websocket",
        "PalsProxy-Agent-Boot": boot,
        ...(who === "unknown" ? auth : {}),
      });
    assert.equal((await connect(boot_id, "alice")).status, 401);
    assert.equal((await connect("invalid")).status, 400);
    async function socket(boot: string) {
      const r = await connect(boot);
      assert.equal(r.status, 101);
      const ws = (
        r as unknown as { webSocket: WebSocket & { accept: () => void } }
      ).webSocket;
      ws.accept();
      t.after(() => ws.close());
      return ws;
    }
    const old = await socket(crypto.randomUUID());
    old.onmessage = () => assert.fail("old boot received a query");
    assert.equal(
      (await (await read()).json()).error.code,
      "diagnostics_channel_unavailable",
    );
    const replaced = await socket(boot_id);
    replaced.onmessage = () => assert.fail("replaced socket received a query");
    const ws = await socket(boot_id);
    const message = new Promise<MessageEvent>((resolve) =>
      ws.addEventListener("message", resolve, { once: true }),
    );
    const owner = read();
    const { type, task } = JSON.parse((await message).data);
    assert.equal(type, "diagnostics.query");
    assert.deepEqual(task, {
      from: 10,
      until: 20,
      filter: "problems",
      id: task.id,
    });
    heartbeat.sequence++;
    heartbeat.sampled_at = new Date().toISOString();
    assert.equal((await beat()).headers.get(logQueryHeader), null);
    const answer = (at: number, code: string) =>
      f.request(
        "/agent/diagnostics",
        "unknown",
        "POST",
        {
          boot_id,
          id: task.id,
          page: {
            items: [{ id: 1, at, code, count: 1 }],
            next: null,
            unavailable: false,
          },
        },
        auth,
      );
    assert.equal((await answer(20, "sync_retry")).status, 409);
    assert.equal((await answer(12, "sync_ok")).status, 409);
    assert.deepEqual(await (await answer(12, "sync_retry")).json(), {
      next: null,
    });
    assert.equal((await owner).status, 200);
    assert.equal((await answer(12, "sync_retry")).status, 409);
  },
);
