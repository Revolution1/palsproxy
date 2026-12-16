import {MemberPortStatus} from "./member-port-status";
import {usesManagedTLS} from "@palsproxy/contracts";
import { nodeProtocolLabel, nodeEndpoint } from "./node-protocol";
import { NodeConnection } from "./node-connection";
import {NodeHealth} from "./node-health";
import { NodeStateBadge, NodeStateDialog } from "./node-state";
import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { machineSchema, nodeDetailSchema } from "@palsproxy/contracts";
import { ResourcePage } from "../../components/resource-page";
import { Button } from "../../components/ui/button";
import { Archive, ArrowRight, Pause, Pencil, Play, RefreshCw, UsersRound } from "lucide-react";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../../components/ui/tabs";
import { QueryView, queryAccessDenied } from "../circle/common";
import { useCircleQuery } from "../circle/hooks";
import { Activity } from "../circle/activity";
import { NodeEditor, NodeArchive } from "./node-forms";
import { MachineUsage } from "./usage";
import { MachinePresence } from "./presence";
import { TrafficWindow } from "./traffic";
import { machineControlAttention } from "./attention-model";
import { heartbeatInterval, useHeartbeatCheck } from "./heartbeat";
import { useMachineClock } from "./clock";
import { machineTabIcons } from "./navigation";

const tabs = ["overview", "usage", "connection", "events"] as const;
export default function NodeDetail() {
  const { id = "", nodeId = "" } = useParams(),
    { t, i18n } = useTranslation();
  const [pollUntil, setPollUntil] = useState(() => Date.now() + 60_000);
  const machine = useCircleQuery(
    "/machines/" + id,
    machineSchema,
    "",
    () => Date.now() < pollUntil ? 2000 : heartbeatInterval,
    {refetchOnWindowFocus:"always"},
  );
  const detail = useCircleQuery(
    "/machines/" + id + "/nodes/" + nodeId,
    nodeDetailSchema,
    "",
    (data) => data?.node.site_dns && ["pending", "submitting", "unconfirmed", "cleaning"].includes(data.node.site_dns.state) ? 5000 : Date.now() < pollUntil ? 2000 : 30_000,
    {refetchOnWindowFocus:"always"},
  );
  const nodes = {
    ...detail,
    data: detail.data
      ? { ...detail.data, items: [detail.data.node], next_cursor: null }
      : undefined,
  };
  const [search, setSearch] = useSearchParams();
  const requested = search.get("tab"),
    tab = ["settings", "domains"].includes(requested ?? "")
      ? "connection"
      : tabs.some((value) => value === requested)
        ? requested!
        : "overview";
  const [action, setAction] = useState<{
      kind: "edit" | "archive" | "state";
      snapshot: NonNullable<typeof nodes.data>;
      node: NonNullable<typeof node>;
    } | null>(null),
    now = useMachineClock();
  const node = nodes.data?.items.find((n) => n.node_id === nodeId),
    back = "/machines/" + id + "?tab=nodes" +
      (node?.archived_at || search.get("node_status") === "archived"
        ? "&node_status=archived" : "");
  const denied = queryAccessDenied(machine) || queryAccessDenied(nodes);
  const valid = machine.data && nodes.data && !denied;
  const currentMachine = valid ? { ...machine.data, desired_revision: nodes.data!.desired_revision } : null;
  const check = useHeartbeatCheck(machine, currentMachine ? [currentMachine] : [], now);
  const notice = currentMachine && check(currentMachine);
  const nextAction = !notice && currentMachine && machineControlAttention(currentMachine, now);
  useEffect(() => { setAction(null); }, [denied, id, nodeId]);
  const number = new Intl.NumberFormat(i18n.language);
  return (
    <ResourcePage
      className="machine-detail-page"
      backTo={back}
      parentTitle={valid ? machine.data.name : t("machines.detail")}
      backLabel={t("nodeDetail.back")}
      titleMeta={valid && node ? <Link className="text-sm text-muted-foreground hover:underline [overflow-wrap:anywhere]" to={back}>{t("nodeDetail.parent", {name: machine.data.name})}</Link> : undefined}
      title={valid && node ? node.name : t("nodeDetail.title")}
      description={
        valid && node
          ? nodeEndpoint(node.settings) +
            " · " + nodeProtocolLabel(node.settings)
          : ""
      }
    >
      <QueryView query={machine}>
        <QueryView query={nodes}>
          {valid && !node && <p role="status">{t("nodeDetail.missing")}</p>}
          {valid && node && (
            <>
              {node.archived_at && (
                <p role="status" className="rounded-md border p-4 text-sm">
                  {t("nodeDetail.archivedHint")}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  disabled={nodes.isFetching || machine.isFetching}
                  onClick={() => {
                    void machine.refetch();
                    void nodes.refetch();
                  }}
                >
                  <RefreshCw aria-hidden />
                  {t("machines.refresh")}
                </Button>
                {!node.archived_at && !nodes.isError && !machine.isError && (
                  <>
                    <Button
                      variant="outline"
                      disabled={
                        nodes.isFetching ||
                        machine.data.enrollment_state !== "paired"
                      }
                      onClick={() =>
                        setAction({ kind: "edit", snapshot: nodes.data!, node })
                      }
                    >
                      <Pencil aria-hidden />
                      {t("nodes.edit")}
                    </Button>
                    <Button
                      variant="outline"
                      disabled={nodes.isFetching}
                      onClick={() =>
                        setAction({
                          kind: "archive",
                          snapshot: nodes.data!,
                          node,
                        })
                      }
                    >
                      <Archive aria-hidden />
                      {t("nodes.archive")}
                    </Button>
                    <Button
                      variant="outline"
                      disabled={
                        nodes.isFetching ||
                        (node.paused &&
                          machine.data.enrollment_state !== "paired")
                      }
                      onClick={() =>
                        setAction({
                          kind: "state",
                          snapshot: nodes.data!,
                          node,
                        })
                      }
                    >
                      {node.paused ? <Play aria-hidden /> : <Pause aria-hidden className="text-warning" />}
                      {t(node.paused ? "nodeState.resume" : "nodeState.pause")}
                    </Button>
                  </>
                )}
              </div>
              <Tabs
                value={tab}
                onValueChange={(value) => setSearch((previous) => {
                  const next = new URLSearchParams(previous);
                  next.set("tab", value);
                  return next;
                })}
                className="min-w-0"
              >
                <TabsList variant="line">
                  {tabs.map((value) => {
                    const Icon = machineTabIcons[value];
                    return (
                      <TabsTrigger key={value} value={value}>
                        <Icon aria-hidden />
                        {t(value === "connection" && !usesManagedTLS(node.settings) ? "nodes.connectionOnly" : "nodeDetail.tabs." + value)}
                      </TabsTrigger>
                    );
                  })}
                </TabsList>
                <TabsContent
                  value="overview"
                  className="flex min-w-0 flex-col gap-6"
                >
                  {!node.archived_at && currentMachine && (
                    <section className="panel flex flex-col gap-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <h2>{t("nodeDetail.statusTitle")}</h2>
                        <NodeStateBadge notice={notice ?? undefined} node={node} machine={currentMachine} now={now} />
                      </div>
                      {nextAction && (
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning/20 bg-warning-soft px-4 py-3">
                          <div className="grid gap-1">
                            <strong className="text-sm font-medium">{t("nodeDetail.ownerAction")}</strong>
                            <p className="text-sm">{t("machineAttention.reasons." + nextAction.reason)}</p>
                          </div>
                          <Button asChild variant="outline" size="sm">
                            <Link to={nextAction.path}>
                              {t("machineAttention.inspect", { name: currentMachine.name })}<ArrowRight aria-hidden />
                            </Link>
                          </Button>
                        </div>
                      )}
                      <p className="text-sm tabular-nums">
                        {t("nodes.versions", {
                          desired: number.format(currentMachine.desired_revision),
                          applied: currentMachine.heartbeat
                            ? number.format(currentMachine.heartbeat.applied_revision) : t("machines.never"),
                        })}
                      </p>
                      <p className="text-sm text-muted-foreground">{t("nodeDetail.appliedHint")}</p>
                      <div className="flex flex-wrap items-center gap-3 border-t pt-3">
                        <UsersRound aria-hidden className="size-4 text-info" />
                        <span className="text-sm">{t("nodes.membersCount", {
                          count: number.format(node.member_ids.length),
                        })}</span>
                        <Link className="inline-flex items-center gap-1 text-sm text-info underline-offset-4 hover:underline" to={"/sources/" + id}>
                          {t("shell.viewSource")}<ArrowRight aria-hidden className="size-3.5" />
                        </Link>
                      </div>
                    </section>
                  )}
                  {!node.archived_at && <MemberPortStatus node={node}/>}
                  <section className="panel min-w-0">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h2>{t("monitorView.trend")}</h2>
                      <Button variant="link" asChild size="sm">
                        <Link to={"/machines/" + id + "?tab=monitoring&node=" + nodeId}>
                          {t("monitorView.full")}<ArrowRight aria-hidden />
                        </Link>
                      </Button>
                    </div>
                    <TrafficWindow compact machineId={id} nodeId={nodeId} />
                  </section>
                  {!node.archived_at && <NodeHealth key={nodeId} machineId={id} nodeId={nodeId} />}
                </TabsContent>
                <TabsContent value="usage">
                  <section className="panel min-w-0">
                    {!node.archived_at && (
                      <MachinePresence
                        key={nodeId + "presence"}
                        machineId={id}
                        nodeId={nodeId}
                      />
                    )}
                    <MachineUsage
                      key={nodeId + "usage"}
                      machineId={id}
                      nodeId={nodeId}
                    />
                  </section>
                </TabsContent>
                <TabsContent value="connection">
                  <NodeConnection key={nodeId} machineId={id} node={node} />
                </TabsContent>
                <TabsContent value="events">
                  <Activity
                    resourceId={nodeId}
                    embedded
                    description={t("nodeDetail.eventsHint")}
                  />
                </TabsContent>
              </Tabs>
              {action?.kind === "state" && (
                <NodeStateDialog
                  machineId={id}
                  snapshot={action.snapshot}
                  node={action.node}
                  close={() => {
                    setAction(null);
                    setPollUntil(Date.now() + 60_000);
                  }}
                />
              )}
              {action?.kind === "edit" && (
                <NodeEditor machineName={machine.data.name}
                  machineId={id}
                  snapshot={action.snapshot}
                  node={action.node}
                  close={() => setAction(null)}
                />
              )}
              {action?.kind === "archive" && (
                <NodeArchive
                  machineId={id}
                  snapshot={action.snapshot}
                  node={action.node}
                  close={() => setAction(null)}
                />
              )}
            </>
          )}
        </QueryView>
      </QueryView>
    </ResourcePage>
  );
}
