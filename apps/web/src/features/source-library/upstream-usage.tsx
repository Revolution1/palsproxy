import { CalendarClock, Clock3, Gauge, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Source } from "@palsproxy/contracts";
import { siteDateTimeFormat } from "../../i18n";

import { formatBytes } from "../../lib/format-bytes";

export function UpstreamUsage({
  source,
  compact = false,
}: {
  source: Source;
  compact?: boolean;
}) {
  const { t, i18n } = useTranslation();
  if (source.kind !== "subscription_url" || (compact && !source.remote?.usage))
    return null;
  const remote = source.remote;
  const usage = remote?.usage;
  const sum =
    usage?.upload != null && usage.download != null
      ? usage.upload + usage.download
      : null;
  const used = sum !== null && Number.isSafeInteger(sum) ? sum : null;
  const total = usage?.total && usage.total > 0 ? usage.total : null;
  const remaining =
    used !== null && total !== null ? Math.max(0, total - used) : null;
  const percent =
    used !== null && total !== null
      ? Math.min(100, (used / total) * 100)
      : null;
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const stale =
    !!remote?.last_error ||
    (!!remote?.last_success_at &&
      Date.now() / 1000 - remote.last_success_at >
        (remote.refresh?.interval_seconds ?? 86400));
  const exhausted = remaining === 0;
  const expired = !!usage?.expire && usage.expire * 1000 <= Date.now();
  const warning = exhausted || expired;
  const when = (seconds: number) => date.format(new Date(seconds * 1000));
  const bytes = (value: number | null) =>
    value === null
      ? t("upstreamUsage.unknown")
      : formatBytes(value, i18n.language);
  if (compact && usage)
    return (
      <div className={warning ? "text-warning" : ""}>
        <p className="font-medium tabular-nums">
          {t("upstreamUsage.amount", {
            used: bytes(used),
            total: bytes(total),
          })}
        </p>
        <p>
          {t("upstreamUsage.expiry", {
            value: usage.expire
              ? when(usage.expire)
              : t("upstreamUsage.unknown"),
          })}
        </p>
        {stale && <p>{t("upstreamUsage.stale")}</p>}
        {warning && (
          <p>
            {t(exhausted ? "upstreamUsage.exhausted" : "upstreamUsage.expired")}
          </p>
        )}
      </div>
    );
  return (
    <div
      className={
        "grid min-w-0 gap-1.5 rounded-lg p-3 text-sm " +
        (warning ? "bg-warning-soft" : usage ? "bg-info-soft" : "bg-muted")
      }
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <Gauge
            aria-hidden="true"
            className={
              warning
                ? "size-4 text-warning"
                : usage
                  ? "size-4 text-info"
                  : "size-4"
            }
          />
          {t("upstreamUsage.title")}
        </p>
        {usage && (
          <strong
            className={
              "text-base font-semibold tabular-nums " +
              (warning ? "text-warning" : "text-info")
            }
          >
            {t("upstreamUsage.amount", {
              used: bytes(used),
              total: bytes(total),
            })}
          </strong>
        )}
      </div>
      {usage ? (
        <>
          {percent !== null && (
            <progress
              className={
                "h-2 w-full appearance-none overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-background [&::-webkit-progress-value]:rounded-full " +
                (warning
                  ? "[&::-webkit-progress-value]:bg-warning [&::-moz-progress-bar]:bg-warning"
                  : "[&::-webkit-progress-value]:bg-info [&::-moz-progress-bar]:bg-info")
              }
              max={100}
              value={percent}
              aria-label={t("upstreamUsage.title")}
            />
          )}
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-sm text-muted-foreground">
            {!compact && (
              <p>{t("upstreamUsage.remaining", { value: bytes(remaining) })}</p>
            )}
            <p className="flex items-center gap-1.5">
              <CalendarClock aria-hidden="true" className="size-3.5 shrink-0" />
              {t("upstreamUsage.expiry", {
                value: usage.expire
                  ? when(usage.expire)
                  : t("upstreamUsage.unknown"),
              })}
            </p>
          </div>
          {stale && (
            <p>
              <span className="inline-flex items-center gap-1.5 font-medium text-warning">
                <Clock3 aria-hidden="true" className="size-3.5" />
                {t("upstreamUsage.stale")}
              </span>
            </p>
          )}
          {warning && (
            <p>
              <span className="inline-flex items-center gap-1.5 font-medium text-warning">
                <TriangleAlert aria-hidden="true" className="size-3.5" />
                {t(
                  exhausted
                    ? "upstreamUsage.exhausted"
                    : "upstreamUsage.expired",
                )}
              </span>
            </p>
          )}
        </>
      ) : (
        <p className="text-muted-foreground">{t("upstreamUsage.unknown")}</p>
      )}
      {!compact && remote?.last_success_at != null && (
        <p className="text-xs text-muted-foreground">
          {t("upstreamUsage.readAt", { value: when(remote.last_success_at) })}
        </p>
      )}
    </div>
  );
}
