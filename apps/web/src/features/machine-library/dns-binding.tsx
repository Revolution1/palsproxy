import {siteDateTimeFormat} from "../../i18n";
import { DNSBindingMutation } from "./dns-binding-mutation";
import { useDNSOperation } from "./dns-operation";
import { useState } from "react";
import { DNSBindingDetach } from "./dns-binding-detach";
import { useTranslation } from "react-i18next";
import { nodeDNSBindingSchema, type z } from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { DNSRecordRows } from "./dns-record-preview";
export function NodeDNSBinding({
  machineId,
  nodeId,
  revision,
  hideEmpty = false,
}: {
  machineId: string;
  nodeId: string;
  revision: number;
  hideEmpty?: boolean;
}) {
  const { t } = useTranslation(),
    [detaching, setDetaching] = useState<NonNullable<
      z.infer<typeof nodeDNSBindingSchema>["active"]
    > | null>(null),
    query = useCircleQuery(
      `/machines/${machineId}/nodes/${nodeId}/dns-binding`,
      nodeDNSBindingSchema,
    );
  const [changing, setChanging] = useState<{
    action: "update" | "delete";
    snapshot: NonNullable<z.infer<typeof nodeDNSBindingSchema>["active"]>;
    revision: number;
  } | null>(null);
  const operation = useDNSOperation({ machineId, nodeId, revision, host: "" });
  const pending =
    operation.isError ||
    operation.isFetching ||
    !!(
      operation.data?.operation &&
      !["confirmed", "cancelled"].includes(operation.data.operation.state)
    );
  if (
    hideEmpty &&
    !query.isError &&
    !query.isFetching &&
    query.data &&
    !query.data.active &&
    !query.data.latest_detached
  )
    return null;
  return (
    <section
      aria-label={t("dnsBinding.title")}
      className="flex min-w-0 flex-col gap-3 border-t pt-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3>{t("dnsBinding.title")}</h3>
        <Button
          size="sm"
          variant="ghost"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {t("machines.refresh")}
        </Button>
      </div>
      <QueryView query={query}>
        {query.data && !query.isError && !query.isFetching && (
          <>
            {!query.data.active && !query.data.latest_detached ? (
              <p className="text-sm text-muted-foreground">
                {t("dnsBinding.empty")}
              </p>
            ) : null}
            {query.data.active && (
              <div className="flex min-w-0 flex-col gap-3">
                <BindingSnapshot
                  snapshot={query.data.active}
                  revision={revision}
                />
                <div className="flex flex-wrap gap-2">
                  {(["update", "delete"] as const).map((action) => (
                    <Button
                      key={action}
                      variant="outline"
                      disabled={pending}
                      onClick={() =>
                        setChanging({
                          action,
                          snapshot: query.data!.active!,
                          revision,
                        })
                      }
                    >
                      {t(`dnsMutation.${action}`)}
                    </Button>
                  ))}
                  <Button
                    disabled={pending}
                    variant="outline"
                    className="self-start"
                    onClick={() => setDetaching(query.data!.active!)}
                  >
                    {t("dnsDetach.title")}
                  </Button>
                </div>
                {pending && (
                  <p className="text-sm text-muted-foreground">
                    {t("dnsMutation.pending")}
                  </p>
                )}
              </div>
            )}{" "}
            {query.data.latest_detached && (
              <BindingSnapshot
                snapshot={query.data.latest_detached}
                detachedAt={query.data.latest_detached.detached_at}
                detachedReason={query.data.latest_detached.reason}
                revision={revision}
              />
            )}
          </>
        )}
      </QueryView>
      {changing && (
        <DNSBindingMutation
          machineId={machineId}
          nodeId={nodeId}
          revision={changing.revision}
          snapshot={changing.snapshot}
          action={changing.action}
          close={() => {
            setChanging(null);
            void query.refetch();
            void operation.refetch();
          }}
        />
      )}
      {detaching && (
        <DNSBindingDetach
          machineId={machineId}
          nodeId={nodeId}
          snapshot={detaching}
          refresh={() => void query.refetch()}
          close={() => {
            setDetaching(null);
            void query.refetch();
          }}
        />
      )}
    </section>
  );
}
function BindingSnapshot({
  snapshot,
  detachedAt,
  detachedReason,
  revision,
}: {
  snapshot: NonNullable<z.infer<typeof nodeDNSBindingSchema>["active"]>;
  detachedAt?: number;
  detachedReason?: "manual" | "node_archived" | "deleted";
  revision: number;
}) {
  const { t, i18n } = useTranslation(),
    format = (time: number) =>
      siteDateTimeFormat(i18n.language, {
        dateStyle: "short",
        timeStyle: "medium",
      }).format(time * 1000);
  return (
    <article className="flex min-w-0 flex-col gap-3 rounded-lg border bg-muted/20 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">
          {t(
            detachedAt === undefined
              ? "dnsBinding.active"
              : detachedReason === "deleted"
                ? "dnsBinding.deleted"
                : "dnsBinding.detached",
          )}
        </Badge>
        <strong className="break-all text-sm">{snapshot.host}</strong>
      </div>
      <p className="break-words text-sm text-muted-foreground">
        {t("dnsBinding.connection", { name: snapshot.connection.name })} ·{" "}
        {t(
          snapshot.connection.status === "revoked"
            ? "dnsCredentials.revoked"
            : "dnsBinding.accessSaved",
        )}
      </p>
      <p className="text-xs text-muted-foreground">
        {t("dnsBinding.confirmedAt", { time: format(snapshot.created_at) })}
      </p>
      {detachedAt !== undefined && (
        <p className="text-xs text-muted-foreground">
          {t(
            detachedReason === "deleted"
              ? "dnsBinding.deletedAt"
              : "dnsBinding.detachedAt",
            { time: format(detachedAt) },
          )}
        </p>
      )}
      <DNSRecordRows
        records={snapshot.records.map((r) => ({
          name: snapshot.host,
          type: r.type,
          content: r.address,
          ttl: r.ttl,
          proxied: r.proxied,
        }))}
      />
      <p className="text-sm text-muted-foreground">
        {t(
          detachedAt === undefined
            ? "dnsBinding.snapshotHint"
            : detachedReason === "deleted"
              ? "dnsBinding.deletedHint"
              : detachedReason === "manual"
                ? "dnsDetach.detachedHint"
                : "dnsBinding.detachedHint",
        )}
      </p>
      {detachedAt === undefined && snapshot.node_revision !== revision && (
        <p className="text-sm text-muted-foreground">
          {t("dnsBinding.changed")}
        </p>
      )}
    </article>
  );
}
