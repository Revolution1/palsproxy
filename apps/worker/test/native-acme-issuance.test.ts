import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./fixtures/native-acme-challenges.ts";
import { certificateAuthority } from "./fixtures/native-certificate.ts";
import { NativeAcmeIssuance } from "../src/services/native-acme-issuance.ts";
import { CertificateIssuanceOperationsService } from "../src/services/certificate-issuance-operations.ts";
import { CertificateIssuer } from "../src/adapters/certificate-issuer.ts";

async function ready(t: Parameters<typeof setup>[0]) {
  const f = await setup(t);
  await f.service.start(...f.args);
  f.state.auth = "valid";
  f.state.order = "ready";
  f.state.challengeCount = 0;
  assert.equal(
    (await f.service.recover(...f.args)).state,
    "authorization_valid",
  );
  const ca = await certificateAuthority();
  f.state.chain = await ca.issue(f.claim.csr_pem, f.claim.server_name);
  const native = new NativeAcmeIssuance(
    f.native.orders,
    ca.root,
    f.observer.resolver,
  );
  const service = new CertificateIssuanceOperationsService(f.f.env, native);
  return { ...f, native, service, ca };
}

async function finish(
  f: Awaited<ReturnType<typeof ready>>,
  service = f.service,
) {
  for (let step = 0; step < 6; step++) {
    const result = await service.execute(...f.args, "recover");
    if (result.state === "issued") return result;
  }
  assert.fail("admission did not complete within bounded steps");
}

test("native finalization persists before CA IO and installs a verified receipt through existing business service", async (t) => {
  const f = await ready(t);
  const results = await Promise.allSettled([
    f.service.execute(...f.args, "start"),
    f.service.execute(...f.args, "start"),
  ]);
  assert.ok(
    results.some(
      (r) => r.status === "fulfilled" && r.value.state === "submitted",
    ),
  );
  assert.equal(f.state.finalizes, 1);
  const receipt = await finish(f);
  assert.equal(receipt.state, "issued");
  const restarted = new CertificateIssuanceOperationsService(
    f.f.env,
    new NativeAcmeIssuance(f.native.orders, f.ca.root, f.observer.resolver),
  );
  assert.equal((await restarted.execute(...f.args, "retry")).state, "issued");
  assert.equal(f.state.finalizes, 1);
  await assert.rejects(
    f.f.env
      .DB!.prepare(
        "DELETE FROM certificate_native_actions WHERE request_id=? AND kind='issuance'",
      )
      .bind(f.claim.request_id)
      .run(),
  );
});

test("native lost finalize reply polls original order and rejects invalid chain before recovering", async (t) => {
  const f = await ready(t);
  f.state.lostFinalize = true;
  assert.equal(
    (await f.service.execute(...f.args, "start")).state,
    "submitted",
  );
  assert.equal(f.state.finalizes, 1);
  const chain = f.state.chain;
  f.state.chain = await f.ca.issue(f.claim.csr_pem, f.claim.server_name, {
    name: "wrong.example.test",
  });
  assert.equal(
    (await f.service.execute(...f.args, "recover")).state,
    "submitted",
  );
  f.state.chain = chain;
  assert.equal((await finish(f)).state, "issued");
  assert.equal(f.state.finalizes, 1);
});

test("native missing finalization dispatch cannot be created by readonly recovery", async (t) => {
  const f = await ready(t);
  await f.service.repo.prepare(f.p, f.claim.request_id);
  await f.service.repo.claim(f.p, f.claim.request_id);
  assert.equal(
    (await f.service.execute(...f.args, "recover")).state,
    "submitted",
  );
  assert.equal(f.state.finalizes, 0);
  assert.equal(await f.native.actions.read("issuance", f.claim), null);
  assert.equal(
    (await f.service.execute(...f.args, "start")).state,
    "submitted",
  );
  assert.equal((await finish(f)).state, "issued");
  assert.equal(f.state.finalizes, 1);
});

test("default issuer composes native DNS/challenge/authorization/issuance without an external endpoint or token", async (t) => {
  const f = await ready(t);
  const env = {
    ...f.f.env,
    APP_ORIGIN: f.pins.issuer_origin,
    CERTIFICATE_ISSUER_ID: f.pins.issuer_id,
    CERTIFICATE_ISSUER_ACCOUNT_URL: f.pins.account_url,
    CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256: f.pins.account_key_sha256,
    CERTIFICATE_ISSUER_ACCOUNT_JWK: f.accountJWK,
    CERTIFICATE_ISSUER_TRUST_ROOTS_PEM: f.ca.root,
  };
  assert.equal("CERTIFICATE_ISSUER_TOKEN" in env, false);
  const issuer = new CertificateIssuer(env, f.fetcher);
  const order = await issuer.request("lookup", f.claim);
  assert.equal(order.state, "order_known");
  assert.equal(
    (await issuer.dns(f.claim, order.order_url!)).proof.authorization_state,
    "valid",
  );
  assert.equal(
    (await issuer.visibility(f.claim, order.order_url!)).visibility.state,
    "not_required",
  );
  assert.equal(
    (await issuer.challenge("lookup", f.challengeClaim)).acceptance_state,
    "processing",
  );
  assert.equal(
    (await issuer.authorization(f.claim, order.order_url!)).authorization.state,
    "valid",
  );
  const service = new CertificateIssuanceOperationsService(env, issuer);
  assert.equal((await service.execute(...f.args, "start")).state, "submitted");
  assert.equal((await finish(f, service)).state, "issued");
  assert.equal(f.state.finalizes, 1);
  assert.ok(
    f.calls.every(
      (url) => new URL(url).origin === new URL(f.pins.account_url).origin,
    ),
  );
  assert.throws(() =>
    new CertificateIssuer({
      ...env,
      CERTIFICATE_ISSUER_ACCOUNT_JWK: undefined,
    }).binding(),
  );
});

test("native certificate admission survives a restart at every boundary and never exposes identity-only evidence", async (t) => {
  const f = await ready(t);
  const tick = async (action: "start" | "recover") =>
    new CertificateIssuanceOperationsService(
      f.f.env,
      new NativeAcmeIssuance(f.native.orders, f.ca.root, f.observer.resolver),
    ).execute(...f.args, action);
  assert.equal((await tick("start")).state, "submitted");
  assert.equal(await f.native.admissions.read(f.claim), null);
  assert.equal((await tick("recover")).state, "submitted");
  const identity = await f.native.admissions.read(f.claim);
  assert.equal(identity?.state, "identity_checked");
  const original = await f.native.actions.read("issuance", f.claim);
  await assert.rejects(
    f.native.actions.record("issuance", f.claim, {
      ...original,
      issuance_state: "issued",
      certificate: identity!.candidate,
    }),
  );
  assert.equal(
    await f.f.db
      .prepare("SELECT count(*) AS n FROM certificate_receipts")
      .first("n"),
    0,
  );
  const otherRoot = await certificateAuthority();
  await assert.rejects(
    new NativeAcmeIssuance(
      f.native.orders,
      otherRoot.root,
      f.observer.resolver,
    ).issuance("issue-recover", f.claim, original!.order_url),
  );
  await assert.rejects(
    f.native.issuance(
      "issue-recover",
      { ...f.claim, node_revision: f.claim.node_revision + 1 },
      original!.order_url,
    ),
  );
  assert.equal((await tick("recover")).state, "submitted");
  assert.equal((await f.native.admissions.read(f.claim))?.state, "verified");
  assert.equal(
    await f.f.db
      .prepare("SELECT count(*) AS n FROM certificate_receipts")
      .first("n"),
    0,
  );
  assert.equal((await tick("recover")).state, "issued");
  assert.equal(f.state.finalizes, 1);
  await assert.rejects(
    f.f.db
      .prepare("UPDATE certificate_native_admissions SET candidate_json='{}'")
      .run(),
  );
  await assert.rejects(
    f.f.db.prepare("DELETE FROM certificate_native_admissions").run(),
  );
});

test("native verified checkpoint cannot publish after its path expires", async (t) => {
  const f = await ready(t);
  await f.service.execute(...f.args, "start");
  await f.service.execute(...f.args, "recover");
  await f.service.execute(...f.args, "recover");
  const checkpoint = await f.native.admissions.read(f.claim),
    saved = await f.native.actions.read("issuance", f.claim);
  assert.equal(checkpoint?.state, "verified");
  const now = Date.now;
  try {
    Date.now = () => checkpoint!.validUntil! + 1000;
    await assert.rejects(
      f.native.issuance("issue-recover", f.claim, saved!.order_url),
    );
  } finally {
    Date.now = now;
  }
  assert.equal(
    ((await f.native.actions.read("issuance", f.claim)) as any).issuance_state,
    "submitted",
  );
  assert.equal(f.state.finalizes, 1);
});

test("native checkpoint does not let a paused node advance through a new write dispatch", async (t) => {
  const f = await ready(t);
  await f.service.execute(...f.args, "start");
  await f.service.execute(...f.args, "recover");
  assert.equal(
    (await f.native.admissions.read(f.claim))?.state,
    "identity_checked",
  );
  await f.f.db
    .prepare("UPDATE node_instances SET paused=1 WHERE id=?")
    .bind(f.claim.node_id)
    .run();
  await assert.rejects(f.service.execute(...f.args, "retry"));
  assert.equal(
    (await f.native.admissions.read(f.claim))?.state,
    "identity_checked",
  );
  assert.equal(f.state.finalizes, 1);
});

test("native admission tries one complete trust alternative per invocation and retains the cursor across restarts", async (t) => {
  const f = await ready(t),
    other = await certificateAuthority(),
    roots = other.root + f.ca.root;
  const service = () =>
    new CertificateIssuanceOperationsService(
      f.f.env,
      new NativeAcmeIssuance(f.native.orders, roots, f.observer.resolver),
    );
  const repo = new NativeAcmeIssuance(
    f.native.orders,
    roots,
    f.observer.resolver,
  ).admissions;
  assert.equal(
    (await service().execute(...f.args, "start")).state,
    "submitted",
  );
  assert.equal(
    (await service().execute(...f.args, "recover")).state,
    "submitted",
  );
  assert.equal((await repo.read(f.claim))?.anchorIndex, 0);
  assert.equal(
    (await service().execute(...f.args, "recover")).state,
    "submitted",
  );
  assert.equal((await repo.read(f.claim))?.anchorIndex, 1);
  assert.equal((await repo.read(f.claim))?.state, "identity_checked");
  await assert.rejects(
    f.f.db
      .prepare("UPDATE certificate_native_admissions SET anchor_index=0")
      .run(),
  );
  assert.equal(
    (await service().execute(...f.args, "recover")).state,
    "submitted",
  );
  assert.equal((await repo.read(f.claim))?.state, "verified");
  assert.equal((await service().execute(...f.args, "recover")).state, "issued");
  assert.equal(f.state.finalizes, 1);
});

test("exhausting untrusted roots never publishes a certificate or re-finalizes the order", async (t) => {
  const f = await ready(t),
    other = await certificateAuthority();
  const native = new NativeAcmeIssuance(
      f.native.orders,
      other.root,
      f.observer.resolver,
    ),
    service = new CertificateIssuanceOperationsService(f.f.env, native);
  for (const action of ["start", "recover", "recover", "recover"] as const)
    assert.equal((await service.execute(...f.args, action)).state, "submitted");
  assert.equal((await native.admissions.read(f.claim))?.anchorIndex, 1);
  assert.equal(
    (await native.admissions.read(f.claim))?.state,
    "identity_checked",
  );
  assert.equal(
    await f.f.db
      .prepare("SELECT count(*) AS n FROM certificate_receipts")
      .first("n"),
    0,
  );
  assert.equal(f.state.finalizes, 1);
});


test("native issuer binding accepts configured RPC storage without a D1 binding", () => {
  const env = {
    DATABASE_PROVIDER: "postgres" as const,
    PG_IDENTITY_RPC: {} as NonNullable<import("../src/types.ts").Bindings["PG_IDENTITY_RPC"]>,
    APP_ORIGIN: "https://panel.example.invalid",
    CERTIFICATE_ISSUER_ID: "00000000-0000-4000-8000-000000000001",
    CERTIFICATE_ISSUER_ACCOUNT_URL: "https://acme-staging-v02.api.letsencrypt.org/acme/acct/1",
    CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256: "a".repeat(64),
    CERTIFICATE_ISSUER_ACCOUNT_JWK: "{}",
  };
  assert.equal(new CertificateIssuer(env).binding().issuer_origin, env.APP_ORIGIN);
  assert.throws(() => new CertificateIssuer({ ...env, PG_IDENTITY_RPC: undefined }).binding());
});
