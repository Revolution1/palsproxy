import { useTranslation } from "react-i18next";
import type { SourceUsageBatchResponse } from "@palsproxy/contracts";
import { formatDate, formatNumber } from "../../i18n";
import { HelpTip } from "../../components/help-tip";
import { Badge } from "../../components/ui/badge";

export function ShareOverview({
  data,
  observedAt,
}: {
  data: SourceUsageBatchResponse["items"][number];
  observedAt: number;
}) {
  const { t } = useTranslation();
  const { summary, budget } = data;
  return (
    <div className="grid gap-3">
      <dl className="m-0! grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="min-w-0 grid gap-1">
          <dt className="flex items-center gap-1 text-sm text-muted-foreground">
            {t("sourceUsage.bound_members")}
            <HelpTip label={t("sourceUsage.bound_members")}>
              {t("sourceUsage.bound_membersHint")}
            </HelpTip>
          </dt>
          <dd className="m-0! text-lg font-semibold tabular-nums">
            {formatNumber(summary.bound_members)}
          </dd>
        </div>
        <div className="min-w-0 grid gap-1">
          <dt className="flex items-center gap-1 text-sm text-muted-foreground">
            {t("shareOverview.last")}
            <HelpTip label={t("shareOverview.last")}>
              {t("shareOverview.lastHint")}
            </HelpTip>
          </dt>
          <dd className="m-0! text-sm">
            {summary.last_distributed_at === null
              ? t("shareOverview.never")
              : formatDate(summary.last_distributed_at)}
          </dd>
        </div>
        <div className="min-w-0 grid gap-1">
          <dt className="text-sm text-muted-foreground">
            {t("shareOverview.limit")}
          </dt>
          <dd className="m-0!">
            <Badge variant="outline">
              {t("sourceUsage.capacity." + (budget?.capacity ?? "managed"))}
            </Badge>
          </dd>
        </div>
        <div className="min-w-0 grid gap-1">
          <dt className="flex items-center gap-1 text-sm text-muted-foreground">
            {t("sourceUsage.budget")}
            <HelpTip label={t("sourceUsage.budget")}>
              {t("sourceUsage.budgetBoundary")}
            </HelpTip>
          </dt>
          <dd className="m-0! text-sm tabular-nums">
            {!budget
              ? t("sourceUsage.managedBudget")
              : budget.capacity === "index_pending"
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
          </dd>
        </div>
      </dl>
      <p className="m-0! text-xs text-muted-foreground">
        {t("sourceUsage.observed", { time: formatDate(observedAt) })}
        {budget &&
          " · " +
            t("shareOverview.window", {
              hours: formatNumber(budget.window_seconds / 3600),
              time: formatDate(budget.observed_at),
            })}
      </p>
    </div>
  );
}
