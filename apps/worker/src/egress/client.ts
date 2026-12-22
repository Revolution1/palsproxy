import type { Bindings } from "../types.ts";
import type {
  SourceImportFormat,
  SourceUpstreamHeaders,
  UpstreamUsage,
  UpstreamRoute,
} from "@palsproxy/contracts";
import type { parseSubscription } from "@palsproxy/subscriptions/import";
import { AppError } from "../services/errors.ts";
import { UpstreamHttpError } from "../adapters/source-fetch.ts";

export function registry(env: Bindings) {
  const ns = env.REFRESH_EGRESS;
  return ns?.get(ns.idFromName("site"));
}
export type Attempt = {
  id: string;
  generation: string;
  url: string;
  format: SourceImportFormat;
  headers?: SourceUpstreamHeaders;
};
type Parsed = ReturnType<typeof parseSubscription>;
export type Result = Omit<Parsed, "upstreamGroups" | "upstreamRoutes"> & {
  usage: UpstreamUsage | null;
  groups?: Array<[string, string[]]>;
  routes?: Array<[string, UpstreamRoute[]]>;
};
export type Outcome =
  { data: Result } | { error: string; status?: number; retryUntil?: number };

export function egressError(code = "source_egress_offline") {
  return new AppError(code, 503, "订阅抓取代理未能完成请求。", true);
}

export async function call<T>(
  env: Bindings,
  path: string,
  data?: unknown,
): Promise<T> {
  const stub = registry(env);
  if (!stub) throw egressError();
  const res = await stub
    .fetch("https://internal/" + path, {
      method: "POST",
      body: JSON.stringify(data ?? {}),
    })
    .catch(() => null);
  if (!res?.ok) throw egressError();
  return res.json<T>();
}

export function unpack(outcome: Outcome) {
  if ("error" in outcome) {
    if (outcome.status)
      throw new UpstreamHttpError(outcome.status, outcome.retryUntil);
    throw egressError(outcome.error);
  }
  const { groups, routes, ...rest } = outcome.data;
  return {
    ...rest,
    upstreamGroups: groups && new Map(groups),
    upstreamRoutes: routes && new Map(routes),
    route: "cn" as const,
  };
}

export function connectDevice(request: Request, env: Bindings) {
  if (
    new URL(request.url).pathname === "/api/v1/refresh-egress/connect" &&
    request.method === "GET"
  ) {
    const stub = registry(env);
    if (
      !stub ||
      request.headers.has("Origin") ||
      request.headers.get("Upgrade")?.toLowerCase() !== "websocket"
    )
      return new Response(null, { status: 403 });
    return stub.fetch("https://internal/connect", { headers: request.headers });
  }
}
