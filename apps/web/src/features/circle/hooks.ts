import { initialDetail } from "../../lib/startup";
import { createContext, useContext, useRef } from "react";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { ResponseSchema } from "@palsproxy/contracts";
import { api, ApiError } from "../../lib/api";
export const ActorContext = createContext("");
export function circleQueryOptions<T>(
  actor: string,
  path: string,
  schema: ResponseSchema<T>,
  cursor = "",
) {
  return queryOptions({
    queryKey: ["circle", actor, path, cursor],
    queryFn: ({ signal }) =>
      api(
        "/api/v1" +
          path +
          (cursor
            ? (path.includes("?") ? "&cursor=" : "?cursor=") +
              encodeURIComponent(cursor)
            : ""),
        schema,
        { signal },
        cursor ? undefined : initialDetail(actor, path),
      ),
    // Source details are shared by the picker, overview and routing editor.
    // Retry a transient read once, never a permission or schema failure.
    ...(/^\/(sources\/[^/?]+|recipes\/[^/?]+\/versions\/\d+)$/.test(path) && {
      retry: (attempt: number, error: Error) =>
        attempt === 0 && error instanceof ApiError &&
        (["network_error", "request_timeout"].includes(error.code) || [502, 503, 504].includes(error.status ?? 0)),
    }),
    staleTime: 0,
  });
}
export function useCircleQuery<T>(
  path: string,
  schema: ResponseSchema<T>,
  cursor = "",
  polling?: (data: T | undefined) => boolean | number,
  options: { enabled?: boolean; staleTime?: number; refetchOnWindowFocus?: "always" } = {},
) {
  const actor = useContext(ActorContext);
  return useQuery({
    ...circleQueryOptions(actor, path, schema, cursor),
    ...options,
    // Freshness only affects quick navigation. Recheck access after reconnect.
    refetchOnReconnect: options.staleTime ? "always" : true,
    refetchInterval: (query) => {
      const error = query.state.error;
      if (error instanceof ApiError && [401,403,404].includes(error.status ?? 0)) return false;
      const interval = polling?.(query.state.data);
      return typeof interval === "number" ? interval : interval ? 2000 : false;
    },
  });
}
export function useCircleCommand<T>(
  schema: ResponseSchema<T>,
  options: { gcTime?: number; timeoutMs?: number } = {},
) {
  const client = useQueryClient();
  const pending = useRef<{ signature: string; key: string } | null>(null);
  return useMutation({
    gcTime: options.gcTime,
    mutationFn: ({
      path,
      method = "POST",
      input = {},
      revision,
    }: {
      path: string;
      method?: string;
      input?: unknown;
      revision?: number;
    }) => {
      const signature = JSON.stringify([path, method, input, revision]);
      if (!pending.current || pending.current.signature !== signature)
        pending.current = { signature, key: crypto.randomUUID() };
      return api("/api/v1" + path, schema, {
        timeoutMs: options.timeoutMs,
        method,
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": pending.current.key,
          ...(revision ? { "If-Match": `"${revision}"` } : {}),
        },
        body: JSON.stringify(input),
      });
    },
    onSuccess: (_result, variables) => {
      pending.current = null;
      if (variables.path === "/admin/routing-rules/preview") return;
      // A metadata edit affects the item, its lists and activity. Keep broad
      // invalidation for access changes, node changes and destructive writes.
      const metadata =
        variables.path.match(/^\/(machines|sources)\/([^/]+)\/(?:record|traffic-calibration)$/) ??
        (variables.method === "PUT" &&
          variables.path.match(/^\/(machines)\/([^/]+)$/));
      if (metadata) {
        const [, kind, id] = metadata;
        void client.invalidateQueries({
          queryKey: ["circle"],
          predicate: ({ queryKey }) => {
            const path = String(queryKey[2]).split("?")[0];
            return (
              path === "/traffic" ||
              path === "/activity" ||
              path.startsWith("/admin/") ||
              path === "/sources" ||
              path === "/sources/" + id ||
              (kind === "machines" &&
                (path === "/machines" ||
                  path === "/machines/" + id ||
                  path === "/machines/summary"))
            );
          },
        });
      } else {
        const refreshed = client.invalidateQueries({ queryKey: ["circle"] });
        // The next node editor takes its If-Match revision from the source detail.
        if (/^\/sources\/[^/]+\/nodes(?:\/|$)/.test(variables.path))
          return refreshed;
      }
      if (/^\/(?:me|admin\/(?:members|access))(?:\/|$)/.test(variables.path)) {
        void client.invalidateQueries({ queryKey: ["auth", "session"] });
      }
      if (variables.path === "/admin/site") {
        void client.invalidateQueries({ queryKey: ["instance-status"] });
      }
    },
    onError: (error, variables) => {
      // Fetch failures still persist a job outcome. Refetch it without dropping form drafts.
      if (
        (error instanceof ApiError &&
          ["revision_conflict", "source_sharing_changed"].includes(
            error.code,
          )) ||
        /^\/sources\/[^/]+\/(refresh|upstream)$/.test(variables.path)
      )
        void client.invalidateQueries({ queryKey: ["circle"] });
    },
  });
}
