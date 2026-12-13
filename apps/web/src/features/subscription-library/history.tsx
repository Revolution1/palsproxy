import { useQueryClient } from "@tanstack/react-query";
import { siteDateTimeFormat } from "../../i18n";
import { SubscriptionGenerations } from "./history-generations";
import { SubscriptionSourceUpdates } from "./history-source-updates";
import { SubscriptionFailures } from "./history-failures";
import { HistoryPreview } from "./history-preview";
import { useContext, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { subscriptionHistorySchema } from "@palsproxy/contracts";
import { ChevronDown } from "lucide-react";
import { ActorContext, useCircleQuery } from "../circle/hooks";
import { Pager, QueryView, queryAccessDenied } from "../circle/common";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";

export function SubscriptionHistory({ id }: { id: string }) {
  const { t, i18n } = useTranslation(),
    actor = useContext(ActorContext);
  const [search, setSearch] = useSearchParams(),
    cursor = search.get("historyCursor") ?? "";
  const query = useCircleQuery(
    `/subscriptions/${id}/history`,
    subscriptionHistorySchema,
    cursor,
  );
  const client = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    try {
      const next = new URLSearchParams(search);
      for (const key of [
        "generation",
        "generationCursor",
        "historyCursor",
        "failureCursor",
        "sourceUpdateCursor",
      ])
        next.delete(key);
      if (next.toString() !== search.toString()) setSearch(next);
      await Promise.all(
        ["history", "generations", "failures", "source-updates"].map((name) =>
          client.invalidateQueries({
            queryKey: ["circle", actor, `/subscriptions/${id}/${name}`, ""],
          }),
        ),
      );
    } finally {
      setRefreshing(false);
    }
  };
  const [previewId, setPreviewId] = useState<string | null>(null);
  const previewTrigger = useRef<HTMLButtonElement | null>(null);
  const historyRegion = useRef<HTMLElement | null>(null);
  const denied = queryAccessDenied(query);
  useEffect(() => {
    setPreviewId(null);
  }, [denied, id]);
  const changePage = (value: string) =>
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set("historyCursor", value);
      else next.delete("historyCursor");
      return next;
    });
  const number = new Intl.NumberFormat(i18n.language);
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <div className="space-y-5">
      <section
        ref={historyRegion}
        tabIndex={-1}
        className="panel space-y-5"
        aria-label={t("subscriptionHistory.title")}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2>{t("subscriptionHistory.title")}</h2>
            <p className="hint max-w-2xl">{t("subscriptionHistory.hint")}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={query.isFetching || refreshing}
            onClick={refresh}
          >
            {t("subscriptionHistory.refresh")}
          </Button>
        </div>
        <QueryView query={query}>
          {query.data && !query.isError && (
            <>
              {!query.data.items.length && (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  {t(
                    cursor
                      ? "subscriptionHistory.emptyPage"
                      : "subscriptionHistory.empty",
                  )}
                </p>
              )}
              <ul className="divide-y divide-border">
                {query.data.items.map((entry) => (
                  <li key={entry.id} className="py-4 first:pt-0 last:pb-0">
                    <Collapsible className="flex flex-col gap-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex min-w-0 flex-col gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">
                              {t(`subscriptionHistory.${entry.action}`)}
                            </span>
                            {entry.revision ===
                              query.data!.current_configuration_revision && (
                              <Badge variant="secondary">
                                {t("subscriptionHistory.current")}
                              </Badge>
                            )}
                          </div>
                          <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
                            <time dateTime={entry.created_at}>
                              {date.format(new Date(entry.created_at))}
                            </time>
                            <span>
                              {t(
                                entry.actor_id === actor
                                  ? "subscriptionHistory.you"
                                  : "subscriptionHistory.unknownActor",
                              )}
                            </span>
                            <span>
                              {entry.node_count === null
                                ? t("subscriptionHistory.unknownNodes")
                                : t("subscriptionHistory.nodes", {
                                    count: entry.node_count,
                                  })}
                            </span>
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="border-border justify-self-start"
                            onClick={(event) => {
                              previewTrigger.current = event.currentTarget;
                              setPreviewId(entry.id);
                            }}
                          >
                            {t("historyPreview.open")}
                          </Button>
                          <CollapsibleTrigger asChild>
                            <Button type="button" variant="ghost" size="sm">
                              {t("subscriptionHistory.details")}
                              <ChevronDown
                                className="size-4"
                                aria-hidden="true"
                              />
                            </Button>
                          </CollapsibleTrigger>
                        </div>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {entry.node_changes
                          ? t(
                              "subscriptionHistory.changes",
                              Object.fromEntries(
                                Object.entries(entry.node_changes).map(
                                  ([key, value]) => [
                                    key,
                                    new Intl.NumberFormat(i18n.language).format(
                                      value,
                                    ),
                                  ],
                                ),
                              ),
                            )
                          : t(
                              entry.action === "created"
                                ? "subscriptionHistory.firstOutput"
                                : "subscriptionHistory.unknownChanges",
                            )}
                      </p>
                      <CollapsibleContent className="flex flex-col gap-2 text-sm text-muted-foreground">
                        <p>{t("subscriptionHistory.changesHint")}</p>
                        <p>
                          {t("subscriptionHistory.revision", {
                            revision: entry.revision,
                          })}
                        </p>
                        <p>
                          {t(
                            entry.action === "baseline"
                              ? "subscriptionHistory.baselineHint"
                              : "subscriptionHistory.savedHint",
                          )}
                        </p>
                      </CollapsibleContent>
                    </Collapsible>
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
        <HistoryPreview
          id={id}
          historyId={previewId ?? ""}
          open={previewId !== null && !denied}
          onOpenChange={(open) => {
            if (!open) setPreviewId(null);
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (previewTrigger.current?.isConnected && !query.isError)
              previewTrigger.current.focus();
            else historyRegion.current?.focus();
          }}
        />
      </section>
      <SubscriptionGenerations id={id} />
      <SubscriptionFailures id={id} />
      <SubscriptionSourceUpdates id={id} />
    </div>
  );
}
