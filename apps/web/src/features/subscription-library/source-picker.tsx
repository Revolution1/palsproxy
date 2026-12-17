import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  sourcesResponseSchema,
  okSchema,
  subscriptionSourceLimit,
} from "@palsproxy/contracts";
import {
  ActorContext,
  useCircleCommand,
  useCircleQuery,
} from "../circle/hooks";
import { QueryView, Pager, Feedback } from "../circle/common";
import { SourceFilters } from "../source-library/source-filters";
import { Availability, sourceState } from "../source-library/availability";
import { Label } from "../../components/ui/label";
import { CheckField } from "../../components/fields";
import { HelpTip } from "../../components/help-tip";
import { Button } from "../../components/ui/button";
import { isSyncing } from "../source-library/sync-status";
import { InlineSourceCreator } from "./inline-source-creator";
import { Layers, Network, RefreshCw, Route } from "lucide-react";
export function SourcePicker({
  onCreated,
  selected,
  affected,
  toggle,
  disabled,
}: {
  selected: string[];
  affected?: Map<string, Set<string>>;
  onCreated: (sourceId: string) => void;
  toggle: (id: string) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation(),
    [cursor, setCursor] = useState(""),
    [view, setView] = useState("all"),
    [search, setSearch] = useState("");
  const filtered = view !== "all" || !!search;
  const actor = useContext(ActorContext);
  const refresh = useCircleCommand(okSchema);
  const query = useCircleQuery(
    "/sources?" +
      new URLSearchParams({
        view,
        status: "active",
        ...(search ? { q: search } : {}),
      }),
    sourcesResponseSchema,
    cursor,
    (data) => data?.items.some(isSyncing) ?? false,
  );
  return (
    <section
      className="grid min-w-0 gap-4"
      aria-label={t("subscriptions.chooseSources")}
    >
      <InlineSourceCreator
        disabled={disabled}
        selectionFull={selected.length >= subscriptionSourceLimit}
        onReady={onCreated}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex items-center gap-2">
            <Layers aria-hidden="true" className="size-4 text-info" />
            <h2 className="text-base font-semibold">
              {t("subscriptions.chooseSources")}
            </h2>
            <HelpTip label={t("subscriptions.chooseSources")}>
              {t("subscriptions.sourcesHint")}
            </HelpTip>
          </div>
          <div
            className="grid gap-1 text-sm text-muted-foreground"
            role="status"
          >
            <p>
              <span className={selected.length ? "text-info" : undefined}>
                {t("sourceSelection.count", {
                  count: selected.length,
                  limit: subscriptionSourceLimit,
                })}
              </span>
            </p>
            {selected.length >= subscriptionSourceLimit && (
              <p>
                {t(
                  selected.length > subscriptionSourceLimit
                    ? "sourceSelection.over"
                    : "sourceSelection.full",
                  { limit: subscriptionSourceLimit },
                )}
              </p>
            )}
          </div>
        </div>
      </InlineSourceCreator>
      <p className="text-sm text-muted-foreground">
        {t("listFilters.selectionHint")}
      </p>
      <SourceFilters
        view={view}
        name={search}
        disabled={disabled}
        onView={(value) => {
          setView(value);
          setCursor("");
        }}
        onName={(value) => {
          setSearch(value);
          setCursor("");
        }}
        onClear={
          filtered
            ? () => {
                setSearch("");
                setView("all");
                setCursor("");
              }
            : undefined
        }
      />
      <QueryView query={query}>
        <div className="grid min-w-0 divide-y rounded-lg border">
          {query.data?.items
            .filter((s) => s.status === "active")
            .map((s) => {
              const { usable } = sourceState(s);
              return (
                <div
                  key={s.id}
                  className={
                    "source-choice flex-wrap! items-center! rounded-none! border-0! px-3! py-2! " +
                    (selected.includes(s.id)
                      ? "selected border-info! bg-info-soft!"
                      : "")
                  }
                >
                  <Label className="flex min-w-0 flex-1 items-center gap-3">
                    <CheckField
                      checked={selected.includes(s.id)}
                      disabled={
                        disabled ||
                        (!selected.includes(s.id) &&
                          (!usable ||
                            selected.length >= subscriptionSourceLimit))
                      }
                      onChange={() => toggle(s.id)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm font-semibold">
                        {s.name}
                      </span>
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        <Network
                          aria-hidden="true"
                          className="size-3 text-info"
                        />
                        {t("subscriptions.nodeCount", {
                          count: s.nodes.length,
                        })}
                        {s.owner_name ? " · " + s.owner_name : ""}
                      </span>
                      {affected?.has(s.id) && (
                        <span className="mt-1 block text-xs text-muted-foreground [overflow-wrap:anywhere]">
                          {t("draftEditor.impact", {
                            names: [...affected.get(s.id)!].join(" / "),
                          })}
                        </span>
                      )}
                      {!!s.purposes?.length && (
                        <span className="mt-1 flex items-start gap-1 text-xs text-purpose">
                          <Route
                            aria-hidden="true"
                            className="mt-0.5 size-3 shrink-0"
                          />
                          <span className="break-words">
                            {s.purposes
                              .map((purpose) => purpose.name)
                              .join(" · ")}
                          </span>
                        </span>
                      )}
                    </span>
                    <Availability source={s} />
                  </Label>
                  {s.kind === "subscription_url" && s.nodes.length === 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      {s.owner_id === actor && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={
                            disabled ||
                            refresh.isPending ||
                            s.remote?.sync?.state === "running" ||
                            s.refresh_paused
                          }
                          onClick={() =>
                            refresh.mutate({
                              path: `/sources/${s.id}/refresh`,
                              revision: s.revision,
                            })
                          }
                        >
                          <RefreshCw aria-hidden="true" />
                          {t("sourceSync.retry")}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          {!query.data?.items.length && (
            <p
              role="status"
              className="col-span-full text-sm text-muted-foreground"
            >
              {t(
                filtered ? "listFilters.noSources" : "subscriptions.noSources",
              )}
            </p>
          )}
        </div>
        <Feedback error={refresh.error} pending={refresh.isPending} />
        {(cursor || query.data?.next_cursor) && (
          <Pager
            cursor={cursor}
            next={query.data?.next_cursor}
            onChange={setCursor}
          />
        )}
      </QueryView>
    </section>
  );
}
