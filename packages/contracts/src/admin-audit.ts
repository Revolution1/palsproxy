import { z } from "zod";
import {
  activityFiltersSchema,
  activityResultSchema,
  activityIdSchema,
} from "./activity.ts";
export const adminAuditFiltersSchema = activityFiltersSchema.safeExtend({
  actor_id: z.uuid().optional(),
});
export type AdminAuditFilters = z.infer<typeof adminAuditFiltersSchema>;
const egressStateSchema = z.object({
  priority: z.number().int().positive(),
  enabled: z.boolean(),
  paired: z.boolean(),
}).strict();
export const egressChangeSchema = z.object({
  name: z.string().min(1).max(64),
  before: egressStateSchema.nullable(),
  after: egressStateSchema.nullable(),
}).strict();
export const adminAuditSchema = z
  .object({
    items: z.array(
      z
        .object({
          id: activityIdSchema,
          actor_id: z.string().nullable(),
          actor_name: z.string().nullable(),
          action: z.string(),
          resource_id: z.string(),
          created_at: z.iso.datetime(),
          result: activityResultSchema,
          error_code: z.string().nullable(),
          target: z.null(),
          egress_change: egressChangeSchema.nullish(),
          request_id: z.string().nullable(),
          task_id: z.uuid().nullable().default(null),
          resource_revision: z
            .number()
            .int()
            .positive()
            .nullable()
            .default(null),
        })
        .strict(),
    ),
    next_cursor: activityIdSchema.nullable(),
  })
  .strict();
