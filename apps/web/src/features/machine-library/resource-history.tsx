import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { resourceHistorySchema } from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { Skeleton } from "../../components/ui/common";
import {
  MonitoringRangeControls,
  useMonitoringRange,
} from "./monitoring-range";
const Plot = lazy(() => import("./resource-history-plot"));
export function ResourceHistory({ machineId }: { machineId: string }) {
  const { t } = useTranslation(),
    range = useMonitoringRange();
  const query = useCircleQuery(
    "/machines/" +
      machineId +
      "/resources/history?" +
      new URLSearchParams({ from: range.from, to: range.to }),
    resourceHistorySchema,
  );
  return (
    <section className="min-w-0 max-w-full space-y-3 mt-6 border-t pt-4">
      <h3>{t("resources.history")}</h3>
      <p className="text-sm text-muted-foreground">
        {t("resources.historyHint")}
      </p>
      <MonitoringRangeControls range={range} busy={query.isFetching} />
      <QueryView query={query}>
        {!query.isError && query.data?.points.length ? (
          <Suspense fallback={<Skeleton />}>
            <Plot key={range.from + range.to} data={query.data} />
          </Suspense>
        ) : (
          <p>{t("machineTraffic.empty")}</p>
        )}
      </QueryView>
    </section>
  );
}
