import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import app from "../../src/index.ts";
import { identityDatabase } from "./identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
export async function nodeHTTPContract(
  t: TestContext,
  provider: "d1" | "supabase_rpc",
) {
  const { env } = await identityDatabase(t, provider);
  env.DATA_ENCRYPTION_KEY = "d".repeat(64);
  env.APP_ORIGIN = "http://localhost";
  await initialize(
    instanceStore(env),
    {
      siteName: "Nodes",
      ownerName: "Owner",
      ownerEmail: "nodes@example.invalid",
    },
    "node-http-instance",
  );
  const auth = await AuthService.create(env),
    session = await auth.bootstrap(
      "nodes@example.invalid",
      "node-http-long-password",
      env.SETUP_SECRET!,
    );
  let sequence = 0,
    writes = 0;
  let records: Array<Record<string, unknown>> = [];
  const originalFetch = globalThis.fetch;
  t.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.origin !== "https://api.cloudflare.com")
        return originalFetch(input, init);
      const request = new Request(input, init);
      if (url.pathname.endsWith("/batch")) {
        writes++;
        const body = (await request.json()) as {
          posts: Array<Record<string, unknown>>;
        };
        records = body.posts.map((r, i) => ({
          ...r,
          id: String(i + 1).repeat(32),
          modified_on: "2026-11-15T00:00:00Z",
        }));
        assert.ok(
          records.every(
            (r) =>
              typeof r.comment === "string" && r.comment.includes("palsproxy"),
          ),
        );
        // Provider committed, but its reply was lost. Executor must recover by reading.
        return Response.json(
          { success: false, errors: [{ message: "fixture lost reply" }] },
          { status: 500 },
        );
      }
      const result = url.pathname.endsWith("/dns_records")
        ? url.searchParams.get("name.exact") === "node.example.invalid"
          ? records
          : []
        : {
            id: "a".repeat(32),
            name: "example.invalid",
            status: "active",
            type: "full",
          };
      return Response.json({
        success: true,
        result,
        result_info: {
          page: 1,
          per_page: 100,
          total_pages: 1,
          count: Array.isArray(result) ? result.length : 0,
          total_count: Array.isArray(result) ? result.length : 0,
        },
      });
    },
  );
  async function request(
    path: string,
    method = "GET",
    body?: unknown,
    options: {
      revision?: number;
      key?: string;
      agent?: string;
      status?: number;
    } = {},
  ) {
    const response = await app.request(
      "http://localhost/api/v1" + path,
      {
        method,
        headers: {
          Origin: "http://localhost",
          "Content-Type": "application/json",
          ...(options.agent
            ? { Authorization: "Bearer " + options.agent }
            : { Cookie: "palsproxy_session=" + session }),
          "Idempotency-Key":
            options.key ?? "node-http-" + String(++sequence).padStart(10, "0"),
          ...(options.revision ? { "If-Match": `"${options.revision}"` } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      env,
    );
    const result = (await response.json()) as any;
    assert.equal(
      response.status,
      options.status ?? 200,
      `${method} ${path}: ${result.error?.code ?? "unexpected status"}`,
    );
    return result;
  }
  const capabilities = await request("/capabilities");
  assert.ok(
    capabilities.operations.some(
      (o: { path: string }) => o.path === "/api/v1/agent/exchange",
    ),
  );
  const machine = await request(
    "/machines",
    "POST",
    { name: "HTTP Trojan" },
    { status: 201 },
  );
  const base = "/machines/" + machine.id;
  const enrollment = await request(
    base + "/enrollment",
    "POST",
    {},
    { revision: 1 },
  );
  const agentToken = "pm_" + (await digest("node-http-agent"));
  await request(
    "/agent/enroll",
    "POST",
    { machine_token: agentToken },
    { agent: enrollment.token },
  );
  const node = await request(
    base + "/nodes",
    "POST",
    {
      name: "Trojan",
      settings: {
        protocol: "trojan",
        listen: "127.0.0.1",
        port: 8443,
        server: "node.example.invalid",
        server_port: 443,
        server_name: "node.example.invalid",
        certificate_ref: "main",
      },
    },
    { revision: 3, status: 201 },
  );
  const nb = base + "/nodes/" + node.node_id;
  const rename = { name: "New display name", settings: node.settings, node_revision: node.revision };
  const renamed = await request(nb, "PUT", rename, { revision: node.machine_revision });
  assert.equal(renamed.revision, 1);
  assert.equal(renamed.machine_revision, node.machine_revision + 1);
  assert.equal(renamed.name, rename.name);
  const configuration = await request(
    "/agent/configuration",
    "GET",
    undefined,
    { agent: agentToken },
  );
  const boot_id = crypto.randomUUID(),
    sampled_at = new Date().toISOString();
  const exchange = await request(
    "/agent/exchange",
    "POST",
    {
      heartbeat: {
        boot_id,
        sequence: 1,
        sampled_at,
        applied_revision: configuration.revision,
        core_state: "running",
        agent_version: "http-contract",
      },
      presence: {
        boot_id,
        sequence: 1,
        sampled_at,
        applied_revision: configuration.revision,
        coverage: "core_excludes_loopback",
        nodes: configuration.nodes.map((n: any) => ({
          node_id: n.node_id,
          revision: n.revision,
          members: Object.keys(n.access_owners).map(member_id => ({
            member_id,
            active_ips: 0,
          })),
        })),
      },
    },
    { agent: agentToken },
  );
  assert.equal(exchange.accepted, true);
  assert.equal(exchange.presence_status, "accepted");
  const usage = {
    batch_id: "http-usage",
    node_id: node.node_id,
    epoch: "http-boot",
    revision: node.revision,
    sampled_at,
    members: Object.keys(configuration.nodes[0].access_owners).map(member_id => ({
      member_id,
      upload_bytes: "1234",
      download_bytes: "5678",
    })),
  };
  assert.equal(
    (await request("/agent/usage", "POST", usage, { agent: agentToken }))
      .replayed,
    false,
  );
  assert.equal(
    (await request("/agent/usage", "POST", usage, { agent: agentToken }))
      .replayed,
    true,
  );
  const range = new URLSearchParams({
    from: new Date(Date.now() - 3600000).toISOString(),
    to: new Date(Date.now() + 1000).toISOString(),
  }).toString();
  for (const path of [
    "/machines",
    "/machines/summary",
    "/machines/capacity",
    base,
    base + "/nodes",
    nb,
    nb + "/health",
    base + "/presence",
    base + "/usage",
    base + "/usage-summary",
    base + "/traffic?node_id=" + node.node_id + "&" + range,
    base + "/resources/history?" + range,
    base + "/presence/history?" + range,
    base + "/certificates",
    "/admin/storage-retention",
  ]) {
    const data = await request(path);
    if (path.includes("/presence/history?")) {
      assert.equal(data.points.length, 1);
      assert.equal(data.points[0].online_members, 0);
    }
  }
  await request("/agent/control-snapshot", "GET", undefined, {
    agent: agentToken,
  });
  const connection = await request(
    "/dns-connections",
    "POST",
    {
      name: "HTTP DNS",
      provider: "cloudflare",
      zone_id: "a".repeat(32),
      zone_name: "example.invalid",
      names: ["node.example.invalid"],
      token: "node-http-synthetic-dns-token-123456",
    },
    { status: 201 },
  );
  const preview = await request(nb + "/dns-preview", "POST", {
    node_revision: node.revision,
    connection_id: connection.id,
    connection_revision: 1,
    ipv4: ["192.0.2.1"],
    ipv6: [],
    ttl: 300,
  });
  const op = await request(
    nb + "/dns-operation",
    "POST",
    { preview_id: preview.id },
    { key: "node-http-dns-create" },
  );
  assert.deepEqual(
    await request(
      nb + "/dns-operation",
      "POST",
      { preview_id: preview.id },
      { key: "node-http-dns-create" },
    ),
    op,
  );
  assert.equal(writes, 1);
  const binding = (await request(nb + "/dns-binding")).active;
  assert.ok(binding);
  const detach = {
    operation_id: binding.operation_id,
    retain_dns_records: true,
  };
  await request(nb + "/dns-binding/detach", "POST", detach, {
    revision: binding.revision,
    key: "node-http-dns-detach",
  });
  await request(nb + "/dns-binding/detach", "POST", detach, {
    revision: binding.revision,
    key: "node-http-dns-detach",
  });
  const detached = await request(nb + "/dns-binding");
  assert.equal(detached.active, null);
  assert.equal(detached.latest_detached.reason, "manual");
  assert.equal(writes, 1);
  const current = await request(base);
  await request(base + "/revoke", "POST", {}, { revision: current.revision });
  await request("/agent/configuration", "GET", undefined, {
    agent: agentToken,
    status: 401,
  });
  await request("/agent/usage", "POST", usage, {
    agent: agentToken,
    status: 401,
  });
}
