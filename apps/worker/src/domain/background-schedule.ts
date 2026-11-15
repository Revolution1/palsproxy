import { z } from "@palsproxy/contracts";
import { AppError } from "../services/errors.ts";
import { databaseConfig } from "../database/config.ts";
import type { Bindings } from "../types.ts";
/** Four triggers fit the Workers Free account allowance for one deployment.
 * Keep each invocation in one lane; leases and authority remain in services.
 */
export const backgroundCrons = {
  certificates: "*/2 * * * *",
  dns: "1-59/2 * * * *",
  subscriptions: "2-59/10 * * * *",
  maintenance: "4-59/5 * * * *",
} as const;
export type BackgroundLane = keyof typeof backgroundCrons;
const cron = z
  .string()
  .min(9)
  .max(100)
  .regex(/^[0-9* /,\-]+$/)
  .refine((value) => value.trim().split(/\s+/).length === 5);
const schedulesSchema = z
  .object({
    certificates: cron,
    dns: cron,
    subscriptions: cron,
    maintenance: cron,
  })
  .strict()
  .refine((value) => new Set(Object.values(value)).size === 4);
export function configuredBackgroundCrons(env: Bindings = {}) {
  try {
    const overrides = JSON.parse(env.BACKGROUND_CRONS_JSON ?? "{}");
    if (!overrides || typeof overrides !== "object" || Array.isArray(overrides))
      throw Error("Invalid schedules");
    return schedulesSchema.parse({
      ...backgroundCrons,
      ...overrides,
    });
  } catch {
    throw new AppError(
      "database_configuration_invalid",
      503,
      "后台调度配置无效。",
    );
  }
}
export function backgroundLane(
  cron: string,
  env: Bindings = {},
): BackgroundLane {
  const crons = configuredBackgroundCrons(env);
  const lane = (Object.keys(crons) as BackgroundLane[]).find(
    (key) => crons[key] === cron,
  );
  if (!lane) throw new Error("Unrecognized background schedule");
  return lane;
}
export function maintenanceTask(scheduledTime: number, env: Bindings = {}) {
  if (!Number.isFinite(scheduledTime) || scheduledTime < 0)
    throw new Error("Invalid scheduled time");
  // Use the nominal slot only for deterministic routing of delayed events.
  // Services still use actual current time for expiry, leases and due checks.
  return (["sources", "renewals", "retention"] as const)[
    Math.floor(
      scheduledTime /
        (databaseConfig(env).limits.maintenance_slot_seconds * 1000),
    ) % 3
  ]!;
}
