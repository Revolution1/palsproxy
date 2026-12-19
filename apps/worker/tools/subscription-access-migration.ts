import {
  managedMemberCapacity,
  nodeMetadataSchema,
  nodeSelectorSchema,
  privateNodeConfigSchema,
  releaseVersionSchema,
  z,
} from "@palsproxy/contracts";
import { matchesNodeSelector } from "@palsproxy/subscriptions/selection";
import { newer } from "../src/adapters/agent-rollout.ts";
import { unseal } from "../src/crypto/secrets.ts";
import type { PgTransaction } from "../src/database/postgres.ts";

export type Query = (
  sql: string,
  payload?: string,
) => Promise<Record<string, unknown>[]>;
export function postgresQueries(tx: PgTransaction): Query {
  return async (sql, payload) =>
    (await tx.query(sql, payload === undefined ? [] : [payload])).rows;
}
export type Mode = "plan" | "apply" | "verify";
const id = z.uuid();
const revision = z.coerce
  .number()
  .int()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER);
const nodeRow = z.object({
  node_id: id,
  machine_id: id,
  source_id: id.nullable(),
  name: z.string(),
  revision: revision.nullable(),
  config_ciphertext: z.string().nullable(),
  sharing_managed: revision,
  paused: revision,
  desired: revision,
  applied: revision.nullable(),
  agent: z.string().nullable(),
  received: z.string().nullable(),
  core: z.string().nullable(),
  region: z.string().nullable(),
  tags: z.string().nullable(),
  observed: z.string().nullable(),
});
const inputRow = z.object({
  subscription_id: id,
  owner_id: id,
  source_id: id,
  sub_revision: revision,
  source_revision: revision,
  selector: z.string(),
  status: z.enum(["active", "paused"]),
  eligible: revision,
  required: revision,
});
type Input = z.infer<typeof inputRow>;
type Grant = Pick<
  Input,
  | "subscription_id"
  | "owner_id"
  | "source_id"
  | "sub_revision"
  | "source_revision"
> & { node_id: string; node_revision: number; access_id: string; slot: number };
const current = z.object({
  node_id: id,
  subscription_id: id,
  source_id: id,
  member_id: id,
  slot: revision,
  enabled: revision,
  retired: revision,
});

// Read only the fields needed to reproduce the current selector and sharing rules.
// In particular, never fetch link tokens, account profiles or subscription names.
function inputsSQL(pg: boolean) {
  const expand = pg
    ? "jsonb_array_elements(CAST(sub.inputs AS jsonb))"
    : "json_each(sub.inputs)";
  const exclusions = pg
    ? "jsonb_array_elements_text(s.sharing->'excluded_member_ids')"
    : "json_each(s.sharing,'$.excluded_member_ids')";
  const groups = pg
    ? "jsonb_array_elements(s.sharing->'groups')"
    : "json_each(s.sharing,'$.groups')";
  return `SELECT sub.id subscription_id, sub.owner_id, s.id source_id, sub.revision sub_revision, s.revision source_revision,
 CAST(j.value->'selector' AS TEXT) selector, sub.status, CASE WHEN CAST(j.value->>'required' AS TEXT) IN ('1','true') THEN 1 ELSE 0 END required,
 CASE WHEN u.status='active' AND owner.status='active' AND sub.sealed_token<>'' AND s.status='active'
 AND NOT s.distribution_paused AND s.deleted_at IS NULL
 AND (s.owner_id=sub.owner_id OR (sub.owner_id NOT IN (SELECT value FROM ${exclusions})
 AND (s.visibility='circle' OR (s.visibility='groups' AND EXISTS(
 SELECT 1 FROM ${groups} sg JOIN member_groups g ON g.id=sg.value->>'id' AND g.created_by=s.owner_id
 JOIN member_group_members gm ON gm.group_id=g.id WHERE gm.member_id=sub.owner_id AND g.status='active')))))
 THEN 1 ELSE 0 END eligible
 FROM subscriptions sub CROSS JOIN ${expand} j JOIN sources s ON s.id=j.value->>'source_id'
 JOIN members owner ON owner.id=s.owner_id JOIN members u ON u.id=sub.owner_id
 WHERE s.kind='managed'`;
}

function nodesSQL(pg: boolean) {
  const hb = pg ? "CAST(m.heartbeat AS jsonb)" : "m.heartbeat";
  return `SELECT n.id node_id,n.machine_id,s.id source_id,n.name,n.sharing_managed,n.paused,v.revision,v.config_ciphertext,
 m.desired_revision desired,m.last_received_at received,${hb}->>'applied_revision' applied,${hb}->>'agent_version' agent,
 ${hb}->>'core_state' core,${hb}->>'observed_region' observed,d.region,CAST(d.tags AS TEXT) tags
 FROM node_instances n JOIN machine_runtime m ON m.id=n.machine_id
 LEFT JOIN source_managed_nodes b ON b.node_id=n.id
 LEFT JOIN sources s ON s.id=b.source_id AND s.owner_id=m.owner_id AND s.kind='managed' AND s.deleted_at IS NULL
 LEFT JOIN source_node_metadata d ON d.source_id=s.id AND d.node_id=n.id
 LEFT JOIN node_config_versions v ON v.node_id=n.id AND v.sealed=1
 AND v.revision=(SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)
 WHERE n.archived_at IS NULL AND m.enrollment_state='paired' ORDER BY n.id`;
}

// A single INSERT for the entire cutover. Recheck ownership, the current group
// union, versions and the sealed roster at write time. A stale row violates
// NOT NULL so it cannot silently leave a partially provisioned subscription.
function insertSQL(pg: boolean) {
  const rows = pg ? "jsonb_array_elements($1::jsonb)" : "json_each(?)";
  return `WITH grants AS (SELECT value AS j FROM ${rows}), eligible AS (${inputsSQL(pg)})
 INSERT INTO subscription_node_access(access_id,node_id,source_id,subscription_id,member_id,slot,enabled)
 SELECT j->>'access_id',n.id,j->>'source_id',j->>'subscription_id',
 CASE WHEN e.eligible=1 AND e.owner_id=j->>'owner_id' AND e.sub_revision=CAST(j->>'sub_revision' AS BIGINT)
  AND e.source_revision=CAST(j->>'source_revision' AS BIGINT)
  AND n.sharing_managed=1 AND n.archived_at IS NULL AND m.enrollment_state='paired'
  AND EXISTS(SELECT 1 FROM source_managed_nodes b JOIN sources s ON s.id=b.source_id AND s.owner_id=m.owner_id
      WHERE b.source_id=e.source_id AND b.node_id=n.id)
  AND (SELECT MAX(v.revision) FROM node_config_versions v WHERE v.node_id=n.id AND v.sealed=1)=CAST(j->>'node_revision' AS BIGINT)
  AND EXISTS(SELECT 1 FROM node_version_members v WHERE v.node_id=n.id AND v.revision=CAST(j->>'node_revision' AS BIGINT) AND v.member_id=e.owner_id)
  AND NOT EXISTS(SELECT 1 FROM subscription_node_access a WHERE a.subscription_id=e.subscription_id)
  THEN e.owner_id END,
 CAST(j->>'slot' AS INTEGER),CASE WHEN e.status='active' THEN 1 ELSE 0 END
 FROM grants LEFT JOIN eligible e ON e.subscription_id=j->>'subscription_id' AND e.source_id=j->>'source_id'
 LEFT JOIN node_instances n ON n.id=j->>'node_id' LEFT JOIN machines m ON m.id=n.machine_id`;
}

export async function migrateAccess(
  query: Query,
  provider: "d1" | "postgres",
  key: string | undefined,
  mode: Mode,
) {
  const pg = provider === "postgres";
  const ready =
    (
      await query(
        pg
          ? "SELECT 1 AS present WHERE to_regclass('subscription_node_access') IS NOT NULL"
          : "SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name='subscription_node_access'",
      )
    ).length > 0;
  if (!ready && mode !== "plan") throw Error("access_schema_missing");
  const nodes = z.array(nodeRow).parse(await query(nodesSQL(pg)));
  const inputs = z
    .array(inputRow)
    .parse(await query(inputsSQL(pg) + " ORDER BY sub.id,s.id"));
  const existing = ready
    ? z
        .array(current)
        .parse(
          await query(
            "SELECT subscription_id,node_id,source_id,member_id,slot,enabled,retired FROM subscription_node_access",
          ),
        )
    : [];
  const subscriptions = new Set(inputs.map((i) => i.subscription_id));
  const tracked = new Set(
    existing
      .filter((a) => subscriptions.has(a.subscription_id))
      .map((a) => a.subscription_id),
  );
  const paused = new Set(
    inputs.filter((i) => i.status === "paused").map((i) => i.subscription_id),
  );
  const pending: Grant[] = [];
  const issues: { reason: string; node?: string; count?: number }[] = [];
  const waiting = new Set<string>();
  const oldAgent = new Set<string>();
  const stale = new Set<string>();
  const missingRevision = new Set<string>();
  const notRunning = new Set<string>();
  const machines = new Set<string>();
  const selections = new Map<Input, number>();
  const skipped = inputs.filter((i) => !i.eligible);
  const eligible = inputs
    .filter((i) => i.eligible)
    .map((input) => ({
      input,
      selector: nodeSelectorSchema.parse(JSON.parse(input.selector)),
    }));
  for (const n of nodes) {
    const node = n.node_id.slice(0, 8);
    machines.add(n.machine_id);
    const age = Date.now() - Date.parse(n.received ?? "");
    const version = releaseVersionSchema.safeParse(n.agent);
    if (!(age >= 0 && age <= 90000)) stale.add(n.machine_id);
    if (!version.success || newer("0.1.2", version.data))
      oldAgent.add(n.machine_id);
    if (n.applied !== n.desired) missingRevision.add(n.machine_id);
    if (!["running", "stopped"].includes(n.core ?? ""))
      notRunning.add(n.machine_id);
    if (
      !n.source_id ||
      !n.sharing_managed ||
      !n.config_ciphertext ||
      !n.revision
    ) {
      issues.push({ node, reason: "incomplete_node" });
      continue;
    }
    const config = privateNodeConfigSchema.parse(
      JSON.parse(
        await unseal(
          key,
          n.config_ciphertext,
          `node:${n.node_id}:${n.revision}`,
        ),
      ),
    );
    if (
      config.node_id !== n.node_id ||
      config.machine_id !== n.machine_id ||
      config.revision !== n.revision
    )
      throw Error("node_mismatch");
    const capacity = managedMemberCapacity(config.settings) ?? 1000;
    const active = existing.filter(
      (a) => !a.retired && a.node_id === n.node_id,
    );
    const occupied = new Set(active.map((a) => a.slot));
    if (active.some((a) => a.slot >= capacity))
      issues.push({ node, reason: "occupied_slot_out_of_range" });
    const metadata = nodeMetadataSchema.parse({
      region: n.region,
      tags: n.tags ? JSON.parse(n.tags) : [],
    });
    const facts = {
      id: n.node_id,
      name: n.name,
      protocol:
        config.settings.protocol === "shadowsocks"
          ? "ss"
          : config.settings.protocol,
      metadata,
      observed_region: n.observed ?? undefined,
    };
    let slot = 0,
      shortage = 0;
    for (const { input, selector } of eligible) {
      if (
        n.source_id !== input.source_id ||
        !matchesNodeSelector(selector, facts)
      )
        continue;
      selections.set(input, (selections.get(input) ?? 0) + 1);
      const {
        subscription_id,
        owner_id,
        source_id,
        sub_revision,
        source_revision,
      } = input;
      if (!config.members.some((m) => m.member_id === owner_id)) {
        issues.push({ node, reason: "missing_member_seed" });
        continue;
      }
      if (tracked.has(subscription_id)) {
        const grant = active.find((a) => a.subscription_id === subscription_id);
        if (
          !grant ||
          grant.source_id !== source_id ||
          grant.member_id !== owner_id ||
          grant.enabled !== Number(input.status === "active")
        )
          issues.push({ node, reason: "existing_selection_changed" });
        else if (!n.paused && grant.enabled && n.core !== "running")
          notRunning.add(n.machine_id);
        continue;
      }
      while (occupied.has(slot)) slot++;
      if (slot >= capacity) {
        shortage++;
        continue;
      }
      pending.push({
        access_id: crypto.randomUUID(),
        node_id: n.node_id,
        node_revision: n.revision,
        subscription_id,
        owner_id,
        source_id,
        sub_revision,
        source_revision,
        slot: slot++,
      });
    }
    if (shortage)
      issues.push({ node, reason: "insufficient_capacity", count: shortage });
  }
  for (const { input, selector } of eligible) {
    const count = selections.get(input) ?? 0;
    if (
      input.required &&
      (!count ||
        (selector.mode === "fixed" && count !== selector.node_ids.length))
    )
      issues.push({ reason: "required_selection_incomplete" });
  }
  if (mode === "apply" && !issues.length && pending.length) {
    await query(insertSQL(pg), JSON.stringify(pending));
  }
  for (const reason of [oldAgent, stale, missingRevision, notRunning]) {
    for (const machine of reason) waiting.add(machine);
  }
  return {
    mode,
    schema_ready: ready,
    machines: machines.size,
    nodes: nodes.length,
    subscriptions: subscriptions.size,
    unauthorized_or_disabled_inputs: skipped.length,
    skipped_required_inputs: skipped.filter((i) => i.required).length,
    previously_bound: tracked.size,
    planned: pending.length,
    paused: pending.filter((a) => paused.has(a.subscription_id)).length,
    applied: mode === "apply" && !issues.length ? pending.length : 0,
    awaiting_agent_before_run: waiting.size,
    agent_checks: {
      outdated_or_unknown: oldAgent.size,
      stale: stale.size,
      revision_pending: missingRevision.size,
      core_not_ready: notRunning.size,
    },
    issues,
    ok:
      !issues.length &&
      (mode !== "verify" || (!pending.length && !waiting.size)),
  };
}
