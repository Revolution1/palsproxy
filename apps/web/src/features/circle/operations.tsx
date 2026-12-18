import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table";
import { Link } from "react-router-dom";
import { CircleAlert, Clock3, RefreshCw } from "lucide-react";
import { formatDate } from "../../i18n";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  operationsSchema,
  operationStateSchema,
  okSchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "./hooks";
import {
  QueryView,
  Pager,
  Feedback,
  ExecutionIssue,
  queryAccessDenied,
} from "./common";
import { Heading, Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { ListFilters, FilterSelect } from "../../components/list-filters";
import { useSearchUpdate } from "../../lib/use-search-update";
type Task = z.infer<typeof operationsSchema>["items"][number];
export function Operations() {
  const { t } = useTranslation(),
    { search, updateSearch } = useSearchUpdate();
  const kind = search.get("kind") ?? "",
    cursor = search.get("cursor") ?? "";
  const filters = new URLSearchParams();
  if (kind) filters.set("kind", kind);
  if (search.get("state")) filters.set("state", search.get("state")!);
  if (search.get("task_id")) filters.set("task_id", search.get("task_id")!);
  const query = useCircleQuery(
    "/admin/operations" + (filters.size ? "?" + filters : ""),
    operationsSchema,
    cursor,
    () => 15000,
  );
  const command = useCircleCommand(okSchema);
  const [selected, setSelected] = useState<{
    task: Task;
    action: "cancel" | "retry";
  } | null>(null);
  const denied = queryAccessDenied(query);
  useEffect(() => {
    if (denied) setSelected(null);
  }, [denied]);
  const time = (value: number | null) =>
    value === null ? "—" : formatDate(value);
  return (
    <div className="space-y-6">
      <Heading
        title={t("operations.title")}
        description={t("operations.description")}
      />
      <ListFilters compact>
        <FilterSelect
          className="sm:w-56"
          label={t("operations.kind")}
          value={kind || "all"}
          onChange={(e) =>
            updateSearch((next) => {
              e.target.value === "all"
                ? next.delete("kind")
                : next.set("kind", e.target.value);
              next.delete("cursor");
              next.delete("task_id");
            })
          }
        >
          <option value="all">{t("operations.all")}</option>
          {["sync", "generation", "script"].map((k) => (
            <option key={k} value={k}>
              {t("operations.kinds." + k)}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          className="sm:w-56"
          label={t("listFilters.taskState")}
          aria-label={t("adminOperationAttention.stateFilter")}
          value={search.get("state") ?? "all"}
          onChange={(event) =>
            updateSearch((next) => {
              next.delete("cursor");
              next.delete("task_id");
              event.target.value === "all"
                ? next.delete("state")
                : next.set("state", event.target.value);
            })
          }
        >
          <option value="all">{t("adminOperationAttention.allStates")}</option>
          <option value="attention">
            {t("adminOperationAttention.title")}
          </option>
          {operationStateSchema.options.map((state) => (
            <option key={state} value={state}>
              {t("operations.states." + state)}
            </option>
          ))}
        </FilterSelect>
        <Button
          variant="outline"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          <RefreshCw aria-hidden />
          {t("operations.refresh")}
        </Button>
        {filters.size > 0 && (
          <Button
            variant="outline"
            onClick={() =>
              updateSearch((next) => {
                next.delete("task_id");
                next.delete("state");
                next.delete("kind");
                next.delete("cursor");
              })
            }
          >
            {t("operations.showAll")}
          </Button>
        )}
      </ListFilters>
      <QueryView query={query}>
        {query.data && (
          <>
            <Table
              aria-label={t("operations.title")}
              className="operations-table max-lg:block"
            >
              <TableHeader className="max-lg:sr-only">
                <TableRow>
                  <TableHead>{t("operations.kind")}</TableHead>
                  <TableHead>{t("operations.target")}</TableHead>
                  <TableHead>{t("listFilters.taskState")}</TableHead>
                  <TableHead>{t("operations.started")}</TableHead>
                  <TableHead>{t("operations.finished")}</TableHead>
                  <TableHead className="text-right">
                    {t("operations.actions")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="max-lg:block">
                {query.data.items.map((task) => (
                  <TableRow
                    key={task.kind + task.id}
                    className="max-lg:grid max-lg:grid-cols-1 max-lg:gap-y-1 max-lg:p-3"
                  >
                    <TableCell className="whitespace-normal">
                      <div className="font-medium">
                        {t("operations.kinds." + task.kind)}
                      </div>
                      <div className="break-all text-xs text-muted-foreground">
                        {task.id}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {task.name}
                      {task.owner_name && (
                        <span className="text-muted-foreground lg:block">
                          {task.name && <span className="lg:hidden"> · </span>}
                          {task.owner_name}
                        </span>
                      )}
                      {!task.name && !task.owner_name && (
                        <span className="max-lg:hidden">—</span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <Badge
                        variant={
                          task.state === "failed" ? "destructive" : "outline"
                        }
                      >
                        {t("operations.states." + task.state)}
                      </Badge>
                      {["queued", "running", "pending", "unknown"].includes(
                        task.state,
                      ) && (
                        <p className="flex items-start gap-2 text-sm leading-relaxed">
                          {task.state === "unknown" ||
                          task.kind === "script" ? (
                            <CircleAlert
                              aria-hidden="true"
                              className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400"
                            />
                          ) : (
                            <Clock3
                              aria-hidden="true"
                              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                            />
                          )}
                          {t(
                            "operations.guidance." +
                              (task.kind === "script" ? "unknown" : task.state),
                          )}
                        </p>
                      )}
                      {task.error_code && (
                        <ExecutionIssue code={task.error_code} />
                      )}
                    </TableCell>
                    {(["started", "finished"] as const).map((key) => (
                      <TableCell
                        key={key}
                        className="tabular-nums max-lg:text-xs"
                      >
                        <span className="mr-2 text-muted-foreground lg:hidden">
                          {t("operations." + key)}
                        </span>
                        {time(
                          task[
                            key === "started" ? "started_at" : "finished_at"
                          ],
                        )}
                      </TableCell>
                    ))}
                    <TableCell>
                      <div className="flex flex-wrap justify-end gap-1">
                        <Button size="sm" variant="ghost" asChild>
                          <Link
                            to={
                              "/admin/audit?object=operation&resource_id=" +
                              task.id
                            }
                          >
                            {t("adminAudit.title")}
                          </Link>
                        </Button>
                        {task.can_cancel && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setSelected({ task, action: "cancel" })
                            }
                          >
                            {t("operations.cancel")}
                          </Button>
                        )}
                        {task.can_retry && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setSelected({ task, action: "retry" })
                            }
                          >
                            {t("operations.retry")}
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {query.data.items.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center">
                      {t("operations.empty")}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
            <Pager
              cursor={cursor}
              next={query.data.next_cursor}
              onChange={(value) =>
                updateSearch((next) => {
                  value ? next.set("cursor", value) : next.delete("cursor");
                })
              }
            />
          <section className="rounded-lg border p-3 space-y-2">
              <h2 className="text-sm!">{t("operations.components")}</h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  [
                    "fetcher",
                    query.data.components.fetcher
                      ? "configured"
                      : "unconfigured",
                  ],
                  [
                    "scripts",
                    query.data.components.scripts
                      ? "configured"
                      : "unconfigured",
                  ],
                  ["generation", "onDemand"],
                ].map(([key, value]) => (
                  <div className="flex items-center gap-2" key={key}>
                    <p className="text-sm">{t("operations." + key)}</p>
                    <Badge variant="outline">{t("operations." + value)}</Badge>
                  </div>
                ))}
                <div className="flex items-center gap-2">
                  <p className="text-sm">{t("operations.agents")}</p>
                  <strong>
                    {query.data.components.agents ??
                      t("operations.unavailable")}
                  </strong>
                </div>
              </div>
              <p className="text-sm text-muted-foreground">
                {t("operations.observation", {
                  time: time(query.data.sampled_at),
                })}
              </p>
            </section>
            </>
        )}
      </QueryView>
      <aside className="rounded-lg border bg-muted/30 p-4 text-sm">
        {t("operations.boundary")}
      </aside>
      {selected && !denied && (
        <Modal
          presentation="drawer"
          open
          title={t("operations." + selected.action)}
          description={
            selected.task.name ?? t("operations.kinds." + selected.task.kind)
          }
          onOpenChange={(open) => {
            if (!open && !command.isPending) setSelected(null);
          }}
        >
          <p>{t("operations." + selected.action + "Impact")}</p>
          <Feedback error={command.error} />
          <div className="mt-5 flex gap-3">
            <Button
              disabled={command.isPending}
              onClick={async () => {
                try {
                  await command.mutateAsync({
                    path:
                      "/admin/operations/" +
                      selected.task.kind +
                      "/" +
                      selected.task.id,
                    input: {
                      action: selected.action,
                      ...(selected.action === "retry"
                        ? { revision: selected.task.revision }
                        : {}),
                    },
                  });
                  setSelected(null);
                } catch {}
              }}
            >
              {t(
                command.isPending
                  ? "common.working"
                  : "operations." + selected.action,
              )}
            </Button>
            <Button
              variant="outline"
              disabled={command.isPending}
              onClick={() => setSelected(null)}
            >
              {t("operations.back")}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
