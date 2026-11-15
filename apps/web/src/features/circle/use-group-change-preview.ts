import { useContext, useState } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import {
  groupChangePreviewSchema,
  type groupChangeProposalSchema,
  type z,
} from "@palsproxy/contracts";
import { api, ApiError } from "../../lib/api";
import { ActorContext } from "./hooks";

type Page = { cursor: string; token?: string };
export function useGroupChangePreview(
  id: string,
  revision: number,
  input: z.infer<typeof groupChangeProposalSchema>,
) {
  const actor = useContext(ActorContext);
  const client = useQueryClient();
  // Closing a confirmation discards its snapshot, including an immediate reopen before cache GC.
  const [session] = useState(() => crypto.randomUUID());
  const [generation, setGeneration] = useState(0);
  const query = useInfiniteQuery({
    queryKey: ["group-change-preview", actor, id, revision, input, session, generation],
    initialPageParam: { cursor: "" } as Page,
    queryFn: async ({ signal, pageParam }) => {
      try {
        return await api(
          "/api/v1/groups/" +
            id +
            "/preview" +
            (pageParam.cursor
              ? "?cursor=" + encodeURIComponent(pageParam.cursor)
              : ""),
          groupChangePreviewSchema,
          {
            signal,
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "If-Match": `"${revision}"`,
            },
            body: JSON.stringify({ ...input, preview_token: pageParam.token }),
          },
        );
      } catch (error) {
        if (error instanceof ApiError && error.code === "revision_conflict")
          await client.invalidateQueries({ queryKey: ["circle"] });
        throw error;
      }
    },
    getNextPageParam: (page): Page | undefined =>
      page.next_cursor
        ? { cursor: page.next_cursor, token: page.preview_token }
        : undefined,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
  });
  return {
    query,
    summary: query.data?.pages[0],
    sources: query.data?.pages.flatMap((page) => page.sources) ?? [],
    stale:
      query.error instanceof ApiError &&
      query.error.code === "revision_conflict",
    restart: () => setGeneration((value) => value + 1),
    retry: () =>
      query.isFetchNextPageError ? query.fetchNextPage() : query.refetch(),
  };
}
