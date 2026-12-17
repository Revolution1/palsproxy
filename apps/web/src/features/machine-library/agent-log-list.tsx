import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { DiagnosticPage } from "@palsproxy/contracts";
import { Badge } from "../../components/ui/badge";
import { siteDateTimeFormat } from "../../i18n";

type Row = DiagnosticPage["items"][number];
type DisplayRow = Omit<Row, "id" | "count"> &
  Partial<Pick<Row, "id" | "count">>;
export function AgentLogList({
  logs,
  machineId,
}: {
  logs: DisplayRow[];
  machineId?: string;
}) {
  const { t, i18n } = useTranslation();
  const counts = new Intl.NumberFormat(i18n.language);
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "medium",
  });
  const number = new Intl.NumberFormat(i18n.language, { useGrouping: false });
  return (
    <ol className="divide-y border-t text-sm">
      {logs.map((entry, index) => {
        const level =
          entry.code.endsWith("_failed") ||
          entry.code === "update_rolled_back" ||
          entry.code === "events_dropped"
            ? "error"
            : entry.code.endsWith("_retry")
              ? "warning"
              : "info";
        return (
          <li
            key={entry.id ?? index}
            className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 py-3 sm:grid-cols-[13rem_5rem_1fr]"
          >
            <time
              className="text-muted-foreground tabular-nums"
              dateTime={new Date(entry.at * 1000).toISOString()}
            >
              {date.format(entry.at * 1000)}
            </time>
            <Badge
              variant={
                level === "error"
                  ? "destructive"
                  : level === "warning"
                    ? "warning"
                    : "secondary"
              }
            >
              {t("agentLogs." + level)}
            </Badge>
            <div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-1">
              <span>{t("agentLogs.events." + entry.code)}</span>
              {entry.reason && (
                <span className="text-muted-foreground">
                  {t("diagnostics.reasons." + entry.reason)}
                </span>
              )}
              {entry.protocol && entry.node_id && machineId && (
                <Link
                  className="text-xs underline underline-offset-4"
                  to={`/machines/${machineId}/nodes/${entry.node_id}?tab=connection`}
                >
                  {entry.protocol.toUpperCase()} · {entry.node_id.slice(0, 8)}
                </Link>
              )}
              {entry.count !== undefined &&
                (entry.count > 1 ||
                  entry.code === "connection_opened" ||
                  entry.code === "outbound_connected") && (
                  <span className="text-xs tabular-nums">
                    {t("diagnostics.count", {
                      total: counts.format(entry.count),
                    })}
                  </span>
                )}
              {entry.revision !== undefined && (
                <span className="text-xs text-muted-foreground">
                  {t("agentLogs.revision", {
                    revision: number.format(entry.revision),
                  })}
                </span>
              )}
              {entry.status !== undefined && (
                <code>HTTP {number.format(entry.status)}</code>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
