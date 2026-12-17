import {
  releaseVersionSchema,
  rolloutStatusSchema,
  type RolloutStatus,
  type MachineHeartbeat,
  type agentExchangeResponseSchema,
  type AgentPresence,
  type z,
} from "@palsproxy/contracts";
import {
  rolloutURL,
  newer,
  type RolloutEvent,
  type Decision,
} from "../adapters/agent-rollout.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { MachineService } from "./machines.ts";

function targetVersion(env: Bindings) {
  if ((env.AGENT_ROLLOUT_ENABLED ?? "true") !== "true") return null;
  return releaseVersionSchema.safeParse(env.BUNDLED_AGENT_VERSION).data ?? null;
}

async function decide(
  env: Bindings,
  event: RolloutEvent,
): Promise<Decision | undefined> {
  const ns = env.BACKGROUND_RUNNER;
  if (!ns) return;
  try {
    const stub = ns.get(ns.idFromName("agent-rollout"));
    const r = await stub.fetch(rolloutURL, {
      method: "POST",
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(
        1500,
      ) as unknown as import("@cloudflare/workers-types").AbortSignal,
    });
    if (r.ok) return await r.json<Decision>();
  } catch {
    /* Withhold the grant. Ordinary exchanges must still succeed. */
  }
}

export async function verifyCandidate(
  env: Bindings,
  machine: string,
  version: string,
) {
  if (targetVersion(env) !== version) return false;
  return (
    (await decide(env, { machine, target: version, action: "verify" }))
      ?.grant === true
  );
}

export async function observeRollout(
  env: Bindings,
  h: MachineHeartbeat,
  presence: AgentPresence | undefined,
  reply: z.infer<typeof agentExchangeResponseSchema>,
  ackRequested: boolean,
) {
  const target = targetVersion(env);
  if (
    !target ||
    !h.auto_update ||
    !reply.accepted ||
    !releaseVersionSchema.safeParse(h.agent_version).success
  )
    return;
  if (
    h.agent_version === target &&
    !ackRequested &&
    h.last_update?.code !== "update_trial"
  )
    return;
  if (newer(h.agent_version, target)) return;
  const config = reply.configuration;
  const observed = new Map(presence?.nodes.map((n) => [n.node_id, n.revision]));
  const now = Date.now();
  const fresh = (sample: string) =>
    Math.abs(now - Date.parse(sample)) <= 90_000;
  const healthy =
    fresh(h.sampled_at) &&
    (!presence || fresh(presence.sampled_at)) &&
    h.applied_revision === config.revision &&
    (h.core_state === "running"
      ? reply.presence_status === "accepted" &&
        observed.size > 0 &&
        config.nodes.every(
          (n) => !n.members.length || observed.get(n.node_id) === n.revision,
        )
      : h.core_state === "stopped" &&
        !config.nodes.some((n) => n.members.length));
  const result = await decide(env, {
    action: "observe",
    machine: config.machine_id,
    target,
    boot: h.boot_id,
    version: h.agent_version,
    last: h.last_update,
    healthy,
    failed: h.core_state === "failed",
  });
  return {
    grant: result?.grant ? target : undefined,
    ack: ackRequested && result?.ack,
  };
}

export async function rolloutStatus(
  env: Bindings,
  p: Principal,
  machine: string,
): Promise<RolloutStatus> {
  const { heartbeat } = await new MachineService(env, p).get(machine);
  const target = targetVersion(env);
  if (!target || !heartbeat?.auto_update) return { target, state: "disabled" };
  if (
    heartbeat.agent_version === target &&
    heartbeat.last_update?.code !== "update_trial"
  )
    return { target, state: "current" };
  if (
    !releaseVersionSchema.safeParse(heartbeat.agent_version).success ||
    newer(heartbeat.agent_version, target)
  )
    return { target, state: "disabled" };
  const result = await decide(env, { action: "status", machine, target });
  return rolloutStatusSchema.parse(
    result?.status ?? { target, state: "unavailable" },
  );
}
