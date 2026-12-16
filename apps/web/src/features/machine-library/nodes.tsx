import { NodeStateBadge } from "./node-state";
import type { Notice } from "./setup-state-badge";
import { CertificateStatus } from "./certificates";
import { useObservationClock } from "./observation-clock";
import { StatusBadge } from "../../components/status-badge";
import { Plus, RefreshCw, Network, UsersRound } from "lucide-react";
import { nodeProtocolLabel, nodeEndpoint } from "./node-protocol";
import { Link, useSearchParams } from "react-router-dom";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  machineConnectionState,
  nodesResponseSchema,
  usesManagedTLS,
  machineCertificatesSchema,
  nodeSummarySchema,
  z,
  type Machine,
} from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView, Pager } from "../circle/common";
import { FilterSelect } from "../../components/list-filters";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { HelpTip } from "../../components/help-tip";
import { NodeEditor, NodeArchive } from "./node-forms";
type Node = z.infer<typeof nodeSummarySchema>;
type Snapshot = z.infer<typeof nodesResponseSchema>;
export function MachineNodes({
  machine,
  notice,
}: {
  machine: Machine;
  notice?: Notice;
}) {
  const [search, setSearch] = useSearchParams();
  const status =
      search.get("node_status") === "archived" ? "archived" : "active",
    cursor = search.get("node_cursor") ?? "";
  const change = (key: string, value: string) =>
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key !== "node_cursor") next.delete("node_cursor");
      return next;
    });
  const { t, i18n } = useTranslation(),
    query = useCircleQuery(
      "/machines/" + machine.id + "/nodes?status=" + status,
      nodesResponseSchema,
      cursor,
    );
  const certificates = useCircleQuery(
    "/machines/" + machine.id + "/certificates",
    machineCertificatesSchema,
  );
  const now = useObservationClock(certificates.refetch);
  const observed = new Map(
    certificates.isSuccess
      ? certificates.data.items.map((item) => [item.node_id, item])
      : [],
  );
  const [editor, setEditor] = useState<{
    snapshot: Snapshot;
    node?: Node;
  } | null>(null);
  const [archiving, setArchiving] = useState<{
    snapshot: Snapshot;
    node: Node;
  } | null>(null);
  const number = new Intl.NumberFormat(i18n.language);
  return (
    <section className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2">
          <Network className="size-4 text-muted-foreground" aria-hidden />
          {t("nodes.title")}
          <HelpTip label={t("nodes.title")}>
            {t("nodeDetail.appliedHint")}
          </HelpTip>
        </h3>
        {status === "active" && (
          <Button
            disabled={
              !query.data ||
              query.isError ||
              machine.enrollment_state !== "paired" ||
              query.isFetching
            }
            onClick={() => setEditor({ snapshot: query.data! })}
          >
            <Plus aria-hidden />
            {t("nodes.add")}
          </Button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        {t(status === "archived" ? "nodeDetail.archivedHint" : "nodes.hint")}
      </p>
      {machine.enrollment_state === "pending" && (
        <p className="text-sm">{t("nodes.pairFirst")}</p>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b pb-4">
        <FilterSelect
          label={t("nodeDetail.statusTitle")}
          value={status}
          className="w-full sm:w-56"
          onChange={({ target }) => change("node_status", target.value)}
        >
          {(["active", "archived"] as const).map((value) => (
            <option key={value} value={value}>
              {t("nodeDetail.list." + value)}
            </option>
          ))}
        </FilterSelect>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {status === "active" && query.data && !query.isError && (
            <p className="text-sm text-muted-foreground">
              {t("nodes.versions", {
                desired: number.format(query.data.desired_revision),
                applied: machine.heartbeat
                  ? number.format(machine.heartbeat.applied_revision)
                  : t("machines.never"),
              })}
            </p>
          )}
          <Button
            size="icon"
            variant="ghost"
            aria-label={t("machines.refresh")}
            disabled={query.isFetching || certificates.isFetching}
            onClick={() => {
              void query.refetch();
              void certificates.refetch();
            }}
          >
            <RefreshCw aria-hidden />
          </Button>
        </div>
      </div>
      <QueryView query={query}>
        {query.data && !query.isError && (
          <>
            {query.data.items.length === 0 && (
              <p className="text-sm">
                {t(
                  status === "archived"
                    ? "nodeDetail.archivedEmpty"
                    : "nodes.empty",
                )}
              </p>
            )}
            {query.data.items.map((node) => {
              const observation = observed.get(node.node_id);
              return (
                <article
                  key={node.node_id}
                  className="flex flex-wrap items-center justify-between gap-3 border-t pt-4"
                >
                  <div className="min-w-0 flex-1 basis-72 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="font-medium [overflow-wrap:anywhere]">
                        {node.name}
                      </h4>
                      <Badge variant="outline">
                        {nodeProtocolLabel(node.settings)}
                      </Badge>
                      {!node.archived_at && (
                        <NodeStateBadge
                          machine={machine}
                          node={node}
                          now={now}
                          notice={notice}
                        />
                      )}
                      {node.archived_at && (
                        <Badge variant="outline">{t("sources.archived")}</Badge>
                      )}
                      {node.paused && !node.archived_at && (
                        <Badge variant="secondary">
                          {t("nodeState.pausedIntent")}
                        </Badge>
                      )}
                    </div>
                    <p className="break-all font-mono text-xs text-muted-foreground">
                      {nodeEndpoint(node.settings)}
                    </p>
                    {!node.archived_at && (
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <UsersRound className="size-3.5" aria-hidden />
                        {t("nodes.membersCount", {
                          count: number.format(node.member_ids.length),
                        })}
                      </p>
                    )}
                    {!node.archived_at && usesManagedTLS(node.settings) && (
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <Link
                          className="text-info hover:underline"
                          to={
                            "/machines/" +
                            machine.id +
                            "/nodes/" +
                            node.node_id +
                            "?tab=connection"
                          }
                        >
                          {t("monitorView.certificate")}
                        </Link>
                        {certificates.isError ? (
                          <StatusBadge tone="warning">
                            {t("monitorView.certError")}
                          </StatusBadge>
                        ) : observation ? (
                          <CertificateStatus
                            item={observation}
                            validUntil={certificates.data?.valid_until}
                            now={now}
                            compact
                          />
                        ) : (
                          certificates.isSuccess && (
                            <StatusBadge tone="warning">
                              {t("certificates.unknown")}
                            </StatusBadge>
                          )
                        )}
                      </div>
                    )}
                    {!node.archived_at &&
                      node.inactive_member_ids.length > 0 && (
                        <p role="status" className="text-sm text-warning">
                          {t("nodes.inactive")}
                        </p>
                      )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Button asChild size="sm" variant="outline">
                      <Link
                        aria-label={t("nodeDetail.open")}
                        to={`/machines/${machine.id}/nodes/${node.node_id}?node_status=${status}`}
                      >
                        {t("nodeDetail.actions.view")}
                      </Link>
                    </Button>
                    {!node.archived_at && (
                      <>
                        <Button
                          aria-label={t("nodes.edit")}
                          size="sm"
                          variant="ghost"
                          disabled={
                            machine.enrollment_state !== "paired" ||
                            query.isFetching
                          }
                          onClick={() =>
                            setEditor({ snapshot: query.data!, node })
                          }
                        >
                          {t("nodeDetail.actions.edit")}
                        </Button>
                        <Button
                          aria-label={t("nodes.archive")}
                          size="sm"
                          variant="ghost"
                          disabled={query.isFetching}
                          onClick={() =>
                            setArchiving({ snapshot: query.data!, node })
                          }
                        >
                          {t("nodeDetail.actions.archive")}
                        </Button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </>
        )}
        <Pager
          cursor={cursor}
          next={query.isError ? null : query.data?.next_cursor}
          onChange={(value) => change("node_cursor", value)}
        />
      </QueryView>
      {editor && (
        <NodeEditor
          machineName={machine.name}
          observedIP={
            machineConnectionState(machine, Date.now()) === "connected"
              ? machine.heartbeat?.observed_ip
              : undefined
          }
          machineId={machine.id}
          {...editor}
          close={() => setEditor(null)}
        />
      )}
      {archiving && (
        <NodeArchive
          machineId={machine.id}
          {...archiving}
          close={() => setArchiving(null)}
        />
      )}
    </section>
  );
}
