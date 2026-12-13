import {
  z,
  xhttpExtraSchema,
  xhttpXmuxSchema,
  xhttpRange,
  type XHTTPExtra,
} from "@palsproxy/contracts";
import { RenderError } from "./render-error.ts";

export const xhttpClientNames = {
  headers: "headers",
  xPaddingBytes: "x-padding-bytes",
  xPaddingObfsMode: "x-padding-obfs-mode",
  xPaddingKey: "x-padding-key",
  xPaddingHeader: "x-padding-header",
  xPaddingPlacement: "x-padding-placement",
  xPaddingMethod: "x-padding-method",
  uplinkHTTPMethod: "uplink-http-method",
  sessionPlacement: "session-placement",
  sessionKey: "session-key",
  seqPlacement: "seq-placement",
  seqKey: "seq-key",
  uplinkDataPlacement: "uplink-data-placement",
  uplinkDataKey: "uplink-data-key",
  uplinkChunkSize: "uplink-chunk-size",
  noGRPCHeader: "no-grpc-header",
  scMaxEachPostBytes: "sc-max-each-post-bytes",
  scMinPostsIntervalMs: "sc-min-posts-interval-ms",
} as const;
const ranges = new Set([
  "xPaddingBytes",
  "uplinkChunkSize",
  "scMaxEachPostBytes",
  "scMinPostsIntervalMs",
]);
const xmuxNames = {
  maxConcurrency: "max-concurrency",
  maxConnections: "max-connections",
  cMaxReuseTimes: "c-max-reuse-times",
  hMaxRequestTimes: "h-max-request-times",
  hMaxReusableSecs: "h-max-reusable-secs",
  hKeepAlivePeriod: "h-keep-alive-period",
} as const;
const f = xhttpExtraSchema.shape,
  m = xhttpXmuxSchema.shape;
const reuseSchema = z
  .object({
    "max-concurrency": m.maxConcurrency,
    "max-connections": m.maxConnections,
    "c-max-reuse-times": m.cMaxReuseTimes,
    "h-max-request-times": m.hMaxRequestTimes,
    "h-max-reusable-secs": m.hMaxReusableSecs,
    "h-keep-alive-period": m.hKeepAlivePeriod,
  })
  .strict();
// Mihomo prepends a slash to relative XHTTP paths before making requests.
export const importedXHTTPPathSchema = z.string().max(2048)
  .refine(path => !path.includes("\\"))
  .transform(path => path.startsWith("/") ? path : "/" + path);
const downloadSchema = z
  .object({
    server: z.string().max(253).optional(),
    port: z.number().int().min(1).max(65535).optional(),
    tls: z.boolean().optional(),
    servername: z.string().max(253).optional(),
    alpn: z.array(z.string()).max(3).optional(),
    "client-fingerprint": z.string().max(20).optional(),
    "skip-cert-verify": z.literal(false).optional(),
    path: importedXHTTPPathSchema.optional(),
    host: z.string().max(253).optional(),
    headers: f.headers,
    "reuse-settings": reuseSchema.optional(),
  })
  .strict();
export const mihomoXHTTPOptionsSchema = z
  .object({
    path: importedXHTTPPathSchema.optional(),
    host: z.string().optional(),
    mode: z.enum(["auto", "stream-one", "stream-up", "packet-up"]).optional(),
    headers: f.headers,
    "no-grpc-header": f.noGRPCHeader,
    "x-padding-bytes": f.xPaddingBytes,
    "x-padding-obfs-mode": f.xPaddingObfsMode,
    "x-padding-key": f.xPaddingKey,
    "x-padding-header": f.xPaddingHeader,
    "x-padding-placement": f.xPaddingPlacement,
    "x-padding-method": f.xPaddingMethod,
    "uplink-http-method": f.uplinkHTTPMethod,
    "session-placement": f.sessionPlacement,
    "session-key": f.sessionKey,
    "seq-placement": f.seqPlacement,
    "seq-key": f.seqKey,
    "uplink-data-placement": f.uplinkDataPlacement,
    "uplink-data-key": f.uplinkDataKey,
    "uplink-chunk-size": f.uplinkChunkSize,
    "sc-max-each-post-bytes": f.scMaxEachPostBytes,
    "sc-min-posts-interval-ms": f.scMinPostsIntervalMs,
    "reuse-settings": reuseSchema.optional(),
    "download-settings": downloadSchema.optional(),
  })
  .strict();
const rangeString = (value: number | string) => {
  const [lo, hi] = xhttpRange(value)!;
  return lo === hi ? String(lo) : lo + "-" + hi;
};
/** Xray always terminates the route with '/', even when metadata uses headers. */
export function mihomoXHTTPPath(path = "/", extra?: XHTTPExtra): string {
  if (path.includes("?")) throw new RenderError("mihomo_unsupported_transport");
  return extra?.sessionPlacement &&
    extra.sessionPlacement !== "path" &&
    extra.seqPlacement &&
    extra.seqPlacement !== "path" &&
    !path.endsWith("/")
    ? path + "/"
    : path;
}
function reuseOptions(value: XHTTPExtra["xmux"]) {
  return Object.fromEntries(
    Object.entries(xmuxNames)
      .filter(([key]) => value?.[key as keyof typeof xmuxNames] !== undefined)
      .map(([key, name]) => [
        name,
        key === "hKeepAlivePeriod"
          ? value![key]
          : rangeString(value![key as keyof typeof xmuxNames]!),
      ]),
  );
}

/** Only padding and session metadata affect the independent download GET. */
function downloadWire(value: XHTTPExtra | undefined) {
  const e = value ?? {},
    obfs = e.xPaddingObfsMode ?? false,
    placement = e.sessionPlacement ?? "path";
  return {
    padding: rangeString(e.xPaddingBytes ?? "100-1000"),
    obfs,
    paddingKey: obfs ? (e.xPaddingKey ?? "x_padding") : "x_padding",
    paddingHeader: obfs ? (e.xPaddingHeader ?? "X-Padding") : "Referer",
    paddingPlacement: obfs
      ? (e.xPaddingPlacement ?? "queryInHeader")
      : "queryInHeader",
    paddingMethod: obfs ? (e.xPaddingMethod ?? "repeat-x") : "repeat-x",
    sessionPlacement: placement,
    sessionKey:
      placement === "path"
        ? ""
        : (e.sessionKey ??
          (placement === "header" ? "X-Session" : "x_session")),
  };
}
export function mihomoXHTTPExtra(
  extra: XHTTPExtra | undefined,
): Record<string, unknown> {
  if (!extra) return {};
  const result: Record<string, unknown> = {};
  for (const [key, name] of Object.entries(xhttpClientNames)) {
    const v = extra[key as keyof typeof xhttpClientNames];
    if (v !== undefined)
      result[name] = ranges.has(key) ? rangeString(v as string | number) : v;
  }
  // Xray's JSON builder fills these defaults; Mihomo reads these raw fields.
  if (extra.xPaddingObfsMode) {
    result["x-padding-key"] = extra.xPaddingKey ?? "x_padding";
    result["x-padding-header"] = extra.xPaddingHeader ?? "X-Padding";
    result["x-padding-placement"] = extra.xPaddingPlacement ?? "queryInHeader";
    result["x-padding-method"] = extra.xPaddingMethod ?? "repeat-x";
  }
  if (
    extra.uplinkDataPlacement === "header" ||
    extra.uplinkDataPlacement === "cookie"
  ) {
    result["uplink-data-key"] =
      extra.uplinkDataKey ??
      (extra.uplinkDataPlacement === "header" ? "X-Data" : "x_data");
  }
  if (extra.xmux !== undefined)
    result["reuse-settings"] = reuseOptions(extra.xmux);
  const down = extra.downloadSettings;
  if (down) {
    const settings = down.xhttpSettings,
      child = settings?.extra ?? {
        headers: settings?.headers,
        xmux: settings?.xmux,
      };
    // Mihomo inherits these GET wire options; its download-settings cannot
    // override them. Reject a mismatch rather than silently changing the path.
    if (
      JSON.stringify(downloadWire(extra)) !==
      JSON.stringify(downloadWire(child))
    )
      throw new RenderError("mihomo_unsupported_transport");
    const tls = down.security === "tls";
    result["download-settings"] = {
      server: down.address,
      port: down.port,
      tls,
      servername: tls ? (down.tlsSettings?.serverName ?? down.address) : "",
      alpn: tls ? (down.tlsSettings?.alpn ?? ["h2"]) : [],
      "client-fingerprint": tls ? (down.tlsSettings?.fingerprint ?? "") : "",
      "skip-cert-verify": false,
      path: mihomoXHTTPPath(settings?.path ?? "/", child),
      host: settings?.host ?? "",
      headers: child.headers ?? {},
      "reuse-settings": reuseOptions(child.xmux),
    };
  }
  return result;
}

/** Parse only declared Mihomo fields; canonical storage uses Xray's names. */
export function extraFromMihomo(
  options: Record<string, unknown>,
  parent: {
    server: string;
    port: number;
    sni?: string;
    tls: boolean;
    alpn?: string[];
    clientFingerprint?: string;
    skipCertVerify?: boolean;
  },
): XHTTPExtra | undefined {
  const out: Record<string, unknown> = {};
  for (const [key, name] of Object.entries(xhttpClientNames))
    if (options[name] !== undefined) out[key] = options[name];
  const exactPath = (raw: unknown) => {
    const path = typeof raw === "string" && raw ? raw : "/";
    if (
      path.includes("?") ||
      (out.sessionPlacement &&
        out.sessionPlacement !== "path" &&
        out.seqPlacement &&
        out.seqPlacement !== "path" &&
        !path.endsWith("/"))
    )
      throw new RenderError("invalid_render_input");
  };
  exactPath(options.path);
  const reuse = (raw: unknown) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
      throw new RenderError("invalid_render_input");
    const result: Record<string, unknown> = {};
    for (const [key, name] of Object.entries(xmuxNames))
      if ((raw as Record<string, unknown>)[name] !== undefined)
        result[key] = (raw as Record<string, unknown>)[name];
    if (
      Object.keys(raw).some(
        (name) => !Object.values(xmuxNames).includes(name as never),
      )
    )
      throw new RenderError("invalid_render_input");
    return result;
  };
  if (options["reuse-settings"] !== undefined)
    out.xmux = reuse(options["reuse-settings"]);
  const down = options["download-settings"] as
    Record<string, unknown> | undefined;
  if (down !== undefined) {
    if (
      !down ||
      typeof down !== "object" ||
      Array.isArray(down) ||
      Object.keys(down).some(
        (k) =>
          ![
            "server",
            "port",
            "tls",
            "servername",
            "alpn",
            "client-fingerprint",
            "skip-cert-verify",
            "path",
            "host",
            "headers",
            "reuse-settings",
          ].includes(k),
      ) ||
      ((down.tls ?? parent.tls) && (down["skip-cert-verify"] ?? parent.skipCertVerify))
    )
      throw new RenderError("invalid_render_input");
    exactPath(down.path ?? options.path);
    const address = down.server ?? parent.server,
      port = down.port ?? parent.port,
      tls = down.tls ?? parent.tls;
    const sni =
        down.servername === undefined
          ? parent.sni || address
          : down.servername || address,
      alpn = down.alpn ?? parent.alpn,
      fingerprint = down["client-fingerprint"] ?? parent.clientFingerprint;
    const base = { ...out };
    delete base.downloadSettings;
    const child = {
      ...base,
      headers: down.headers ?? out.headers ?? {},
      xmux:
        down["reuse-settings"] === undefined
          ? (out.xmux ?? {})
          : reuse(down["reuse-settings"]),
    };
    out.downloadSettings = {
      address,
      port,
      network: "xhttp",
      security: tls ? "tls" : "none",
      ...(tls
        ? {
            tlsSettings: {
              serverName: sni,
              ...(Array.isArray(alpn) && alpn.length ? { alpn } : {}),
              ...(fingerprint ? { fingerprint } : {}),
            },
          }
        : {}),
      xhttpSettings: {
        path: down.path ?? options.path ?? "/",
        host: down.host ?? options.host ?? "",
        extra: child,
      },
    };
  }
  const parsed = xhttpExtraSchema.safeParse(out);
  if (!parsed.success) throw new RenderError("invalid_render_input");
  return Object.keys(parsed.data).length ? parsed.data : undefined;
}
