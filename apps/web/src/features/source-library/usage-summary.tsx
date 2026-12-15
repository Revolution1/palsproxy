import { useContext } from "react";
import { ActorContext } from "../circle/hooks";
import { useTranslation } from "react-i18next";
import type { SourceUsageResponse } from "@palsproxy/contracts";
import { Alert, AlertDescription, AlertTitle } from "../../components/ui/alert";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { ChevronDown } from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";
import { HelpTip } from "../../components/help-tip";
import { formatNumber, formatDate } from "../../i18n";

export function SourceUsageSummary({ data }: { data: SourceUsageResponse }) {
  const { t } = useTranslation(),
    { summary, budget } = data;
  const actor = useContext(ActorContext);
  const own = data.items.find((member) => member.member_id === actor);
  return (
    <div className="grid gap-4">
      <p className="text-sm">
        {t("libraryUX.usage", {
          bound: formatNumber(summary.bound_members),
          distributed: formatNumber(summary.distributed_members),
        })}
        {own && (
          <>
            {" "}
            {t("libraryUX.ownUsage", {
              count: own.active_subscriptions + own.paused_subscriptions,
            })}
          </>
        )}
      </p>
      <Collapsible
        key={budget?.capacity}
        className="grid gap-2"
        defaultOpen={
          budget?.capacity === "full" || budget?.capacity === "index_pending"
        }
      >
        <CollapsibleTrigger asChild>
          <Button
            variant="outline"
            className="group h-auto w-fit max-w-full whitespace-normal py-2"
          >
            {t("libraryUX.metrics")} ·{" "}
            {t("sourceUsage.capacity." + (budget?.capacity ?? "managed"))}
            <ChevronDown
              aria-hidden
              className="group-data-[state=open]:rotate-180"
            />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="grid gap-3">
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {(
              [
                "total_members",
                "bound_members",
                "distributed_members",
                "bound_never_distributed_members",
              ] as const
            ).map((key) => (
              <div key={key} className="rounded-lg border p-4 min-w-0">
                <dt className="flex items-center gap-1 text-sm text-muted-foreground">
                  {t("sourceUsage." + key)}
                  <HelpTip label={t("sourceUsage." + key)}>
                    {t("sourceUsage." + key + "Hint")}
                  </HelpTip>
                </dt>
                <dd className="mt-2 text-2xl font-semibold tabular-nums">
                  {formatNumber(summary[key])}
                </dd>
              </div>
            ))}
          </dl>
          <section
            className="rounded-lg border p-4 grid gap-3"
            aria-label={t("sourceUsage.budget")}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium">{t("sourceUsage.budget")}</h3>
              <Badge variant="outline">
                {t("sourceUsage.capacity." + (budget?.capacity ?? "managed"))}
              </Badge>
            </div>
            {budget ? (
              <>
                <p className="text-xl font-semibold tabular-nums">
                  {budget.capacity === "index_pending"
                    ? t("sourceUsage.partialCount", {
                        value: formatNumber(budget.active_ip_count),
                      })
                    : budget.enabled
                      ? t("sourceUsage.ipCount", {
                          value: formatNumber(budget.active_ip_count),
                          limit: formatNumber(budget.max_unique_ips),
                        })
                      : t("sourceUsage.ipCountOff", {
                          count: budget.active_ip_count,
                          value: formatNumber(budget.active_ip_count),
                        })}
                </p>
                <p className="hint">
                  {t("sourceUsage.window", {
                    duration: t(
                      budget.window_seconds % 3600 === 0
                        ? "distribution.hours"
                        : "distribution.minutes",
                      {
                        value: formatNumber(
                          budget.window_seconds /
                            (budget.window_seconds % 3600 === 0 ? 3600 : 60),
                        ),
                      },
                    ),
                    from: formatDate(budget.window_start),
                    to: formatDate(budget.observed_at),
                  })}
                </p>
                <p className="hint">{t("sourceUsage.budgetBoundary")}</p>
                {budget.capacity === "full" && (
                  <p role="status" className="text-sm">
                    {t("sourceUsage.fullHint")}
                  </p>
                )}
                {budget.capacity === "index_pending" && (
                  <p role="status" className="text-sm">
                    {t("distribution.indexPending")}
                  </p>
                )}
              </>
            ) : (
              <p className="hint">{t("sourceUsage.managedBudget")}</p>
            )}
          </section>
          <p className="hint">{t("usage.history")}</p>
          <p className="hint">{t("usage.hint")}</p>
        </CollapsibleContent>
      </Collapsible>
      {(summary.source_status === "archived" ||
        summary.distribution_paused ||
        summary.node_count === 0 ||
        summary.node_count === null ||
        (summary.visibility === "private" && summary.total_members > 1)) && (
        <Alert role="status">
          <AlertTitle className="line-clamp-none">
            {t("sourceUsage.sourceState")}
          </AlertTitle>
          <AlertDescription className="grid gap-2">
            {summary.source_status === "archived" && (
              <p>{t("sourceUsage.reasons.source_archived")}</p>
            )}
            {summary.distribution_paused && (
              <p>{t("sourceUsage.reasons.distribution_paused")}</p>
            )}
            {summary.node_count === 0 && <p>{t("sourceUsage.emptyNodes")}</p>}
            {summary.node_count === null && (
              <p>{t("sourceUsage.unknownNodes")}</p>
            )}
            {summary.visibility === "private" && (
              <p>{t("sourceUsage.privateHint")}</p>
            )}
          </AlertDescription>
        </Alert>
      )}
      {summary.bound_members > 0 && summary.distributed_members === 0 && (
        <Alert role="status">
          <AlertTitle className="line-clamp-none">
            {t("sourceUsage.boundNoDownloads")}
          </AlertTitle>
          <AlertDescription>
            {t("sourceUsage.boundNoDownloadsHint")}
          </AlertDescription>
        </Alert>
      )}
      {summary.bound_members === 0 && summary.distributed_members > 0 && (
        <p className="hint">{t("sourceUsage.historyOnly")}</p>
      )}
    </div>
  );
}
