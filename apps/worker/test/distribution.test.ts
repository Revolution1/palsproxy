import { secretDigest } from "../src/crypto/secrets.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { distributionStatusSchema } from "@palsproxy/contracts";
import { DistributionAdmission } from "../src/services/distribution-admission.ts";
import { DistributionRepository } from "../src/repositories/distribution.ts";
import {
  canonicalIP,
  distributionClientIP,
} from "../src/services/client-ip.ts";
import { digest } from "../src/services/setup.ts";
import { nowSeconds } from "../src/services/auth.ts";
import type { Principal } from "../src/services/principal.ts";
async function fixture(t: any) {
  const f = await circleFixture(t);
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: nowSeconds(),
  };
  const admission = new DistributionAdmission(f.env);
  async function create(name = "source", password = "synthetic-" + name) {
    const r = await f.request("/sources", "alice", "POST", {
      name,
      kind: "manual",
      nodes: [
        {
          name,
          protocol: "ss",
          server: "edge.example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password,
        },
      ],
    });
    assert.equal(r.status, 201);
    return r.json();
  }
  async function status(id: string) {
    const r = await f.request("/sources/" + id + "/distribution", "alice");
    assert.equal(r.status, 200, await r.clone().text());
    return distributionStatusSchema.parse(await r.json());
  }
  async function set(
    id: string,
    revision: number,
    max = 5,
    window = 21600,
    enabled = true,
  ) {
    return f.request(
      "/sources/" + id + "/distribution",
      "alice",
      "PUT",
      { enabled, max_unique_ips: max, window_seconds: window },
      { "If-Match": `"${revision}"` },
    );
  }
  return { ...f, p, admission, create, status, set };
}
test("distribution policies default off, require source ownership, revisions and a dedicated key scope", async (t) => {
  const f = await fixture(t),
    s = await f.create(),
    g = await f.status(s.id);
  assert.equal(g.enabled, false);
  assert.equal(g.max_unique_ips, 5);
  assert.equal(g.window_seconds, 21600);
  assert.equal(
    (await f.request("/sources/" + s.id + "/distribution", "owner")).status,
    404,
  );
  const read = await f.createKey("alice", ["sources:read", "sources:write"], {
    ...f.policy,
    sources: { existing_ids: [s.id], allow_create: false },
  });
  assert.equal(
    (
      await f.request(
        "/sources/" + s.id + "/distribution",
        read.token,
        "PUT",
        { enabled: true, max_unique_ips: 5, window_seconds: 21600 },
        { "If-Match": '"1"' },
      )
    ).status,
    403,
  );
  assert.equal((await f.set(s.id, 1)).status, 200);
  assert.equal((await f.set(s.id, 1)).status, 409);
  const invalid = await f.set(s.id, 2, 0);
  assert.equal(invalid.status, 400);
  assert.equal((await f.status(s.id)).revision, 2);
  const doc = await (await f.request("/openapi.json")).json();
  assert.equal(
    doc.paths["/api/v1/sources/{id}/distribution"].put["x-required-scope"],
    "sources:policy",
  );
  assert.equal(
    doc.paths["/api/v1/sources"].post["x-required-scope"],
    "sources:write",
  );
});
test("five IPs share one persistent source budget; concurrent last-slot requests admit only one and failures do not renew", async (t) => {
  const f = await fixture(t),
    s = await f.create();
  await f.set(s.id, 1);
  const candidates = [{ id: s.id, revision: 1 }],
    now = nowSeconds();
  for (let n = 1; n <= 4; n++)
    assert.deepEqual(
      (await f.admission.reserve(f.p, candidates, "192.0.2." + n, now))
        .accepted_ids,
      [s.id],
    );
  const results = await Promise.all([
    f.admission.reserve(f.p, candidates, "192.0.2.5", now),
    f.admission.reserve(f.p, candidates, "192.0.2.6", now),
  ]);
  assert.equal(results.filter((r) => r.accepted_ids.length).length, 1);
  assert.equal((await f.status(s.id)).active_ip_count, 5);
  const denied = await f.admission.reserve(
    f.p,
    candidates,
    "192.0.2.9",
    now + 60,
  );
  assert.deepEqual(denied.omitted, [{ source_id: s.id, reason: "ip_limit" }]);
  assert.deepEqual(
    (
      await new DistributionAdmission(f.env).reserve(
        f.p,
        candidates,
        "::ffff:192.0.2.1",
        now + 120,
      )
    ).accepted_ids,
    [s.id],
  );
  assert.equal((await f.status(s.id)).active_ip_count, 5);
  const rows = (await f.db.prepare("SELECT * FROM source_ip_issues").all())
    .results;
  assert.ok(!JSON.stringify(rows).includes("192.0.2"));
  assert.ok(rows.some((r) => r.last_issued_at === now + 120));
  assert.equal(rows.length, 5);
  // Window expiration frees distribution permission, not a claim that old clients stopped connecting.
  assert.deepEqual(
    (await f.admission.reserve(f.p, candidates, "192.0.2.9", now + 21601))
      .accepted_ids,
    [s.id],
  );
});
test("lowered limits preserve existing issued IPs; expanded windows retain history and unknown IPs fail closed only for restricted sources", async (t) => {
  const f = await fixture(t),
    s = await f.create(),
    other = await f.create("unlimited"),
    now = nowSeconds(),
    c = [{ id: s.id, revision: 1 }];
  await f.set(s.id, 1, 3, 300);
  for (let n = 1; n <= 3; n++)
    await f.admission.reserve(f.p, c, "198.51.100." + n, now);
  await f.set(s.id, 2, 1, 600);
  assert.equal(
    (await f.admission.reserve(f.p, c, "198.51.100.4", now + 301)).accepted_ids
      .length,
    0,
  );
  assert.equal(
    (await f.admission.reserve(f.p, c, "198.51.100.1", now + 301)).accepted_ids
      .length,
    1,
  );
  const missing = await f.admission.reserve(
    f.p,
    [...c, { id: other.id, revision: 1 }],
    undefined,
    now + 302,
  );
  assert.deepEqual(missing.accepted_ids, [other.id]);
  assert.equal(missing.omitted[0].reason, "ip_unavailable");
});
test("merging account limits keeps union history, strongest enabled policy and invalidates stale/narrow-key updates", async (t) => {
  const f = await fixture(t),
    a = await f.create("A"),
    b = await f.create("B"),
    now = nowSeconds();
  await f.set(a.id, 1, 2, 3600);
  await f.set(b.id, 1, 5, 21600);
  await f.admission.reserve(
    f.p,
    [{ id: a.id, revision: 1 }],
    "203.0.113.1",
    now,
  );
  await f.admission.reserve(
    f.p,
    [{ id: b.id, revision: 1 }],
    "203.0.113.1",
    now + 1,
  );
  await f.admission.reserve(
    f.p,
    [{ id: b.id, revision: 1 }],
    "203.0.113.2",
    now + 1,
  );
  const key = await f.createKey("alice", ["sources:policy", "sources:read"], {
    ...f.policy,
    sources: { existing_ids: [a.id], allow_create: false },
  });
  const merge = await f.request(
    "/sources/" + a.id + "/distribution/merge",
    "alice",
    "POST",
    { target_source_id: b.id, target_revision: 2 },
    { "If-Match": '"2"' },
  );
  assert.equal(merge.status, 200, await merge.clone().text());
  const x = await f.status(a.id),
    y = await f.status(b.id);
  assert.equal(x.id, y.id);
  assert.equal(x.max_unique_ips, 2);
  assert.equal(x.window_seconds, 21600);
  assert.equal(x.active_ip_count, 2);
  assert.equal(x.sources.length, 2);
  assert.equal(
    (
      await f.admission.reserve(
        f.p,
        [
          { id: a.id, revision: 1 },
          { id: b.id, revision: 1 },
        ],
        "203.0.113.3",
        now + 2,
      )
    ).accepted_ids.length,
    0,
  );
  assert.equal(
    (await f.request("/sources/" + a.id + "/distribution", key.token)).status,
    403,
  );
  assert.equal((await f.set(a.id, 2, 10)).status, 409);
  const records = (await f.db.prepare("SELECT * FROM source_ip_issues").all())
    .results;
  assert.equal(records.length, 2);
  assert.ok(records.every((r) => r.last_issued_at === now + 1));
});
test("admission transaction rechecks credential, source visibility, selected revisions and group policy", async (t) => {
  const f = await fixture(t),
    s = await f.create(),
    now = nowSeconds();
  await f.set(s.id, 1);
  const old = await new DistributionRepository(f.env.DB).group(s.id);
  assert.ok(old);
  await assert.rejects(
    () =>
      f.admission.reserve(f.p, [{ id: s.id, revision: 2 }], "192.0.2.1", now),
    { code: "revision_conflict" },
  );
  const bob: Principal = {
    ...f.p,
    id: f.ids.bob,
    hash: await digest(f.cookies.bob.split("=")[1]),
  };
  await assert.rejects(
    () =>
      f.admission.reserve(bob, [{ id: s.id, revision: 1 }], "192.0.2.1", now),
    { code: "revision_conflict" },
  );
  const original = f.admission.repo.accountGraph.bind(f.admission.repo);
  let changed = false;
  t.mock.method(f.admission.repo, "accountGraph", async (ids: string[]) => {
    const g = await original(ids);
    if (!changed) {
      changed = true;
      await f.set(s.id, 2, 1);
    }
    return g;
  });
  await assert.rejects(
    () =>
      f.admission.reserve(f.p, [{ id: s.id, revision: 1 }], "192.0.2.1", now),
    { code: "revision_conflict" },
  );
  t.mock.restoreAll();
  await f.db
    .prepare("UPDATE sessions SET revoked_at=? WHERE token_hash=?")
    .bind(now, f.p.hash)
    .run();
  await assert.rejects(
    () =>
      f.admission.reserve(f.p, [{ id: s.id, revision: 1 }], "192.0.2.1", now),
    { code: "revision_conflict" },
  );
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) AS n FROM source_ip_issues").first())!
      .n,
    0,
  );
});
test("client IP canonicalization rejects ambiguous input and does not trust forwarded or local-test headers", () => {
  assert.equal(canonicalIP("::ffff:192.0.2.1"), "192.0.2.1");
  assert.equal(canonicalIP("2001:0db8:0000:0:0:0:0:1"), "2001:db8::1");
  for (const ip of [
    "127.1",
    "0177.0.0.1",
    "192.0.2.1:80",
    "192.0.2.1, 192.0.2.2",
    "fe80::1%en0",
    "",
  ])
    assert.equal(canonicalIP(ip), null);
  const r = new Request("https://example.com", {
    headers: {
      "CF-Connecting-IP": "192.0.2.1",
      "CF-Connecting-IPv6": "2001:db8::2",
      "X-Forwarded-For": "198.51.100.1",
    },
  });
  assert.equal(
    distributionClientIP(r, { DISTRIBUTION_IP_MODE: "cloudflare" }),
    null,
  );
  Object.assign(r, { cf: { colo: "TEST" } });
  assert.equal(
    distributionClientIP(r, { DISTRIBUTION_IP_MODE: "cloudflare" }),
    "192.0.2.1",
  );
  r.headers.set("CF-Worker", "example.com");
  assert.equal(
    distributionClientIP(r, { DISTRIBUTION_IP_MODE: "cloudflare" }),
    null,
  );
  assert.equal(
    distributionClientIP(r, {
      DISTRIBUTION_IP_MODE: "local",
      APP_ORIGIN: "http://127.0.0.1:8788",
    }),
    "127.0.0.1",
  );
  assert.equal(
    distributionClientIP(r, {
      DISTRIBUTION_IP_MODE: "local",
      APP_ORIGIN: "https://example.com",
    }),
    null,
  );
});

test("all members of a shared source use the same budget; revoking sharing blocks admission without adding a lease", async (t) => {
  const f = await fixture(t),
    s = await f.create(),
    now = nowSeconds();
  const sharing = { visibility: "circle", groups: [], excluded_member_ids: [] };
  assert.equal(
    (
      await f.request(
        "/sources/" + s.id,
        "alice",
        "PATCH",
        { name: s.name, sharing, record: s.record, status: "active" },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  await f.set(s.id, 1, 1);
  const bob: Principal = {
      ...f.p,
      id: f.ids.bob,
      hash: await digest(f.cookies.bob.split("=")[1]),
    },
    c = [{ id: s.id, revision: 2 }];
  assert.equal(
    (await f.admission.reserve(f.p, c, "192.0.2.1", now)).accepted_ids.length,
    1,
  );
  assert.equal(
    (await f.admission.reserve(bob, c, "::ffff:192.0.2.1", now + 1))
      .accepted_ids.length,
    1,
  );
  assert.equal(
    (await f.admission.reserve(bob, c, "192.0.2.2", now + 1)).accepted_ids
      .length,
    0,
  );
  await f.request(
    "/sources/" + s.id,
    "alice",
    "PATCH",
    {
      name: s.name,
      sharing: { ...sharing, visibility: "private" },
      record: s.record,
      status: "active",
    },
    { "If-Match": '"2"' },
  );
  await assert.rejects(
    () =>
      f.admission.reserve(
        bob,
        [{ id: s.id, revision: 3 }],
        "192.0.2.1",
        now + 2,
      ),
    { code: "revision_conflict" },
  );
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) AS n FROM source_ip_issues").first())!
      .n,
    1,
  );
});

test("duplicate credentials share existing usage across names, options, archive and reimport", async (t) => {
  const f = await fixture(t),
    a = await f.create("original", "shared-secret"),
    now = nowSeconds();
  await f.set(a.id, 1, 1);
  await f.admission.reserve(f.p, [{ id: a.id, revision: 1 }], "192.0.2.1", now);
  const b = await f.create("renamed copy", "shared-secret");
  const g = await f.status(b.id);
  assert.equal(g.id, (await f.status(a.id)).id);
  assert.equal(g.active_ip_count, 1);
  assert.equal(g.max_unique_ips, 1);
  assert.equal(g.enabled, true);
  assert.equal(
    (
      await f.admission.reserve(
        f.p,
        [{ id: b.id, revision: 1 }],
        "192.0.2.2",
        now,
      )
    ).accepted_ids.length,
    0,
  );
  const changed = await f.request(
    "/sources/" + b.id + "/nodes",
    "alice",
    "PUT",
    {
      nodes: [
        {
          name: "Different label",
          protocol: "ss",
          server: "EDGE.EXAMPLE.INVALID",
          port: 443,
          password: "shared-secret",
          cipher: "aes-256-gcm",
          udp: false,
        },
      ],
    },
    { "If-Match": '"1"' },
  );
  assert.equal(changed.status, 200, await changed.clone().text());
  assert.equal((await f.status(b.id)).active_ip_count, 1);
  await f.request(
    "/sources/" + a.id,
    "alice",
    "PATCH",
    { name: a.name, sharing: a.sharing, record: a.record, status: "archived" },
    { "If-Match": '"1"' },
  );
  const c = await f.create("reimport", "shared-secret");
  assert.equal((await f.status(c.id)).id, (await f.status(a.id)).id);
  assert.equal((await f.status(c.id)).active_ip_count, 1);
  const dump = JSON.stringify(
    (await f.db.prepare("SELECT * FROM source_limit_identities").all()).results,
  );
  assert.ok(!dump.includes("shared-secret"));
  assert.ok(!dump.includes("example.invalid"));
});

test("overlapping node sets merge multiple budgets conservatively and retain previous credential identities", async (t) => {
  const f = await fixture(t),
    a = await f.create("A", "account-A"),
    b = await f.create("B", "account-B"),
    now = nowSeconds();
  await f.set(a.id, 1, 1, 3600);
  await f.set(b.id, 1, 3, 21600);
  await f.admission.reserve(f.p, [{ id: a.id, revision: 1 }], "192.0.2.1", now);
  await f.admission.reserve(
    f.p,
    [{ id: b.id, revision: 1 }],
    "192.0.2.2",
    now + 1,
  );
  const r = await f.request(
    "/sources/" + a.id + "/nodes",
    "alice",
    "PUT",
    {
      nodes: [
        {
          name: "new connection",
          protocol: "ss",
          server: "edge.example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "account-B",
        },
      ],
    },
    { "If-Match": '"1"' },
  );
  assert.equal(r.status, 200, await r.clone().text());
  const g = await f.status(a.id);
  assert.equal(g.id, (await f.status(b.id)).id);
  assert.equal(g.max_unique_ips, 1);
  assert.equal(g.window_seconds, 21600);
  assert.equal(g.active_ip_count, 2);
  const old = await f.create("old credentials", "account-A");
  assert.equal((await f.status(old.id)).id, (await f.status(a.id)).id);
  assert.equal((await f.status(old.id)).active_ip_count, 2);
  assert.equal(
    (
      await f.admission.reserve(
        f.p,
        [{ id: old.id, revision: 1 }],
        "192.0.2.3",
        now + 2,
      )
    ).accepted_ids.length,
    0,
  );
});

test("scoped keys cannot use a duplicate import to change ungranted source budgets", async (t) => {
  const f = await fixture(t),
    a = await f.create("restricted", "account-A");
  const key = await f.createKey("alice", ["sources:read", "sources:write"], {
    ...f.policy,
    sources: { existing_ids: [], allow_create: true },
  });
  const body = {
    kind: "manual",
    name: "copy",
    nodes: [
      {
        name: "copy",
        protocol: "ss",
        server: "edge.example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "account-A",
      },
    ],
  };
  const denied = await f.request("/sources", key.token, "POST", body);
  assert.equal(denied.status, 403);
  assert.equal((await f.status(a.id)).sources.length, 1);
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) n FROM sources").first())!.n,
    1,
  );
  const allowed = await f.createKey(
    "alice",
    ["sources:read", "sources:write", "sources:policy"],
    { ...f.policy, sources: { existing_ids: [a.id], allow_create: true } },
  );
  const created = await f.request("/sources", allowed.token, "POST", body);
  assert.equal(created.status, 201, await created.clone().text());
  assert.equal((await f.status(a.id)).sources.length, 2);
});

test("missing current identity indexes fail closed and ordinary imports never perform an implicit migration", async (t) => {
  const f = await fixture(t),
    a = await f.create("missing index", "same-account"),
    b = await f.create("other", "other-account"),
    now = nowSeconds();
  await f.set(a.id, 1, 1);
  await f.admission.reserve(f.p, [{ id: a.id, revision: 1 }], "192.0.2.1", now);
  await f.db
    .prepare("DELETE FROM source_limit_index WHERE source_id=?")
    .bind(a.id)
    .run();
  await assert.rejects(
    () =>
      f.admission.reserve(f.p, [{ id: b.id, revision: 1 }], "192.0.2.2", now),
    { code: "revision_conflict" },
  );
  const c = await f.create("current copy", "same-account");
  assert.equal((await f.status(c.id)).active_ip_count, 1);
  const current = await (await f.request("/sources/" + a.id, "alice")).json();
  assert.equal(current.snapshot_id, a.snapshot_id);
  assert.equal(current.revision, a.revision);
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) n FROM source_limit_index").first())!
      .n,
    2,
  );
  await assert.rejects(() => f.admission.reserve(f.p, [{id: c.id, revision: 1}], "192.0.2.3", now), {code: "revision_conflict"});
});

test("concurrent duplicate imports cannot commit two independent budgets; retry converges", async (t) => {
  const f = await fixture(t);
  const body = {
    name: "concurrent copy",
    kind: "manual",
    nodes: [
      {
        name: "edge",
        protocol: "ss",
        server: "edge.example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "raced-account",
      },
    ],
  };
  const responses = await Promise.all([
    f.request("/sources", "alice", "POST", body),
    f.request("/sources", "alice", "POST", body),
  ]);
  for (const r of responses)
    assert.ok([201, 409].includes(r.status), await r.clone().text());
  assert.ok(responses.some((r) => r.status === 201));
  for (const r of responses)
    if (r.status === 409)
      assert.equal(
        (await f.request("/sources", "alice", "POST", body)).status,
        201,
      );
  const groups = (
    await f.db
      .prepare("SELECT DISTINCT group_id FROM source_limit_bindings")
      .all()
  ).results;
  assert.equal(groups.length, 1);
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) n FROM sources").first())!.n,
    2,
  );
});

test("explicit account merge preserves identity mappings used by subsequent reimports", async (t) => {
  const f = await fixture(t),
    a = await f.create("A", "identity-A"),
    b = await f.create("B", "identity-B");
  const merged = await f.request(
    "/sources/" + a.id + "/distribution/merge",
    "alice",
    "POST",
    { target_source_id: b.id, target_revision: 1 },
    { "If-Match": '"1"' },
  );
  assert.equal(merged.status, 200, await merged.clone().text());
  const c = await f.create("copy A", "identity-A"),
    d = await f.create("copy B", "identity-B");
  assert.equal((await f.status(c.id)).id, (await f.status(d.id)).id);
  assert.equal((await f.status(a.id)).sources.length, 4);
});

test("private copies across owners share admission while policies, credentials and source names stay private", async (t) => {
  const f = await fixture(t),
    a = await f.create("Alice private name", "shared-account"),
    now = nowSeconds();
  await f.set(a.id, 1, 2, 21600);
  const result = await f.request("/sources", "bob", "POST", {
    name: "Bob private name",
    kind: "manual",
    nodes: [
      {
        name: "Bob edge",
        protocol: "ss",
        server: "edge.example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "shared-account",
      },
    ],
  });
  assert.equal(result.status, 201);
  const b = await result.json();
  const bob: Principal = {
    ...f.p,
    id: f.ids.bob,
    hash: await digest(f.cookies.bob.split("=")[1]),
  };
  const status = await (
    await f.request("/sources/" + b.id + "/distribution", "bob")
  ).json();
  assert.equal(status.enabled, false);
  assert.deepEqual(status.effective_policy, {
    enabled: true,
    max_unique_ips: 2,
    window_seconds: 21600,
  });
  assert.deepEqual(status.sources, [{ id: b.id, name: "Bob private name" }]);
  assert.ok(!JSON.stringify(status).includes(a.id));
  assert.ok(!JSON.stringify(status).includes(f.ids.alice));
  assert.equal((await f.request("/sources/" + a.id, "bob")).status, 404);
  assert.equal(
    (await f.request("/sources/" + a.id + "/distribution", "bob")).status,
    404,
  );
  assert.equal(
    (
      await f.admission.reserve(
        f.p,
        [{ id: a.id, revision: 1 }],
        "192.0.2.1",
        now,
      )
    ).accepted_ids.length,
    1,
  );
  assert.equal(
    (
      await f.admission.reserve(
        bob,
        [{ id: b.id, revision: 1 }],
        "::ffff:192.0.2.1",
        now,
      )
    ).accepted_ids.length,
    1,
  );
  assert.equal((await f.status(a.id)).active_ip_count, 1);
  assert.equal(
    (
      await f.admission.reserve(
        bob,
        [{ id: b.id, revision: 1 }],
        "192.0.2.2",
        now,
      )
    ).accepted_ids.length,
    1,
  );
  assert.equal(
    (
      await f.admission.reserve(
        bob,
        [{ id: b.id, revision: 1 }],
        "192.0.2.3",
        now,
      )
    ).accepted_ids.length,
    0,
  );
  const turnedOff = await f.request(
    "/sources/" + b.id + "/distribution",
    "bob",
    "PUT",
    { enabled: false, max_unique_ips: 100, window_seconds: 300 },
    { "If-Match": '"1"' },
  );
  assert.equal(turnedOff.status, 200);
  assert.equal(
    (
      await f.admission.reserve(
        bob,
        [{ id: b.id, revision: 1 }],
        "192.0.2.3",
        now,
      )
    ).accepted_ids.length,
    0,
  );
  assert.equal((await f.status(a.id)).max_unique_ips, 2);
});

test("a concurrently linked private copy invalidates admission before any credential reservation", async (t) => {
  const f = await fixture(t),
    a = await f.create("existing", "raced-account"),
    now = nowSeconds();
  const original = f.admission.repo.accountGraph.bind(f.admission.repo);
  t.mock.method(f.admission.repo, "accountGraph", async (roots: string[]) => {
    const graph = await original(roots);
    const response = await f.request("/sources", "bob", "POST", {
      name: "new copy",
      kind: "manual",
      nodes: [
        {
          name: "edge",
          protocol: "ss",
          server: "edge.example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "raced-account",
        },
      ],
    });
    assert.equal(response.status, 201);
    return graph;
  });
  await assert.rejects(
    () =>
      f.admission.reserve(f.p, [{ id: a.id, revision: 1 }], "192.0.2.1", now),
    { code: "revision_conflict" },
  );
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) n FROM source_ip_issues").first())!.n,
    0,
  );
});

test("transitive cross-owner account links retain previously independent histories and do not release old identities", async (t) => {
  const f = await fixture(t),
    a = await f.create("A", "account-X"),
    now = nowSeconds();
  async function create(actor: string, password: string) {
    const r = await f.request("/sources", actor, "POST", {
      name: actor + " private",
      kind: "manual",
      nodes: [
        {
          name: "edge",
          protocol: "ss",
          server: "edge.example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password,
        },
      ],
    });
    assert.equal(r.status, 201);
    return r.json();
  }
  const b = await create("bob", "account-Y");
  const bob: Principal = {
    ...f.p,
    id: f.ids.bob,
    hash: await digest(f.cookies.bob.split("=")[1]),
  };
  await f.set(a.id, 1, 5);
  assert.equal(
    (
      await f.request(
        "/sources/" + b.id + "/distribution",
        "bob",
        "PUT",
        { enabled: true, max_unique_ips: 2, window_seconds: 3600 },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  await f.admission.reserve(f.p, [{ id: a.id, revision: 1 }], "192.0.2.1", now);
  await f.admission.reserve(bob, [{ id: b.id, revision: 1 }], "192.0.2.2", now);
  assert.equal(
    (
      await f.request(
        "/sources/" + b.id + "/nodes",
        "bob",
        "PUT",
        {
          nodes: [
            {
              name: "replacement",
              protocol: "ss",
              server: "edge.example.invalid",
              port: 443,
              cipher: "aes-128-gcm",
              password: "account-X",
            },
          ],
        },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const c = await create("owner", "account-Y");
  const owner: Principal = {
    ...f.p,
    id: f.ids.owner,
    role: "owner",
    hash: await digest(f.cookies.owner.split("=")[1]),
  };
  const status = await (
    await f.request("/sources/" + c.id + "/distribution", "owner")
  ).json();
  assert.equal(status.active_ip_count, 2);
  assert.equal(status.effective_policy.max_unique_ips, 2);
  assert.equal(status.effective_policy.window_seconds, 21600);
  assert.equal(
    (
      await f.admission.reserve(
        owner,
        [{ id: c.id, revision: 1 }],
        "192.0.2.3",
        now + 1,
      )
    ).accepted_ids.length,
    0,
  );
  assert.equal(
    (
      await f.admission.reserve(
        owner,
        [{ id: c.id, revision: 1 }],
        "192.0.2.1",
        now + 1,
      )
    ).accepted_ids.length,
    1,
  );
  assert.deepEqual(status.sources, [{ id: c.id, name: "owner private" }]);
});
