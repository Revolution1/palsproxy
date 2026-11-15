import { z } from "zod";
import { agentControlSnapshotSchema } from "./agent-control-snapshot.ts";
export const agentExchangeResponseSchema = agentControlSnapshotSchema
  .extend({
    accepted: z.boolean(),
    presence_status: z.enum([
      "accepted",
      "configuration_changed",
      "not_reported",
      "ignored",
    ]),
  })
  .strict();
