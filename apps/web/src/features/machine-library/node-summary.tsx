import { nodeProtocolLabel, nodeEndpoint } from "./node-protocol";
import { NodeStateBadge } from "./node-state";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { nodesResponseSchema, type Machine } from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { machineSetupState } from "./setup-model";
export function MachineNodeSummary({
  machine,
  now,
}: {
  machine: Machine;
  now: number;
}) {
  const { t, i18n } = useTranslation(),
    query = useCircleQuery(
      "/machines/" + machine.id + "/nodes",
      nodesResponseSchema,
    );
  const number = new Intl.NumberFormat(i18n.language);
  return (
    <section
      className="panel min-w-0 flex flex-col gap-4"
      aria-label={t("machineDetail.nodeSummary")}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2>{t("machineDetail.nodeSummary")}</h2>
        <Button asChild variant="outline">
          <Link to={"/machines/" + machine.id + "?tab=nodes"}>
            {t("machineDetail.manageNodes")}
          </Link>
        </Button>
      </div>
      <QueryView query={query}>
        {query.data && !query.isError && (
          <>
            <p className="text-sm text-muted-foreground">
              {t("machineDetail.configured", {
                count: query.data.items.length,
              })}
            </p>
            <Badge variant="secondary" className="self-start">
              {t(
                "machineSetup.states." +
                  machineSetupState(
                    {
                      ...machine,
                      desired_revision: query.data.desired_revision,
                    },
                    now,
                  ),
              )}
            </Badge>
            <p className="text-sm text-muted-foreground">
              {t("nodes.versions", {
                desired: number.format(query.data.desired_revision),
                applied: machine.heartbeat
                  ? number.format(machine.heartbeat.applied_revision)
                  : t("machines.never"),
              })}
            </p>
            {query.data.items.length === 0 ? (
              <p>{t("nodes.empty")}</p>
            ) : (
              <ul className="m-0! grid list-none gap-3 p-0!">
                {query.data.items.map((node) => (
                  <li
                    key={node.node_id}
                    className="flex flex-wrap justify-between gap-2 rounded-md border p-3"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <Link
                        className="font-medium break-words underline-offset-4 hover:underline"
                        to={`/machines/${machine.id}/nodes/${node.node_id}`}
                      >
                        {node.name}
                      </Link>
                      <NodeStateBadge
                        node={node}
                        machine={{
                          ...machine,
                          desired_revision: query.data!.desired_revision,
                        }}
                        now={now}
                      />
                    </div>
                    <span className="text-sm text-muted-foreground break-all">
                      {nodeEndpoint(node.settings)} ·
                      {nodeProtocolLabel(node.settings)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </QueryView>
    </section>
  );
}
