import { z } from "zod";
import { nodeHostSchema } from "./node-host.ts";
import {
  transportPathSchema,
  transportHostSchema,
} from "./transport-address.ts";
import { realityFingerprintSchema } from "./reality.ts";

export function xhttpRange(value: number | string): [number, number] | null {
  const parts = String(value).split("-");
  if (parts.length > 2 || parts.some((v) => !/^(?:0|[1-9][0-9]*)$/.test(v)))
    return null;
  const lo = Number(parts[0]),
    hi = Number(parts[1] ?? parts[0]);
  return Number.isSafeInteger(lo) && Number.isSafeInteger(hi) && lo <= hi
    ? [lo, hi]
    : null;
}
const range = (min: number, max: number) =>
  z.union([z.number().int(), z.string().max(24)]).refine((v) => {
    const r = xhttpRange(v);
    return !!r && r[0] >= min && r[1] <= max;
  });
const token = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/);
const headers = z
  .record(
    token,
    z
      .string()
      .max(2048)
      .regex(/^[\x20-\x7e\t]*$/),
  )
  .refine(
    (v) =>
      Object.keys(v).length <= 32 &&
      !Object.keys(v).some((k) => k.toLowerCase() === "host") &&
      new Set(Object.keys(v).map((k) => k.toLowerCase())).size ===
        Object.keys(v).length,
  );
export const xhttpXmuxSchema = z
  .object({
    maxConcurrency: range(0, 1024).optional(),
    maxConnections: range(0, 128).optional(),
    cMaxReuseTimes: range(0, 1000000).optional(),
    hMaxRequestTimes: range(0, 1000000).optional(),
    hMaxReusableSecs: range(0, 86400).optional(),
    hKeepAlivePeriod: z.number().int().min(-1).max(86400).optional(),
  })
  .strict()
  .refine(
    (v) =>
      !(
        v.maxConcurrency !== undefined &&
        xhttpRange(v.maxConcurrency)![1] > 0 &&
        v.maxConnections !== undefined &&
        xhttpRange(v.maxConnections)![1] > 0
      ),
  );
const commonFields = {
  headers: headers.optional(),
  xPaddingBytes: range(1, 65536).optional(),
  xPaddingObfsMode: z.boolean().optional(),
  xPaddingKey: token.optional(),
  xPaddingHeader: token.optional(),
  xPaddingPlacement: z
    .enum(["queryInHeader", "query", "header", "cookie"])
    .optional(),
  xPaddingMethod: z.enum(["repeat-x", "tokenish"]).optional(),
  uplinkHTTPMethod: z
    .string()
    .regex(/^[A-Z]{1,16}$/)
    .optional(),
  sessionPlacement: z.enum(["path", "query", "header", "cookie"]).optional(),
  sessionKey: token.optional(),
  seqPlacement: z.enum(["path", "query", "header", "cookie"]).optional(),
  seqKey: token.optional(),
  uplinkDataPlacement: z.enum(["auto", "body", "header", "cookie"]).optional(),
  uplinkDataKey: token.optional(),
  uplinkChunkSize: range(64, 1048576).optional(),
  noGRPCHeader: z.boolean().optional(),
  scMaxEachPostBytes: range(1, 16777216).optional(),
  scMinPostsIntervalMs: range(1, 60000).optional(),
  xmux: xhttpXmuxSchema.optional(),
};
const downloadExtraSchema = z.object(commonFields).strict();
export const xhttpDownloadSchema = z
  .object({
    address: nodeHostSchema,
    port: z.number().int().min(1).max(65535),
    network: z.literal("xhttp"),
    security: z.enum(["none", "tls"]).optional(),
    tlsSettings: z
      .object({
        serverName: nodeHostSchema.optional(),
        alpn: z
          .array(z.enum(["h2", "http/1.1", "h3"]))
          .min(1)
          .max(3)
          .refine((v) => new Set(v).size === v.length)
          .optional(),
        fingerprint: realityFingerprintSchema.optional(),
        allowInsecure: z.literal(false).optional(),
      })
      .strict()
      .optional(),
    xhttpSettings: z
      .object({
        host: transportHostSchema.optional(),
        path: transportPathSchema.optional(),
        headers: headers.optional(),
        xmux: xhttpXmuxSchema.optional(),
        extra: downloadExtraSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((v) => v.security === "tls" || v.tlsSettings === undefined);
export const xhttpExtraSchema = z
  .object({
    ...commonFields,
    noSSEHeader: z.boolean().optional(),
    scMaxBufferedPosts: z.number().int().min(1).max(1024).optional(),
    scStreamUpServerSecs: range(1, 3600).optional(),
    serverMaxHeaderBytes: z.number().int().min(1024).max(1048576).optional(),
    downloadSettings: xhttpDownloadSchema.optional(),
  })
  .strict()
  .refine((v) => new TextEncoder().encode(JSON.stringify(v)).length <= 32768);
export type XHTTPExtra = z.infer<typeof xhttpExtraSchema>;
export const xhttpServerExtraFields = [
  "xPaddingBytes",
  "xPaddingObfsMode",
  "xPaddingKey",
  "xPaddingHeader",
  "xPaddingPlacement",
  "xPaddingMethod",
  "uplinkHTTPMethod",
  "sessionPlacement",
  "sessionKey",
  "seqPlacement",
  "seqKey",
  "uplinkDataPlacement",
  "uplinkDataKey",
  "uplinkChunkSize",
  "scMaxEachPostBytes",
  "noSSEHeader",
  "scMaxBufferedPosts",
  "scStreamUpServerSecs",
  "serverMaxHeaderBytes",
] as const;
export function serverXHTTPExtra(
  value: XHTTPExtra | undefined,
): XHTTPExtra | undefined {
  if (!value) return undefined;
  const entries = xhttpServerExtraFields
    .filter((k) => value[k] !== undefined)
    .map((k) => [k, value[k]]);
  return entries.length ? Object.fromEntries(entries) : undefined;
}
export function validXHTTPExtra(value: {
  network?: string;
  xhttp_mode?: string;
  xhttp_extra?: XHTTPExtra;
}): boolean {
  const e = value.xhttp_extra;
  if (!e) return true;
  if (value.network !== "xhttp") return false;
  const mode = value.xhttp_mode ?? "auto";
  return (
    !(mode === "stream-one" && e.downloadSettings) &&
    !(
      (e.uplinkHTTPMethod === "GET" ||
        e.uplinkDataPlacement === "header" ||
        e.uplinkDataPlacement === "cookie") &&
      mode !== "packet-up"
    )
  );
}
/** Advanced files can contain credentials. Ordinary metadata never returns their content. */
export function publicXHTTPSettings<
  T extends { protocol: string; network?: string; xhttp_extra?: XHTTPExtra },
>(settings: T): { settings: T; xhttp_extra_configured?: true } {
  const { xhttp_extra, ...safe } = settings;
  return {
    settings: safe as T,
    ...(xhttp_extra && Object.keys(xhttp_extra).length
      ? { xhttp_extra_configured: true as const }
      : {}),
  };
}
export function retainXHTTPExtra<
  T extends { protocol: string; network?: string; xhttp_extra?: XHTTPExtra },
>(next: T, previous: T): T {
  return next.network === "xhttp" &&
    previous.network === "xhttp" &&
    next.xhttp_extra === undefined &&
    previous.xhttp_extra !== undefined
    ? { ...next, xhttp_extra: previous.xhttp_extra }
    : next;
}
