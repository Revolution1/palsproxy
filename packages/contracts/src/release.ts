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
export const updateFailureSchema = z.enum([
  "manifest",
  "download",
  "checksum",
  "archive",
  "version",
  "configuration",
  "storage",
]);
export const resumeRolloutSchema = z.strictObject({
  target: releaseVersionSchema,
  paused_at: z.int().nonnegative(),
});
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
export const siteRolloutSchema = rolloutStatusSchema.extend({
  paused_at: z.int().nonnegative().optional(),
  detail: updateFailureSchema.optional(),
});
export type SiteRollout = z.infer<typeof siteRolloutSchema>;
export type RolloutStatus = z.infer<typeof rolloutStatusSchema>;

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
