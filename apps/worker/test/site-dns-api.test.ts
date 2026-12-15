import { AgentConfigService } from "../src/services/agent-configs.ts";
import { NodeConfigService } from "../src/services/node-configs.ts";
import { SiteCertificateDispatchRepository } from "../src/repositories/site-certificate-dispatch.ts";
import { certificateDNSGrant } from "../src/services/certificate-dns-grant.ts";
import { DNSConnectionsService } from "../src/services/dns-connections.ts";
import { CertificateTasksRepository } from "../src/repositories/certificate-tasks.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";
test("Trojan creation uses the assigned domain, preserves its IP and hides the station credential", async (t) => {
  const instance = crypto.randomUUID();
  const f = await circleFixture(t, {
    siteDNS: {
      SITE_DNS_ENABLED: "true",
      SITE_DNS_INSTANCE_ID: instance,
      SITE_DNS_ZONE_ID: "a".repeat(32),
      SITE_DNS_ZONE_NAME: "example.com",
      SITE_DNS_TEMPLATE: "*.nodes.example.com",
      SITE_DNS_TOKEN: "synthetic-site-token",
    },
  });
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
  const machine = crypto.randomUUID();
  await new MachineRepository(f.db).create(p, machine, {
    name: "automatic DNS",
  });
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(machine)
    .run();
  f.env.SITE_DNS_CERTIFICATES_ENABLED = "true";
  const input = {
    name: "Trojan automatic DNS",
    settings: {
      protocol: "trojan",
      listen: "0.0.0.0",
      port: 443,
      server: "8.8.8.8",
      server_port: 443,
      server_name: "before.example.com",
      certificate_ref: "main",
    },
  };
  const headers = { "If-Match": '"1"', "Idempotency-Key": crypto.randomUUID() };
  const created = await f.request(
    `/machines/${machine}/nodes`,
    "alice",
    "POST",
    input,
    headers,
  );
  assert.equal(created.status, 201);
  const body = (await created.json()) as any;
  assert.match(body.settings.server, /^[a-f0-9]{20}\.nodes\.example\.com$/);
  assert.equal(body.settings.server_name, body.settings.server);
  const token = "pm_" + "c".repeat(64);
  await f.db.prepare("INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)")
    .bind(crypto.randomUUID(),machine,await digest(token)).run();
  const agent = new AgentConfigService(f.env);
  const control = await agent.read("Bearer " + token);
  assert.equal(control.nodes[0]?.node_id,body.node_id);
  const pending = await agent.readForExchange("Bearer " + token);
  assert.deepEqual(pending.nodes, []);
  assert.equal(JSON.stringify(body).includes("synthetic-site-token"), false);
  assert.equal(
    await f.db
      .prepare("SELECT ipv4 FROM node_dns_expectations WHERE node_id=?")
      .bind(body.node_id)
      .first("ipv4"),
    '["8.8.8.8"]',
  );
  const replay = await f.request(
    `/machines/${machine}/nodes`,
    "alice",
    "POST",
    input,
    headers,
  );
  assert.equal(replay.status, 201);
  assert.deepEqual(await replay.json(), body);
  const detail = await f.request(
    `/machines/${machine}/nodes/${body.node_id}`,
    "alice",
  );
  assert.equal(detail.status, 200);
  const safe = (await detail.json()) as any;
  assert.equal(safe.node.site_dns.name, body.settings.server);
  assert.equal(
    (await f.request(`/machines/${machine}/nodes/${body.node_id}`, "bob"))
      .status,
    404,
  );
  const registry = await f.db
    .prepare("SELECT binding_id FROM site_node_dns WHERE node_id=?")
    .bind(body.node_id)
    .first<{ binding_id: string }>();
  assert.equal(
    (await new DNSConnectionsService(f.env, p).list("")).items.length,
    0,
  );
  await assert.rejects(() =>
    new DNSConnectionsService(f.env, p).providerGrant(registry!.binding_id, 1),
  );
  await f.db
    .prepare("UPDATE site_node_dns SET state='configured' WHERE node_id=?")
    .bind(body.node_id)
    .run();
  const dispatcher = new SiteCertificateDispatchRepository(f.db);
  const config = {
    instance,
    zone_id: "a".repeat(32),
    zone_name: "example.com",
    template: "*.nodes.example.com",
  };
  const issuer = {
    issuer_origin: "https://issuer.example.invalid",
    issuer_id: crypto.randomUUID(),
    account_url: "https://acme-staging-v02.api.letsencrypt.org/acme/acct/1",
    account_key_sha256: "a".repeat(64),
  };
  await Promise.all([
    dispatcher.dispatch(config, issuer),
    dispatcher.dispatch(config, issuer),
  ]);
  assert.equal(
    await f.db
      .prepare("SELECT count(*) AS n FROM certificate_tasks")
      .first("n"),
    1,
  );
  const certificate = await new CertificateTasksRepository(f.db).latest(
    p,
    machine,
    body.node_id,
  );
  assert.equal(certificate.task?.server_name, body.settings.server);
  const grant = await certificateDNSGrant(f.env, p, registry!.binding_id, 1);
  assert.deepEqual(grant.names, [body.settings.server]);
  assert.equal(grant.token, "synthetic-site-token");
  await assert.rejects(() =>
    certificateDNSGrant(
      { ...f.env, SITE_DNS_ENABLED: "false" },
      p,
      registry!.binding_id,
      1,
    ),
  );
  await f.db
    .prepare("UPDATE node_instances SET paused=1 WHERE id=?")
    .bind(body.node_id)
    .run();
  await assert.rejects(() =>
    certificateDNSGrant(f.env, p, registry!.binding_id, 1),
  );
});

test("site certificate authority is exact-node and follows the original Key's current validity", async (t) => {
  const instance = crypto.randomUUID(),
    zone = "a".repeat(32);
  const f = await circleFixture(t, {
    siteDNS: {
      SITE_DNS_ENABLED: "true",
      SITE_DNS_INSTANCE_ID: instance,
      SITE_DNS_ZONE_ID: zone,
      SITE_DNS_ZONE_NAME: "example.com",
      SITE_DNS_TEMPLATE: "*.nodes.example.com",
      SITE_DNS_TOKEN: "synthetic-site-token",
    },
  });
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
  const machine = crypto.randomUUID();
  await new MachineRepository(f.db).create(p, machine, {
    name: "key site DNS",
  });
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(machine)
    .run();
  const key = await f.createKey("alice");
  const kp: Principal = {
    ...p,
    kind: "key",
    key_id: key.key.id,
    hash: await digest(key.token),
  };
  const node = await new NodeConfigService(f.env, kp).provisionIdempotent(
    machine,
    1,
    {
      name: "Key Trojan",
      settings: {
        protocol: "trojan",
        listen: "0.0.0.0",
        port: 443,
        server: "8.8.8.8",
        server_port: 443,
        server_name: "before.example.com",
        certificate_ref: "main",
      },
    },
    crypto.randomUUID(),
  );
  const id = await f.db
    .prepare("SELECT binding_id FROM site_node_dns WHERE node_id=?")
    .bind(node.node_id)
    .first<string>("binding_id");
  assert(id);
  await f.db
    .prepare("UPDATE site_node_dns SET state='configured' WHERE node_id=?")
    .bind(node.node_id)
    .run();
  const dispatcher = new SiteCertificateDispatchRepository(f.db),
    config = {
      instance,
      zone_id: zone,
      zone_name: "example.com",
      template: "*.nodes.example.com",
    };
  const issuer = {
    issuer_origin: "https://issuer.example.invalid",
    issuer_id: crypto.randomUUID(),
    account_url: "https://acme-staging-v02.api.letsencrypt.org/acme/acct/1",
    account_key_sha256: "a".repeat(64),
  };
  await dispatcher.dispatch(config, issuer);
  assert.equal(
    await f.db
      .prepare("SELECT creator_key_hash FROM certificate_tasks WHERE id=?")
      .bind(id)
      .first("creator_key_hash"),
    kp.hash,
  );
  assert.equal((await certificateDNSGrant(f.env, kp, id, 1)).names.length, 1);
  await assert.rejects(() =>
    new DNSConnectionsService(f.env, kp).providerGrant(id, 1),
  );
  const bob = {
    ...p,
    id: f.ids.bob,
    hash: await digest(f.cookies.bob.split("=")[1]),
  };
  await assert.rejects(() => certificateDNSGrant(f.env, bob, id, 1));
  await assert.rejects(() =>
    certificateDNSGrant(
      { ...f.env, SITE_DNS_ZONE_ID: "b".repeat(32) },
      kp,
      id,
      1,
    ),
  );
  await f.db
    .prepare("UPDATE api_keys SET revoked_at=unixepoch() WHERE id=?")
    .bind(key.key.id)
    .run();
  await assert.rejects(() => certificateDNSGrant(f.env, kp, id, 1));
  assert.equal(
    (
      await new CertificateTasksRepository(f.db).latest(
        p,
        machine,
        node.node_id,
      )
    ).task?.authorization_current,
    false,
  );
});

test("one-item certificate dispatch skips an earlier candidate whose creator authority was revoked", async (t) => {
  const instance = crypto.randomUUID(), zone = "b".repeat(32);
  const f = await circleFixture(t, {siteDNS: {SITE_DNS_ENABLED:"true",SITE_DNS_INSTANCE_ID:instance,SITE_DNS_ZONE_ID:zone,SITE_DNS_ZONE_NAME:"example.com",SITE_DNS_TEMPLATE:"*.nodes.example.com",SITE_DNS_TOKEN:"synthetic-token"}});
  const p: Principal = {id:f.ids.alice,role:"member",kind:"session",hash:await digest(f.cookies.alice.split("=")[1]),created_at:100};
  const machine = crypto.randomUUID();
  await new MachineRepository(f.db).create(p,machine,{name:"batch fairness"});
  await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machine).run();
  const service = new NodeConfigService(f.env,p);
  const input = (port:number) => ({name:"batch "+port,settings:{protocol:"trojan" as const,listen:"0.0.0.0",port,server:"8.8.8.8",server_port:port,server_name:"before.example.com",certificate_ref:"main"}});
  const first = await service.provisionIdempotent(machine,1,input(443),crypto.randomUUID());
  const current = await service.get(machine,first.node_id);
  const second = await service.provisionIdempotent(machine,current.machine_revision,input(444),crypto.randomUUID());
  await f.db.prepare("UPDATE site_node_dns SET state='configured'").run();
  await f.db.prepare("UPDATE site_node_dns SET created_at='2000-01-01',creator_key_hash=? WHERE node_id=?").bind("a".repeat(64),first.node_id).run();
  await new SiteCertificateDispatchRepository(f.db).dispatch({instance,zone_id:zone,zone_name:"example.com",template:"*.nodes.example.com"},{issuer_origin:"https://issuer.example.invalid",issuer_id:crypto.randomUUID(),account_url:"https://acme-staging-v02.api.letsencrypt.org/acme/acct/1",account_key_sha256:"a".repeat(64)},1);
  const rows = (await f.db.prepare("SELECT node_id FROM certificate_tasks").all<{node_id:string}>()).results;
  assert.deepEqual(rows.map(r=>r.node_id),[second.node_id]);
});
