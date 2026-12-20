import { machineSetupState } from "./setup-model";
import { MachineLifecycle } from "./lifecycle";
import { RefreshCw, Server, ShieldOff } from "lucide-react";
import { siteDateTimeFormat } from "../../i18n";
import { MachineUsageSummary } from "./usage-summary";
import { MachineAttention } from "./attention";
import { Activity } from "../circle/activity";
import {
  machinePath,
  machineTab,
  machineTabIcons,
  machineTabs,
} from "./navigation";
import { MachineSetup } from "./setup";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../../components/ui/tabs";
import { MachinePicker } from "./picker";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ResourcePage } from "../../components/resource-page";
import { MachineMonitoring } from "./monitoring";
import { AgentLogs } from "./agent-logs";
import { MachineNodeSummary } from "./node-summary";
import { MachineResources } from "./resources";

import { TrafficPanel } from "../traffic";
import { MachineUsage } from "./usage";
import { MachineNodes } from "./nodes";
import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import { RevokeMachine } from "./revoke";
import { PairMachine } from "./pair";
import { heartbeatInterval, useHeartbeatCheck } from "./heartbeat";
import { useMachineClock } from "./clock";
import { MachineRecord } from "./record";
import { machineSchema, machineConnectionState } from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView, queryAccessDenied } from "../circle/common";
import { Button } from "../../components/ui/button";
import { ConnectionBadge } from "./setup-state-badge";
import { VersionedNameEditor } from "../../components/versioned-name-editor";

export function MachineDetail({
  id,
  close,
}: {
  id: string;
  close: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [search, setSearch] = useSearchParams();
  const navigate = useNavigate();
  const tab = machineTab(search.get("tab"));
  const [pairing, setPairing] = useState(false);
  const [pollUntil, setPollUntil] = useState(() => Date.now() + 60_000);
  const [enrollmentUntil, setEnrollmentUntil] = useState(0);
  const trackEnrollment = (expires: number) => {
    setPollUntil(Date.now() + 60_000);
    setEnrollmentUntil(expires * 1000);
  };
  const query = useCircleQuery(
    "/machines/" + id,
    machineSchema,
    "",
    (data) => {
      if (!data || data.enrollment_state === "revoked") return false;
      const now = Date.now();
      if (data.enrollment_state === "pending") {
        if (tab !== "overview" && tab !== "monitoring" && tab !== "settings")
          return false;
        if (now < enrollmentUntil) return now < pollUntil ? 2000 : 15_000;
        return tab !== "settings" && now < pollUntil ? 5000 : false;
      }
      if (now >= pollUntil || (tab !== "overview" && tab !== "nodes"))
        return heartbeatInterval;
      const state = machineSetupState(data, now);
      return state === "waiting" || state === "applying"
        ? 2000
        : heartbeatInterval;
    },
    { staleTime: 10_000, refetchOnWindowFocus: "always" },
  );
  const denied = queryAccessDenied(query);
  const machine = denied ? undefined : query.data;
  const now = useMachineClock();
  const check = useHeartbeatCheck(query, machine ? [machine] : [], now);
  const notice = machine && check(machine);
  const [revoking, setRevoking] = useState(false);
  useEffect(() => {
    setRevoking(false);
    setPairing(false);
  }, [denied, id]);
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <ResourcePage
      className="machine-detail-page"
      backTo={machinePath("", search)}
      titleContent={
        tab === "monitoring" ? (
          <MachinePicker
            current={id}
            name={machine?.name}
            choose={(next) => {
              if (next !== id)
                void navigate(machinePath(next, search, "monitoring"));
            }}
          />
        ) : undefined
      }
      titleMeta={
        tab === "monitoring" &&
        machine && (
          <span className="inline-flex">
            <ConnectionBadge
              state={notice ?? machineConnectionState(machine, now)}
            />
          </span>
        )
      }
      title={machine?.name ?? t("machines.detail")}
      description={
        machine?.enrollment_state === "pending" && tab === "monitoring"
          ? t("monitorView.pairFirst")
          : machine && ["nodes", "usage", "logs", "settings"].includes(tab)
            ? t("machineDetail.scope." + tab)
            : ""
      }
      action={
        machine && (
          <div className="flex flex-wrap items-center gap-3 [&>[data-slot=badge]]:self-center">
            {tab !== "monitoring" &&
              (machine.enrollment_state !== "pending" ||
                tab !== "overview") && (
                <ConnectionBadge
                  state={notice ?? machineConnectionState(machine, now)}
                />
              )}
            <Button
              variant="outline"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              <RefreshCw aria-hidden />
              {t("monitorView.refresh")}
            </Button>
          </div>
        )
      }
    >
      <QueryView query={query} layout={tab === "settings" ? "form" : "detail"}>
        {machine && (
          <>
            <Tabs
              className="min-w-0"
              value={tab}
              onValueChange={(value) => {
                const next = new URLSearchParams(search);
                for (const key of ["setup", "node_cursor", "node_status"])
                  next.delete(key);
                next.set("tab", value);
                setSearch(next);
              }}
            >
              <TabsList variant="line">
                {machineTabs.map((value) => {
                  const Icon = machineTabIcons[value];
                  return (
                    <TabsTrigger key={value} value={value}>
                      <Icon aria-hidden />
                      {t("machineDetail.tabs." + value)}
                    </TabsTrigger>
                  );
                })}
              </TabsList>
              <TabsContent
                value="overview"
                className="min-w-0 flex flex-col gap-4"
              >
                <MachineSetup
                  notice={notice}
                  onIssued={trackEnrollment}
                  key={search.get("setup") ?? "default"}
                  machine={machine}
                  now={now}
                  expanded={search.get("setup") === "1"}
                />
                {machine.enrollment_state !== "pending" && (
                  <>
                    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
                      <MachineAttention
                        notice={notice}
                        machine={machine}
                        now={now}
                        refreshMachine={query.refetch}
                      />
                      <MachineNodeSummary
                        notice={notice}
                        machine={machine}
                        now={now}
                      />
                    </div>
                    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
                      <MachineUsageSummary machineId={machine.id} />
                      <section className="panel">
                        <dl className="grid grid-cols-2 gap-3 text-sm mb-6">
                          <dt>{t("machines.last")}</dt>
                          <dd>
                            {machine.last_received_at
                              ? date.format(new Date(machine.last_received_at))
                              : t("machines.never")}
                          </dd>
                          <dt>{t("machines.agent")}</dt>
                          <dd>
                            {machine.heartbeat?.agent_version ??
                              t("machines.never")}
                          </dd>
                        </dl>
                        <MachineResources
                          notice={notice}
                          machine={machine}
                          now={now}
                        />
                      </section>
                    </div>
                  </>
                )}
              </TabsContent>
              <TabsContent value="monitoring">
                {machine.enrollment_state === "pending" ? (
                  <MachineSetup
                    machine={machine}
                    notice={notice}
                    onIssued={trackEnrollment}
                    now={now}
                  />
                ) : (
                  <MachineMonitoring machineId={machine.id} />
                )}
              </TabsContent>
              <TabsContent value="usage" className="grid gap-4">
                <section className="panel min-w-0 flex flex-col gap-4">
                  <TrafficPanel target={"machine_id=" + machine.id} serverName={machine.name} />
                </section>
                <section className="panel min-w-0 flex flex-col gap-4">
                  <MachineUsage machineId={machine.id} />
                </section>
              </TabsContent>
              <TabsContent value="logs">
                <AgentLogs machine={machine} now={now} statusText={notice && t(notice)} />
              </TabsContent>
              <TabsContent value="events">
                <Activity resourceId={machine.id} embedded />
              </TabsContent>
              <TabsContent value="nodes">
                <div className="machine-section-grid grid gap-6">
                  <MachineNodes machine={machine} notice={notice} />
                </div>
              </TabsContent>
              <TabsContent
                value="settings"
                className="grid items-start gap-5 xl:grid-cols-2"
              >
                <section className="panel">
                  <VersionedNameEditor
                    value={machine.name}
                    revision={machine.revision}
                    path={"/machines/" + id}
                    label={
                      <>
                        <Server aria-hidden className="size-4 text-info" />
                        {t("machines.name")}
                      </>
                    }
                    inputId="machine-edit-name"
                    submitLabel={t("machines.save")}
                  />
                  {machine.enrollment_state === "pending" && (
                    <Button
                      className="mt-4"
                      variant="outline"
                      disabled={query.isFetching}
                      onClick={() => setPairing(true)}
                    >
                      {t("machines.pair")}
                    </Button>
                  )}
                  {pairing && machine.enrollment_state === "pending" && (
                    <PairMachine
                      onIssued={trackEnrollment}
                      machine={machine}
                      close={() => setPairing(false)}
                    />
                  )}
                </section>
                <MachineRecord machine={machine} compact />
                <section className="panel xl:col-span-2 border-destructive/25!">
                  <h3 className="mb-2 flex items-center gap-2">
                    <ShieldOff
                      aria-hidden
                      className="size-4 text-destructive"
                    />
                    {t("monitorView.risk")}
                  </h3>
                  <MachineLifecycle
                    key={id}
                    machine={machine}
                    done={close}
                    pair={() => setPairing(true)}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                      <p className="min-w-0 flex-1 basis-80 text-sm text-muted-foreground">
                        {t("machines.revokeHint")}
                      </p>
                      {machine.enrollment_state === "revoked" ? (
                        <p className="text-sm">
                          {t("machines.revokeRecovery")}
                        </p>
                      ) : (
                        <Button
                          variant="dangerGhost"
                          disabled={query.isFetching}
                          onClick={() => setRevoking(true)}
                        >
                          {t("machines.revoke")}
                        </Button>
                      )}
                    </div>
                  </MachineLifecycle>
                  {revoking && (
                    <RevokeMachine
                      machine={machine}
                      close={() => setRevoking(false)}
                    />
                  )}
                </section>
              </TabsContent>
            </Tabs>
          </>
        )}
      </QueryView>
    </ResourcePage>
  );
}
