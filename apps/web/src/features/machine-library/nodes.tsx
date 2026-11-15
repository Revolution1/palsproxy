import { nodeProtocolLabel, nodeEndpoint } from "./node-protocol";
import { Link, useSearchParams } from "react-router-dom";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  nodesResponseSchema,
  nodeSummarySchema,
  z,
  type Machine,
} from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView, Pager } from "../circle/common";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { HelpTip } from "../../components/help-tip";
import { NodeEditor, NodeArchive } from "./node-forms";
type Node = z.infer<typeof nodeSummarySchema>;
type Snapshot = z.infer<typeof nodesResponseSchema>;
export function MachineNodes({ machine }: { machine: Machine }) {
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
    <section className="space-y-4 mt-6 border-t pt-4">
      <div className="flex gap-2">
        {(["active", "archived"] as const).map((value) => (
          <Button
            key={value}
            variant={status === value ? "secondary" : "ghost"}
            aria-pressed={status === value}
            onClick={() => change("node_status", value)}
          >
            {t("nodeDetail.list." + value)}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2">
          {t(status === "archived" ? "nodeDetail.list.archived" : "nodes.title")}
          <HelpTip label={t(status === "archived" ? "nodeDetail.list.archived" : "nodes.title")}>{t(status === "archived" ? "nodeDetail.archivedHint" : "nodes.hint")}</HelpTip>
        </h3>
        {status === "active" && (
          <Button
            variant="outline"
            disabled={
              !query.data ||
              query.isError ||
              machine.enrollment_state !== "paired" ||
              query.isFetching
            }
            onClick={() => setEditor({ snapshot: query.data! })}
          >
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
      <QueryView query={query}>
        {query.data && !query.isError && (
          <>
            {status === "active" && (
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
              variant="ghost"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              {t("machines.refresh")}
            </Button>
            {query.data.items.length === 0 && (
              <p className="text-sm">
                {t(
                  status === "archived"
                    ? "nodeDetail.archivedEmpty"
                    : "nodes.empty",
                )}
              </p>
            )}
            {query.data.items.map((node) => (
              <article
                key={node.node_id}
                className="rounded-lg border p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="font-medium">{node.name}</h4>
                  <Badge variant="outline">{nodeProtocolLabel(node.settings)}</Badge>
                  {node.archived_at && (
                    <Badge variant="outline">{t("sources.archived")}</Badge>
                  )}
                  {node.paused && !node.archived_at && (
                    <Badge variant="secondary">
                      {t("nodeState.pausedIntent")}
                    </Badge>
                  )}
                </div>
                <p className="break-all text-sm">
                  {nodeEndpoint(node.settings)}
                </p>
                {!node.archived_at && (
                  <p className="text-sm text-muted-foreground">
                    {t("nodes.membersCount", {
                      count: number.format(node.member_ids.length),
                    })}
                  </p>
                )}
                {!node.archived_at && node.inactive_member_ids.length > 0 && (
                  <p role="status" className="text-sm">
                    {t("nodes.inactive")}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button asChild variant="outline">
                    <Link to={`/machines/${machine.id}/nodes/${node.node_id}?node_status=${status}`}>
                      {t("nodeDetail.open")}
                    </Link>
                  </Button>
                  {!node.archived_at && (
                    <>
                      <Button
                        variant="outline"
                        disabled={
                          machine.enrollment_state !== "paired" ||
                          query.isFetching
                        }
                        onClick={() =>
                          setEditor({ snapshot: query.data!, node })
                        }
                      >
                        {t("nodes.edit")}
                      </Button>
                      <Button
                        variant="outline"
                        disabled={query.isFetching}
                        onClick={() =>
                          setArchiving({ snapshot: query.data!, node })
                        }
                      >
                        {t("nodes.archive")}
                      </Button>
                    </>
                  )}
                </div>
              </article>
            ))}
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
