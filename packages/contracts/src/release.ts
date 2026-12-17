import { z } from "zod";
export const agentVersionHeader = "PalsProxy-Agent-Version";
export const releaseVersionSchema = z
  .string()
  .max(48)
  .regex(
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-(preview|rc)\.(0|[1-9]\d*))?$/,
  );

export const updateAckHeader = "PalsProxy-Update-Ack";
export const candidateHeader = "PalsProxy-Update-Candidate";
export const rolloutStatusSchema = z.strictObject({
  target: releaseVersionSchema.nullable(),
  state: z.enum([
    "disabled",
    "waiting",
    "offered",
    "trial",
    "current",
    "paused",
    "unavailable",
  ]),
  reason: z.enum(["timeout", "rollback", "staging", "health"]).optional(),
});
export type RolloutStatus = z.infer<typeof rolloutStatusSchema>;
