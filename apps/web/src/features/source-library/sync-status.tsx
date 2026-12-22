import { useTranslation } from "react-i18next";
import {
  CircleAlert,
  CircleCheck,
  CircleHelp,
  CircleSlash,
  Clock3,
  RefreshCw,
} from "lucide-react";
import type { Source } from "@palsproxy/contracts";
import { Badge } from "../../components/ui/badge";
import { HelpTip } from "../../components/help-tip";
import { formatDate, formatErrorCode } from "../../i18n";

export const isSyncing = (source: Source | undefined) =>
  source?.remote?.sync?.state === "queued" ||
  source?.remote?.sync?.state === "running";

export function syncPollInterval(source: Source | undefined): number | false {
  if (!isSyncing(source)) return false;
  const eligible = source?.remote?.sync?.eligible_at;
  return eligible
    ? Math.min(30000, Math.max(2000, eligible * 1000 - Date.now()))
    : 2000;
}

export function SourceSyncStatus({
  source,
  compact = false,
  refreshing = false,
}: {
  source: Source;
  compact?: boolean;
  refreshing?: boolean;
}) {
  const { t } = useTranslation(),
    remote = source.remote;
  if (!remote) return null;
  const state = refreshing ? "running" : remote.sync?.state;
  const waiting =
    state === "queued" &&
    !!remote.sync?.eligible_at &&
    remote.sync.eligible_at * 1000 > Date.now();
  const status = waiting
    ? "waiting"
    : (state ??
      (remote.last_error
        ? "failed"
        : remote.last_success_at === null
          ? "never"
          : "succeeded"));
  const StatusIcon = {
    succeeded: CircleCheck,
    failed: CircleAlert,
    queued: Clock3,
    running: RefreshCw,
    waiting: Clock3,
    cancelled: CircleSlash,
    never: CircleHelp,
  }[status];
  return (
    <div className="grid gap-2 text-sm" aria-live="polite">
      <div className="flex flex-wrap items-center gap-2">
        <Badge
          variant={
            status === "succeeded"
              ? "success"
              : status === "failed"
                ? "error"
                : status === "cancelled"
                  ? "warning"
                  : status === "queued" ||
                      status === "running" ||
                      status === "waiting"
                    ? "info"
                    : "outline"
          }
        >
          <StatusIcon
            aria-hidden="true"
            className={
              status === "running" ? "motion-safe:animate-spin" : undefined
            }
          />
          {t("sourceSync." + status)}
        </Badge>
        {remote.refresh_route === "cn" && (
          <Badge variant="outline" title={t("egress.routeHint")}>{t("egress.cn")}</Badge>
        )}
        {!compact && (
          <HelpTip label={t("sourceSync.help")}>{t("sourceSync.hint")}</HelpTip>
        )}
      </div>
      {waiting && remote.sync?.eligible_at ? (
        <p role="status">
          {t("sourceSync.waitUntil", {
            date: formatDate(remote.sync.eligible_at),
          })}
        </p>
      ) : null}
      <p className="text-muted-foreground">
        {remote.last_success_at === null
          ? t("sourceSync.noSnapshot")
          : t("sources.refreshedAt", {
              date: formatDate(remote.last_success_at),
            })}
      </p>
      {!compact && (
        <p className="text-muted-foreground">
          {t(remote.format ? "sourceImport.summary" : "sourceImport.requested", {
            requested: t("sourceImport.formats." + remote.input_format),
            detected: remote.format && t("sourceImport.formats." + remote.format),
          })}
        </p>
      )}
      {!compact && !isSyncing(source) && state === "cancelled" && (
        <p role="status">{t("sourceSync.cancelledHint")}</p>
      )}
      {!compact && remote.last_error && (
        <p className={`flex items-start gap-2 ${status === "failed" ? "text-error" : "text-warning"}`}>
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            {status === "failed"
              ? formatErrorCode(remote.last_error)
              : t("sourceSync.lastAttempt", { reason: formatErrorCode(remote.last_error) })}
            {remote.last_success_at !== null && <> {t("sourceSync.stale")}</>}
          </span>
        </p>
      )}
    </div>
  );
}
