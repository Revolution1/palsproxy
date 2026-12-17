import type { Notice } from "./setup-state-badge";
import { CertificateApplication } from "./certificate-application";
import { machineSetupState } from "./setup-model";
import { nodeProtocolLabel, nodeEndpoint } from "./node-protocol";
import { NodeStateBadge } from "./node-state";
import { machinePath } from "./navigation";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  nodesResponseSchema,
  usesManagedTLS,
  type Machine,
} from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { Button } from "../../components/ui/button";
export function MachineNodeSummary({
  notice,
  machine,
  now,
}: {
  notice?: Notice;
  machine: Machine;
  now: number;
}) {
  const { t, i18n } = useTranslation(),
    query = useCircleQuery(
      "/machines/" + machine.id + "/nodes",
      nodesResponseSchema,
    );
  const [search] = useSearchParams();
  const state = machineSetupState(machine, now);
  const showProgress =
    !notice && ["waiting", "applying", "reported"].includes(state);
  // Poll one automatic task per overview. Every endpoint links to its own live progress.
  const progressNode =
    showProgress &&
    query.data?.items.find(
      (node) =>
        !node.paused &&
        node.site_dns?.certificate_automation &&
        usesManagedTLS(node.settings),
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
          <Link to={machinePath(machine.id, search, "nodes")}>
            {t("machineDetail.manageNodes")}
          </Link>
        </Button>
      </div>
      <QueryView query={query}>
        {query.data && !query.isError && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                {t("machineDetail.configured", {
                  count: query.data.items.length,
                })}
              </p>
              <p className="text-sm text-muted-foreground">
                {t("nodes.versions", {
                  desired: number.format(query.data.desired_revision),
                  applied: machine.heartbeat
                    ? number.format(machine.heartbeat.applied_revision)
                    : t("machines.never"),
                })}
              </p>
            </div>
            {query.data.items.length === 0 ? (
              <p>{t("nodes.empty")}</p>
            ) : (
              <ul className="m-0! grid list-none gap-3 p-0!">
                {query.data.items.map((node) => (
                  <li
                    key={node.node_id}
                    className="flex flex-wrap justify-between gap-2 border-t pt-3"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <Link
                        className="font-medium [overflow-wrap:anywhere] underline-offset-4 hover:underline"
                        to={`/machines/${machine.id}/nodes/${node.node_id}`}
                      >
                        {node.name}
                      </Link>
                      <NodeStateBadge
                        notice={notice}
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
                    {!node.paused &&
                      node.site_dns?.certificate_automation &&
                      usesManagedTLS(node.settings) && (
                        <div className="w-full space-y-1 text-sm">
                          {node === progressNode && (
                            <CertificateApplication
                              summary
                              machineId={machine.id}
                              node={node}
                            />
                          )}
                          <Link
                            className="underline"
                            to={`/machines/${machine.id}/nodes/${node.node_id}?tab=connection`}
                          >
                            {t("machineSetup.progress")}
                          </Link>
                        </div>
                      )}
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
