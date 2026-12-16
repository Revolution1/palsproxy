import{AgentCapacityNotice}from"./capacity";
import { Activity, Plus, RefreshCw, Search } from "lucide-react";
import {MachineAttentionSummary} from "./attention-summary";
import {siteDateTimeFormat} from "../../i18n";
import {MachineFleetSummary} from "./fleet-summary";
import { MachineListMonitor, monitorAnchor } from "./list-monitor";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "../../components/ui/select";
import { machineInventoryState } from "./inventory-model";
import { ApiError, isUnconfirmedMutation } from "../../lib/api";
import { Heading } from "../../components/ui/common";
import {
  Link,
  useSearchParams,
  useNavigate,
  useParams,
} from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  machineSchema,
  machinesResponseSchema,
  machineConnectionState,
  type Machine,
} from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "../circle/hooks";
import { QueryView, Pager, Feedback } from "../circle/common";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { ConnectionBadge, MachineStatusBadge } from "./setup-state-badge";
import { Modal } from "../../components/ui/common";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "../../components/ui/table";
import { HelpTip } from "../../components/help-tip";
import { MachineDetail } from "./detail";
import { heartbeatInterval, useHeartbeatCheck } from "./heartbeat";
import { useMachineClock } from "./clock";
import { useUnsavedChanges } from "../../components/unsaved-changes";

export function MachineLibrary() {
  const { id } = useParams();
  const navigate = useNavigate();
  return id ? (
    <MachineDetail key={id} id={id} close={() => navigate("/machines")} />
  ) : (
    <MachineInventory />
  );
}

function MachineInventory() {
  const { t, i18n } = useTranslation();
  const [search, setSearch] = useSearchParams();
  const cursor = search.get("cursor") ?? "";
  const q = search.get("q") ?? "",
    connection = search.get("connection") ?? "all";
  const [draft, setDraft] = useState(q);
  const previousQuery = useRef(q);
  useEffect(() => {
    const previous = previousQuery.current;
    previousQuery.current = q;
    setDraft((value) => (value === previous ? q : value));
  }, [q]);
  const updateFilter = (key: string, value: string) =>
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      next.delete("cursor");
      if (value && !(key === "connection" && value === "all"))
        next.set(key, value);
      else next.delete(key);
      return next;
    });
  const setCursor = (value: string) =>
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set("cursor", value);
      else next.delete("cursor");
      return next;
    });
  const filters = new URLSearchParams();
  if (q) filters.set("q", q);
  if (connection !== "all") filters.set("connection", connection);
  const filtered = !!q || connection !== "all";
  const [creating, setCreating] = useState(false);
 const [budgetFull,setBudgetFull]=useState(false);
  const now = useMachineClock();
  const navigate = useNavigate();
  const selectMonitor = (id: string) => {
    const next = new URLSearchParams(search);
    next.set("monitor", id);
    void navigate({ search: "?" + next.toString(), hash: "#" + monitorAnchor });
  };
  const query = useCircleQuery(
    "/machines" + (filters.size ? "?" + filters.toString() : ""),
    machinesResponseSchema,
    cursor,
    () => heartbeatInterval,
    { staleTime: 10_000, refetchOnWindowFocus: "always" },
  );
  const cached = query.isError && query.data && query.error instanceof ApiError &&
    ![401,403,404].includes(query.error.status ?? 0) &&
    (["network_error","request_timeout","database_write_budget_exceeded","database_budget_unavailable","usage_budget_exceeded"].includes(query.error.code) ||
      (query.error.status ?? 0) >= 500);
  const check = useHeartbeatCheck(query, query.data?.items ?? [], now);
  const noServers = !!query.data && !query.data.items.length && !filtered && !cursor;
  const number = new Intl.NumberFormat(i18n.language);
  const year = siteDateTimeFormat(i18n.language, { year: "numeric" });
  const currentYear = year.format(now);
  const heartbeatDate = siteDateTimeFormat(i18n.language, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <>
      <Heading
        title={t("machines.title")}
        help={t("machines.hint")}
        description={t("listFilters.machineHint")}
        action={
          <div className="flex gap-2">
            {!noServers && <Button
              variant="outline"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              <RefreshCw aria-hidden />
              {t("machineFilters.refreshList")}
            </Button>}
            <Button disabled={budgetFull} onClick={() => setCreating(true)}>
              <Plus aria-hidden />
              {t("machines.create")}
            </Button>
          </div>
        }
      />
      <AgentCapacityNotice onFull={setBudgetFull} />
      {!noServers && <MachineFleetSummary />}
      <section className="panel resource-list server-inventory">
        {!noServers && <form
          className="mb-4 flex flex-wrap items-end gap-3 border-b pb-4"
          onSubmit={(event) => {
            event.preventDefault();
            updateFilter("q", draft.trim());
          }}
        >
          <div className="grid min-w-0 flex-1 gap-2">
            <Label htmlFor="machine-search">{t("machineFilters.search")}</Label>
            <Input
              id="machine-search"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={80}
            />
          </div>
          <div className="grid w-full gap-2 sm:w-48">
            <Label htmlFor="machine-connection">
              {t("machines.connection")}
            </Label>
            <Select
              value={connection}
              onValueChange={(value) => updateFilter("connection", value)}
            >
              <SelectTrigger id="machine-connection" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[
                  "all",
                  "pending",
                  "connected",
                  "stale",
                  "unknown",
                  "revoked",
                ].map((value) => (
                  <SelectItem key={value} value={value}>
                    {t(
                      value === "all"
                        ? "machineFilters.all"
                        : "machines." + value,
                    )}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" variant="outline">
            <Search aria-hidden />
            {t("machineFilters.apply")}
          </Button>
          {filtered && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setDraft("");
                setSearch((previous) => {
                  const next = new URLSearchParams(previous);
                  for (const key of ["q", "connection", "cursor"])
                    next.delete(key);
                  return next;
                });
              }}
            >
              {t("machineFilters.clear")}
            </Button>
          )}
        </form>}
        <QueryView query={query} layout="list">
          {cached && (
            <p role="status" className="text-warning">
              {t("heartbeat.cached", {
                time: date.format(query.dataUpdatedAt),
              })}
            </p>
          )}
          {(!query.isError || cached) &&
            (query.data?.items.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("machines.name")}</TableHead>
                    <TableHead>{t("machineInventory.connection")}</TableHead>
                    <TableHead>{t("machineInventory.nodes")}</TableHead>
                    <TableHead>{t("machineInventory.runtime")}</TableHead>
                    <TableHead>{t("machineAttention.title")}</TableHead>
                    <TableHead>{t("machineInventory.record")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {query.data.items.map((machine: Machine) => {
                    const notice = check(machine);
                    const state = machineInventoryState(machine, now);
                    const report = notice
                      ? t(notice)
                      : t("machineInventory.states." + state);
                    const detail = notice
                      ? t("heartbeat.hint")
                      : t(
                          state === "idle"
                            ? "machineInventory.idle"
                            : "machineSetup.states." + state,
                        );
                    const versions = t("nodes.versions", {
                      desired: number.format(machine.desired_revision),
                      applied: machine.heartbeat
                        ? number.format(machine.heartbeat.applied_revision)
                        : t("machines.never"),
                    });
                    const counts = machine.node_counts;
                    const countLabel =
                      counts &&
                      t("machineInventory.counts", {
                        current: number.format(counts.current),
                        paused: number.format(counts.paused),
                        archived: number.format(counts.archived),
                      });
                    const received =
                      machine.last_received_at &&
                      new Date(machine.last_received_at);
                    return (
                      <TableRow key={machine.id}>
                        <TableCell className="font-medium">
                          <div className="server-identity">
                            <Button
                              variant="link"
                              className="server-name h-auto p-0 whitespace-normal text-left"
                              title={machine.name}
                              onClick={() =>
                                navigate("/machines/" + machine.id)
                              }
                            >
                              {machine.name}
                            </Button>
                            <Button
                              variant="ghost"
                              size="xs"
                              className="server-monitor text-info hover:text-info"
                              aria-label={t("machineListMonitor.open", {
                                name: machine.name,
                              })}
                              onClick={() => selectMonitor(machine.id)}
                            >
                              <Activity aria-hidden />
                              {t("machineDetail.monitoring")}
                            </Button>
                          </div>
                        </TableCell>
                        <TableCell
                          data-label={t("machineInventory.connection")}
                        >
                          <ConnectionBadge
                            state={
                              notice ?? machineConnectionState(machine, now)
                            }
                          />
                          <div className="mt-1 tabular-nums text-muted-foreground">
                            {received ? (
                              <time
                                dateTime={received.toISOString()}
                                title={date.format(received)}
                                aria-label={
                                  t("machines.last") +
                                  " " +
                                  date.format(received)
                                }
                              >
                                {year.format(received) === currentYear
                                  ? heartbeatDate.format(received)
                                  : date.format(received)}
                              </time>
                            ) : (
                              t("machines.never")
                            )}
                          </div>
                        </TableCell>
                        <TableCell data-label={t("machineInventory.nodes")}>
                          {counts && countLabel ? (
                            <div className="flex items-center">
                              <Button
                                asChild
                                variant="link"
                                className="h-auto min-w-0 shrink whitespace-normal p-0 tabular-nums"
                              >
                                <Link
                                  to={"/machines/" + machine.id + "?tab=nodes"}
                                  aria-label={countLabel}
                                >
                                  {[
                                    counts.current,
                                    counts.paused,
                                    counts.archived,
                                  ]
                                    .map((value) => number.format(value))
                                    .join("/")}
                                </Link>
                              </Button>
                              <HelpTip label={t("machineInventory.nodes")}>
                                {t("machineInventory.countHint", {
                                  counts: countLabel,
                                })}
                              </HelpTip>
                            </div>
                          ) : (
                            t("machineInventory.unknown")
                          )}
                        </TableCell>
                        <TableCell data-label={t("machineInventory.runtime")}>
                          <HelpTip
                            label={
                              t("machineInventory.runtime") + " · " + report
                            }
                            trigger={
                              <MachineStatusBadge
                                state={notice ?? state}
                                label={report}
                              />
                            }
                          >
                            {t("machineInventory.reportHint", {
                              detail,
                              versions,
                              hint: t("nodeDetail.appliedHint"),
                            })}
                          </HelpTip>
                        </TableCell>
                        <TableCell data-label={t("machineAttention.title")}>
                          <MachineAttentionSummary
                            notice={notice}
                            machine={machine}
                            now={now}
                            refreshMachine={() => query.refetch()}
                          />
                        </TableCell>
                        <TableCell data-label={t("machineInventory.record")}>
                          {machine.record.monthly_cost === null
                            ? "—"
                            : new Intl.NumberFormat(i18n.language, {
                                style: "currency",
                                currency: machine.record.currency,
                              }).format(machine.record.monthly_cost)}
                          {machine.record.monthly_traffic_gb !== null &&
                            " · " +
                              number.format(machine.record.monthly_traffic_gb) +
                              "\u00a0GB"}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            ) : (
              <div className="rounded-lg border border-dashed p-8 text-center">
                <h3>
                  {t(filtered ? "machineFilters.empty" : "machines.empty")}
                </h3>
                <p className="hint">
                  {t(
                    filtered
                      ? "machineFilters.emptyHint"
                      : "machines.emptyHint",
                  )}
                </p>
              </div>
            ))}
          <Pager
            cursor={cursor}
            next={query.isError ? null : query.data?.next_cursor}
            onChange={setCursor}
          />
        </QueryView>
        {creating && (
          <CreateMachine
            close={() => setCreating(false)}
            done={(id) => {
              setCursor("");
              setCreating(false);
              navigate("/machines/" + id);
            }}
          />
        )}
      </section>
      <MachineListMonitor
        choose={selectMonitor}
        machines={query.isError ? undefined : query.data?.items}
        loading={query.isPending}
      />
    </>
  );
}

function CreateMachine({
  close,
  done,
}: {
  close: () => void;
  done: (id: string) => void;
}) {
  const { t } = useTranslation();
  const mutation = useCircleCommand(machineSchema);
  const [name, setName] = useState("");
  const uncertain = isUnconfirmedMutation(mutation.error);
  const guard = useUnsavedChanges(name.length > 0);
  return (
    <Modal
      open
      onOpenChange={(open) =>
        !open && !mutation.isPending && guard.discard(close)
      }
      title={t("machines.create")}
      description={t("machines.createHint")}
    >
      <form
        className="instance-form"
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate(
            {
              path: "/machines",
              input: { name },
            },
            { onSuccess: (machine) => guard.saved(() => done(machine.id)) },
          );
        }}
      >
        <Label htmlFor="machine-name">{t("machines.name")}</Label>
        <Input
          id="machine-name"
          name="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
          maxLength={80}
          autoFocus
          disabled={mutation.isPending || uncertain}
        />
        <Feedback error={mutation.error} />
        {uncertain && (
          <p className="text-sm text-muted-foreground">
            {t("machineSetup.uncertain")}
          </p>
        )}
        <Button disabled={mutation.isPending}>{t("machines.create")}</Button>
      </form>
    </Modal>
  );
}
