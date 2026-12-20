import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { identityDatabase } from "./identity-database.ts";
import {
  migrateAccess,
  postgresQueries,
  type Mode,
  type Query,
} from "../../tools/subscription-access-migration.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { MachineService } from "../../src/services/machines.ts";
import { MachineEnrollmentService } from "../../src/services/machine-enrollment.ts";
import { NodeConfigService } from "../../src/services/node-configs.ts";
import { AgentConfigService } from "../../src/services/agent-configs.ts";
import { heartbeatStore } from "../../src/repositories/heartbeat-store.ts";
import {
  createSubscriptionToken,
  readSubscriptionToken,
} from "../../src/services/subscription-credentials.ts";
import { SubscriptionDownload } from "../../src/services/subscription-download.ts";
import { unseal } from "../../src/crypto/secrets.ts";

export async function accessMigrationContract(
  t: TestContext,
  provider: "postgres" | "d1",
) {
  const f = await identityDatabase(t, provider, { fromRelease: "0.1.1" });
  const { env } = f;
  if (provider === "postgres") env.POSTGRES_FEATURE_SET = "identity-preview";
  const key = (env.DATA_ENCRYPTION_KEY = "0".repeat(64));
  const sql = async (text: string, ...args: string[]) => {
    if (env.PG) {
      let n = 0;
      return env.PG.transaction(
        async (tx) =>
          (
            await tx.query(
              text.replaceAll("?", () => "$" + ++n),
              args,
            )
          ).rows,
      );
    }
    const statement = env.DB!.prepare(text);
    return (await (args.length ? statement.bind(...args) : statement).all())
      .results;
  };
  const run = (mode: Mode, stale = false) => {
    const execute = (q: Query) =>
      migrateAccess(
        stale
          ? async (s, payload) => {
              if (payload)
                await q(
                  "UPDATE subscriptions SET revision=revision+1 WHERE status='paused'",
                );
              return q(s, payload);
            }
          : q,
        provider,
        key,
        mode,
      );
    return env.PG
      ? env.PG.transaction(
          (tx) => execute(postgresQueries(tx)),
          mode !== "apply",
        )
      : execute((text, payload) => sql(text, ...(payload ? [payload] : [])));
  };
  const email = "migration@example.invalid";
  await initialize(
    instanceStore(env),
    { siteName: "Migration", ownerName: "Test", ownerEmail: email },
    "test-migration-setup",
  );
  const auth = await AuthService.create(env);
  const session = await auth.bootstrap(
    email,
    "synthetic-test-password",
    env.SETUP_SECRET!,
  );
  const user = (await auth.session(session))!;
  const p = {
    id: user.id,
    role: "owner" as const,
    kind: "session" as const,
    hash: await digest(session),
    created_at: user.created_at,
  };
  const machines = new MachineService(env, p);
  const machine = await machines.create(
    { name: "Example" },
    "test-migration-machine",
  );
  const enrollment = await machines.issueEnrollment(
    machine.id,
    1,
    "test-migration-enrollment",
  );
  const agentToken = "pm_" + (await digest("test-agent"));
  await new MachineEnrollmentService(env).enroll("Bearer " + enrollment.token, {
    machine_token: agentToken,
  });
  const node = await new NodeConfigService(env, p).provisionIdempotent(
    machine.id,
    3,
    {
      name: "Port test",
      settings: {
        protocol: "shadowsocks",
        cipher: "2022-blake3-chacha20-poly1305",
        listen: "127.0.0.1",
        port: 20000,
        listen_port_end: 20001,
        server: "node.example.invalid",
        server_port: 30000,
        server_port_end: 30001,
      },
    },
    "test-migration-node",
  );
  const other = await new NodeConfigService(env, p).provisionIdempotent(
    machine.id,
    4,
    {
      name: "Second port",
      settings: {
        protocol: "shadowsocks",
        cipher: "2022-blake3-chacha20-poly1305",
        listen: "127.0.0.1",
        port: 21000,
        listen_port_end: 21001,
        server: "node.example.invalid",
        server_port: 31000,
        server_port_end: 31001,
      },
    },
    "migration-node-two",
  );
  const now = new Date().toISOString();
  const tokenFor = async (id: string, link = "default") => {
    const value = await createSubscriptionToken(env, id, link);
    const raw = await readSubscriptionToken(env, id, link, {
      sealed_token: value.sealed,
      token_hash: value.hash,
    });
    return { ...value, raw };
  };
  const add = async (selector: unknown, status: string) => {
    const id = crypto.randomUUID(),
      token = await tokenFor(id);
    await sql(
      "INSERT INTO subscriptions(id,owner_id,name,inputs,target,status,token_hash,sealed_token,created_at,updated_at) VALUES(?,?,'Test',?,'clash-meta',?,?,?,?,?)",
      id,
      user.id,
      JSON.stringify([{ source_id: machine.id, selector, required: true }]),
      status,
      token.hash,
      token.sealed,
      now,
      now,
    );
    return { id, token };
  };
  const first = await add(
    { mode: "rules", protocols: ["ss"], name_contains: "PORT" },
    "active",
  );
  const paused = await add(
    { mode: "fixed", node_ids: [node.node_id] },
    "paused",
  );
  const extra = await add({ mode: "all" }, "active");
  const link = crypto.randomUUID(),
    named = await tokenFor(first.id, link);
  await sql(
    "INSERT INTO subscription_links(id,subscription_id,label,status,token_hash,sealed_token,created_at,updated_at) VALUES(?,?,'Example','active',?,?,?,?)",
    link,
    first.id,
    named.hash,
    named.sealed,
    now,
    now,
  );
  const before = await run("plan");
  assert.equal(before.schema_ready, false);
  assert.equal(before.issues[0]?.reason, "insufficient_capacity");
  await assert.rejects(() => run("apply"));
  const [prior] = await sql(
    "SELECT CAST(record AS TEXT) AS record,desired_revision FROM machines WHERE id=?",
    machine.id,
  );
  await sql(
    "UPDATE machines SET record=? WHERE id=?",
    JSON.stringify({ ...JSON.parse(String(prior.record)), billing_direction: "both" }),
    machine.id,
  );
  await f.upgrade();
  const [rate] = await sql(
    "SELECT h.revision,h.factor,m.desired_revision FROM machine_charge_history h JOIN machines m ON m.id=h.machine_id WHERE h.machine_id=?",
    machine.id,
  );
  assert.ok(Number(rate.revision) > Number(prior.desired_revision));
  assert.equal(Number(rate.revision), Number(rate.desired_revision));
  assert.equal(Number(rate.factor), 2);
  assert.equal((await run("apply")).applied, 0);
  const rows = () =>
    sql(
      "SELECT access_id,slot,enabled FROM subscription_node_access ORDER BY node_id,slot",
    );
  assert.equal((await rows()).length, 0);
  await sql(
    "UPDATE subscriptions SET inputs=? WHERE id=?",
    JSON.stringify([
      {
        source_id: machine.id,
        selector: {
          mode: "all",
          excluded_node_ids: [node.node_id, other.node_id],
        },
        required: false,
      },
    ]),
    extra.id,
  );
  await sql(
    "UPDATE sources SET distribution_paused=TRUE WHERE id=?",
    machine.id,
  );
  const denied = await run("apply");
  assert.equal(denied.unauthorized_or_disabled_inputs, 3);
  assert.equal(denied.applied, 0);
  await sql(
    "UPDATE sources SET distribution_paused=FALSE WHERE id=?",
    machine.id,
  );
  const plan = await run("plan");
  assert.equal(plan.planned, 3);
  assert.equal(plan.paused, 1);
  assert.equal((await rows()).length, 0);
  await assert.rejects(() => run("apply", true));
  assert.equal((await rows()).length, 0);
  assert.equal((await run("apply")).applied, 3);
  const actual = await rows();
  assert.equal(actual.length, 3);
  assert.equal(actual.filter((x) => Number(x.enabled) === 1).length, 2);
  assert.equal((await run("apply")).planned, 0);
  assert.deepEqual(await rows(), actual);
  const download = new SubscriptionDownload(env);
  const get = (token: string) => download.generate(token, "192.0.2.1");
  await assert.rejects(() => get(first.token.raw));
  const config = await new AgentConfigService(env).readForExchange(
    "Bearer " + agentToken,
  );
  assert.equal(config.meter_revision, Number(rate.revision));
  assert.equal(config.nodes.length, 2);
  assert.ok(config.nodes.every((n) => n.members.length === 1));
  const target = config.nodes.find((n) => n.node_id === node.node_id)!;
  const version = (
    await sql(
      "SELECT config_ciphertext,revision FROM node_config_versions WHERE node_id=? ORDER BY revision DESC LIMIT 1",
      node.node_id,
    )
  )[0];
  const seed = JSON.parse(
    await unseal(
      key,
      String(version.config_ciphertext),
      "node:" + node.node_id + ":" + version.revision,
    ),
  ).members[0].password;
  assert.ok(seed !== target.members[0].password);
  const boot_id = crypto.randomUUID();
  async function heartbeat(sequence: number, agent_version: string) {
    const sampled_at = new Date(Date.now() - 1000).toISOString();
    await heartbeatStore(env).receive(
      await digest(agentToken),
      {
        boot_id,
        sequence,
        agent_version,
        sampled_at,
        applied_revision: config.revision,
        core_state: "running",
      },
      sampled_at,
    );
  }
  await heartbeat(1, "0.1.1");
  assert.equal((await run("verify")).ok, false);
  await heartbeat(2, "0.1.2");
  assert.equal((await run("verify")).ok, true);
  for (const token of [first.token.raw, named.raw]) {
    const { text } = await get(token);
    assert.ok(config.nodes.every((n) => text.includes(n.members[0].password)));
    assert.ok(!text.includes(seed));
  }
  await assert.rejects(() => get(paused.token.raw));
}
