import { z } from "zod";
export const operationKindSchema = z.enum(["sync", "generation", "script"]);
export const operationStateSchema = z.enum([
  "queued",
  "running",
  "pending",
  "succeeded",
  "failed",
  "cancelled",
  "unknown",
]);
export const operationsFilterSchema = z
  .object({
    kind: operationKindSchema.optional(),
    state: z.union([z.literal("attention"), operationStateSchema]).optional(),
    task_id: z.uuid().optional(),
    cursor: z
      .string()
      .regex(/^(sync|generation|script):[a-f0-9-]{36}$/)
      .optional(),
  })
  .strict();
export const operationRowSchema = z
  .object({
    id: z.uuid(),
    kind: operationKindSchema,
    name: z.string().nullable(),
    owner_name: z.string().nullable(),
    state: operationStateSchema,
    revision: z.number().int().positive().nullable(),
    started_at: z.number().nullable(),
    finished_at: z.number().nullable(),
    error_code: z.string().nullable(),
    can_cancel: z.boolean(),
    can_retry: z.boolean(),
  })
  .strict();
export const operationsSchema = z
  .object({
    items: z.array(operationRowSchema).max(50),
    next_cursor: z.string().nullable(),
    sampled_at: z.number(),
    components: z
      .object({
        fetcher: z.boolean(),
        scripts: z.boolean(),
        generation: z.literal("scheduled"),
        agents: z.number().int().nonnegative().nullable(),
      })
      .strict(),
  })
  .strict();
export const operationActionSchema = z
  .object({
    action: z.enum(["cancel", "retry"]),
    revision: z.number().int().positive().optional(),
  })
  .strict();
