import { useQueryClient } from "@tanstack/react-query";
import { siteDateTimeFormat } from "../../i18n";
import { SubscriptionGenerations } from "./history-generations";
import { SubscriptionSourceUpdates } from "./history-source-updates";
import { SubscriptionFailures } from "./history-failures";
import { HistoryPreview } from "./history-preview";
import { type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { subscriptionHistorySchema, type z } from "@palsproxy/contracts";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "../../components/ui/tabs";
import { ChevronDown, RefreshCw } from "lucide-react";
import { ActorContext, useCircleQuery } from "../circle/hooks";
import { Pager, QueryView, queryAccessDenied } from "../circle/common";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";

const sections = [
  ["history", "subscriptionHistory.title", "historyCursor"],
  ["generations", "subscriptionGeneration.title", "generationCursor"],
  ["failures", "detailTools.failures", "failureCursor"],
  ["source-updates", "detailTools.sync", "sourceUpdateCursor"],
  ["records", "subscriptionHistory.records"],
] as const;

export function SubscriptionHistory({
  id,
  summary,
  record,
}: {
  id: string;
  summary: ReactNode;
  record?: ReactNode;
}) {
  const { t } = useTranslation(),
    actor = useContext(ActorContext);
  const [search, setSearch] = useSearchParams(),
    cursor = search.get("historyCursor") ?? "";
  const items = sections.filter(([key]) => key !== "records" || record);
  const selected = search.get("historyView");
  const [view, , cursorKey] =
    items.find(([key]) => key === selected) ??
    items.find(
      ([key, , param]) =>
        (key === "generations" && search.has("generation")) ||
        (param && search.has(param)),
    ) ??
    sections[0];
  const switchView = (value: string) =>
    setSearch(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set("historyView", value);
        return next;
      },
      { replace: true },
    );
  const query = useCircleQuery(
    `/subscriptions/${id}/history`,
    subscriptionHistorySchema,
    cursor,
    undefined,
    { enabled: view === "history" },
  );
  const client = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    try {
      const next = new URLSearchParams(search);
      if (cursorKey) next.delete(cursorKey);
      if (view === "generations") next.delete("generation");
      next.set("historyView", view);
      if (next.toString() !== search.toString())
        setSearch(next, { replace: true });
      await client.invalidateQueries({
        queryKey: ["circle", actor, `/subscriptions/${id}/${view}`, ""],
      });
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
  return (
    <Tabs
      activationMode="manual"
      value={view}
      onValueChange={switchView}
      className="min-w-0 gap-3"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <TabsList
          aria-label={t("detail.history")}
          className="grid! h-auto! w-full grid-cols-2 sm:flex! sm:w-fit sm:flex-wrap"
        >
          {items.map(([key, label]) => (
            <TabsTrigger
              key={key}
              className="h-auto! min-w-0 last:odd:col-span-2 whitespace-normal! px-2! text-xs! sm:px-3! sm:text-sm!"
              value={key}
            >
              {t(label)}
            </TabsTrigger>
          ))}
        </TabsList>
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {summary}
          {view !== "records" && (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t("subscriptionHistory.refresh")}
              title={t("subscriptionHistory.refresh")}
              disabled={query.isFetching || refreshing}
              onClick={refresh}
            >
              <RefreshCw
                className={refreshing ? "motion-safe:animate-spin" : ""}
              />
            </Button>
          )}
        </div>
      </div>
      <TabsContent value="history">
        <section
          ref={historyRegion}
          tabIndex={-1}
          className="grid min-w-0 gap-3"
          aria-label={t("subscriptionHistory.title")}
        >
          <p className="text-xs leading-5 text-muted-foreground">
            {t("subscriptionHistory.hint")}
          </p>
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
                <SavedVersions
                  history={query.data}
                  onCompare={(entryId, button) => {
                    previewTrigger.current = button;
                    setPreviewId(entryId);
                  }}
                />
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
      </TabsContent>
      <TabsContent value="generations">
        <SubscriptionGenerations id={id} />
      </TabsContent>
      <TabsContent value="failures">
        <SubscriptionFailures id={id} />
      </TabsContent>
      <TabsContent value="source-updates">
        <SubscriptionSourceUpdates id={id} />
      </TabsContent>
      {record && <TabsContent value="records">{record}</TabsContent>}
    </Tabs>
  );
}

function SavedVersions({
  history,
  onCompare,
}: {
  history: z.infer<typeof subscriptionHistorySchema>;
  onCompare: (id: string, button: HTMLButtonElement) => void;
}) {
  const { t, i18n } = useTranslation();
  const actor = useContext(ActorContext);
  const number = new Intl.NumberFormat(i18n.language);
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <ul className="divide-y border-y">
      {history.items.map((entry) => (
        <li key={entry.id} className="py-3">
          <Collapsible className="@container grid gap-2 text-sm">
            <div className="grid min-w-0 items-center gap-x-4 gap-y-2 @min-[52rem]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
              <div className="grid gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">
                    {t(`subscriptionHistory.${entry.action}`)}
                  </span>
                  {entry.revision ===
                    history.current_configuration_revision && (
                    <Badge variant="secondary">
                      {t("subscriptionHistory.current")}
                    </Badge>
                  )}
                </div>
                <p className="flex flex-wrap gap-x-2 gap-y-1 text-xs text-muted-foreground">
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
                </p>
              </div>
              <div className="grid gap-1">
                <span>
                  {entry.node_count === null
                    ? t("subscriptionHistory.unknownNodes")
                    : t("subscriptionHistory.nodes", {
                        count: entry.node_count,
                      })}
                </span>
                <p className="text-xs text-muted-foreground">
                  {entry.node_changes
                    ? t(
                        "subscriptionHistory.changes",
                        Object.fromEntries(
                          Object.entries(entry.node_changes).map(
                            ([key, value]) => [key, number.format(value)],
                          ),
                        ),
                      )
                    : t(
                        entry.action === "created"
                          ? "subscriptionHistory.firstOutput"
                          : "subscriptionHistory.unknownChanges",
                      )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="border-border justify-self-start"
                  onClick={(event) => onCompare(entry.id, event.currentTarget)}
                >
                  {t("historyPreview.open")}
                </Button>
                <CollapsibleTrigger asChild>
                  <Button type="button" variant="ghost" size="sm">
                    {t("subscriptionHistory.details")}
                    <ChevronDown
                      className="size-4 [[aria-expanded=true]_&]:rotate-180"
                      aria-hidden="true"
                    />
                  </Button>
                </CollapsibleTrigger>
              </div>
            </div>
            <CollapsibleContent className="grid gap-1 rounded-md bg-muted/50 p-3 text-xs leading-5 text-muted-foreground">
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
  );
}
