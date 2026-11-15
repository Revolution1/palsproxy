import { z } from "zod";
import { machineUsageSummarySchema } from "./machine-usage.ts";
const count = z.number().int().nonnegative();
export const machineFleetSchema = z
  .object({
    observed_at: z.iso.datetime(),
    valid_until: z.iso.datetime(),
    scope: z.literal("authorized_owned_servers"),
    servers: z
      .object({
        total: count,
        pending: count,
        connected: count,
        stale: count,
        unknown: count,
        revoked: count,
      })
      .strict(),
    nodes: z
      .object({ current: count, paused: count, archived: count })
      .strict(),
    presence: z
      .object({
        known_members: count,
        current_servers: count,
        unknown_servers: count,
        coverage: z.literal("core_excludes_loopback"),
      })
      .strict(),
    usage: z
      .object({
        basis: z.literal("received_deduplicated_deltas"),
        timezone: z.literal("UTC"),
        month: machineUsageSummarySchema.shape.month,
      })
      .strict(),
  })
  .strict();
