import { z } from "zod";

const member = z
  .object({ id: z.string().uuid(), display_name: z.string() })
  .strict();
export const groupChangePreviewSchema = z
  .object({
    id: z.string().uuid(),
    revision: z.number().int().positive(),
    added: z.array(member).max(100),
    removed: z.array(member).max(100),
    sources_scope: z.enum(["visible", "unavailable"]),
    sources: z
      .array(
        z
          .object({
            id: z.string().uuid(),
            name: z.string(),
            gained_count: z.number().int().nonnegative(),
            lost_count: z.number().int().nonnegative(),
            retained_count: z.number().int().nonnegative(),
            pending_count: z.number().int().nonnegative(),
          })
          .strict(),
      )
      .max(50),
    next_cursor: z.string().uuid().nullable().default(null),
    total_sources: z.number().int().nonnegative(),
    preview_token: z.string().min(32).max(128),
  })
  .strict();
export type GroupChangePreview = z.infer<typeof groupChangePreviewSchema>;
