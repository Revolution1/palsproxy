import {siteDateTimeFormat} from "../../i18n";
import { useTranslation } from "react-i18next";
import { machineUsageSummarySchema } from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { Button } from "../../components/ui/button";
import { HelpTip } from "../../components/help-tip";
export function MachineUsageSummary({ machineId }: { machineId: string }) {
  const { t, i18n } = useTranslation();
  const query = useCircleQuery(
    `/machines/${machineId}/usage-summary`,
    machineUsageSummarySchema,
  );
  const number = new Intl.NumberFormat(i18n.language),
    date = siteDateTimeFormat(i18n.language, {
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
        <Button
          variant="ghost"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {t("machines.refresh")}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{t("usageSummary.hint")}</p>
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
                        ? number.format(BigInt(value.total_bytes)) + " B"
                        : "—"}
                    </dd>
                    <dd className="mt-2 text-xs text-muted-foreground">
                      {value.batch_count
                        ? t("usageSummary.directions", {
                            upload: number.format(BigInt(value.upload_bytes)),
                            download: number.format(
                              BigInt(value.download_bytes),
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
