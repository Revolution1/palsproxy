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
import { Input } from "../../components/ui/input";
import { Badge } from "../../components/ui/badge";
import { Label } from "../../components/ui/label";
import { CheckField } from "../../components/fields";
import { HelpTip } from "../../components/help-tip";
import { Tabs, TabsList, TabsTrigger } from "../../components/ui/tabs";
import { Button } from "../../components/ui/button";
import { SourceSyncStatus, isSyncing } from "../source-library/sync-status";
import { InlineSourceCreator } from "./inline-source-creator";
export function SourcePicker({
  onCreated,
  selected,
  toggle,
  disabled,
}: {
  selected: string[];
  onCreated: (sourceId: string) => void;
  toggle: (id: string) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation(),
    [cursor, setCursor] = useState(""),
    [view, setView] = useState("all"),
    [search, setSearch] = useState("");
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
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold">
            {t("subscriptions.chooseSources")}
          </h2>
          <HelpTip label={t("subscriptions.chooseSources")}>
            {t("subscriptions.sourcesHint")}
          </HelpTip>
        </div>
      </InlineSourceCreator>
      <div className="grid gap-1 text-sm text-muted-foreground" role="status">
        <p>
          {t("sourceSelection.count", {
            count: selected.length,
            limit: subscriptionSourceLimit,
          })}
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
      <Tabs
        value={view}
        onValueChange={(value) => {
          setView(value);
          setCursor("");
        }}
      >
        <TabsList className="max-w-full justify-start">
          {["all", "mine", "friends"].map((value) => (
            <TabsTrigger key={value} value={value}>
              {t("sourceLibrary." + value)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <Input
        aria-label={t("sourceLibrary.search")}
        placeholder={t("sourceLibrary.search")}
        value={search}
        maxLength={80}
        disabled={disabled}
        onChange={(event) => {
          setSearch(event.target.value);
          setCursor("");
        }}
      />
      <QueryView query={query}>
        <div className="grid gap-3">
          {query.data?.items
            .filter((s) => s.status === "active")
            .map((s) => (
              <div
                key={s.id}
                className={
                  "source-choice " + (selected.includes(s.id) ? "selected" : "")
                }
              >
                <Label className="flex min-w-0 flex-1 items-center gap-3">
                  <CheckField
                    checked={selected.includes(s.id)}
                    disabled={
                      disabled ||
                      (!selected.includes(s.id) &&
                        (s.nodes.length === 0 ||
                          s.distribution_paused ||
                          selected.length >= subscriptionSourceLimit))
                    }
                    onChange={() => toggle(s.id)}
                  />
                  <span className="min-w-0 flex-1">
                    <strong className="block break-words">{s.name}</strong>
                    <small className="block text-muted-foreground">
                      {t("subscriptions.nodeCount", { count: s.nodes.length })}
                      {s.owner_name ? " · " + s.owner_name : ""}
                    </small>
                  </span>
                  <Badge variant="outline">
                    {t(
                      s.distribution_paused
                        ? "sourceLifecycle.distributionPaused"
                        : s.nodes.length
                          ? "sources.active"
                          : "sourceLibrary.noNodes",
                    )}
                  </Badge>
                </Label>
                {s.kind === "subscription_url" && s.nodes.length === 0 && (
                  <div className="grid gap-2">
                    <SourceSyncStatus source={s} compact />
                    {s.owner_id === actor && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={
                          disabled ||
                          refresh.isPending ||
                          isSyncing(s) ||
                          s.refresh_paused
                        }
                        onClick={() =>
                          refresh.mutate({
                            path: `/sources/${s.id}/refresh`,
                            revision: s.revision,
                          })
                        }
                      >
                        {t("sourceSync.retry")}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ))}
          {!query.data?.items.length && <p>{t("subscriptions.noSources")}</p>}
        </div>
        <Feedback error={refresh.error} pending={refresh.isPending} />
        <Pager
          cursor={cursor}
          next={query.data?.next_cursor}
          onChange={setCursor}
        />
      </QueryView>
    </section>
  );
}
