import { AgentVersion } from "./agent-version";
import { useTranslation } from "react-i18next";
import {
  agentLogLimit,
  machineConnectionState,
  type Machine,
} from "@palsproxy/contracts";
import { Badge } from "../../components/ui/badge";
import { siteDateTimeFormat } from "../../i18n";
import { AgentCommand } from "./lifecycle";

export function AgentLogs({
  machine,
  now,
  statusText,
}: {
  machine: Machine;
  now: number;
  statusText?: string;
}) {
  const { t, i18n } = useTranslation();
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "medium",
  });
  const number = new Intl.NumberFormat(i18n.language, { useGrouping: false });
  const state = machineConnectionState(machine, now);
  // These two releases shipped a separate launcher that cannot switch
  // the systemd unit via a normal heartbeat update.
  const migrate = /^0\.1\.0-rc\.[12]$/.test(machine.heartbeat?.agent_version ?? "");
  const logs = machine.heartbeat?.logs ?? [];
  const empty =
    state === "pending" || state === "revoked"
      ? state
      : machine.heartbeat
        ? "unsupported"
        : "waiting";
  return (
    <section
      className="panel flex min-w-0 flex-col gap-4"
      aria-label={t("agentLogs.title")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>{t("agentLogs.title")}</h2>
        {machine.last_received_at && (
          <span className="text-sm text-muted-foreground tabular-nums">
            {t("machines.last")} ·{" "}
            {date.format(new Date(machine.last_received_at))}
          </span>
        )}
      </div>
      {machine.heartbeat && <AgentVersion heartbeat={machine.heartbeat} />}
      {logs.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {t("agentLogs.hint", { limit: number.format(agentLogLimit) })}
        </p>
      )}
      {state === "connected" &&
        machine.heartbeat &&
        (!machine.heartbeat.auto_update || migrate) && (
          <AgentCommand
            id={machine.id}
            update={machine.heartbeat.auto_update ? "migrate" : "enable"}
          />
        )}
      {logs.length === 0 ? (
        <p className="rounded-lg bg-muted p-4 text-sm">
          {t("agentLogs." + empty)}
        </p>
      ) : (
        <>
          {(statusText || state !== "connected") && (
            <p className="text-sm text-warning" role="status">
              {statusText ?? t("machines." + state)} · {t("agentLogs.snapshot")}
            </p>
          )}
          <ol className="divide-y border-t text-sm">
            {[...logs].reverse().map((entry, index) => {
              const level =
                entry.code.endsWith("_failed") ||
                entry.code === "update_rolled_back"
                  ? "error"
                  : entry.code.endsWith("_retry")
                    ? "warning"
                    : "info";
              return (
                <li
                  key={index}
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
        </>
      )}
    </section>
  );
}
