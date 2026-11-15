import { z } from "zod";
import { machineHeartbeatSchema } from "./machines.ts";
import { agentPresenceSchema } from "./agent-presence.ts";
export const agentTelemetrySchema = z
  .object({
    heartbeat: machineHeartbeatSchema,
    presence: agentPresenceSchema.optional(),
  })
  .strict()
  .refine(
    (v) =>
      !v.presence ||
      (v.heartbeat.core_state === "running" &&
        v.presence.boot_id === v.heartbeat.boot_id &&
        v.presence.sequence === v.heartbeat.sequence &&
        v.presence.applied_revision === v.heartbeat.applied_revision),
  );
