import { z } from "zod";
import {
  activityFiltersSchema,
  activityResultSchema,
  activityIdSchema,
} from "./activity.ts";
export const adminAuditFiltersSchema = activityFiltersSchema.safeExtend({
  actor_id: z.uuid().optional(),
  result: activityResultSchema.optional(),
});
export type AdminAuditFilters = z.infer<typeof adminAuditFiltersSchema>;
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
