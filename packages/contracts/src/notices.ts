import { z } from "zod";
export const noticeInputSchema = z
  .object({
    title: z.string().trim().min(1).max(100),
    body: z.string().trim().min(1).max(3000),
    audience: z.enum(["all", "groups"]),
    group_ids: z.array(z.uuid()).max(100),
  })
  .strict()
  .refine(
    (v) =>
      new Set(v.group_ids).size === v.group_ids.length &&
      (v.audience === "all"
        ? v.group_ids.length === 0
        : v.group_ids.length > 0),
    { path: ["group_ids"], message: "Select the intended audience" },
  );
export type NoticeInput = z.infer<typeof noticeInputSchema>;
export const noticeSchema = noticeInputSchema.safeExtend({
  id: z.uuid(),
  status: z.enum(["draft", "published", "withdrawn"]),
  revision: z.number().int().positive(),
  created_by: z.uuid(),
  created_at: z.number().int(),
  updated_at: z.number().int(),
  published_at: z.number().int().nullable(),
  withdrawn_at: z.number().int().nullable(),
});
export const noticeListSchema = z
  .object({ items: z.array(noticeSchema), next_cursor: z.uuid().nullable() })
  .strict();
export const publishedNoticeSchema = z
  .object({
    id: z.uuid(),
    title: z.string(),
    body: z.string(),
    published_at: z.number().int(),
  })
  .strict();
export const publishedNoticeListSchema = z
  .object({
    items: z.array(publishedNoticeSchema),
    next_cursor: z.uuid().nullable(),
  })
  .strict();
