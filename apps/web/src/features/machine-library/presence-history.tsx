import { lazy, Suspense, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { presenceHistorySchema } from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { Skeleton } from "../../components/ui/common";
import {
  MonitoringRangeControls,
  useMonitoringRange,
} from "./monitoring-range";
const Plot = lazy(() => import("./presence-history-plot"));
export function PresenceHistory({
  machineId,
  nodeId,
  scope,
}: {
  machineId: string;
  nodeId?: string;
  scope: ReactNode;
}) {
  const { t } = useTranslation(),
    range = useMonitoringRange();
  const params = new URLSearchParams({ from: range.from, to: range.to });
  if (nodeId) params.set("node_id", nodeId);
  const query = useCircleQuery(
    "/machines/" + machineId + "/presence/history?" + params,
    presenceHistorySchema,
  );
  return (
    <section>
      <MonitoringRangeControls
        title={t("presenceHistory.title")}
        hint={t("presenceHistory.hint")}
        scope={scope}
        range={range}
        busy={query.isFetching}
      />
      <QueryView query={query}>
        {query.isError ? null : query.data?.points.length ? (
          <Suspense fallback={<Skeleton />}>
            <Plot key={nodeId + range.from + range.to} data={query.data} />
          </Suspense>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("machineTraffic.empty")}
          </p>
        )}
      </QueryView>
    </section>
  );
}
