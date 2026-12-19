import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { migrationStatements } from "./fixtures/migration-statements.ts";
import {
  subscriptionLinksSchema,
  subscriptionLinkCreatedSchema,
  subscriptionLinkSchema,
} from "@palsproxy/contracts";
import { SubscriptionLinksService } from "../src/services/subscription-links.ts";
import { SubscriptionDownload } from "../src/services/subscription-download.ts";
import { SubscriptionOutput } from "../src/services/subscription-output.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";

async function fixture(t: any) {
  const f = await circleFixture(t);
  const sourceResponse = await f.request("/sources", "alice", "POST", {
    name: "Named links source",
    kind: "manual",
    nodes: [
      {
        name: "Node",
        protocol: "ss",
        server: "example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "synthetic-named-link",
      },
    ],
  });
  assert.equal(sourceResponse.status, 201);
  const source = await sourceResponse.json();
  const response = await f.request("/subscriptions", "alice", "POST", {
    name: "Daily",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  });
  assert.equal(response.status, 201);
  const subscription = await response.json(),
    path = "/subscriptions/" + subscription.id;
  const list = async () =>
    subscriptionLinksSchema.parse(
      await (await f.request(path + "/links", "alice")).json(),
    );
  const secret = async (id = "default") =>
    subscriptionLinkSchema.parse(
      await (
        await f.request(path + "/links/" + id + "/secret", "alice")
      ).json(),
    );
  const write = async (
    suffix: string,
    method: string,
    body: unknown,
    who = "alice",
  ) =>
    f.request(path + suffix, who, method, body, {
      "If-Match": `"${(await list()).revision}"`,
    });
  const create = async (label: string) => {
    const response = await write("/links", "POST", { label });
    assert.equal(response.status, 201, await response.clone().text());
    return subscriptionLinkCreatedSchema.parse(await response.json()).link;
  };
  const download = (url: string) =>
    f.request(new URL(url).pathname.replace("/api/v1", ""), "unknown");
  return {
    ...f,
    source,
    subscription,
    path,
    list,
    secret,
    write,
    create,
    download,
  };
}

test("named links independently rename and pause while credential reset and parent pause cover every link", async (t) => {
  const f = await fixture(t),
    original = await f.secret(),
    phone = await f.create("Phone"),
    laptop = await f.create("Laptop");
  const phoneSecret = await f.secret(phone.id),
    laptopSecret = await f.secret(laptop.id);
  assert.equal((await f.secret()).url, original.url);
  const before = await f.list();
  assert.equal(before.items.length, 3);
  assert.ok(before.items.every((link) => link.last_download_at === null));
  assert.ok(!JSON.stringify(before).includes("ps_"));
  assert.equal((await (await f.request(f.path, "alice")).json()).link_count, 3);
  for (const url of [original.url, phoneSecret.url, laptopSecret.url])
    assert.equal((await f.download(url)).status, 200);
  assert.ok(
    (await f.list()).items.every((link) => link.last_download_at !== null),
  );
  assert.equal(
    (await f.write(`/links/${phone.id}`, "PATCH", { label: "Travel phone" }))
      .status,
    200,
  );
  assert.equal((await f.secret(phone.id)).url, phoneSecret.url);
  assert.equal(
    (await f.write(`/links/${phone.id}/status`, "PUT", { status: "paused" }))
      .status,
    200,
  );
  assert.equal((await f.download(phoneSecret.url)).status, 404);
  assert.equal((await f.download(laptopSecret.url)).status, 200);
  assert.equal((await f.download(original.url)).status, 200);
  assert.equal(
    (await f.write("/status", "PUT", { status: "paused" })).status,
    200,
  );
  for (const url of [original.url, phoneSecret.url, laptopSecret.url])
    assert.equal((await f.download(url)).status, 404);
  assert.equal(
    (await f.write("/status", "PUT", { status: "active" })).status,
    200,
  );
  assert.equal(
    (await f.download(phoneSecret.url)).status,
    404,
    "parent resume preserves individual pause",
  );
  assert.equal(
    (await f.write(`/links/${phone.id}/status`, "PUT", { status: "active" }))
      .status,
    200,
  );
  assert.equal((await f.download(phoneSecret.url)).status, 200);
  assert.equal((await f.write("/credentials/reset", "POST", {})).status, 200);
  for (const old of [original, phoneSecret, laptopSecret])
    assert.equal((await f.download(old.url)).status, 404);
  const replacement = await f.secret(laptop.id);
  assert.notEqual((await f.secret(phone.id)).url, phoneSecret.url);
  assert.notEqual(replacement.url, laptopSecret.url);
  assert.equal(
    (await f.write("/links/default/status", "PUT", { status: "paused" }))
      .status,
    200,
  );
  assert.equal(
    (await (await f.request(f.path + "/link", "alice")).json()).status,
    "paused",
  );
  assert.equal((await f.download(original.url)).status, 404);
  assert.equal((await f.download(replacement.url)).status, 200);
  assert.equal((await f.write("/credentials/reset", "POST", {})).status, 200);
  assert.equal(
    (await f.secret()).status,
    "paused",
    "credential reset does not resume a paused default link",
  );
});

test("link creation is atomic and idempotent; retries do not restore changed labels or link state", async (t) => {
  const f = await fixture(t),
    key = crypto.randomUUID();
  const revision = (await f.list()).revision;
  const send = (label = "Phone") =>
    f.request(
      f.path + "/links",
      "alice",
      "POST",
      { label },
      { "If-Match": `"${revision}"`, "Idempotency-Key": key },
    );
  const replies = await Promise.all([send(), send()]);
  assert.deepEqual(
    replies.map((reply) => reply.status),
    [201, 201],
  );
  const results = await Promise.all(replies.map((reply) => reply.json()));
  assert.deepEqual(results[0], results[1]);
  assert.equal((await f.list()).items.length, 2);
  const id = results[0].link.id;
  await f.write(`/links/${id}`, "PATCH", { label: "Renamed" });
  await f.write(`/links/${id}/status`, "PUT", { status: "paused" });
  assert.equal((await send()).status, 201);
  assert.equal((await send("Different")).status, 409);
  const current = (await f.list()).items.find((link) => link.id === id)!;
  assert.equal(current.label, "Renamed");
  assert.equal(current.status, "paused");
  assert.equal(
    (
      await f.request(
        f.path + "/links",
        "alice",
        "POST",
        { label: "Stale" },
        { "If-Match": '"1"' },
      )
    ).status,
    409,
  );
  assert.equal((await f.list()).items.length, 2);
  const receipt = await f.db
    .prepare("SELECT * FROM operation_receipts WHERE resource_id=?")
    .bind(id)
    .first();
  assert.equal(receipt!.resource_kind, "subscription_link");
  assert.equal(receipt!.response_json, null);
});

test("link metadata and secrets enforce current member ownership", async (t) => {
  const f = await fixture(t),
    link = await f.create("Phone");
  for (const who of ["owner", "bob"]) {
    assert.equal((await f.request(f.path + "/links", who)).status, 404);
    assert.equal(
      (await f.request(f.path + `/links/${link.id}/secret`, who)).status,
      404,
    );
  }
  const key = await f.createKey("alice");
  assert.equal((await f.request(f.path + "/links", key.token)).status, 200);
  assert.equal((await f.request(f.path + `/links/${link.id}/secret`, key.token)).status, 200);
  const token = (await f.secret(link.id)).url.split("/").at(-1)!;
  assert.equal((await f.request(f.path + "/links", token)).status, 401);
  const otherResponse = await f.request("/subscriptions", "alice", "POST", {
    name: "Other",
    target: "clash-meta",
    inputs: [
      { source_id: f.source.id, required: true, selector: { mode: "all" } },
    ],
  });
  const other = await otherResponse.json();
  assert.equal(
    (
      await f.request(
        `/subscriptions/${other.id}/links/${link.id}/secret`,
        "alice",
      )
    ).status,
    404,
  );
  assert.equal(
    (await f.request(f.path + "/links/not-an-id/secret", "alice")).status,
    400,
  );
});

test("named links share source IP budgets and final guards reject in-flight paused credentials", async (t) => {
  const f = await fixture(t),
    link = await f.create("Phone"),
    named = await f.secret(link.id),
    original = await f.secret();
  assert.equal(
    (
      await f.request(
        `/sources/${f.source.id}/distribution`,
        "alice",
        "PUT",
        { enabled: true, max_unique_ips: 1, window_seconds: 21600 },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const service = new SubscriptionDownload(f.env);
  await service.generate(original.url.split("/").at(-1)!, "192.0.2.1");
  await assert.rejects(
    () => service.generate(named.url.split("/").at(-1)!, "192.0.2.2"),
    { code: "subscription_required_source" },
  );
  const pending = await service.resolve(named.url.split("/").at(-1)!);
  const output = new SubscriptionOutput(f.env, pending.p);
  const reserve = output.admission.reserve.bind(output.admission);
  output.admission.reserve = async (...args) => {
    const admitted = await reserve(...args);
    await f.write(`/links/${link.id}/status`, "PUT", { status: "paused" });
    return admitted;
  };
  await assert.rejects(
    () => output.generate(pending.inputs, "192.0.2.1", true),
    { code: "revision_conflict" },
  );
  assert.equal(
    (await f.list()).items.find((item) => item.id === link.id)!
      .last_download_at,
    null,
  );
  await f.write(`/links/${link.id}/status`, "PUT", { status: "active" });
  await service.generate(named.url.split("/").at(-1)!, "192.0.2.1");
  assert.notEqual(
    (await f.list()).items.find((item) => item.id === link.id)!
      .last_download_at,
    null,
  );
});

test("revoking key authority after preparation prevents link writes and secret disclosure", async (t) => {
  const f = await fixture(t),
    link = await f.create("Phone");
  const key = await f.createKey("alice");
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "key",
    hash: await digest(key.token),
    key_id: key.key.id,
    created_at: 0,
  };
  const service = new SubscriptionLinksService(f.env, p),
    write = service.repo.createLink.bind(service.repo);
  service.repo.createLink = async (...args) => {
    await f.db
      .prepare("UPDATE api_keys SET revoked_at=1 WHERE id=?")
      .bind(key.key.id)
      .run();
    return write(...args);
  };
  const before = await f.list();
  await assert.rejects(
    () =>
      service.create(
        f.subscription.id,
        before.revision,
        { label: "Denied" },
        crypto.randomUUID(),
      ),
    { code: "revision_conflict" },
  );
  assert.deepEqual(await f.list(), before);
  const secondKey = await f.createKey("alice");
  const secondService = new SubscriptionLinksService(f.env, {
    ...p, key_id: secondKey.key.id, hash: await digest(secondKey.token),
  });
  const verify = secondService.repo.verifySecret.bind(secondService.repo);
  secondService.repo.verifySecret = async (...args) => {
    await f.db
      .prepare("UPDATE api_keys SET expires_at=1 WHERE id=?")
      .bind(secondKey.key.id)
      .run();
    return verify(...args);
  };
  await assert.rejects(() => secondService.secret(f.subscription.id, link.id), {
    code: "revision_conflict",
  });
});

test("subscription link migration preserves legacy addresses, encrypted purposes and receipts", async (t) => {
  const f = await fixture(t),
    original = await f.secret();
  await f.db.prepare("DROP TABLE subscription_links").run();
  for (const column of [
    "default_link_label",
    "default_link_status",
    "default_link_last_download_at",
  ])
    await f.db.prepare("ALTER TABLE subscriptions DROP COLUMN " + column).run();
  const previous = await readFile(
    new URL(
      "../../../packages/database/migrations/0032_recipe_receipts.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const sql of migrationStatements(previous))
    await f.db.prepare(sql).run();
  const before = await f.db
    .prepare(
      "SELECT token_hash,sealed_token,revision FROM subscriptions WHERE id=?",
    )
    .bind(f.subscription.id)
    .first();
  const migration = await readFile(
    new URL(
      "../../../packages/database/migrations/0043_subscription_links.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const sql of migrationStatements(migration))
    await f.db.prepare(sql).run();
  assert.deepEqual(
    await f.db
      .prepare(
        "SELECT token_hash,sealed_token,revision FROM subscriptions WHERE id=?",
      )
      .bind(f.subscription.id)
      .first(),
    before,
  );
  assert.equal((await f.secret()).url, original.url);
  assert.equal((await f.download(original.url)).status, 200);
  assert.equal((await f.list()).items.length, 1);
  const named = await f.create("Phone");
  const row = await f.db
    .prepare("SELECT sealed_token FROM subscriptions WHERE id=?")
    .bind(f.subscription.id)
    .first();
  await f.db
    .prepare("UPDATE subscription_links SET sealed_token=? WHERE id=?")
    .bind(row!.sealed_token, named.id)
    .run();
  assert.equal(
    (await f.request(f.path + `/links/${named.id}/secret`, "alice")).status,
    503,
  );
});

test("named link routes publish their parent revision and default identifier", async (t) => {
  const f = await circleFixture(t),
    spec = await (await f.request("/openapi.json", "unknown")).json();
  const create = spec.paths["/api/v1/subscriptions/{id}/links"].post;
  assert.ok(
    create.parameters.some((p: any) => p.name === "If-Match" && p.required),
  );
  assert.ok(
    create.parameters.some(
      (p: any) => p.name === "Idempotency-Key" && p.required,
    ),
  );
  assert.ok(
    !spec.paths["/api/v1/subscriptions/{id}/links"].get.parameters.some(
      (p: any) => p.name === "cursor",
    ),
  );
  const secret =
    spec.paths["/api/v1/subscriptions/{id}/links/{linkId}/secret"].get;
  assert.equal(
    secret.parameters.find((p: any) => p.name === "linkId").schema.oneOf[0]
      .const,
    "default",
  );
});

test("concurrent final-slot creation never exceeds fifty links and retries remain idempotent at capacity", async (t) => {
  const f = await fixture(t);
  for (let index = 0; index < 48; index++)
    await f.create(`Device ${index + 1}`);
  const before = await f.list();
  assert.equal(before.items.length, 49);
  const attempts = ["Final phone", "Final laptop"].map((label) => ({
    label,
    key: crypto.randomUUID(),
  }));
  const send = (
    attempt: (typeof attempts)[number],
    revision = before.revision,
  ) =>
    f.request(
      f.path + "/links",
      "alice",
      "POST",
      { label: attempt.label },
      {
        "If-Match": `"${revision}"`,
        "Idempotency-Key": attempt.key,
      },
    );
  const replies = await Promise.all(attempts.map((attempt) => send(attempt)));
  assert.deepEqual(replies.map((reply) => reply.status).sort(), [201, 409]);
  const winner = replies.findIndex((reply) => reply.status === 201);
  const created = await replies[winner].json();
  const full = await f.list();
  assert.equal(full.items.length, 50);
  assert.equal(full.revision, before.revision + 1);
  assert.deepEqual(await (await send(attempts[winner])).json(), created);
  assert.equal(
    (
      await send(
        { label: "Over capacity", key: crypto.randomUUID() },
        full.revision,
      )
    ).status,
    409,
  );
  assert.equal((await f.list()).revision, full.revision);
  assert.equal(
    (
      await f.write(`/links/${created.link.id}/status`, "PUT", {
        status: "paused",
      })
    ).status,
    200,
  );
  const paused = await f.list();
  assert.equal(paused.items.length, 50);
  assert.equal(
    (
      await send(
        { label: "Still full", key: crypto.randomUUID() },
        paused.revision,
      )
    ).status,
    409,
  );
  assert.equal((await f.list()).revision, paused.revision);
  assert.equal(
    (
      await f.write(`/links/${created.link.id}`, "PATCH", {
        label: "Reused phone",
      })
    ).status,
    200,
  );
  assert.equal(
    (await f.write("/credentials/reset", "POST", {})).status,
    200,
  );
  assert.equal((await f.list()).items.length, 50);
});

test("restoring a suspended member keeps saved subscriptions and requires new link credentials", async (t) => {
  const f = await fixture(t);
  const main = await f.secret();
  const named = await f.create("Second client");
  const namedSecret = await f.secret(named.id);
  const path = "/admin/members/" + f.ids.alice;
  const setStatus = async (status: "active" | "suspended") => {
    const member = await (await f.request(path, "owner")).json();
    const result = await f.request(path, "owner", "PATCH", { role: "member", status }, {
      "If-Match": `"${member.revision}"`,
    });
    assert.equal(result.status, 200);
  };
  await setStatus("suspended");
  assert.equal((await f.download(main.url)).status, 404);
  assert.equal((await f.download(namedSecret.url)).status, 404);
  await setStatus("active");
  assert.equal((await f.download(main.url)).status, 404);
  assert.equal((await f.download(namedSecret.url)).status, 404);
  assert.equal((await f.request(f.path, "alice")).status, 401);
  f.cookies.alice = f.cookies.alice.split("=")[0] + "=" + await f.auth.issue(f.ids.alice, "github", 0);
  const subscription = await (await f.request(f.path, "alice")).json();
  assert.equal(subscription.name, "Daily");
  assert.equal(subscription.status, "active");
  assert.equal(subscription.default_link_requires_reset, true);
  const revoked = await f.request(f.path + "/link", "alice");
  assert.equal(revoked.status, 409);
  assert.equal((await revoked.json()).error.code, "subscription_link_reset_required");
  assert.equal((await f.write("/credentials/reset", "POST", {})).status, 200);
  assert.equal((await f.download((await f.secret()).url)).status, 200);
  assert.equal((await f.download(main.url)).status, 404);
  assert.equal((await f.download(namedSecret.url)).status, 404);
});
