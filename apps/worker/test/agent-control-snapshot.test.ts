import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixtures/certificate-task.ts";
import { AgentTaskHintsRepository } from "../src/repositories/agent-task-hints.ts";
test("control snapshot carries fresh configuration and credential-scoped zero-write task hints", async (t) => {
  const x = await fixture(t,true),
    f = x.f,
    auth = { Authorization: "Bearer " + x.token };
  const read = () =>
    f.request("/agent/control-snapshot", "unknown", "GET", undefined, auth);
  const response = await read();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const body = await response.json();
  assert.equal(body.configuration.machine_id, x.machine);
  assert.deepEqual(body.tasks, {
    certificate_requests: false,
    issued_certificates: false,
  });
  let writes = 0;
  const db = new Proxy(f.db, {
    get(target, key) {
      if (key === "prepare")
        return (sql: string) => {
          const s = target.prepare(sql);
          return new Proxy(s, {
            get(st, k) {
              if (k === "bind")
                return (...args: any[]) => {
                  const b = st.bind(...args);
                  return new Proxy(b, {
                    get(bs, bk) {
                      if (bk === "first")
                        return async () => {
                          const r = await bs.all();
                          writes += r.meta.rows_written;
                          assert.ok(
                            r.meta.rows_read < 100,
                            JSON.stringify(r.meta),
                          );
                          return r.results[0] ?? null;
                        };
                      const v = Reflect.get(bs, bk);
                      return typeof v === "function" ? v.bind(bs) : v;
                    },
                  });
                };
              const v = Reflect.get(st, k);
              return typeof v === "function" ? v.bind(st) : v;
            },
          });
        };
      const v = Reflect.get(target, key);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
  await new AgentTaskHintsRepository(db).read(x.hash, x.machine);
  assert.equal(writes, 0);
  await x.svc.create(x.p, x.machine, x.node.node_id, {
    ...x.input,
    node_revision: body.configuration.nodes[0].revision,
  });
  assert.equal((await (await read()).json()).tasks.certificate_requests, true);
  assert.equal(
    (await f.request("/agent/control-snapshot", "alice")).status,
    401,
  );
  await f.db
    .prepare("UPDATE machine_credentials SET revoked_at=1 WHERE token_hash=?")
    .bind(x.hash)
    .run();
  assert.equal((await read()).status, 401);
  const spec = await (await f.request("/openapi.json")).json();
  assert.equal(
    spec.paths["/api/v1/agent/control-snapshot"].get.operationId,
    "getAgentControlSnapshot",
  );
});
