import type { Bindings } from "../types.ts";
import {
  sourceUrlSchema,
  sourceUpstreamHeadersSchema,
  type SourceUpstreamHeaders,
} from "@palsproxy/contracts";
import ipaddr from "ipaddr.js";
import { AppError } from "../services/errors.ts";

const maxBytes = 1048576;
function failure(code: string) {
  const invalid =
    code === "source_url_blocked" || code === "source_headers_invalid";
  return new AppError(code, invalid ? 400 : 503, "订阅抓取未完成。", !invalid);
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
export class SourceFetcher {
  readonly fetcher: typeof fetch;
  constructor(_env: Bindings, fetcher: typeof fetch = fetch) {
    this.fetcher = fetcher.bind(globalThis);
  }
  async fetch(
    url: string,
    upstreamHeaders?: SourceUpstreamHeaders,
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
            Accept: "application/yaml, text/yaml, text/plain, application/json",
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
          throw failure("source_http_error");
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
          return text;
        } finally {
          await reader.cancel().catch(() => {});
          reader.releaseLock();
        }
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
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
