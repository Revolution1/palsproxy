import { useContext } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { subscriptionsResponseSchema } from "@palsproxy/contracts";
import { api } from "../../lib/api";
import { Button } from "../../components/ui/button";
import { ActorContext } from "../circle/hooks";

export function useLinkedSubscriptions(enabled = true) {
  const actor = useContext(ActorContext);
  const query = useInfiniteQuery({
    queryKey: ["circle", actor, "/subscriptions", "source-links"],
    enabled,
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) =>
      api(
        "/api/v1/subscriptions" +
          (pageParam ? "?cursor=" + encodeURIComponent(pageParam) : ""),
        subscriptionsResponseSchema,
        { signal },
      ),
    getNextPageParam: (page) => page.next_cursor,
  });
  const items = query.data?.pages.flatMap((page) => page.items);
  return { query, items };
}

export type Links = ReturnType<typeof useLinkedSubscriptions>;

export function LinkedSubscriptions({
  id,
  links,
  compact = false,
}: {
  id: string;
  links: Links;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const { query, items } = links;
  if (query.isError) return <span>{t("libraryUX.unknown")}</span>;
  if (!items) return <>…</>;
  const linked = items.filter((item) => item.source_ids.includes(id));
  return (
    <div className="flex min-w-0 flex-wrap gap-x-2 gap-y-1">
      {linked.length
        ? linked.slice(0, compact ? 2 : undefined).map((item) => (
            <Link
              key={item.id}
              className="break-all text-info! hover:underline"
              to={"/subscriptions/" + item.id}
            >
              {item.name}
            </Link>
          ))
        : t(query.hasNextPage ? "libraryUX.partial" : "libraryUX.none")}
      {compact && linked.length > 2 && (
        <Link to={"/sources/" + id} className="text-info! hover:underline">
          {t("libraryUX.moreLinked", { count: linked.length - 2 })}
        </Link>
      )}
    </div>
  );
}

export function MoreLinks({ links: { query } }: { links: Links }) {
  const { t } = useTranslation();
  if (!query.hasNextPage && !query.isError) return null;
  return (
    <Button
      variant="link"
      size="sm"
      disabled={query.isFetching}
      onClick={() => (query.isError ? query.refetch() : query.fetchNextPage())}
    >
      {t(query.isError ? "libraryUX.reload" : "libraryUX.more")}
    </Button>
  );
}
