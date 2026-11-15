const operationId = "afc8a08a-3765-4ca6-8f54-924e037a7ab4";
import test from "node:test";
import assert from "node:assert/strict";
import {
  CloudflareDNS,
  DNSProviderError,
} from "../src/adapters/cloudflare-dns.ts";
const zone = "a".repeat(32),
  recordId = "b".repeat(32),
  secondId = "c".repeat(32),
  name = "node.example.com";
const grant = {
  token: "test-token-do-not-echo",
  zone_id: zone,
  zone_name: "example.com",
  names: [name],
};
const record = {
  id: recordId,
  name,
  type: "A",
  content: "192.0.2.1",
  ttl: 300,
  proxied: false,
  modified_on: "2026-11-05T00:00:00Z",
};
const json = (result: unknown, extra = {}) =>
  Response.json({ success: true, result, ...extra });
const list = (
  records: unknown[],
  page = 1,
  total = records.length,
  pages = 1,
) =>
  json(records, {
    result_info: {
      page,
      per_page: 100,
      count: records.length,
      total_count: total,
      total_pages: pages,
    },
  });
const fetchWith = (
  handler: (url: URL, init: RequestInit) => Response | Promise<Response>,
) =>
  (async (input: any, init: RequestInit) =>
    handler(
      new URL(
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url,
      ),
      init,
    )) as typeof fetch;
const code = (expected: string) => (error: unknown) =>
  error instanceof DNSProviderError &&
  error.code === expected &&
  !JSON.stringify(error).includes(grant.token);
test("official SDK reads exact grants across complete pages and ignores ambient credentials", async () => {
  const previous = process.env.CLOUDFLARE_API_KEY;
  process.env.CLOUDFLARE_API_KEY = "ambient-key";
  try {
    const paths: string[] = [];
    const adapter = new CloudflareDNS(
      grant,
      fetchWith((url, init) => {
        assert.equal(url.origin, "https://api.cloudflare.com");
        assert.equal(init.redirect, "manual");
        assert(init.signal);
        const headers = new Headers(init.headers);
        assert.equal(headers.get("authorization"), "Bearer " + grant.token);
        assert.equal(headers.get("x-auth-key"), null);
        paths.push(url.pathname);
        if (url.pathname.endsWith("/dns_records")) {
          assert.equal(url.searchParams.get("name.exact"), name);
          return url.searchParams.get("page") === "1"
            ? list([record], 1, 2, 2)
            : list(
                [{ ...record, id: secondId, content: "192.0.2.2" }],
                2,
                2,
                2,
              );
        }
        return json({ id: zone, name: "example.com", status: "active" });
      }),
    );
    assert.equal((await adapter.zone()).name, "example.com");
    const rows = await adapter.records(name);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].version.length, 64);
    assert.equal(paths.length, 3);
    await assert.rejects(
      () => adapter.records("other.example.com"),
      code("access_denied"),
    );
    assert.equal(paths.length, 3);
  } finally {
    if (previous === undefined) delete process.env.CLOUDFLARE_API_KEY;
    else process.env.CLOUDFLARE_API_KEY = previous;
  }
});
test("incomplete, duplicate, wrong-name and changing snapshots never become usable records", async () => {
  for (const response of [
    () => list([record], 1, 2, 1),
    () => list([record, record]),
    () => list([{ ...record, name: "other.example.com" }]),
    () => json([record]),
    () => Response.json({ success: false, result: [] }),
  ]) {
    const adapter = new CloudflareDNS(grant, fetchWith(response));
    await assert.rejects(
      () => adapter.records(name),
      (error) => error instanceof DNSProviderError,
    );
  }
  let calls = 0;
  const adapter = new CloudflareDNS(
    grant,
    fetchWith(() =>
      ++calls === 1
        ? list([record], 1, 2, 2)
        : list([{ ...record, id: secondId }], 2, 3, 2),
    ),
  );
  await assert.rejects(() => adapter.records(name));
  assert.equal(calls, 2);
});
test("metadata changes affect conflict fingerprints without projecting comments", async () => {
  const read = async (comment: string) =>
    new CloudflareDNS(
      grant,
      fetchWith(() => list([{ ...record, comment }])),
    ).records(name);
  const a = await read("one"),
    b = await read("two");
  assert.notEqual(a[0].version, b[0].version);
  assert.equal(Object.hasOwn(a[0], "comment"), false);
});
test("one-shot batch keeps updates as patches and never enables the proxy", async () => {
  let body: any,
    calls = 0;
  const adapter = new CloudflareDNS(
    grant,
    fetchWith((url, init) => {
      calls++;
      assert(url.pathname.endsWith("/dns_records/batch"));
      body = JSON.parse(init.body as string);
      return json({
        patches: [{ id: recordId }],
        posts: [{ id: secondId }],
        deletes: [],
      });
    }),
  );
  const before = { ...record, version: "version" };
  delete (before as any).modified_on;
  const after = {
    name,
    type: "A",
    content: "192.0.2.2",
    ttl: 300,
    proxied: false,
  };
  assert.deepEqual(
    await adapter.submit(
      name,
      [
        { action: "update", before, after },
        {
          action: "create",
          after: { ...after, type: "AAAA", content: "2001:db8::1" },
        },
      ],
      operationId,
    ),
    {
      state: "accepted",
      ids: { created: [secondId], updated: [recordId], deleted: [] },
    },
  );
  assert.equal(calls, 1);
  assert.equal(body.posts[0].comment, "palsproxy:v1:" + operationId);
  assert.equal(Object.hasOwn(body.posts[0], "tags"), false);
  assert.equal(body.patches[0].id, recordId);
  assert.equal(body.patches[0].proxied, false);
  assert.equal(Object.hasOwn(body, "puts"), false);
  assert.equal(Object.hasOwn(body.patches[0], "comment"), false);
  await assert.rejects(
    () =>
      adapter.submit(
        name,
        [{ action: "create", after: { ...after, name: "other.example.com" } }],
        operationId,
      ),
    code("access_denied"),
  );
  await assert.rejects(() =>
    adapter.submit(
      name,
      [{ action: "create", after: { ...after, proxied: true } }],
      operationId,
    ),
  );
  assert.equal(calls, 1);
});
test("lost or invalid write replies are unknown outcomes with no SDK retry or secret exposure", async () => {
  for (const fail of [
    () => {
      throw new Error("network " + grant.token);
    },
    () =>
      Response.json({ errors: [{ message: grant.token }] }, { status: 500 }),
    () => json(null),
    () => json({ posts: [] }),
    () => json({ posts: [{ id: "not-an-id" }] }),
    () => Response.json({ success: false, result: { posts: [] } }),
  ]) {
    let calls = 0;
    const adapter = new CloudflareDNS(
      grant,
      fetchWith(() => {
        calls++;
        return fail();
      }),
    );
    await assert.rejects(
      () =>
        adapter.submit(
          name,
          [
            {
              action: "create",
              after: {
                name,
                type: "A",
                content: "192.0.2.1",
                ttl: 300,
                proxied: false,
              },
            },
          ],
          operationId,
        ),
      code("outcome_unknown"),
    );
    assert.equal(calls, 1);
  }
});
test("provider denial and rate limits are bounded and safe", async () => {
  for (const [status, expected] of [
    [403, "access_denied"],
    [429, "rate_limited"],
  ] as const) {
    let calls = 0;
    const adapter = new CloudflareDNS(
      grant,
      fetchWith(() => {
        calls++;
        return Response.json(
          { success: false, errors: [{ message: grant.token }] },
          { status },
        );
      }),
    );
    await assert.rejects(() => adapter.zone(), code(expected));
    assert.equal(calls, 1);
  }
  const huge = new CloudflareDNS(
    grant,
    fetchWith(() => new Response("x".repeat(2 * 1024 * 1024 + 1))),
  );
  await assert.rejects(
    () => huge.records(name),
    (error) => error instanceof DNSProviderError,
  );
  assert.throws(
    () => new CloudflareDNS({ ...grant, names: ["example.com.evil.test"] }),
    code("access_denied"),
  );
});
test("a timed-out write ends as unknown and is never retried", async (t) => {
  let calls = 0;
  const keepAlive = setTimeout(() => {}, 12000);
  t.after(() => clearTimeout(keepAlive));
  const adapter = new CloudflareDNS(
    grant,
    fetchWith(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          calls++;
          init.signal!.addEventListener(
            "abort",
            () => reject(new Error("fixture-timeout")),
            { once: true },
          );
        }),
    ),
  );
  await assert.rejects(
    () =>
      adapter.submit(
        name,
        [
          {
            action: "create",
            after: {
              name,
              type: "A",
              content: "192.0.2.1",
              ttl: 300,
              proxied: false,
            },
          },
        ],
        operationId,
      ),
    code("outcome_unknown"),
  );
  assert.equal(calls, 1);
});

test("authority snapshot checks every ancestor without extending the grant", async () => {
  const target = "edge.eu.example.com";
  const visited: string[] = [];
  let ns: unknown[] = [];
  const adapter = new CloudflareDNS(
    { ...grant, names: [target] },
    fetchWith((url) => {
      if (!url.pathname.endsWith("/dns_records"))
        return json({
          id: zone,
          name: "example.com",
          status: "active",
          type: "full",
        });
      const query = url.searchParams.get("name.exact")!;
      visited.push(query);
      return list(
        query === "eu.example.com"
          ? ns
          : query === "example.com"
            ? [
                {
                  ...record,
                  name: query,
                  type: "NS",
                  content: "ns.example.net",
                },
              ]
            : [],
      );
    }),
  );
  const initial = await adapter.authoritySnapshot(target);
  assert.equal(initial.state, "eligible");
  assert.deepEqual(visited, [target, "eu.example.com", "example.com"]);
  assert.equal(
    (await adapter.authoritySnapshot(target)).fingerprint,
    initial.fingerprint,
  );
  ns = [
    {
      ...record,
      name: "eu.example.com",
      type: "NS",
      content: "other.example.net",
    },
  ];
  const delegated = await adapter.authoritySnapshot(target);
  assert.equal(delegated.state, "blocked");
  assert.deepEqual(delegated.conflicts, [
    { name: "eu.example.com", type: "NS", id: recordId },
  ]);
  assert.notEqual(delegated.fingerprint, initial.fingerprint);
  const count = visited.length;
  await assert.rejects(
    () => adapter.records("eu.example.com"),
    code("access_denied"),
  );
  await assert.rejects(
    () => adapter.authoritySnapshot("badexample.com"),
    code("access_denied"),
  );
  assert.equal(visited.length, count);
});

test("authority snapshot rejects inactive/partial zones and incomplete ancestor evidence", async () => {
  for (const state of [
    { status: "pending", type: "full" },
    { status: "active", type: "partial" },
    { status: "active" },
  ]) {
    let calls = 0;
    const adapter = new CloudflareDNS(
      grant,
      fetchWith(() => {
        calls++;
        return json({ id: zone, name: "example.com", ...state });
      }),
    );
    assert.deepEqual(await adapter.authoritySnapshot(name), {
      state: "blocked",
      reason: "unsupported_zone",
    });
    assert.equal(calls, 1);
  }
  const adapter = new CloudflareDNS(
    grant,
    fetchWith((url) => {
      if (!url.pathname.endsWith("/dns_records"))
        return json({
          id: zone,
          name: "example.com",
          status: "active",
          type: "full",
        });
      return url.searchParams.get("name.exact") === name
        ? list([])
        : list([], 1, 1, 1);
    }),
  );
  await assert.rejects(
    () => adapter.authoritySnapshot(name),
    code("invalid_response"),
  );
});

test("DNAME affects descendants while apex NS does not become a false delegation", async () => {
  for (const [at, expected] of [
    [name, "eligible"],
    ["example.com", "blocked"],
  ]) {
    const adapter = new CloudflareDNS(
      grant,
      fetchWith((url) => {
        if (!url.pathname.endsWith("/dns_records"))
          return json({
            id: zone,
            name: "example.com",
            status: "active",
            type: "full",
          });
        const query = url.searchParams.get("name.exact");
        return list(
          query === at
            ? [
                {
                  ...record,
                  name: at,
                  type: "DNAME",
                  content: "other.example.net",
                },
              ]
            : [],
        );
      }),
    );
    assert.equal((await adapter.authoritySnapshot(name)).state, expected);
  }
  const apex = new CloudflareDNS(
    { ...grant, names: ["example.com"] },
    fetchWith((url) =>
      url.pathname.endsWith("/dns_records")
        ? list([
            {
              ...record,
              name: "example.com",
              type: "NS",
              content: "ns.example.net",
            },
          ])
        : json({
            id: zone,
            name: "example.com",
            status: "active",
            type: "full",
          }),
    ),
  );
  assert.equal((await apex.authoritySnapshot("example.com")).state, "eligible");
});

test("certificate TXT derives only the authorized challenge name, preserves other records and deletes exact ownership", async () => {
  const target = "_acme-challenge." + name,
    value = "a".repeat(43);
  let records: any[] = [
    {
      ...record,
      id: secondId,
      name: target,
      type: "TXT",
      content: '"unrelated-token"',
    },
  ];
  const writes: any[] = [];
  const adapter = new CloudflareDNS(
    grant,
    fetchWith((url, init) => {
      if (url.pathname === `/client/v4/zones/${zone}`)
        return json({
          id: zone,
          name: "example.com",
          status: "active",
          type: "full",
        });
      if (init.method === "POST") {
        const body = JSON.parse(String(init.body));
        writes.push(body);
        if (body.posts) {
          records.push({
            ...body.posts[0],
            id: recordId,
            proxied: false,
            modified_on: "v1",
          });
          return json({ posts: [{ id: recordId }] });
        }
        assert.deepEqual(body.deletes, [{ id: recordId }]);
        records = records.filter((row) => row.id !== recordId);
        return json({ deletes: [{ id: recordId }] });
      }
      return list(
        records.filter(
          (row) => row.name === url.searchParams.get("name.exact"),
        ),
      );
    }),
  );
  assert.deepEqual(
    await adapter.recoverCertificateTXT(name, value, operationId),
    { state: "missing" },
  );
  assert.deepEqual(
    await adapter.createCertificateTXT(name, value, operationId),
    { state: "accepted", id: recordId },
  );
  assert.equal(writes[0].posts[0].name, target);
  assert.equal(writes[0].posts[0].comment, "palsproxy:acme:" + operationId);
  const found = await adapter.recoverCertificateTXT(name, value, operationId);
  assert.equal(found.state, "found");
  if (found.state !== "found") throw new Error("missing record");
  await assert.rejects(adapter.createCertificateTXT(name, value, operationId));
  assert.equal(writes.length, 1);
  assert.deepEqual(
    await adapter.deleteCertificateTXT(name, value, operationId, found.record),
    { state: "accepted" },
  );
  assert.deepEqual(
    await adapter.deleteCertificateTXT(name, value, operationId, found.record),
    { state: "absent" },
  );
  assert.equal(records.length, 1);
  assert.equal(records[0].id, secondId);
  assert.equal(writes.length, 2);
  await assert.rejects(adapter.records(target));
  await assert.rejects(
    adapter.createCertificateTXT("other.example.com", value, operationId),
  );
  await assert.rejects(adapter.createCertificateTXT(name, value, "invalid"));
  assert.equal(writes.length, 2);
});

test("TXT cleanup refuses changed metadata, values, markers and replacement IDs", async () => {
  const target = "_acme-challenge." + name,
    value = "a".repeat(43);
  let current: any = {
    ...record,
    name: target,
    type: "TXT",
    content: '"' + value + '"',
    comment: "palsproxy:acme:" + operationId,
  };
  let writes = 0;
  const adapter = new CloudflareDNS(
    grant,
    fetchWith((url, init) => {
      if (url.pathname === `/client/v4/zones/${zone}`)
        return json({
          id: zone,
          name: "example.com",
          status: "active",
          type: "full",
        });
      if (init.method === "POST") {
        writes++;
        return json({ deletes: [{ id: recordId }] });
      }
      return list(
        url.searchParams.get("name.exact") === target ? [current] : [],
      );
    }),
  );
  const first = await adapter.recoverCertificateTXT(name, value, operationId);
  assert.equal(first.state, "found");
  if (first.state !== "found") throw new Error("missing");
  const original = { ...current };
  for (const change of [
    { comment: "external" },
    { modified_on: "changed" },
    { content: "other" },
    { ttl: 600 },
  ]) {
    current = { ...original, ...change };
    await assert.rejects(
      adapter.deleteCertificateTXT(name, value, operationId, first.record),
    );
  }
  current = { ...original, id: secondId };
  assert.deepEqual(
    await adapter.deleteCertificateTXT(name, value, operationId, first.record),
    { state: "absent" },
  );
  assert.equal(writes, 0);
});

test("TXT creation refuses delegation, aliases, duplicate markers and unowned matching values", async () => {
  const target = "_acme-challenge." + name,
    value = "a".repeat(43);
  for (const rows of [
    [
      {
        ...record,
        name: target,
        type: "CNAME",
        content: "elsewhere.example.com",
      },
    ],
    [{ ...record, name, type: "NS", content: "elsewhere.example.com" }],
    [{ ...record, name: target, type: "TXT", content: value }],
    [recordId, secondId].map((id) => ({
      ...record,
      id,
      name: target,
      type: "TXT",
      content: value,
      comment: "palsproxy:acme:" + operationId,
    })),
  ]) {
    let writes = 0;
    const adapter = new CloudflareDNS(
      grant,
      fetchWith((url, init) => {
        if (url.pathname === `/client/v4/zones/${zone}`)
          return json({
            id: zone,
            name: "example.com",
            status: "active",
            type: "full",
          });
        if (init.method === "POST") {
          writes++;
          return json({ posts: [{ id: recordId }] });
        }
        return list(
          rows.filter((row) => row.name === url.searchParams.get("name.exact")),
        );
      }),
    );
    await assert.rejects(
      adapter.createCertificateTXT(name, value, operationId),
    );
    assert.equal(writes, 0);
  }
});

test("TXT lost writes remain unknown and are never automatically retried", async () => {
  let writes = 0;
  const adapter = new CloudflareDNS(
    grant,
    fetchWith((url, init) => {
      if (url.pathname === `/client/v4/zones/${zone}`)
        return json({
          id: zone,
          name: "example.com",
          status: "active",
          type: "full",
        });
      if (init.method === "POST") {
        writes++;
        return new Response("provider detail", { status: 503 });
      }
      return list([]);
    }),
  );
  await assert.rejects(
    adapter.createCertificateTXT(name, "a".repeat(43), operationId),
    (e) => e instanceof DNSProviderError && e.code === "outcome_unknown",
  );
  assert.equal(writes, 1);
});

test("TXT provider mutations recheck authorization after provider reads and before batch", async () => {
  const target = "_acme-challenge." + name,
    value = "a".repeat(43);
  let current: any = null,
    writes = 0,
    reads = 0;
  const adapter = new CloudflareDNS(
    grant,
    fetchWith((url, init) => {
      if (url.pathname === `/client/v4/zones/${zone}`)
        return json({
          id: zone,
          name: "example.com",
          status: "active",
          type: "full",
        });
      if (init.method === "POST") {
        writes++;
        return json({ posts: [{ id: recordId }] });
      }
      reads++;
      return list(
        current && url.searchParams.get("name.exact") === target
          ? [current]
          : [],
      );
    }),
  );
  const denied = new Error("authority changed");
  const guard = async () => {
    assert.ok(reads > 0);
    throw denied;
  };
  await assert.rejects(
    adapter.createCertificateTXT(name, value, operationId, guard),
    (e) => e === denied,
  );
  current = {
    ...record,
    name: target,
    type: "TXT",
    content: value,
    comment: "palsproxy:acme:" + operationId,
  };
  const found = await adapter.recoverCertificateTXT(name, value, operationId);
  assert.equal(found.state, "found");
  if (found.state !== "found") throw new Error("missing");
  await assert.rejects(
    adapter.deleteCertificateTXT(name, value, operationId, found.record, guard),
    (e) => e === denied,
  );
  assert.equal(writes, 0);
});
