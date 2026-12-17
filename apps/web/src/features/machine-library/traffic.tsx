import {
  MonitoringRangeControls,
  useMonitoringRange,
} from "./monitoring-range";
import { lazy, Suspense, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { machineTrafficSchema } from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { Skeleton } from "../../components/ui/common";
const Chart = lazy(() => import("./traffic-plot"));
export function TrafficWindow({
  machineId,
  nodeId,
  scope,
  compact = false,
}: {
  machineId: string;
  nodeId: string;
  scope?: ReactNode;
  compact?: boolean;
}) {
  const { t } = useTranslation(),
    range = useMonitoringRange(compact);
  const params = new URLSearchParams({
    node_id: nodeId,
    from: range.from,
    to: range.to,
  });
  const query = useCircleQuery(
    "/machines/" + machineId + "/traffic?" + params,
    machineTrafficSchema,
  );
  return (
    <>
      {!compact && (
        <MonitoringRangeControls
          title={t("machineTraffic.title")}
          hint={t("machineTraffic.hint")}
          scope={scope}
          range={range}
          busy={query.isFetching}
        />
      )}
      {!query.isError && query.data?.history_truncated && (
        <p role="status" className="text-sm text-muted-foreground">
          {t("storageRetention.truncated")}
        </p>
      )}
      <QueryView query={query}>
        {query.isError ? null : query.data?.points.length ? (
          <Suspense fallback={<Skeleton />}>
            <Chart
              compact={compact}
              key={query.data.from + query.data.to}
              data={query.data}
            />
          </Suspense>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("machineTraffic.empty")}
          </p>
        )}
      </QueryView>
    </>
  );
}
