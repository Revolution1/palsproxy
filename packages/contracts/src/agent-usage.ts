import { z } from "zod";

const internalID = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
// Byte counters are canonical decimal strings. Never coerce them to Number.
export const byteCounterSchema = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,18})$/)
  .refine(
    (value) =>
      /^(0|[1-9][0-9]{0,18})$/.test(value) &&
      BigInt(value) <= 9223372036854775807n,
  );

export const agentUsageMemberSchema = z
  .object({
    member_id: internalID,
    upload_bytes: byteCounterSchema,
    download_bytes: byteCounterSchema,
  })
  .strict();

// Machine identity is authenticated, not chosen by the report body. This
// contract does not replace historical node/member ownership authorization.
export const agentUsageBatchSchema = z
  .object({
    batch_id: internalID,
    node_id: internalID,
    epoch: internalID,
    revision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    control_revision: z.number().int().positive().optional(),
    sampled_at: z.iso
      .datetime()
      .refine(
        (value) => !value.includes(".") || value.split(".")[1]!.length <= 10,
      ),
    members: z.array(agentUsageMemberSchema).max(1000),
    accesses: z
      .array(agentUsageMemberSchema.extend({ access_id: z.uuid() }))
      .min(1)
      .max(1000)
      .optional(),
  })
  .strict()
  .refine(
    (batch) =>
      new Set(batch.members.map((member) => member.member_id)).size ===
      batch.members.length,
  );

export const agentUsageAcknowledgementSchema = z
  .object({
    batch_id: internalID,
    replayed: z.boolean(),
  })
  .strict();

export type AgentUsageBatch = z.infer<typeof agentUsageBatchSchema>;
