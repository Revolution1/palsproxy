import {siteDateTimeFormat} from "../../i18n";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { subscriptionSourceUpdatesSchema } from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { Pager, QueryView } from "../circle/common";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { formatErrorCode } from "../../i18n";

export function SubscriptionSourceUpdates({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const [search, setSearch] = useSearchParams();
  const cursor = search.get("sourceUpdateCursor") ?? "";
  const query = useCircleQuery(
    `/subscriptions/${id}/source-updates`,
    subscriptionSourceUpdatesSchema,
    cursor,
  );
  const changePage = (value: string) =>
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set("sourceUpdateCursor", value);
      else next.delete("sourceUpdateCursor");
      return next;
    });
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const number = new Intl.NumberFormat(i18n.language);
  return (
    <section
      className="panel space-y-5"
      aria-label={t("subscriptionSourceUpdates.title")}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2>{t("subscriptionSourceUpdates.title")}</h2>
          <p className="hint max-w-2xl">
            {t("subscriptionSourceUpdates.hint")}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={query.isFetching}
          onClick={() => (cursor ? changePage("") : void query.refetch())}
        >
          {t("subscriptionHistory.refresh")}
        </Button>
      </div>
      <QueryView query={query}>
        {query.data && !query.isError && (
          <>
            {!query.data.items.length && (
              <p className="text-sm text-muted-foreground">
                {t(
                  cursor
                    ? "subscriptionHistory.emptyPage"
                    : "subscriptionSourceUpdates.empty",
                )}
              </p>
            )}
            <ul className="divide-y divide-border">
              {query.data.items.map((entry) => (
                <li
                  key={entry.id}
                  className="space-y-2 py-4 first:pt-0 last:pb-0"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      className="break-words font-medium underline-offset-4 hover:underline"
                      to={`/sources/${entry.source_id}`}
                    >
                      {entry.source_name}
                    </Link>
                    <Badge
                      variant={
                        entry.state === "failed" ? "destructive" : "secondary"
                      }
                    >
                      {t("subscriptionSourceUpdates." + entry.state)}
                    </Badge>
                  </div>
                  <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
                    <time dateTime={entry.created_at}>
                      {date.format(new Date(entry.created_at))}
                    </time>
                    <span>
                      {t("subscriptionSourceUpdates." + entry.trigger)}
                    </span>
                  </p>
                  {entry.changes ? (
                    <p className="text-sm">
                      {t(
                        "subscriptionSourceUpdates.changes",
                        Object.fromEntries(
                          Object.entries(entry.changes).map(([key, value]) => [
                            key,
                            number.format(value),
                          ]),
                        ),
                      )}
                    </p>
                  ) : entry.state === "succeeded" ? (
                    <p className="text-sm text-muted-foreground">
                      {t("subscriptionSourceUpdates.unknown")}
                    </p>
                  ) : null}
                  {entry.error_code && (
                    <p className="text-sm">{formatErrorCode(entry.error_code)}</p>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </QueryView>
      <Pager
        cursor={cursor}
        next={query.isError ? null : query.data?.next_cursor}
        onChange={changePage}
      />
    </section>
  );
}
