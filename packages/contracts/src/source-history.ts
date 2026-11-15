import { z } from "zod";
export const sourceHistoryResponseSchema = z
  .object({
    items: z.array(
      z
        .object({
          id: z.string(),
          kind: z.enum(["operation", "sync"]),
          action: z.string(),
          created_at: z.iso.datetime(),
          state: z.enum(["succeeded", "failed", "cancelled"]).nullable(),
          error_code: z.string().nullable(),
        })
        .strict(),
    ),
    next_cursor: z.string().nullable(),
  })
  .strict();
export const sourceHistoryOperations = [
  {
    id: "getSourceHistory",
    method: "GET",
    path: "/api/v1/sources/{id}/history",
    authentication: "session_or_key",
  },
] as const;
