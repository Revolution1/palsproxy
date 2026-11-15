import test from "node:test";
import assert from "node:assert/strict";
import { fixture, csr } from "./fixtures/certificate-task.ts";

test("certificate preparation APIs run in Workers, expose honest capabilities and recover exact retries", async (t) => {
  const { f, machine, node, input, token } = await fixture(t, true);
  const path = `/machines/${machine}/nodes/${node.node_id}/certificate-tasks`;
  const agent = (
    suffix: string,
    method = "GET",
    value?: unknown,
    authorization = "Bearer " + token,
  ) =>
    f.request("/agent/" + suffix, "", method, value, {
      Authorization: authorization,
    });
  assert.deepEqual(await (await f.request(path, "alice")).json(), {
    task: null,
  });
  const created = await f.request(path, "alice", "POST", input);
  assert.equal(created.status, 201, await created.clone().text());
  assert.equal(created.headers.get("cache-control"), "no-store");
  const first = await created.json();
  assert.deepEqual((await (await f.request(path, "alice")).json()).task, first);
  assert.deepEqual(
    await (await f.request(path, "alice", "POST", input)).json(),
    first,
  );
  const pending = await agent("certificate-tasks");
  assert.equal(pending.status, 200, await pending.clone().text());
  const tasks = await pending.json();
  assert.equal(tasks.machine_id, machine);
  assert.equal(tasks.items.length, 1);
  const request = await csr(tasks.items[0]);
  assert.equal(
    (
      await agent("certificate-requests", "POST", {
        ...request,
        csr_sha256: "0".repeat(64),
      })
    ).status,
    400,
  );
  const ack = await agent("certificate-requests", "POST", request);
  assert.equal(ack.status, 200, await ack.clone().text());
  assert.deepEqual(
    await (await agent("certificate-requests", "POST", request)).json(),
    await ack.json(),
  );
  assert.deepEqual((await (await agent("certificate-tasks")).json()).items, []);
  const saved = await (
    await f.request(path + "/" + input.request_id, "alice")
  ).json();
  assert.equal(saved.state, "csr_ready");
  assert.equal(saved.revision, 2);
  assert.equal("csr_pem" in saved, false);
  assert.equal(
    (
      await f.request(
        path + "/" + input.request_id + "/cancel",
        "alice",
        "POST",
      )
    ).status,
    400,
  );
  for (let i = 0; i < 2; i++)
    assert.equal(
      (
        await f.request(
          path + "/" + input.request_id + "/cancel",
          "alice",
          "POST",
          undefined,
          { "If-Match": '"2"' },
        )
      ).status,
      200,
    );
  assert.equal(
    (await agent("certificate-requests", "POST", request)).status,
    404,
  );
  const doc = await (await f.request("/openapi.json", "alice")).json();
  const create =
    doc.paths["/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks"].post;
  assert(create.responses["201"]);
 assert.deepEqual(doc.paths["/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks"].get["x-required-scopes"],["machines:read","dns:read"]);
  assert.deepEqual(create["x-required-scopes"], [
    "machines:read",
    "machines:write",
    "dns:write",
  ]);
  assert(
    doc.paths[
      "/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks/{taskId}/cancel"
    ].post.parameters.some((p: any) => p.name === "If-Match" && p.required),
  );
  assert(
    doc.paths["/api/v1/agent/certificate-tasks"].get.security.some(
      (p: any) => "MachineCredential" in p,
    ),
  );
  const caps = await (await f.request("/capabilities", "alice")).json();
  assert(
    caps.operations.some((op: any) => op.id === "submitAgentCertificateCSR"),
  );
  assert(!caps.operations.some((op: any) => op.id === "issueACMECertificate"));
});
test("certificate task HTTP boundaries reject foreign users, machine/key identity mixing and stale Key grants", async (t) => {
  const { f, machine, node, input, token, dns } = await fixture(t, true);
  const path = `/machines/${machine}/nodes/${node.node_id}/certificate-tasks`;
  assert.notEqual((await f.request(path, "owner", "POST", input)).status, 201);
  const key = await f.createKey(
    "alice",
    ["machines:read", "machines:write", "dns:read", "dns:write"],
    {
      ...f.policy,
      machines: { existing_ids: [machine], allow_create: false },
      dns_connections: { existing_ids: [dns.id], allow_create: false },
    },
  );
  const headers = { Authorization: "Bearer " + key.token };
  assert.equal((await f.request(path, "", "POST", input, headers)).status, 201);
  assert.equal(
    (await f.request("/agent/certificate-tasks", "", "GET", undefined, headers))
      .status,
    401,
  );
  assert.equal(
    (
      await f.request(path + "/" + input.request_id, "", "GET", undefined, {
        Authorization: "Bearer " + token,
      })
    ).status,
    401,
  );
  await f.db
    .prepare("UPDATE api_keys SET revoked_at=unixepoch() WHERE id=?")
    .bind(key.key.id)
    .run();
  const pending = await f.request(
    "/agent/certificate-tasks",
    "",
    "GET",
    undefined,
    { Authorization: "Bearer " + token },
  );
  assert.equal(pending.status, 200);
  assert.deepEqual((await pending.json()).items, []);
  assert.equal(
    (
      await f.request(
        path + "/" + input.request_id,
        "",
        "GET",
        undefined,
        headers,
      )
    ).status,
    401,
  );
  let limited: Response | undefined;
  for (let i = 0; i < 12; i++)
    limited = await f.request(
      "/agent/certificate-tasks",
      "",
      "GET",
      undefined,
      { Authorization: "Bearer " + token },
    );
  assert.equal(limited!.status, 429);
  assert.equal(limited!.headers.get("Retry-After"), "60");
  assert.equal(limited!.headers.get("Cache-Control"), "no-store");
  await f.db
    .prepare(
      "UPDATE machine_credentials SET revoked_at=unixepoch() WHERE machine_id=?",
    )
    .bind(machine)
    .run();
  assert.equal(
    (
      await f.request("/agent/certificate-tasks", "", "GET", undefined, {
        Authorization: "Bearer " + token,
      })
    ).status,
    401,
  );
});
