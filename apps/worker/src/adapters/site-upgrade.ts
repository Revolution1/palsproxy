import type { DurableObjectStorage } from "@cloudflare/workers-types";
import {
  apiRelease,
  newer,
  type UpstreamRequest,
  type UpstreamBuild,
  z,
  type ReleasePolicy,
  type UpgradeReceipt,
  type BuildEvent,
  type UpgradePlan,
  type PatchPolicy,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import {
  inspectUpgrade,
  enabled,
  deployHook,
} from "../services/upgrade-plan.ts";
import { AuthService, nowSeconds } from "../services/auth.ts";
import { credentialStore } from "../repositories/governance.ts";
import { activeRoutingRules } from "../services/routing-rules.ts";
import type { Principal } from "../services/principal.ts";

export const upgradeURL = "https://palsproxy-background.internal/site-upgrade";
type Approval =
  | Pick<Principal, "id" | "hash" | "kind">
  | { kind: "schedule"; id: string; revision: string };
type Schedule = { owner: string; policy: PatchPolicy };
const off: PatchPolicy = { hour_utc: null, revision: null };
function nextWindow(hour: number, now: number) {
  const date = new Date(now);
  date.setUTCHours(hour, 0, 0, 0);
  return date.getTime() + (date.getTime() <= now ? 86400000 : 0);
}
function permits(schedule: Schedule | undefined, p: Approval, now: number) {
  return (
    p.kind !== "schedule" ||
    (!!schedule &&
      schedule.owner === p.id &&
      schedule.policy.revision === p.revision &&
      schedule.policy.hour_utc === new Date(now).getUTCHours())
  );
}
type Slot = { receipt: UpgradeReceipt; approval?: Approval; build?: string };
type ManualBuild = UpstreamRequest & {
  started_at: number;
  approval: Pick<Principal, "id" | "hash" | "kind">;
  // undefined while submitting, null on failure. Never send the build ID to clients.
  build?: string | null;
};
function buildStatus(job?: ManualBuild): UpstreamBuild | undefined {
  if (!job || newer(apiRelease, job.version)) return;
  const { version, started_at } = job;
  const state =
    version === apiRelease
      ? "succeeded"
      : job.build === null
        ? "failed"
        : Date.now() - started_at >= 30 * 60_000
          ? "expired"
          : "running";
  return { version, started_at, state };
}
type Command =
  | {
      action: "trigger";
      input: UpstreamRequest;
      approval: ManualBuild["approval"];
    }
  | {
      action: "permitted";
      version: string;
      build: string;
      deployment: string;
      revision: string | null;
    }
  | { action: "channel"; policy: ReleasePolicy }
  | { action: "read" }
  | { action: "policy"; owner: string; policy: PatchPolicy }
  | { action: "start"; plan: UpgradePlan; approval: Approval }
  | { action: "event"; event: BuildEvent };
export function expire(r: UpgradeReceipt, now: number): UpgradeReceipt {
  if (r.state !== "running" || now < r.expires_at) return r;
  return {
    ...r,
    state: r.step === "queued" ? "failed" : "unknown",
    reason: "expired",
    updated_at: r.expires_at,
  };
}

// A missing acknowledgement after a claim never frees the slot. A separate
// read-only reconciliation must first prove which Worker is serving traffic.
export function advance(
  r: UpgradeReceipt,
  e: BuildEvent,
  now: number,
): UpgradeReceipt | null {
  const { step, state } = r;
  const action = e.action;
  if (action === "inspect" || (state !== "running" && state !== "unknown"))
    return null;
  const next = { ...r, updated_at: now };
  if (action === "unknown" || action === "failed")
    return { ...next, state: action, reason: e.reason ?? r.reason };
  if (action === "succeeded")
    return step === "verifying" || (state === "unknown" && step === "switching")
      ? { ...next, state: "succeeded", reason: undefined }
      : null;
  if (state !== "running") return null;
  if (action === "claim")
    return step === "queued" ? { ...next, step: "preparing" } : null;
  const agentOnly = r.plan.source.panel.commit === r.plan.target.panel.commit;
  if (action === "backup" && step === "preparing" && !agentOnly && !r.automatic)
    return { ...next, step: action };
  if (action === "migrating" && step === "backup" && e.backup_sha256)
    return { ...next, step: action, backup_sha256: e.backup_sha256 };
  if (action === "rpc" && step === "migrating")
    return { ...next, step: action, database: "migrated" };
  if (action === "checking" && (step === "preparing" || step === "rpc"))
    return {
      ...next,
      step: action,
      database: agentOnly
        ? "skipped"
        : step === "rpc"
          ? "installed"
          : "unchanged",
    };
  if (action === "switching" && step === "checking")
    return {
      ...next,
      step: action,
      database: agentOnly
        ? "skipped"
        : r.plan.worker_sha256
          ? "unchanged"
          : "verified",
    };
  if (action === "verifying" && step === "switching")
    return { ...next, step: action };
  return null;
}
async function authorized(env: Bindings, p: Approval) {
  if (p.kind === "schedule")
    return !!(await env.PG_IDENTITY_RPC?.call(
      "site_upgrade_owner",
      { id: p.id },
      z.boolean(),
    ));
  if (p.kind === "key") {
    const k = await credentialStore(env).findKey(p.hash, nowSeconds());
    return k?.role === "owner" && k.member_id === p.id;
  }
  const s = await (await AuthService.create(env)).sessionByHash(p.hash);
  return s?.id === p.id && s.role === "owner";
}
export async function handleUpgrade(
  storage: DurableObjectStorage,
  env: Bindings,
  request: Request,
) {
  return runCommand(storage, env, await request.json());
}

export async function patchAlarm(storage: DurableObjectStorage, env: Bindings) {
  const schedule = await storage.transaction(async (tx) => {
    const s = await tx.get<Schedule>("patch");
    if (!s || s.policy.hour_utc === null) return;
    await tx.setAlarm(nextWindow(s.policy.hour_utc, Date.now()));
    return s;
  });
  if (!schedule?.policy.revision || !enabled(env)) return;
  const approval: Approval = {
    kind: "schedule",
    id: schedule.owner,
    revision: schedule.policy.revision,
  };
  if (!permits(schedule, approval, Date.now())) return;
  const previous = (await storage.get<Slot>("upgrade"))?.receipt ?? null;
  if (previous && previous.state !== "succeeded") return;
  const current = await inspectUpgrade(env, previous);
  if (
    !current.plan ||
    !current.patch_eligible ||
    !(await authorized(env, approval))
  )
    return;
  await runCommand(storage, env, {
    action: "start",
    plan: current.plan,
    approval,
  });
}

async function triggerHook(url: string, reuseQueued: boolean) {
  try {
    const response = await fetch(url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    });
    const data = (await response.json()) as {
      success: boolean;
      result?: { build_uuid: string; already_exists?: boolean };
    };
    if (
      response.ok &&
      data.success === true &&
      (reuseQueued || !data.result?.already_exists)
    ) {
      return z.uuid().safeParse(data.result?.build_uuid).data;
    }
  } catch {
    // No confirmed build identifier means no authorization, even on timeout.
  }
}

async function runCommand(
  storage: DurableObjectStorage,
  env: Bindings,
  cmd: Command,
) {
  const conflict = () => new Response(null, { status: 409 });
  if (cmd.action === "trigger") {
    const hook = env.PP_UPSTREAM_DEPLOY_HOOK;
    const { input, approval } = cmd;
    if (
      !hook ||
      !deployHook(hook) ||
      !newer(input.version, apiRelease) ||
      !(await authorized(env, approval))
    )
      return conflict();
    const job: ManualBuild = {
      ...input,
      revision: crypto.randomUUID(),
      started_at: Date.now(),
      approval,
    };
    const reserved = await storage.transaction(async (tx) => {
      const policy = await tx.get<ReleasePolicy>("channel");
      if (
        !policy ||
        policy.mode !== "manual" ||
        policy.revision !== input.revision ||
        (input.version.includes("-") &&
          (policy.channel !== "preview" ||
            !/-rc\.[1-9]\d*$/.test(input.version))) ||
        buildStatus(await tx.get<ManualBuild>("manualBuild"))?.state ===
          "running"
      )
        return false;
      // Consume the revision before the external POST. A retry can never reuse it.
      await tx.put("channel", {
        ...policy,
        approved: null,
        revision: job.revision,
      });
      await tx.put("manualBuild", job);
      return true;
    });
    if (!reserved) return conflict();
    const build = await triggerHook(hook, true);
    await storage.transaction(async (tx) => {
      const active = await tx.get<ManualBuild>("manualBuild");
      if (active?.revision === job.revision)
        await tx.put("manualBuild", { ...job, build: build ?? null });
    });
    return Response.json({ ok: true });
  }
  if (cmd.action === "permitted") {
    const job = await storage.get<ManualBuild>("manualBuild");
    if (
      !job ||
      job.revision !== cmd.revision ||
      job.version !== cmd.version ||
      job.build !== cmd.build ||
      job.deployment !== cmd.deployment ||
      buildStatus(job)?.state !== "running" ||
      !(await authorized(env, job.approval))
    )
      return Response.json(false);
    return Response.json(
      (await storage.get<ReleasePolicy>("channel"))?.revision === job.revision,
    );
  }
  if (cmd.action === "channel") {
    const next = { ...cmd.policy, revision: crypto.randomUUID() };
    const saved = await storage.transaction(async (tx) => {
      const old = await tx.get<ReleasePolicy>("channel");
      if ((old?.revision ?? null) !== cmd.policy.revision) return false;
      await tx.put("channel", next);
      await tx.put("manualBuild", null);
      return true;
    });
    return saved ? Response.json(next) : conflict();
  }
  if (cmd.action === "policy") {
    const policy = {
      hour_utc: cmd.policy.hour_utc,
      revision: crypto.randomUUID(),
    };
    const changed = await storage.transaction(async (tx) => {
      const existing = await tx.get<Schedule>("patch");
      if ((existing?.policy.revision ?? null) !== cmd.policy.revision)
        return false;
      if (policy.hour_utc === null) await tx.deleteAlarm();
      else await tx.setAlarm(nextWindow(policy.hour_utc, Date.now()));
      await tx.put("patch", { policy, owner: cmd.owner });
      return true;
    });
    return changed ? Response.json(policy) : conflict();
  }
  if (cmd.action === "start") {
    if (
      !!env.SITE_UPDATER !== !!cmd.plan.worker_sha256 ||
      (env.SITE_UPDATER && cmd.approval.kind === "schedule")
    )
      return conflict();
    const now = Date.now();
    const receipt: UpgradeReceipt = {
      id: crypto.randomUUID(),
      step: "queued",
      state: "running",
      plan: cmd.plan,
      ...(cmd.approval.kind === "schedule" ? { automatic: true } : {}),
      database: "unchecked",
      updated_at: now,
      expires_at: now + 30 * 60_000,
    };
    const reserved = await storage.transaction(async (tx) => {
      const old = await tx.get<Slot>("upgrade");
      if (
        (cmd.approval.kind === "schedule" &&
          (!permits(
            await tx.get<Schedule>("patch"),
            cmd.approval,
            Date.now(),
          ) ||
            (old && old.receipt.state !== "succeeded"))) ||
        (old?.receipt.id ?? null) !== cmd.plan.previous ||
        (old &&
          !["failed", "succeeded"].includes(expire(old.receipt, now).state))
      )
        return false;
      await tx.put("upgrade", {
        receipt,
        approval: cmd.approval,
        ...(env.SITE_UPDATER ? { build: receipt.id } : {}),
      });
      return true;
    });
    if (!reserved) return conflict();
    if (env.SITE_UPDATER) {
      try {
        const reply = await env.SITE_UPDATER.fetch(
          new Request("https://updater.internal/start", {
            method: "POST",
            body: JSON.stringify({ id: receipt.id, plan: receipt.plan }),
            signal: AbortSignal.timeout(10000),
          }),
        );
        if (reply.ok) return Response.json(receipt);
      } catch {
        /* A lost response must not cancel a claimed task. */
      }
      const current = await storage.transaction(async (tx) => {
        const slot = await tx.get<Slot>("upgrade");
        if (slot?.receipt.id !== receipt.id || slot.receipt.step !== "queued")
          return slot?.receipt;
        const failed = {
          ...receipt,
          state: "failed" as const,
          reason: "trigger" as const,
        };
        await tx.put("upgrade", { receipt: failed });
        return failed;
      });
      return current ? Response.json(current) : conflict();
    }
    const build = await triggerHook(env.SITE_UPGRADE_HOOK!, false);
    if (!build) {
      receipt.state = "failed";
      receipt.reason = "trigger";
    }
    await storage.transaction(async (tx) => {
      const current = await tx.get<Slot>("upgrade");
      if (current?.receipt.id === receipt.id)
        await tx.put("upgrade", build ? { ...current, build } : { receipt });
    });
    return Response.json(receipt);
  }
  const slot = await storage.get<Slot>("upgrade");
  if (cmd.action === "read")
    return Response.json({
      channel: await storage.get<ReleasePolicy>("channel"),
      build: buildStatus(await storage.get<ManualBuild>("manualBuild")),
      receipt: slot ? expire(slot.receipt, Date.now()) : null,
      policy: (await storage.get<Schedule>("patch"))?.policy ?? off,
    });
  const e = cmd.event;
  if (!slot?.build || slot.receipt.plan.source.tool_commit !== e.tool_commit)
    return conflict();
  const r = expire(slot.receipt, Date.now());
  const recovery = r.state === "unknown" && e.id === r.id;
  if (r.plan.worker_sha256) {
    if (
      !env.SITE_UPDATER ||
      e.build !== slot.build ||
      e.id !== r.id ||
      ["backup", "migrating", "rpc"].includes(e.action)
    )
      return conflict();
    if (e.action === "inspect") return Response.json(r);
  }
  if (e.action === "inspect") return recovery ? Response.json(r) : conflict();
  if (
    (!recovery && slot.build !== e.build) ||
    (e.action !== "claim" && e.id !== r.id)
  )
    return conflict();
  if (!advance(r, e, Date.now())) return conflict();
  if (
    ["claim", "migrating", "rpc", "switching"].includes(e.action) &&
    (!slot.approval || !(await authorized(env, slot.approval)))
  )
    return conflict();
  if (["failed", "switching", "succeeded"].includes(e.action)) {
    if (r.plan.source.panel.commit !== r.plan.target.panel.commit)
      await activeRoutingRules(env);
    const expected = e.action === "succeeded" ? r.plan.target : r.plan.source;
    if (
      expected.panel.version !== apiRelease ||
      expected.agent.version !== env.BUNDLED_AGENT_VERSION
    )
      return conflict();
  }
  const updated = await storage.transaction(async (tx) => {
    const current = await tx.get<Slot>("upgrade");
    if (
      !current ||
      current.receipt.id !== r.id ||
      current.receipt.updated_at !== slot.receipt.updated_at ||
      current.receipt.step !== slot.receipt.step ||
      current.receipt.state !== slot.receipt.state
    )
      return null;
    const now = Date.now();
    if (
      current.approval?.kind === "schedule" &&
      ["claim", "switching"].includes(e.action) &&
      !permits(await tx.get<Schedule>("patch"), current.approval, now)
    )
      return null;
    const next = advance(expire(current.receipt, now), e, now);
    if (next)
      await tx.put(
        "upgrade",
        next.state === "running"
          ? { ...current, receipt: next }
          : { receipt: next, build: slot.build },
      );
    return next;
  });
  return updated ? Response.json(updated) : conflict();
}
