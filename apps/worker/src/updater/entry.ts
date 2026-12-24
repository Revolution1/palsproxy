import type {
  DurableObjectNamespace,
  DurableObjectState,
} from "@cloudflare/workers-types";
import { workerTaskSchema as task } from "../../../../packages/contracts/src/worker-update.ts";
import { type BuildEvent } from "../../../../packages/contracts/src/site-upgrade.ts";
import { operations, type Config, type Task } from "./cloudflare.ts";

type State = Task & {
  phase: "queued" | "preparing" | "sent" | "rollback" | "failure";
  tries: number;
  version?: string;
  reason?: BuildEvent["reason"];
  bad?: number;
  sourceDeployment?: string;
};
type Ops = ReturnType<typeof operations>;
type Save = (state: State | null) => Promise<void>;

// Persist an intent BEFORE either traffic write. Never replay a POST whose
// response may have been lost. Recovery reads Cloudflare and the panel first.
export async function tick(s: State, op: Ops, save: Save) {
  const source = s.plan.source.worker_version;
  async function finish(
    kind: "failed" | "succeeded" | "unknown",
    version?: string,
  ) {
    await op.report(
      kind,
      version,
      kind === "succeeded" ? undefined : (s.reason ?? "cutover"),
    );
    await save(null);
  }
  if (s.phase === "queued") {
    const preparing = { ...s, phase: "preparing" as const };
    await save(preparing);
    let reason: BuildEvent["reason"] = "approval";
    try {
      const receipt = await op.report("claim", source);
      if (
        receipt.state !== "running" ||
        receipt.step !== "preparing" ||
        receipt.expires_at <= Date.now()
      )
        throw Error();
      reason = "release";
      await op.approve(receipt.automatic === true);
      const start = await op.traffic();
      if (start.version !== source || !(await op.probe(false))) throw Error();
      reason = "build";
      const version = await op.stage();
      await op.report("checking", source);
      reason = "release";
      await op.approve(receipt.automatic === true);
      const now = await op.traffic();
      if (now.version !== source || now.deployment !== start.deployment)
        throw Error();
      reason = "approval";
      const accepted = await op.report("switching", source);
      if (
        accepted.state !== "running" ||
        accepted.step !== "switching" ||
        accepted.expires_at <= Date.now()
      )
        throw Error();
      await save({
        ...s,
        phase: "sent",
        version,
        sourceDeployment: start.deployment,
        tries: 0,
      });
      await op.deploy(version).catch(() => undefined);
      return;
    } catch {
      await save({ ...s, phase: "failure", reason });
      return;
    }
  }
  // An interrupted preparation can leave an unused version, never live traffic.
  const live = await op.traffic();
  // A healthy response from one version cannot prove it still serves all traffic.
  const unchanged = async () => {
    const latest = await op.traffic().catch(() => null);
    return (
      latest?.deployment === live.deployment && latest.version === live.version
    );
  };
  if (live.version === source) {
    if (s.phase === "sent" && live.deployment === s.sourceDeployment) return;
    if (!(await op.probe(false))) throw Error();
    if (!(await unchanged())) return finish("unknown");
    return finish("failed", source);
  }
  if (live.version !== s.version || !s.version) return finish("unknown");
  if (!live.owned) return finish("unknown");
  if (s.phase === "rollback") return;
  if (s.phase !== "sent") return finish("unknown");
  const healthy = await op.probe(true).catch(() => false);
  if (healthy) {
    if (s.bad) await save({ ...s, bad: 0 });
    const receipt = await op.report("inspect", s.version);
    if (receipt.state === "succeeded") return save(null);
    if (receipt.state === "running" && receipt.step === "switching")
      await op.report("verifying", s.version);
    if (!(await unchanged())) return finish("unknown");
    return finish("succeeded", s.version);
  }
  // Roll back only our own unchanged full deployment, never a third-party change.
  if ((s.bad ?? 0) < 2) return save({ ...s, bad: (s.bad ?? 0) + 1 });
  if (!(await unchanged())) return finish("unknown");
  await save({ ...s, phase: "rollback", tries: 0 });
  await op.deploy(source);
}

// A refresh after an uncertain outcome can only observe and settle the
// existing receipt. Never stage a version or write traffic from this path.
export async function reconcile(op: Ops) {
  const receipt = await op.report("inspect");
  if (receipt.state !== "unknown" || Date.now() - receipt.updated_at < 90000)
    return false;
  const live = await op.traffic();
  const source = live.version === receipt.plan.source.worker_version;
  if (
    !source &&
    (!live.owned || !["switching", "verifying"].includes(receipt.step))
  )
    return false;
  if (
    !(await op.probe(!source)) ||
    (await op.traffic()).deployment !== live.deployment
  )
    return false;
  await op.report(
    source ? "failed" : "succeeded",
    live.version,
    source ? "cutover" : undefined,
  );
  return true;
}
export class SiteUpdater {
  private ctx: DurableObjectState;
  private env: Config;
  constructor(ctx: DurableObjectState, env: Config) {
    this.ctx = ctx;
    this.env = env;
  }
  async fetch(request: Request) {
    const req = task.parse(await request.json());
    if (!req.plan.worker_sha256) return new Response(null, { status: 400 });
    if (request.url === "https://updater.internal/inspect") {
      if (await this.ctx.storage.get("job"))
        return new Response(null, { status: 409 });
      const done = await reconcile(operations(this.env, req));
      return new Response(null, { status: done ? 204 : 409 });
    }
    const accepted = await this.ctx.storage.transaction(async (tx) => {
      if (await tx.get("job")) return false;
      await tx.put("job", { ...req, phase: "queued", tries: 0 });
      await tx.setAlarm(Date.now() + 1000);
      return true;
    });
    return new Response(null, { status: accepted ? 202 : 409 });
  }
  async alarm() {
    const storage = this.ctx.storage;
    const state = await storage.get<State>("job");
    if (!state) return;
    const save = async (next: State | null) => {
      if (next) await storage.put("job", next);
      else await storage.delete("job");
    };
    let op: Ops;
    try {
      op = operations(this.env, state);
    } catch {
      await save(null);
      return;
    }
    if (state.tries >= 8) {
      await op
        .report("unknown", undefined, state.reason ?? "cutover")
        .catch(() => undefined);
      await save(null);
      return;
    }
    state.tries++;
    await storage.put("job", state);
    // A crash during an upload must not strand the task.
    await storage.setAlarm(Date.now() + 90000);
    try {
      await tick(state, op, save);
    } catch {
      /* Retry observation only. */
    }
    if (await storage.get("job")) await storage.setAlarm(Date.now() + 10000);
    else await storage.deleteAlarm();
  }
}
export default {
  async fetch(request: Request, env: { UPDATES: DurableObjectNamespace }) {
    if (
      request.method !== "POST" ||
      ![
        "https://updater.internal/start",
        "https://updater.internal/inspect",
      ].includes(request.url)
    )
      return new Response(null, { status: 404 });
    const job = task.parse(await request.json());
    return env.UPDATES.get(env.UPDATES.idFromName(job.id)).fetch(request.url, {
      method: "POST",
      body: JSON.stringify(job),
    });
  },
};
