import { siteDateTimeFormat } from "../../i18n";
import { HistoryDependencies } from "./history-dependencies";
import { HistoryRestoreAction } from "./history-restore-action";
import { HistorySources } from "./history-sources";
import { useContext, useState, useCallback, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  subscriptionRestorePreviewSchema,
  type SubscriptionInput,
} from "@palsproxy/contracts";
import { ActorContext } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { api } from "../../lib/api";
import { Button } from "../../components/ui/button";
import { Skeleton } from "../../components/ui/skeleton";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetClose,
} from "../../components/ui/sheet";
import { Alert, AlertTitle, AlertDescription } from "../../components/ui/alert";
import { SubscriptionChangeSummary } from "./change-summary";

export function HistoryPreview({
  id,
  historyId,
  open,
  onOpenChange,
  onCloseAutoFocus,
}: {
  id: string;
  historyId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const { t } = useTranslation();
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!open) setPending(false);
  }, [open]);
  return (
    <Sheet
      open={open}
      onOpenChange={(value) => {
        if (!pending) onOpenChange(value);
      }}
    >
      <SheetContent
        onCloseAutoFocus={onCloseAutoFocus}
        showCloseButton={false}
        className="w-full min-w-0 overflow-y-auto border-border p-5 sm:max-w-3xl"
      >
        <SheetHeader className="p-0">
          <div className="flex items-center justify-between gap-3">
            <SheetTitle>{t("historyPreview.open")}</SheetTitle>
            <SheetClose asChild>
              <Button type="button" variant="ghost" disabled={pending}>
                {t("configurationPreview.close")}
              </Button>
            </SheetClose>
          </div>
          <SheetDescription>{t("historyPreview.hint")}</SheetDescription>
        </SheetHeader>
        {open && (
          <HistoryPreviewContent
            id={id}
            historyId={historyId}
            onPending={setPending}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function Snapshot({
  input,
  title,
}: {
  input: SubscriptionInput;
  title: string;
}) {
  const { t, i18n } = useTranslation();
  return (
    <section className="grid min-w-0 content-start gap-3 rounded-lg border border-border p-4">
      <h3 className="font-semibold">{title}</h3>
      <p className="break-words text-sm">{input.name}</p>
      <HistorySources inputs={input.inputs} />
      {(["template", "script"] as const).map((kind) => {
        const binding = input[kind];
        return (
          <div key={kind} className="space-y-1 text-sm">
            <h4 className="font-medium">{t("historyPreview." + kind)}</h4>
            <p className="text-muted-foreground">
              {binding
                ? t("historyPreview.version", { version: binding.version })
                : t("historyPreview.none")}
            </p>
            {binding && (
              <>
                <p className="break-all text-xs text-muted-foreground">
                  {t("historyPreview.asset", { id: binding.recipe_id })}
                </p>
                <dl className="space-y-2">
                  {Object.entries(binding.params ?? {}).map(([key, value]) => (
                    <div key={key} className="min-w-0">
                      <dt className="break-all text-xs text-muted-foreground">
                        {key}
                      </dt>
                      <dd className="break-all">
                        {typeof value === "boolean"
                          ? t(
                              value
                                ? "historyPreview.true"
                                : "historyPreview.false",
                            )
                          : typeof value === "number"
                            ? new Intl.NumberFormat(i18n.language).format(value)
                            : value === ""
                              ? t("historyPreview.empty")
                              : value}
                      </dd>
                    </div>
                  ))}
                </dl>
                {!Object.keys(binding.params ?? {}).length && (
                  <p className="text-xs text-muted-foreground">
                    {t("historyPreview.defaults")}
                  </p>
                )}
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}

function HistoryPreviewContent({
  id,
  historyId,
  onPending,
}: {
  id: string;
  historyId: string;
  onPending: (value: boolean) => void;
}) {
  const { t, i18n } = useTranslation(),
    actor = useContext(ActorContext);
  const [restoreState, setRestoreState] = useState({
    pending: false,
    uncertain: false,
  });
  const [restored, setRestored] = useState<number | null>(null);
  const reportState = useCallback(
    (value: { pending: boolean; uncertain: boolean }) => {
      setRestoreState(value);
      onPending(value.pending);
    },
    [onPending],
  );
  const query = useQuery({
    queryKey: ["subscription-restore-preview", actor, id, historyId],
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    // A fresh preview replaces the confirmation token. Refresh is explicit so
    // reconnecting cannot discard a pending or unconfirmed restore request.
    refetchOnReconnect: false,
    queryFn: ({ signal }) =>
      api(
        `/api/v1/subscriptions/${id}/history/${historyId}/restore-preview`,
        subscriptionRestorePreviewSchema,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
          signal,
        },
      ),
  });
  const data = query.data;
  if (restored !== null)
    return (
      <Alert className="border-border" role="status">
        <AlertTitle>
          {t("historyRestore.success", { revision: restored })}
        </AlertTitle>
        <AlertDescription>{t("historyRestore.successHint")}</AlertDescription>
      </Alert>
    );
  return (
    <div className="grid min-w-0 gap-5">
      <Button
        type="button"
        variant="outline"
        className="justify-self-start border-border"
        disabled={
          query.isFetching || restoreState.pending || restoreState.uncertain
        }
        onClick={() => void query.refetch()}
      >
        {t("historyPreview.refresh")}
      </Button>
      <Feedback error={query.error} />
      {query.isFetching && <Skeleton className="h-64 w-full" />}
      {query.isSuccess && !query.isFetching && data && (
        <>
          <p className="text-xs text-muted-foreground">
            {t("historyPreview.revisions", {
              current: data.current_revision,
              historical: data.history_revision,
            })}{" "}
            ·{" "}
            {siteDateTimeFormat(i18n.language, {
              dateStyle: "medium",
              timeStyle: "short",
            }).format(new Date(data.generated_at))}
          </p>
          <Alert
            className="border-border"
            variant={
              data.validation.status === "blocked" ? "destructive" : "default"
            }
            role="status"
          >
            <AlertTitle className="line-clamp-none">
              {t(
                data.validation.status === "valid"
                  ? "historyPreview.valid"
                  : "historyPreview.blocked",
              )}
            </AlertTitle>
            <AlertDescription>
              {data.validation.status === "valid" ? (
                t("historyPreview.validHint", {
                  count: data.validation.node_count,
                })
              ) : (
                <>
                  <p>
                    {data.validation.code==="quota_ineligible"?t("errors.quota_ineligible"):t(
                      "historyPreview." +
                        (
                          {
                            subscription_required_source: "unavailable",
                            subscription_inputs_unavailable: "unavailable",
                            subscription_empty: "emptyOutput",
                            invalid_recipe_template: "invalidProcessing",
                            dependency_unavailable: "dependencyUnavailable",
                          } as const
                        )[data.validation.code],
                    )}
                  </p>
                  <HistoryDependencies issues={data.dependency_issues} />
                  <p>{t("historyPreview.blockedHint")}</p>
                </>
              )}
            </AlertDescription>
          </Alert>
          <SubscriptionChangeSummary
            saved={data.current}
            draft={data.historical}
            title={t("historyPreview.changes")}
            hint={t("historyPreview.changeHint")}
          />
          <div className="grid min-w-0 gap-4 sm:grid-cols-2">
            <Snapshot
              input={data.current}
              title={t("historyPreview.current")}
            />
            <Snapshot
              input={data.historical}
              title={t("historyPreview.historical")}
            />
          </div>
          {data.validation.status === "valid" &&
            data.preview_token &&
            data.expires_at && (
              <HistoryRestoreAction
                key={data.preview_token}
                preview={data}
                onState={reportState}
                onRestored={setRestored}
              />
            )}
        </>
      )}
    </div>
  );
}
