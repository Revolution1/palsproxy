import { useEffect } from "react";
import { Activity, UsersRound, Cpu } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { nodesResponseSchema, nodeDetailSchema, z } from "@palsproxy/contracts";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../../components/ui/tabs";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "../../components/ui/select";
import { Button } from "../../components/ui/button";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { ResourceHistory } from "./resource-history";
import { TrafficWindow } from "./traffic";
import { PresenceHistory } from "./presence-history";
import { MachinePresence } from "./presence";

const metrics = { traffic: Activity, presence: UsersRound, resources: Cpu };

export function MachineMonitoring({ machineId }: { machineId: string }) {
  const { t } = useTranslation(),
    [search, setSearch] = useSearchParams();
  const metric = search.get("metric");
  return (
    <section
      className="machine-monitoring panel min-w-0"
      aria-label={t("machineDetail.monitoring")}
    >
      <Tabs
        className="min-w-0 gap-4"
        value={
          metric === "presence" || metric === "resources" ? metric : "traffic"
        }
        onValueChange={(value) => {
          const next = new URLSearchParams(search);
          next.set("metric", value);
          setSearch(next);
        }}
      >
        <TabsList className="h-auto! max-w-full flex-wrap max-sm:w-full">
          {Object.entries(metrics).map(([key, Icon]) => (
            <TabsTrigger key={key} value={key} className="max-sm:px-1!">
              <Icon aria-hidden className="max-sm:hidden" />
              {t("machineDetail.metrics." + key)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="traffic">
          <EndpointHistory machineId={machineId} />
        </TabsContent>
        <TabsContent value="presence">
          <EndpointHistory machineId={machineId} presence />
        </TabsContent>
        <TabsContent value="resources">
          <ResourceHistory machineId={machineId} />
        </TabsContent>
      </Tabs>
    </section>
  );
}

function EndpointHistory({
  machineId,
  presence = false,
}: {
  machineId: string;
  presence?: boolean;
}) {
  const { t } = useTranslation(),
    [search, setSearch] = useSearchParams();
  const path = "/machines/" + machineId + "/nodes";
  const nodes = useCircleQuery(path, nodesResponseSchema);
  const key = presence ? "presence_node" : "node";
  const requested = search.get(key);
  const items = nodes.data?.items ?? [];
  const selected = requested || (presence ? "all" : items[0]?.node_id);
  // Pin the default endpoint so a saved link survives later list reordering.
  useEffect(() => {
    if (presence || requested || !selected || !nodes.isSuccess) return;
    const next = new URLSearchParams(search);
    next.set("node", selected);
    setSearch(next, { replace: true });
  }, [presence, requested, selected, nodes.isSuccess, search, setSearch]);
  // A direct link may refer to an archived endpoint or a later page.
  const missing =
    !!requested &&
    !(presence && selected === "all") &&
    nodes.isSuccess &&
    !items.some((n) => n.node_id === requested);
  const valid = z.uuid().safeParse(requested).success;
  const detail = useCircleQuery(
    path + "/" + encodeURIComponent(requested ?? ""),
    nodeDetailSchema,
    "",
    undefined,
    { enabled: missing && valid },
  );
  const choices =
    missing && detail.isSuccess ? [detail.data.node, ...items] : items;
  const choose = (value?: string) => {
    const next = new URLSearchParams(search);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearch(next);
  };
  const scope = (
    <Select value={selected} onValueChange={choose}>
      <SelectTrigger
        className="min-w-0 max-w-full sm:w-auto sm:max-w-sm"
        aria-label={t("machineTraffic.node")}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {presence && (
          <SelectItem value="all">{t("presenceHistory.all")}</SelectItem>
        )}
        {choices.map((n) => (
          <SelectItem key={n.node_id} value={n.node_id}>
            {n.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  return (
    <QueryView query={nodes}>
      {nodes.isSuccess &&
        (!selected ? (
          <p>{t("nodes.empty")}</p>
        ) : missing && !detail.isSuccess ? (
          <div className="space-y-3">
            {valid ? (
              <QueryView query={detail}>{null}</QueryView>
            ) : (
              <p>{t("monitorView.invalid")}</p>
            )}
            <Button variant="outline" onClick={() => choose()}>
              {t("monitorView.reset")}
            </Button>
          </div>
        ) : presence ? (
          <>
            <PresenceHistory
              machineId={machineId}
              nodeId={selected === "all" ? undefined : selected}
              scope={scope}
            />
            <div className="mt-5 border-t pt-4">
              <MachinePresence
                key={selected}
                machineId={machineId}
                nodeId={selected === "all" ? undefined : selected}
              />
            </div>
          </>
        ) : (
          <TrafficWindow
            machineId={machineId}
            nodeId={selected}
            scope={scope}
          />
        ))}
    </QueryView>
  );
}
