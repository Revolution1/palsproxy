import {
  MonitoringRangeControls,
  useMonitoringRange,
} from "./monitoring-range";
import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  nodesResponseSchema,
  machineTrafficSchema,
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
const Chart = lazy(() => import("./traffic-plot"));
export function MachineTraffic({ machineId }: { machineId: string }) {
  const { t } = useTranslation(),
    nodes = useCircleQuery(
      "/machines/" + machineId + "/nodes",
      nodesResponseSchema,
    ),
    [choice, setChoice] = useState("");
  const selected = nodes.data?.items.some((n) => n.node_id === choice)
    ? choice
    : nodes.data?.items[0]?.node_id;
  return (
    <section className="min-w-0 max-w-full space-y-3 mt-6 border-t pt-4">
      <h3>{t("machineTraffic.title")}</h3>
      <p className="text-sm text-muted-foreground">
        {t("machineTraffic.hint")}
      </p>
      <QueryView query={nodes}>
        {!nodes.isError &&
          (selected ? (
            <>
              <Select value={selected} onValueChange={setChoice}>
                <SelectTrigger aria-label={t("machineTraffic.node")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {nodes.data?.items.map((n) => (
                    <SelectItem key={n.node_id} value={n.node_id}>
                      {n.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <TrafficWindow
                key={selected}
                machineId={machineId}
                nodeId={selected}
              />
            </>
          ) : (
            <p>{t("nodes.empty")}</p>
          ))}
      </QueryView>
    </section>
  );
}
export function TrafficWindow({
  machineId,
  nodeId,
}: {
  machineId: string;
  nodeId: string;
}) {
  const { t } = useTranslation(),
    range = useMonitoringRange();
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
      <MonitoringRangeControls range={range} busy={query.isFetching} />
      {query.data?.history_truncated && (
        <p role="status" className="text-sm text-muted-foreground">
          {t("storageRetention.truncated")}
        </p>
      )}
      <QueryView query={query}>
        {!query.isError && query.data?.points.length ? (
          <Suspense fallback={<Skeleton />}>
            <Chart key={query.data.from + query.data.to} data={query.data} />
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
