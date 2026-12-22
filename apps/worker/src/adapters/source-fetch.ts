import type { Bindings } from "../types.ts";
import {
  sourceUrlSchema,
  sourceUpstreamHeadersSchema,
  type SourceUpstreamHeaders,
  type SourceImportFormat,
  type UpstreamUsage,
} from "@palsproxy/contracts";
import ipaddr from "ipaddr.js";
import { AppError } from "../services/errors.ts";

const maxBytes = 1048576;
function failure(code: string) {
  const invalid =
    code === "source_url_blocked" || code === "source_headers_invalid";
  return new AppError(code, invalid ? 400 : 503, "订阅抓取未完成。", !invalid);
}
export class UpstreamHttpError extends AppError {
  readonly upstreamStatus: number;
  readonly retryUntil?: number;
  constructor(status: number, retryUntil?: number) {
    const code = status === 429 ? "source_upstream_rate_limited"
      : status === 401 || status === 403 ? "source_upstream_auth_error"
      : "source_http_error";
    super(code, 503, `上游订阅服务返回 HTTP ${status}。`, ![401, 403, 404, 410].includes(status));
    this.upstreamStatus = status;
    this.retryUntil = retryUntil;
  }
}

function retryAfter(headers: Headers) {
  const value = headers.get("Retry-After")?.trim();
  if (!value) return;
  const time = Date.now() / 1000;
  const until = /^\d+$/.test(value)
    ? Math.ceil(time + Number(value))
    : Math.ceil(Date.parse(value) / 1000);
  if (Number.isSafeInteger(until) && until > time && until <= 253402300799)
    return until;
}

function target(value: string): URL {
  if (!sourceUrlSchema.safeParse(value).success)
    throw failure("source_url_blocked");
  const url = new URL(value),
    host = url.hostname
      .replace(/^\[|\]$/g, "")
      .replace(/\.$/, "")
      .toLowerCase();
  // Basic URL policy only. DNS resolution and TLS are handled by Workers fetch.
  if (
    !host.includes(".") ||
    ipaddr.isValid(host) ||
    /(?:^|\.)(localhost|local|internal)$/.test(host)
  )
    throw failure("source_url_blocked");
  return url;
}
function subscriptionUsage(value: string | null): UpstreamUsage | null {
  if (!value || value.length > 2048) return null;
  const fields = new Map<string, number | null>();
  for (const part of value.split(";")) {
    const [rawKey, rawValue, extra] = part.split("=");
    const key = rawKey.trim().toLowerCase();
    if (!["upload", "download", "total", "expire"].includes(key)) continue;
    const digits = rawValue?.trim() ?? "";
    const number = Number(digits);
    if(fields.has(key)||extra!==undefined)return null;
    fields.set(key, /^\d+$/.test(digits) && Number.isSafeInteger(number) ? number : null);
  }
  const expire = fields.get("expire");
  const usage: UpstreamUsage = {
    upload: fields.get("upload") ?? null,
    download: fields.get("download") ?? null,
    total: fields.get("total") ?? null,
    expire: expire && expire <= 253402300799 ? expire : null,
  };
  return Object.values(usage).some((field) => field !== null) ? usage : null;
}

export class SourceFetcher {
  readonly fetcher: typeof fetch;
  constructor(_env: Bindings, fetcher: typeof fetch = fetch) {
    this.fetcher = fetcher.bind(globalThis);
  }
  async fetch(
    url: string,
    upstreamHeaders?: SourceUpstreamHeaders,
    onUsage?: (usage: UpstreamUsage | null) => void,
    inputFormat: SourceImportFormat = "auto",
  ): Promise<string> {
    const parsed = sourceUpstreamHeadersSchema.safeParse(upstreamHeaders ?? {});
    if (!parsed.success) throw failure("source_headers_invalid");
    let current = target(url),
      supplied = parsed.data;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      for (let redirects = 0; ; redirects++) {
        const response = await this.fetcher(current, {
          method: "GET",
          redirect: "manual",
          signal: controller.signal,
          headers: {
            "User-Agent": "PalsProxy/0.1",
            Accept: inputFormat === "uri" || inputFormat === "base64-uri"
              ? "text/plain, application/octet-stream;q=0.8"
              : "application/yaml, text/yaml, text/plain;q=0.8, application/json;q=0.5",
            ...supplied,
          },
        });
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          await response.body?.cancel();
          const location = response.headers.get("Location");
          if (!location || redirects >= 3)
            throw failure("source_redirect_limit");
          let next: URL;
          try {
            next = target(new URL(location, current).href);
          } catch {
            throw failure("source_url_blocked");
          }
          // Once crossing origins, never restore supplied credentials on a return redirect.
          if (next.origin !== current.origin) supplied = {};
          current = next;
          continue;
        }
        if (!response.ok) {
          await response.body?.cancel();
          if (response.status === 0) throw failure("source_fetch_failed");
          throw new UpstreamHttpError(response.status, retryAfter(response.headers));
        }
        const reader = response.body?.getReader();
        if (!reader) throw failure("source_invalid_content");
        let size = 0,
          text = "";
        const decoder = new TextDecoder("utf-8", { fatal: true });
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > maxBytes) throw failure("source_response_too_large");
            try {
              text += decoder.decode(value, { stream: true });
            } catch {
              throw failure("source_invalid_content");
            }
          }
          try {
            text += decoder.decode();
          } catch {
            throw failure("source_invalid_content");
          }
          if (!size) throw failure("source_invalid_content");
          onUsage?.(subscriptionUsage(response.headers.get("Subscription-Userinfo")));
          return text;
        } finally {
          await reader.cancel().catch(() => {});
          reader.releaseLock();
        }
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof Error && /ECONNRESET|connection reset|connection (?:was )?closed|socket hang up|premature close/i.test(error.message))
        throw failure("source_connection_interrupted");
      throw failure(
        controller.signal.aborted
          ? "source_fetch_timeout"
          : "source_fetch_failed",
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
