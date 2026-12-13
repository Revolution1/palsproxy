import { ChevronDown, RefreshCw } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../../components/ui/collapsible";
import { AdminMachineAttention } from "./admin-machine-attention";
import { AdminOperationAttention } from "./admin-operation-attention";
import { AdminSourceAttention } from "./admin-source-attention";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { adminOverviewSchema } from "@palsproxy/contracts";
import { useCircleQuery } from "./hooks";
import { QueryView, ExecutionIssue, queryAccessDenied } from "./common";
import { Button } from "../../components/ui/button";
import { HelpTip } from "../../components/help-tip";
import { formatDate, formatNumber } from "../../i18n";
const metrics = [
  "active_members",
  "suspended_members",
  "active_invitations",
  "sources",
  "subscriptions",
  "machines",
  "paired_machines",
  "sync_pending",
  "sync_failed_24h",
] as const;
export function AdminOverview() {
  const { t } = useTranslation();
  const query = useCircleQuery("/admin/overview", adminOverviewSchema);
  const data = queryAccessDenied(query) ? undefined : query.data;
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1>{t("adminOverview.title")}</h1>
          <p className="text-muted-foreground">{t("adminOverview.hint")}</p>
        </div>
        <Button
          variant="outline"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw aria-hidden />
          {t("adminOverview.refresh")}
        </Button>
      </header>
      <QueryView query={query}>
        {data && (
          <>
            <p className="text-sm text-muted-foreground">
              {t("adminOverview.sampled", {
                time: formatDate(data.sampled_at),
              })}
            </p>
          </>
        )}
      </QueryView>
      {data && (
        <div
          className={
            "grid items-start gap-6" +
            (data.source_attention ? " xl:grid-cols-2" : "")
          }
        >
          {data.source_attention && (
            <AdminSourceAttention summary={data.source_attention} />
          )}
          {data.operation_attention ? (
            <AdminOperationAttention summary={data.operation_attention} />
          ) : (
            <section className="rounded-lg border p-5 space-y-4">
              <h2>{t("adminOverview.recentFailures")}</h2>
              <p className="text-sm text-muted-foreground">
                {t("adminOverview.failureWindow")}
              </p>
              {data.recent_failures.length === 0 ? (
                <p>{t("adminOverview.noFailures")}</p>
              ) : (
                data.recent_failures.map((task) => (
                  <div
                    key={task.id}
                    className="flex flex-wrap items-center justify-between gap-3 border-t pt-4"
                  >
                    <div>
                      <strong>{task.source_name}</strong>
                      <p className="text-sm text-muted-foreground">
                        {task.owner_name} · {formatDate(task.finished_at)}
                      </p>
                      {task.error_code && (
                        <ExecutionIssue code={task.error_code} />
                      )}
                    </div>
                    <Button variant="outline" asChild>
                      <Link
                        to={"/admin/operations?kind=sync&task_id=" + task.id}
                      >
                        {t("adminOverview.inspectTask")}
                      </Link>
                    </Button>
                  </div>
                ))
              )}
            </section>
          )}
        </div>
      )}
      {data?.machine_attention && (
        <AdminMachineAttention summary={data.machine_attention} />
      )}
      <section className="panel space-y-3">
        <h2>{t("adminOverview.manage")}</h2>
        <div className="flex flex-wrap gap-3">
          {[
            ["/admin/users", "circle.memberAdmin"],
            ["/admin/invites", "circle.invitations"],
            ["/admin/groups", "circle.groups"],
            ["/admin/site", "circle.site"],
            ["/admin/audit", "adminAudit.title"],
            ["/admin/operations", "operations.title"],
          ].map(([path, label]) => (
            <Button key={path} variant="outline" asChild>
              <Link to={path}>{t(label)}</Link>
            </Button>
          ))}
        </div>
      </section>
      {data && (
        <Collapsible className="rounded-lg border p-4">
          <CollapsibleTrigger asChild>
            <Button variant="ghost" className="group flex w-full justify-between">
              {t("adminOverview.inventory")}
              <ChevronDown className="size-4 group-data-[state=open]:rotate-180" aria-hidden="true" />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-3">
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
              {metrics.map((metric) => (
                <section
                  key={metric}
                  className="rounded-lg border bg-card p-4 sm:p-5 space-y-3"
                >
                  <h2 className="text-sm! font-medium! text-muted-foreground">
                    {t("adminOverview." + metric)}
                    <HelpTip label={t("adminOverview." + metric)}>
                      {t("adminOverview.notes." + metric)}
                    </HelpTip>
                  </h2>
                  <strong className="block text-3xl font-semibold tabular-nums text-foreground">
                    {formatNumber(data![metric])}
                  </strong>
                </section>
              ))}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
