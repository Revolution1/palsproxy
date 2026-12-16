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
    <section>
      <MonitoringRangeControls
        title={t("resources.history")}
        hint={t("resources.historyHint")}
        scope={
          <span className="text-sm text-muted-foreground">
            {t("monitorView.host")}
          </span>
        }
        range={range}
        busy={query.isFetching}
      />
      <QueryView query={query}>
        {query.isError ? null : query.data?.points.length ? (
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
