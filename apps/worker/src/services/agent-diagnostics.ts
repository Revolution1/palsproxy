import {
  z,
  diagnosticAckSchema,
  diagnosticPageSchema,
  diagnosticTaskSchema,
  machineConnectionState,
  type DiagnosticAnswer,
  type DiagnosticQuery,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { relayOrigin } from "../adapters/diagnostic-relay.ts";
import { authStore } from "../repositories/identity.ts";
import { heartbeatStore } from "../repositories/heartbeat-store.ts";
import { digest } from "./setup.ts";
import { MachineService } from "./machines.ts";
import { AppError } from "./errors.ts";

function unavailable() {
  return new AppError(
    "diagnostics_unavailable",
    503,
    "日志查询服务暂时不可用。",
    true,
  );
}
async function send(
  env: Bindings,
  machine: string,
  boot: string,
  action: "query" | "wait" | "auto" | "answer" | "hint",
  data?: unknown,
  signal?: AbortSignal,
) {
  const ns = env.BACKGROUND_RUNNER;
  if (!ns) throw unavailable();
  try {
    const stub = ns.get(ns.idFromName("diagnostics:" + machine + ":" + boot));
    return await stub.fetch(relayOrigin + "/" + action, {
      method: "POST",
      body: data === undefined ? undefined : JSON.stringify(data),
      // workerd uses the same runtime signal, with narrower listener types.
      signal: signal as unknown as
        import("@cloudflare/workers-types").AbortSignal | undefined,
    });
  } catch {
    throw unavailable();
  }
}

// A relay failure is never a control exchange failure. No log content in the heartbeat.
export async function pendingDiagnostics(
  env: Bindings,
  machine: string,
  boot: string,
) {
  if (!env.BACKGROUND_RUNNER) return;
  try {
    const signal = AbortSignal.timeout(1000);
    const reply = await send(env, machine, boot, "hint", undefined, signal);
    if (reply.ok) {
      const task = diagnosticTaskSchema.nullable().parse(await reply.json());
      if (task) return JSON.stringify(task);
    }
  } catch {
    /* let the owner's request expire independently */
  }
}

export async function queryDiagnostics(
  env: Bindings,
  p: Principal,
  machine: string,
  input: DiagnosticQuery,
  signal: AbortSignal,
) {
  const service = new MachineService(env, p);
  const before = await service.get(machine);
  if (
    !before.heartbeat ||
    machineConnectionState(before, Date.now()) !== "connected"
  )
    throw new AppError(
      "diagnostics_offline",
      409,
      "请等待 Agent 恢复心跳。",
      true,
    );
  const boot = before.heartbeat.boot_id;
  const { wait_for_agent, ...query } = input;
  const reply = await send(
    env,
    machine,
    boot,
    wait_for_agent === undefined ? "auto" : wait_for_agent ? "wait" : "query",
    { ...query, id: crypto.randomUUID() },
    signal,
  );
  if (reply.status === 412)
    throw new AppError(
      "diagnostics_channel_unavailable",
      503,
      "实时连接暂不可用，可等待 Agent 心跳。",
      true,
    );
  if (reply.status === 409)
    throw new AppError(
      "diagnostics_busy",
      409,
      "此服务器已有日志查询在等待响应。",
      true,
    );
  if (reply.status === 504)
    throw new AppError(
      "diagnostics_timeout",
      503,
      "Agent 未及时响应日志查询。",
      true,
    );
  if (!reply.ok) throw unavailable();
  const result = diagnosticPageSchema.parse(await reply.json());
  // MachineService rechecks the current principal (including key/session) and owner.
  const after = await service.get(machine);
  if (
    // An ordinary exchange may itself reconcile sharing and advance revision.
    after.owner_id !== p.id ||
    after.enrollment_state !== "paired" ||
    after.heartbeat?.boot_id !== boot
  )
    throw new AppError(
      "diagnostics_changed",
      409,
      "服务器状态已变化，请重新查询。",
      true,
    );
  return result;
}

async function authenticate(
  env: Bindings,
  authorization: string | undefined,
  action: "notifications" | "diagnostics",
) {
  const identity =
    authorization && /^Bearer pm_[a-f0-9]{64}$/.test(authorization)
      ? await heartbeatStore(env).machineIdentity(
          await digest(authorization.slice(7)),
        )
      : null;
  if (!identity)
    throw new AppError("authentication_required", 401, "需要有效机器凭证。");
  await authStore(env).limit(
    await digest(action + ":" + identity.machine_id),
    Math.floor(Date.now() / 1000),
    60,
    action === "notifications" ? 8 : 24,
  );
  return identity.machine_id;
}

export function notificationsEnabled(env: Bindings) {
  return (
    !!env.BACKGROUND_RUNNER &&
    (env.AGENT_NOTIFICATIONS_ENABLED ?? "true") === "true"
  );
}

export async function connectDiagnostics(
  env: Bindings,
  request: Request,
  boot: string | undefined,
) {
  const ns = env.BACKGROUND_RUNNER;
  if (!ns || !notificationsEnabled(env)) throw unavailable();
  if (
    request.headers.get("Upgrade")?.toLowerCase() !== "websocket" ||
    !z.uuid().safeParse(boot).success
  )
    throw new AppError(
      "invalid_input",
      400,
      "请提供有效的 Agent 启动标识和 WebSocket 请求。",
    );
  const machine = await authenticate(
    env,
    request.headers.get("Authorization") ?? undefined,
    "notifications",
  );
  const stub = ns.get(ns.idFromName("diagnostics:" + machine + ":" + boot));
  // Only the internal upgrade header crosses the binding.
  return (await stub.fetch(relayOrigin + "/connect", {
    headers: { Upgrade: "websocket" },
  })) as unknown as Response;
}

export async function answerDiagnostics(
  env: Bindings,
  authorization: string | undefined,
  input: DiagnosticAnswer,
) {
  const machine = await authenticate(env, authorization, "diagnostics");
  const reply = await send(env, machine, input.boot_id, "answer", input);
  if (reply.status === 409)
    throw new AppError("diagnostics_expired", 409, "日志查询已失效。");
  if (!reply.ok) throw unavailable();
  return diagnosticAckSchema.parse(await reply.json());
}
