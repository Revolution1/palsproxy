import { Link, useSearchParams } from "react-router-dom";
import { formatBytes } from "../../lib/format-bytes";
import { siteDateTimeFormat } from "../../i18n";
import { useTranslation } from "react-i18next";
import { machineUsageSummarySchema } from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { Button } from "../../components/ui/button";
import { HelpTip } from "../../components/help-tip";
export function MachineUsageSummary({ machineId }: { machineId: string }) {
  const { t, i18n } = useTranslation();
  const [search] = useSearchParams();
  const target = new URLSearchParams(search);
  target.set("tab", "usage");
  const traffic = new URLSearchParams(target);
  traffic.set("tab", "monitoring");
  traffic.set("metric", "traffic");
  const query = useCircleQuery(
    `/machines/${machineId}/usage-summary`,
    machineUsageSummarySchema,
    "",
    () => 60_000,
    { refetchOnWindowFocus: "always" },
  );
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
  return (
    <section
      className="panel min-w-0 flex flex-col gap-4"
      aria-label={t("usageSummary.title")}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2">
          {t("usageSummary.title")}
          <HelpTip label={t("usageSummary.title")}>
            {t("usageSummary.hint")}
          </HelpTip>
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            className="text-sm text-info hover:underline"
            to={"?" + traffic}
          >
            {t("machineTraffic.title")}
          </Link>
          <Link className="text-sm text-info hover:underline" to={"?" + target}>
            {t("machineDetail.tabs.usage")}
          </Link>
          <Button
            variant="ghost"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {t("machines.refresh")}
          </Button>
        </div>
      </div>

      <QueryView query={query}>
        {query.data && !query.isError && (
          <>
            <dl className="grid gap-5 sm:grid-cols-2">
              {(["day", "month"] as const).map((key) => {
                const value = query.data![key];
                return (
                  <div key={key} className="min-w-0 rounded-lg border p-4">
                    <dt className="text-sm text-muted-foreground">
                      {t("usageSummary." + key)}
                    </dt>
                    <dd className="mt-2 break-all text-2xl font-semibold tabular-nums">
                      {value.batch_count
                        ? formatBytes(value.total_bytes, i18n.language)
                        : "—"}
                    </dd>
                    <dd className="mt-2 text-xs text-muted-foreground">
                      {value.batch_count
                        ? t("usageSummary.directions", {
                            upload: formatBytes(
                              value.upload_bytes,
                              i18n.language,
                            ),
                            download: formatBytes(
                              value.download_bytes,
                              i18n.language,
                            ),
                          })
                        : t("usageSummary.empty")}
                    </dd>
                  </div>
                );
              })}
            </dl>
            <p className="text-xs text-muted-foreground">
              {t("usageSummary.asOf", {
                date: date.format(new Date(query.data.observed_at)),
              })}
            </p>
          </>
        )}
      </QueryView>
    </section>
  );
}
