import {siteDateTimeFormat} from "../../i18n";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { subscriptionFailuresSchema } from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { Pager, QueryView } from "../circle/common";
import { Button } from "../../components/ui/button";

/** Failed attempts have no configuration snapshot and can never be restored. */
export function SubscriptionFailures({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const [search, setSearch] = useSearchParams();
  const cursor = search.get("failureCursor") ?? "";
  const query = useCircleQuery(
    `/subscriptions/${id}/failures`,
    subscriptionFailuresSchema,
    cursor,
  );
  const changePage = (value: string) =>
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set("failureCursor", value);
      else next.delete("failureCursor");
      return next;
    });
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <section
      className="panel space-y-5"
      aria-label={t("subscriptionFailures.title")}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2>{t("subscriptionFailures.title")}</h2>
          <p className="hint max-w-2xl">{t("subscriptionFailures.hint")}</p>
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
                    : "subscriptionFailures.empty",
                )}
              </p>
            )}
            <ul className="divide-y divide-border">
              {query.data.items.map((entry) => (
                <li
                  key={entry.id}
                  className="space-y-2 py-4 first:pt-0 last:pb-0"
                >
                  <p className="font-medium">
                    {t(
                      entry.action === "subscription.update_failed"
                        ? "subscriptionFailures.update"
                        : "subscriptionFailures.restore",
                    )}
                  </p>
                  <time
                    className="text-sm text-muted-foreground"
                    dateTime={entry.created_at}
                  >
                    {date.format(new Date(entry.created_at))}
                  </time>
                  <p className="text-sm">
                    {t("subscriptionFailures.reasons." + entry.error_code)}
                  </p>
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
