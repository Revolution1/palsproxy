import { z } from "zod";

export const sourceImportFormatSchema = z.enum([
  "auto",
  "clash",
  "uri",
  "base64-uri",
]);
export type SourceImportFormat = z.infer<typeof sourceImportFormatSchema>;
export const sourceHeaderNameSchema = z.enum([
  "User-Agent",
  "Accept",
  "Authorization",
]);
const headerValue = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[\x20-\x7e]+$/)
    .refine((s) => s.trim().length > 0);
export const sourceUpstreamHeadersSchema = z
  .object({
    "User-Agent": headerValue(256).optional(),
    Accept: headerValue(512).optional(),
    Authorization: headerValue(2048).optional(),
  })
  .strict();
export type SourceUpstreamHeaders = z.infer<typeof sourceUpstreamHeadersSchema>;
export const sourceRefreshIntervalSchema = z.union([
  z.literal(3600),
  z.literal(21600),
  z.literal(43200),
  z.literal(86400),
]);
export const sourceRefreshInfoSchema = z
  .object({
    interval_seconds: sourceRefreshIntervalSchema.nullable(),
    status: z.enum(["active", "disabled", "blocked"]),
    authorization: z.enum(["owner", "key"]),
    next_run_at: z.number().int().nullable(),
    last_attempt_at: z.number().int().nullable(),
    consecutive_failures: z.number().int().min(0).max(16),
    blocked_reason: z.string().nullable(),
  })
  .strict();
export const sourceImportSettingsSchema = z
  .object({
    input_format: sourceImportFormatSchema,
    refresh_interval_seconds: sourceRefreshIntervalSchema.nullable().optional(),
    upstream_headers: sourceUpstreamHeadersSchema.optional(),
  })
  .strict();
