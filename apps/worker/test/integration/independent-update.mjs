// Run the published worker code under workerd. All outbound services are local fixtures.
import { createTestWorker } from "../fixtures/miniflare.ts";
import { Response } from "miniflare";
import { assetHash } from "../../tools/worker-update.mjs";
import { extname, join } from "node:path";
import { readFileSync, readdirSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { advance } from "../../src/adapters/site-upgrade.ts";
import { sha256 } from "../../../../tools/site-package-verify.mjs";
import { openUpdate } from "../../src/updater/package.ts";
import {
  recommendationsURL,
  workerUpdateURL,
  upgradePlanSchema,
} from "@palsproxy/contracts";

const [scriptPath, updatePath, previousAssets] = process.argv.slice(2);
const bytes = readFileSync(updatePath),
  worker_sha256 = sha256(bytes);
const payload = await new Response(bytes).arrayBuffer();
const decoded = await new globalThis.Response(
  new Blob([payload]).stream().pipeThrough(new DecompressionStream("gzip")),
).blob();
const boundary = (await decoded.slice(0, 128).text()).split("\r\n")[0].slice(2);
const form = await new globalThis.Response(decoded, {
  headers: { "Content-Type": "multipart/form-data; boundary=" + boundary },
}).formData();
const { release: r, assets } = JSON.parse(form.get("index"));
const component = (version, c) => ({ version, commit: c.repeat(40) });
const agent = { version: r.agent_version, commit: r.agent_commit };
const from = { panel: component("0.0.1", "1"), agent };
const old = {
  ...from,
  deployment_sha256: "2".repeat(64),
  deployment_commit: "3".repeat(40),
  verified_from: [],
  from: { panel: component("0.0.0", "4"), agent },
};
const target = {
  panel: { version: r.version, commit: r.commit },
  agent,
  deployment_commit: r.deployment_commit,
  deployment_sha256: r.deployment_sha256,
};
const data = {
  schema: 1,
  recommended: target.deployment_commit,
  deployments: [
    old,
    { ...target, from, verified_from: [], site_upgrade_from: [from] },
  ],
};
const gate = {
  source: old.deployment_sha256,
  target: target.deployment_sha256,
  sha256: worker_sha256,
};
const source = {
  ...from,
  deployment_sha256: old.deployment_sha256,
  tool_commit: old.deployment_commit,
  worker_version: randomUUID(),
};
const plan = upgradePlanSchema.parse({
  source,
  target,
  worker_sha256,
  previous: null,
});
await openUpdate(payload, plan);
const id = randomUUID(),
  next = randomUUID(),
  origin = "https://circle.example.invalid";
let receipt = {
  id,
  plan,
  step: "queued",
  state: "running",
  database: "unchecked",
  expires_at: Date.now() + 600000,
  updated_at: Date.now(),
};
let live = source.worker_version,
  calls = 0,
  switched = 0,
  failure;
const events = [];
const wrap = (fn) => async (req) => {
  try {
    return await fn(req);
  } catch (e) {
    failure = e;
    return new Response(null, { status: 500 });
  }
};
const result = (value) => Response.json({ success: true, result: value });
const bindings = [
  { name: "APP_ORIGIN", type: "plain_text", text: origin },
  { name: "BUNDLED_AGENT_VERSION", type: "plain_text", text: agent.version },
  { name: "DATABASE_PROVIDER", type: "plain_text", text: "postgres" },
  { name: "SITE_UPDATER", type: "service" },
  { name: "ASSETS", type: "assets" },
  { name: "PP_VERSION", type: "version_metadata" },
  { name: "BACKGROUND_RUNNER", type: "durable_object_namespace" },
  ...["SUPABASE_SECRET_KEY", "DATA_ENCRYPTION_KEY", "SITE_UPGRADE_TOKEN"].map(
    (name) => ({ name, type: "secret_text" }),
  ),
];
// When given a previous dist, model an upload session that already has its
// content IDs. The default exercise still uploads every available small part.
const existing = new Set();
if (previousAssets) {
  for (const entry of readdirSync(previousAssets, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile() || ["_headers", "_redirects"].includes(entry.name))
      continue;
    existing.add(
      assetHash(
        readFileSync(join(entry.parentPath, entry.name)),
        extname(entry.name).slice(1),
      ),
    );
  }
}
const hashes = [...new Set(Object.values(assets).map((a) => a.hash))].filter(
  (hash) => (previousAssets ? !existing.has(hash) : form.has(hash)),
);
assert(
  hashes.every((hash) => form.has(hash)),
  "Missing large asset requires the complete installer",
);
const transfer = { download: bytes.length, session: 0, assets: 0, version: 0 };
const outboundService = wrap(async (req) => {
  calls++;
  const { hostname, pathname } = new URL(req.url);
  if (hostname !== "api.cloudflare.com") {
    assert(!req.headers.has("Authorization"));
    if (req.url === recommendationsURL) return Response.json(data);
    if (req.url === workerUpdateURL) return Response.json(gate);
    assert.equal(hostname, "github.com");
    return new Response(bytes, {
      headers: { "Content-Length": String(bytes.length) },
    });
  }
  if (pathname.endsWith("/assets/upload")) {
    assert.equal(req.headers.get("Authorization"), "Bearer temporary");
    transfer.assets = (await req.clone().arrayBuffer()).byteLength;
    const body = await req.formData();
    assert.equal([...body.keys()].length, hashes.length);
    for (const hash of hashes) assert(body.has(hash));
    const releaseHash = assets["/release.json"].hash;
    if (!existing.has(releaseHash)) {
      const asset = await body.get(releaseHash).text();
      assert.equal(
        JSON.parse(Buffer.from(asset, "base64")).commit,
        target.panel.commit,
      );
    }
    return result({ jwt: "complete" });
  }
  assert.equal(req.headers.get("Authorization"), "Bearer synthetic");
  if (pathname.endsWith("/settings")) return result({ bindings });
  if (pathname.endsWith("/assets-upload-session")) {
    transfer.session = (await req.clone().arrayBuffer()).byteLength;
    assert.deepEqual((await req.json()).manifest, assets);
    return result(
      hashes.length
        ? { jwt: "temporary", buckets: [hashes] }
        : { jwt: "complete", buckets: [] },
    );
  }
  if (pathname.endsWith("/versions")) {
    transfer.version = (await req.clone().arrayBuffer()).byteLength;
    const body = await req.formData(),
      metadata = JSON.parse(body.get("metadata"));
    assert.equal(metadata.assets.jwt, "complete");
    assert.equal(
      metadata.bindings.find((b) => b.name === "DATA_ENCRYPTION_KEY")
        .version_id,
      source.worker_version,
    );
    assert.equal(
      body.get("entry-supabase.js").size,
      form.get("entry-supabase.js").size,
    );
    assert.equal([...body.keys()].length, 5);
    return result({ id: next });
  }
  assert(pathname.endsWith("/deployments"));
  if (req.method === "POST") {
    const change = await req.json();
    assert.equal(change.annotations["workers/message"], "PalsProxy " + id);
    assert.deepEqual(change.versions, [{ version_id: next, percentage: 100 }]);
    switched++;
    live = next;
    return result({ id: randomUUID() });
  }
  return result({
    deployments: [
      {
        created_on: new Date(0).toISOString(),
        id: live,
        annotations:
          live === next ? { "workers/message": "PalsProxy " + id } : {},
        versions: [{ version_id: live, percentage: 100 }],
      },
    ],
  });
});
const PANEL = wrap(async (req) => {
  const current = live === next ? target : old;
  const { pathname } = new URL(req.url);
  if (pathname === "/api/internal/site-upgrade") {
    assert.equal(req.headers.get("Authorization"), "Bearer " + "5".repeat(64));
    const e = await req.json();
    assert.equal(e.build, id);
    events.push(e.action);
    if (e.action !== "inspect") receipt = advance(receipt, e, Date.now());
    assert(receipt);
    return Response.json({ receipt, worker_version: live });
  }
  const responses = {
    "/release.json": {
      ...r,
      ...current.panel,
      deployment_commit: current.deployment_commit,
      deployment_sha256: current.deployment_sha256,
    },
    "/api/v1/capabilities": {
      release: current.panel.version,
      bundled_agent_version: agent.version,
    },
    "/downloads/agent/release.json": { ...agent, channel: "stable" },
    "/api/v1/system/status": { initialized: true },
  };
  return Response.json(responses[pathname]);
});
const mf = createTestWorker({
  modules: true,
  scriptPath,
  compatibilityDate: "2026-08-06",
  compatibilityFlags: ["nodejs_compat"],
  durableObjects: { UPDATES: { className: "SiteUpdater", useSQLite: true } },
  serviceBindings: { PANEL },
  outboundService,
  bindings: {
    ACCOUNT_ID: "a".repeat(32),
    PANEL_NAME: "circle",
    PANEL_ORIGIN: origin,
    DEPLOY_TOKEN: "synthetic",
    SITE_UPGRADE_TOKEN: "5".repeat(64),
  },
});
try {
  const res = await mf.dispatchFetch("https://updater.internal/start", {
    method: "POST",
    body: JSON.stringify({ id, plan }),
  });
  assert.equal(res.status, 202);
  for (let i = 0; i < 100 && !failure && receipt.state === "running"; i++)
    await sleep(500);
  if (failure) throw failure;
  console.log(
    "Local durable update",
    receipt.state,
    events.join(","),
    "external requests",
    calls,
    "asset files",
    hashes.length,
  );
  console.log("Update payload bytes", JSON.stringify(transfer));
  assert.equal(receipt.state, "succeeded");
  assert.equal(switched, 1);
  assert(calls < 50);
} finally {
  await mf.dispose();
}
