import { useTranslation } from "react-i18next";
import type { Source } from "@palsproxy/contracts";
import { Badge } from "../../components/ui/badge";
import { HelpTip } from "../../components/help-tip";
import { formatDate, errorKey } from "../../i18n";

export const isSyncing = (source: Source | undefined) =>
  source?.remote?.sync?.state === "queued" ||
  source?.remote?.sync?.state === "running";

export function syncPollInterval(source: Source | undefined): number | false {
  if (!isSyncing(source)) return false;
  const eligible = source?.remote?.sync?.eligible_at;
  return eligible ? Math.min(30000, Math.max(2000, eligible * 1000 - Date.now())) : 2000;
}

export function SourceSyncStatus({
  source,
  compact = false,
}: {
  source: Source;
  compact?: boolean;
}) {
  const { t } = useTranslation(),
    remote = source.remote;
  if (!remote) return null;
  const state = remote.sync?.state;
  const waiting = !!remote.sync?.eligible_at && remote.sync.eligible_at * 1000 > Date.now();
  return (
    <div className="grid gap-2 text-sm" aria-live="polite">
      <div className="flex items-center gap-2">
        <Badge variant="outline">
          {t(
            waiting ? "sourceSync.waiting" : state
              ? `sourceSync.${state}`
              : remote.last_error
                ? "sourceSync.failed"
                : remote.last_success_at === null
                  ? "sourceSync.never"
                  : "sourceSync.succeeded",
          )}
        </Badge>
        {!compact && (
          <HelpTip label={t("sourceSync.help")}>{t("sourceSync.hint")}</HelpTip>
        )}
      </div>
      {waiting && remote.sync?.eligible_at ? <p role="status">{t("sourceSync.waitUntil", { date: formatDate(remote.sync.eligible_at) })}</p> : null}
      <p className="text-muted-foreground">
        {remote.last_success_at === null
          ? t("sourceSync.noSnapshot")
          : t("sources.refreshedAt", {
              date: formatDate(remote.last_success_at),
            })}
      </p>
      {!compact && <p className="text-muted-foreground">{t("sourceImport.summary", { requested: t("sourceImport.formats." + remote.input_format), detected: remote.format ? t("sourceImport.formats." + remote.format) : "—" })}</p>}
      {!compact && !isSyncing(source) && state === "cancelled" && <p role="status">{t("sourceSync.cancelledHint")}</p>}
      {!compact && !isSyncing(source) && remote.last_error && (
        <p role="status">
          {t(errorKey(remote.last_error))}{" "}
          {t(
            remote.last_success_at === null
              ? "sourceSync.retryFirst"
              : "sourceSync.stale",
          )}
        </p>
      )}
    </div>
  );
}
