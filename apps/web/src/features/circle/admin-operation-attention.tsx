import { ListChecks } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { adminOverviewSchema, z } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { formatDate, formatNumber } from "../../i18n";
import { ExecutionIssue } from "./common";

type Summary = NonNullable<
  z.infer<typeof adminOverviewSchema>["operation_attention"]
>;
export function AdminOperationAttention({ summary }: { summary: Summary }) {
  const { t } = useTranslation();
  return (
    <section
      className="panel space-y-4"
      aria-label={t("adminOperationAttention.title")}
    >
      <h2 className="flex items-center gap-2">
        <ListChecks className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        {t("adminOperationAttention.title")}
      </h2>
      <p className="text-sm text-muted-foreground">
        {t("adminOperationAttention.window")}
      </p>
      <div className="flex flex-wrap gap-2">
        {(["sync", "generation", "script"] as const).map((kind) => (
          <Button key={kind} variant="outline" size="sm" asChild>
            <Link to={"/admin/operations?kind=" + kind + "&state=attention"}>
              {t("operations.kinds." + kind)} ·{" "}
              <span className={summary.counts[kind] > 0 ? "font-semibold text-warning" : undefined}>
                {formatNumber(summary.counts[kind])}
              </span>
            </Link>
          </Button>
        ))}
      </div>
      {summary.items.length ? (
        <ul className="m-0! list-none divide-y p-0!">
          {summary.items.map((task) => {
            const time = task.finished_at ?? task.started_at;
            return (
              <li
                key={task.kind + task.id}
                className="flex flex-wrap items-center justify-between gap-3 py-4"
              >
                <div className="min-w-0">
                  <strong className="break-words">
                    {task.name ?? t("operations.kinds." + task.kind)}
                  </strong>
                  <p className="text-sm text-muted-foreground">
                    {t("operations.kinds." + task.kind)} ·{" "}
                    {t("operations.states." + task.state)}
                    {time === null ? "" : " · " + formatDate(time)}
                  </p>
                  {task.error_code && <ExecutionIssue code={task.error_code} />}
                </div>
                <Button variant="outline" asChild>
                  <Link
                    to={
                      "/admin/operations?kind=" +
                      task.kind +
                      "&task_id=" +
                      task.id
                    }
                  >
                    {t("adminOverview.inspectTask")}
                  </Link>
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p>{t("adminOperationAttention.empty")}</p>
      )}
    </section>
  );
}
