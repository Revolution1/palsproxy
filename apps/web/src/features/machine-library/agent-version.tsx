import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  rolloutStatusSchema,
  releaseVersionSchema,
  z,
  type Machine,
} from "@palsproxy/contracts";
import { api } from "../../lib/api";
import { siteDateTimeFormat } from "../../i18n";
import { Badge } from "../../components/ui/badge";
import { Skeleton } from "../../components/ui/skeleton";
import { bundledAgent } from "./install-command";

const manifest = z.object({
  version: releaseVersionSchema,
  channel: z.enum(["stable", "preview"]),
});

export function AgentVersion({
  heartbeat,
  id,
}: {
  id: string;
  heartbeat: NonNullable<Machine["heartbeat"]>;
}) {
  const { t, i18n } = useTranslation();
  const { data, isPending, isError } = useQuery({
    queryKey: ["agent-release"],
    queryFn: ({ signal }) =>
      api("/downloads/agent/release.json", manifest, { signal }),
    enabled: bundledAgent,
    staleTime: 15_000,
    refetchInterval: 30_000,
    retry: false,
  });
  const last = heartbeat.last_update;
  const inspect = !!(
    data &&
    heartbeat.auto_update &&
    (data.version !== heartbeat.agent_version || last?.code === "update_trial")
  );
  const rollout = useQuery({
    queryKey: ["agent-rollout", id, data?.version, heartbeat.boot_id],
    queryFn: ({ signal }) =>
      api("/api/v1/machines/" + id + "/rollout", rolloutStatusSchema, {
        signal,
      }),
    enabled: inspect,
    refetchInterval: 30_000,
    retry: false,
  });
  const status = rollout.data;
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "medium",
  });
  return (
    <div className="space-y-3 rounded-lg bg-muted/50 p-4 text-sm">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div className="flex flex-wrap gap-x-2">
          <span className="text-muted-foreground">{t("release.running")}</span>
          <span className="font-mono break-all">{heartbeat.agent_version}</span>
        </div>
        {bundledAgent && (
          <div className="flex flex-wrap gap-x-2">
            <span className="text-muted-foreground">{t("release.target")}</span>
            {isPending ? (
              <Skeleton className="h-5 w-24" />
            ) : isError ? (
              <span className="text-warning">{t("release.unknown")}</span>
            ) : (
              <span className="font-mono">{data?.version}</span>
            )}
          </div>
        )}
        <Badge variant="outline">
          {t(
            heartbeat.auto_update ? "agentLogs.automatic" : "agentLogs.manual",
          )}
        </Badge>
      </div>
      {inspect && !rollout.isPending && (
        <p
          role="status"
          className={
            status?.state === "paused"
              ? "text-warning"
              : "text-muted-foreground"
          }
        >
          {t("rollout." + (status?.reason ?? status?.state ?? "unavailable"))}
        </p>
      )}
      {heartbeat.auto_update && (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="text-muted-foreground">{t("release.last")}</span>
          {last ? (
            <>
              {last.version && (
                <span className="font-mono">{last.version}</span>
              )}
              <span
                className={
                  last.code === "update_rolled_back" ||
                  last.code === "update_stage_failed"
                    ? "text-destructive"
                    : ""
                }
              >
                {t("agentLogs.events." + last.code)}
                {last.code === "update_stage_failed" &&
                  last.detail &&
                  " " + t("rollout.failure." + last.detail)}
              </span>
              <time
                className="text-xs text-muted-foreground"
                dateTime={new Date(last.at * 1000).toISOString()}
              >
                {date.format(last.at * 1000)}
              </time>
            </>
          ) : (
            <span>{t("release.noUpdates")}</span>
          )}
        </div>
      )}
    </div>
  );
}
