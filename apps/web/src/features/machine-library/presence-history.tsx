import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  nodesResponseSchema,
  presenceHistorySchema,
} from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "../../components/ui/select";
import { Skeleton } from "../../components/ui/common";
import {
  MonitoringRangeControls,
  useMonitoringRange,
} from "./monitoring-range";
const Plot = lazy(() => import("./presence-history-plot"));
export function PresenceHistory({ machineId }: { machineId: string }) {
  const { t } = useTranslation(),
    nodes = useCircleQuery(
      "/machines/" + machineId + "/nodes",
      nodesResponseSchema,
    ),
    [choice, setChoice] = useState("all"),
    range = useMonitoringRange();
  const selected = nodes.data?.items.some((n) => n.node_id === choice)
    ? choice
    : "all";
  const params = new URLSearchParams({
    from: range.from,
    to: range.to,
    ...(selected === "all" ? {} : { node_id: selected }),
  });
  const query = useCircleQuery(
    "/machines/" + machineId + "/presence/history?" + params,
    presenceHistorySchema,
  );
  return (
    <section className="min-w-0 max-w-full space-y-3 mt-6 border-t pt-4">
      <h3>{t("presenceHistory.title")}</h3>
      <p className="text-sm text-muted-foreground">
        {t("presenceHistory.hint")}
      </p>
      <QueryView query={nodes}>
        {!nodes.isError && nodes.data && (
          <>
            <Select value={selected} onValueChange={setChoice}>
              <SelectTrigger aria-label={t("machineTraffic.node")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("presenceHistory.all")}</SelectItem>
                {nodes.data?.items.map((n) => (
                  <SelectItem key={n.node_id} value={n.node_id}>
                    {n.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <MonitoringRangeControls range={range} busy={query.isFetching} />
            <QueryView query={query}>
              {!query.isError && query.data?.points.length ? (
                <Suspense fallback={<Skeleton />}>
                  <Plot
                    key={selected + range.from + range.to}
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
        )}
      </QueryView>
    </section>
  );
}
