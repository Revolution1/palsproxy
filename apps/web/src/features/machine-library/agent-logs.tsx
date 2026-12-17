import { AgentVersion } from "./agent-version";
import { useTranslation } from "react-i18next";
import {
  agentLogLimit,
  machineConnectionState,
  type Machine,
} from "@palsproxy/contracts";
import { AgentLogList } from "./agent-log-list";
import { AgentDiagnostics } from "./agent-diagnostics";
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
  const migrate = /^0\.1\.0-rc\.[12]$/.test(
    machine.heartbeat?.agent_version ?? "",
  );
  const logs = machine.heartbeat?.logs ?? [];
  const empty =
    state === "pending" || state === "revoked"
      ? state
      : machine.heartbeat
        ? "unsupported"
        : "waiting";
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {machine.enrollment_state === "paired" && (
        <AgentDiagnostics
          key={machine.id + machine.heartbeat?.boot_id}
          id={machine.id}
          connected={state === "connected"}
          version={machine.heartbeat?.agent_version}
        />
      )}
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
        {machine.heartbeat && <AgentVersion id={machine.id} heartbeat={machine.heartbeat} />}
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
                {statusText ?? t("machines." + state)} ·{" "}
                {t("agentLogs.snapshot")}
              </p>
            )}
            <AgentLogList logs={[...logs].reverse()} />
          </>
        )}
      </section>
    </div>
  );
}
