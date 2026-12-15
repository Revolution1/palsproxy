import { formatBytes } from "../../lib/format-bytes";
import { RefreshCw } from "lucide-react";
import {siteDateTimeFormat} from "../../i18n";
import { useTranslation } from "react-i18next";
import { machineFleetSchema } from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { Button } from "../../components/ui/button";
import { HelpTip } from "../../components/help-tip";
import { useMachineClock } from "./clock";
export function MachineFleetSummary() {
  const { t, i18n } = useTranslation(),
    query = useCircleQuery("/machines/summary", machineFleetSchema),
    now = Math.max(useMachineClock(), Date.now());
  const data = query.data,
    number = new Intl.NumberFormat(i18n.language),
    fresh =
      data &&
      now <= Date.parse(data.valid_until) &&
      now >= Date.parse(data.observed_at);
  return (
    <section
      className="panel mb-6 flex min-w-0 flex-col gap-4"
      aria-label={t("fleet.title")}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0! flex items-center gap-2 text-lg!">
          {t("fleet.title")}
          <HelpTip label={t("fleet.title")}>{t("fleet.hint")}</HelpTip>
        </h2>
        <Button
          variant="ghost"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw aria-hidden />
          {t("fleet.refreshSummary")}
        </Button>
      </div>
      <QueryView query={query}>
        {data && !query.isError && (
          <>
            <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4 [&>div]:rounded-lg [&>div]:bg-muted/50 [&>div]:p-3">
              <div>
                <dt className="text-sm text-muted-foreground">
                  {t("fleet.servers")}
                </dt>
                <dd className="mt-2 text-2xl! font-semibold">
                  {number.format(data.servers.total)}
                </dd>
                <dd className="mt-2 text-xs text-muted-foreground">
                  {fresh
                    ? t("fleet.connected", { count: data.servers.connected })
                    : t("fleet.expired")}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">
                  {t("fleet.nodes")}
                </dt>
                <dd className="mt-2 text-2xl! font-semibold">
                  {number.format(data.nodes.current)}
                </dd>
                <dd className="mt-2 text-xs text-muted-foreground">
                  {t("fleet.paused", { count: data.nodes.paused })}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">
                  {t("fleet.online")}
                </dt>
                <dd className="mt-2 text-2xl! font-semibold">
                  {fresh && data.presence.current_servers
                    ? number.format(data.presence.known_members)
                    : "—"}
                </dd>
                <dd className="mt-2 text-xs text-muted-foreground">
                  {fresh
                    ? t("fleet.coverage", {
                        current: data.presence.current_servers,
                        total: data.servers.total,
                      })
                    : t("fleet.expired")}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-sm text-muted-foreground">
                  {t("fleet.month")}
                </dt>
                <dd className="mt-2 break-all text-2xl! font-semibold">
                  {data.usage.month.batch_count
                    ? formatBytes(data.usage.month.total_bytes, i18n.language)
                    : "—"}
                </dd>
                <dd className="mt-2 text-xs text-muted-foreground">
                  {data.usage.month.batch_count
                    ? t("fleet.received")
                    : t("usageSummary.empty")}
                </dd>
              </div>
            </dl>
            <p className="m-0! text-xs text-muted-foreground">
              {t("fleet.asOf", {
                date: siteDateTimeFormat(i18n.language, {
                  dateStyle: "medium",
                  timeStyle: "medium",
                  timeZone: "UTC",
                }).format(new Date(data.observed_at)),
              })}
            </p>
          </>
        )}
      </QueryView>
    </section>
  );
}
