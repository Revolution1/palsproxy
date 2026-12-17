import type { DurableObjectStorage } from "@cloudflare/workers-types";
import type {
  MachineHeartbeat,
  RolloutStatus,
  SiteRollout,
} from "@palsproxy/contracts";

export const rolloutURL = "https://palsproxy-rollout.internal/agent";
export type RolloutEvent = { machine: string; target: string } & (
  | { action: "status" }
  | { action: "verify" }
  | { action: "summary" }
  | { action: "resume"; paused_at: number }
  | {
      action: "observe";
      boot: string;
      version: string;
      healthy: boolean;
      warming?: boolean;
      failed: boolean;
      last?: MachineHeartbeat["last_update"];
    }
);
type Slot = {
  machine: string;
  boot: string;
  started: number;
  baseline?: number;
  trial?: { boot: string; seen: number };
  verified?: boolean;
};
type State = {
  target: string;
  slot?: Slot;
  reason?: RolloutStatus["reason"];
  paused_at?: number;
  detail?: SiteRollout["detail"];
  retryMachine?: string;
};
export type Decision = {
  status: SiteRollout;
  resumed?: boolean;
  grant?: boolean;
  ack?: boolean;
};

// Both arguments have passed releaseVersionSchema. Compare the project's
// restricted SemVer grammar without rounding numeric identifiers.
export function newer(a: string, b: string) {
  const parts = (v: string) => {
    const [major, minor, patch, stage, n] = v.split(/[.-]/);
    return [
      major,
      minor,
      patch,
      stage === "preview" ? "0" : stage === "rc" ? "1" : "2",
      n ?? "0",
    ].map(BigInt);
  };
  const left = parts(a),
    right = parts(b);
  const i = left.findIndex((x, i) => x !== right[i]);
  return i >= 0 && left[i] > right[i];
}

// Pure transition inside one storage transaction. Timeouts never free a slot
// for the same release. A later target must wait for an in-flight trial.
export function transition(
  previous: State | undefined,
  e: RolloutEvent,
  now: number,
): { state: State; reply: Decision } {
  const { machine, target } = e;
  let state = previous ?? { target };
  const result = (
    name: RolloutStatus["state"],
    extra: Partial<Decision> = {},
  ) => ({
    state,
    reply: { status: { target, state: name, reason: state.reason }, ...extra },
  });
  // A resume acknowledges exactly one reported preparation failure. It never
  // clears a trial, rollback, expired slot, or a different deployment's pause.
  if (e.action === "resume") {
    if (
      state.target !== target ||
      state.reason !== "staging" ||
      !state.retryMachine ||
      state.paused_at !== e.paused_at ||
      state.slot
    )
      return result("paused");
    state = { target, retryMachine: state.retryMachine };
    return result("waiting", { resumed: true });
  }
  if (state.slot && !state.reason && now - state.slot.started >= 600_000)
    state = { target: state.target, reason: "timeout" };
  const slot = state.slot;
  if (state.target !== target) {
    if (!newer(target, state.target)) return result("disabled");
    if (!slot) state = { target };
    else if (e.action !== "observe" || machine !== slot.machine)
      return result("waiting");
  }
  if (e.action === "summary") {
    if (state.reason)
      return result("paused", {
        status: {
          target,
          state: "paused",
          reason: state.reason,
          paused_at: state.paused_at,
          detail: state.detail,
        },
      });
    return result(slot?.trial ? "trial" : slot ? "offered" : "waiting");
  }
  if (state.reason) return result("paused");
  if (e.action === "status")
    return result(
      slot?.machine === machine
        ? slot.trial
          ? "trial"
          : "offered"
        : "waiting",
    );
  if (e.action === "verify") {
    if (!slot || slot.machine !== machine || slot.trial || slot.verified)
      return result("waiting");
    state = { target, slot: { ...slot, verified: true } };
    return result("offered", { grant: true });
  }
  const { last, boot, version } = e;
  if (slot && slot.machine !== machine)
    return result("waiting", { ack: version === target });
  const pause = (reason: State["reason"]) => {
    state = { target: state.target, reason };
    return result("paused");
  };
  if (last?.code === "update_rolled_back" && last.version === state.target)
    return pause("rollback");
  if (!slot) {
    if (!newer(target, version)) return result("current", { ack: true });
    if (
      e.warming ||
      !e.healthy ||
      last?.code === "update_trial" ||
      (state.retryMachine && state.retryMachine !== machine)
    )
      return result("waiting");
    state = {
      target,
      slot: { machine, boot, started: now, baseline: last?.at },
    };
    return result("offered", { grant: true });
  }
  if (e.failed) return pause("health");
  if (
    last?.code === "update_stage_failed" &&
    last.at !== slot.baseline &&
    (!last.version || last.version === state.target)
  ) {
    if (slot.trial || slot.boot !== boot) return pause("health");
    state = {
      target: state.target,
      reason: "staging",
      paused_at: now,
      retryMachine: machine,
      detail: last.detail,
    };
    return result("paused");
  }
  if (
    version === state.target &&
    boot !== slot.boot &&
    slot.verified &&
    last?.version === state.target
  ) {
    if (last.code === "update_trial") {
      if (slot.trial && slot.trial.boot !== boot) return pause("health");
      if (!slot.trial)
        state = { ...state, slot: { ...slot, trial: { boot, seen: now } } };
      return result("trial");
    }
    if (last.code === "update_installed") {
      // Time spent staging does not count toward the observation window.
      if (!slot.trial || !e.healthy || now - slot.trial.seen < 70_000)
        return result("trial");
      if (slot.trial.boot !== boot) return pause("health");
      state = { target };
      return result("current", { ack: true });
    }
  }
  return result(slot.trial ? "trial" : "offered", {
    grant:
      state.target === target &&
      e.healthy &&
      !slot.verified &&
      boot === slot.boot &&
      newer(target, version),
  });
}

export async function handleRollout(
  storage: DurableObjectStorage,
  request: Request,
) {
  const event = (await request.json()) as RolloutEvent;
  const result = await storage.transaction(async (txn) => {
    const previous = await txn.get<State>("rollout");
    const { state, reply } = transition(previous, event, Date.now());
    if (
      event.action !== "status" &&
      event.action !== "summary" &&
      state !== previous
    )
      await txn.put("rollout", state);
    return reply;
  });
  return Response.json(result);
}
