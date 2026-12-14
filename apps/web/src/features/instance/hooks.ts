import { applySitePreferences } from "../../i18n";
import { useRef, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  systemStatusSchema,
  setupResponseSchema,
  type SetupInput,
} from "@palsproxy/contracts";
import { api, ApiError } from "../../lib/api";
const statusKey = ["instance-status"] as const;
export function useInstanceStatus() {
  const query = useQuery({
    queryKey: statusKey,
    queryFn: ({ signal }) =>
      api("/api/v1/system/status", systemStatusSchema, { signal }),
    // The workspace observes the same status immediately after authentication.
    refetchOnMount: false,
  });
  useEffect(() => {if(query.data) applySitePreferences(query.data.default_language, query.data.timezone);}, [query.data?.default_language, query.data?.timezone]);
  return query;
}
export function useInitializeInstance() {
  const client = useQueryClient();
  const retry = useRef<{ body: string; key: string } | null>(null);
  return async (input: SetupInput, secret: string) => {
    const body = JSON.stringify(input);
    if (!retry.current || retry.current.body !== body)
      retry.current = { body, key: crypto.randomUUID() };
    try {
      await api("/api/v1/setup", setupResponseSchema, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + secret,
          "Idempotency-Key": retry.current.key,
        },
        body,
      });
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.code === "instance_already_initialized"
      )
        await client.invalidateQueries({ queryKey: statusKey });
      throw error;
    }
    await client.invalidateQueries({ queryKey: statusKey });
  };
}
