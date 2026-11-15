import { useDNSOperation } from "./dns-operation";
import { DNSRecoveryDialog } from "./dns-recovery";
import {
  DNSPreviewSummary,
  DNSPreviewEditor,
  type DNSPreviewTarget,
} from "./dns-preview";
import { useState, useContext } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ChevronDown, KeyRound } from "lucide-react";
import {
  nodeDNSBindingSchema,
  dnsOperationSchema,
  dnsConnectionsSchema,
  dnsConnectionSchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleQuery, ActorContext } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";
import { HelpTip } from "../../components/help-tip";
import {
  DNSCredentialEditor,
  DNSCredentialRevoke,
} from "./dns-credential-forms";
type Connection = z.infer<typeof dnsConnectionSchema>;
type Operation = z.infer<typeof dnsOperationSchema>;
type Action =
  | { kind: "create" }
  | { kind: "recover"; connection: Connection; operation: Operation }
  | { kind: "rotate" | "revoke" | "preview"; connection: Connection };
export function DNSConnections({ target }: { target: DNSPreviewTarget }) {
  const { host } = target;
  const client = useQueryClient(),
    actor = useContext(ActorContext);
  const { t } = useTranslation(),
    [open, setOpen] = useState(false),
    [previewHidden, setPreviewHidden] = useState(false),
    [action, setAction] = useState<Action | null>(null),
    [created, setCreated] = useState<string | null>(null),
    operationQuery = useDNSOperation(target),
    bindingQuery = useCircleQuery(
      `/machines/${target.machineId}/nodes/${target.nodeId}/dns-binding`,
      nodeDNSBindingSchema,
    );
  const previewable =
    !!bindingQuery.data &&
    !bindingQuery.isError &&
    !bindingQuery.isFetching &&
    !bindingQuery.data.active;
  const op = operationQuery.data?.operation;
  const recovery =
    !operationQuery.isFetching &&
    !operationQuery.isError &&
    op &&
    ["submitting", "unconfirmed", "conflict"].includes(op.state)
      ? (connection: Connection) =>
          setAction({ kind: "recover", connection, operation: op })
      : undefined;
  return (
    <section
      className="flex min-w-0 flex-col gap-4 border-t pt-4"
      aria-label={t("dnsCredentials.title")}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <KeyRound className="size-4" aria-hidden />
          <h3>{t("dnsCredentials.title")}</h3>
          <HelpTip label={t("dnsCredentials.title")}>
            {t("dnsCredentials.help")}
          </HelpTip>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="ghost"
            aria-label={t("nodeConnection.refreshDNS")}
            disabled={operationQuery.isFetching || bindingQuery.isFetching}
            onClick={() => {
              setPreviewHidden(false);
              void client.invalidateQueries({
                queryKey: [
                  "circle",
                  actor,
                  `/machines/${target.machineId}/nodes/${target.nodeId}/dns-preview`,
                ],
              });
              void operationQuery.refetch();
              void bindingQuery.refetch();
            }}
          >
            {t("machines.refresh")}
          </Button>
          <Button
            variant="outline"
            onClick={() => setAction({ kind: "create" })}
          >
            {t("dnsCredentials.add")}
          </Button>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        {t("dnsCredentials.hint")}
      </p>
      <DNSPreviewSummary
        target={target}
        hidden={previewHidden}
        onRefresh={() => setPreviewHidden(false)}
      />
      {created && (
        <CreatedConnection
          previewable={previewable}
          onRecover={recovery}
          id={created}
          host={recovery && op ? op.host : host}
          onAction={(kind, connection) => setAction({ kind, connection })}
        />
      )}
      <Collapsible
        open={open}
        onOpenChange={(value) => {
          setOpen(value);
          if (value) setCreated(null);
        }}
      >
        <CollapsibleTrigger asChild>
          <Button variant="ghost" className="gap-2">
            <ChevronDown className="size-4" aria-hidden />
            {t(open ? "dnsCredentials.hide" : "dnsCredentials.show")}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-4">
          {open && (
            <ConnectionList
              previewable={previewable}
              onRecover={recovery}
              host={recovery && op ? op.host : host}
              onAction={(kind, connection) => setAction({ kind, connection })}
            />
          )}
        </CollapsibleContent>
      </Collapsible>
      {action?.kind === "recover" && (
        <DNSRecoveryDialog
          target={target}
          connection={action.connection}
          operation={action.operation}
          close={() => {
            setAction(null);
            void operationQuery.refetch();
          }}
        />
      )}
      {action?.kind === "preview" && (
        <DNSPreviewEditor
          target={target}
          connection={action.connection}
          close={() => setAction(null)}
          onStart={() => setPreviewHidden(true)}
          onDone={() => setPreviewHidden(false)}
        />
      )}
      {action?.kind === "create" && (
        <DNSCredentialEditor
          host={recovery && op ? op.host : host}
          close={() => setAction(null)}
          created={(id) => {
            setOpen(false);
            setCreated(id);
            setAction(null);
          }}
        />
      )}
      {action?.kind === "rotate" && (
        <DNSCredentialEditor
          snapshot={action.connection}
          host={recovery && op ? op.host : host}
          close={() => setAction(null)}
        />
      )}
      {action?.kind === "revoke" && (
        <DNSCredentialRevoke
          snapshot={action.connection}
          close={() => setAction(null)}
        />
      )}
    </section>
  );
}
type RowProps = {
  connection: Connection;
  host: string;
  previewable: boolean;
  onRecover?: (connection: Connection) => void;
  onAction: (
    kind: "rotate" | "revoke" | "preview",
    connection: Connection,
  ) => void;
};
function ConnectionCard({
  connection,
  host,
  onAction,
  onRecover,
  previewable,
}: RowProps) {
  const { t } = useTranslation();
  return (
    <article
      aria-label={connection.name}
      className="flex min-w-0 flex-col gap-3 rounded-lg border p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <strong className="min-w-0 break-words">{connection.name}</strong>
        <Badge variant="outline">
          {t(
            connection.status === "active"
              ? "dnsCredentials.saved"
              : "dnsCredentials.revoked",
          )}
        </Badge>
      </div>
      <p className="break-all text-sm text-muted-foreground">
        Cloudflare · {connection.zone_name}
      </p>
      <dl className="flex flex-col gap-2 text-sm">
        <div>
          <dt className="text-muted-foreground">
            {t("dnsCredentials.allowed")}
          </dt>
          <dd className="break-all">{connection.names.join(", ")}</dd>
        </div>
      </dl>
      {connection.status === "active" && (
        <>
          <p className="text-sm text-muted-foreground">
            {t(
              connection.names.includes(host.toLowerCase())
                ? "dnsCredentials.includesHost"
                : "dnsCredentials.otherHost",
              { host },
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            {connection.names.includes(host.toLowerCase()) &&
              (onRecover || previewable) && (
                <Button
                  size="sm"
                  onClick={() =>
                    onRecover
                      ? onRecover(connection)
                      : onAction("preview", connection)
                  }
                >
                  {t(onRecover ? "dnsRecovery.use" : "dnsPreview.title")}
                </Button>
              )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => onAction("rotate", connection)}
            >
              {t("dnsCredentials.rotate")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onAction("revoke", connection)}
            >
              {t("dnsCredentials.revoke")}
            </Button>
          </div>
        </>
      )}
    </article>
  );
}
function ConnectionList({
  host,
  onAction,
  onRecover,
  previewable,
}: Omit<RowProps, "connection">) {
  const { t } = useTranslation(),
    [cursors, setCursors] = useState([""]),
    cursor = cursors.at(-1)!,
    query = useCircleQuery("/dns-connections", dnsConnectionsSchema, cursor);
  return (
    <div
      role="region"
      aria-label={t("dnsCredentials.list")}
      className="flex flex-col gap-4"
    >
      <div className="flex justify-end">
        <Button
          variant="outline"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          {t("machines.refresh")}
        </Button>
      </div>
      <QueryView query={query}>
        {query.data && !query.isError && (
          <>
            {!query.data.items.length ? (
              <p className="text-sm text-muted-foreground">
                {t("dnsCredentials.empty")}
              </p>
            ) : (
              <div className="grid min-w-0 gap-3 lg:grid-cols-2">
                {query.data.items.map((connection) => (
                  <ConnectionCard
                    key={connection.id}
                    {...{ connection, host, onAction, onRecover, previewable }}
                  />
                ))}
              </div>
            )}
            {(cursors.length > 1 || query.data.next_cursor) && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={cursors.length === 1 || query.isFetching}
                  onClick={() => setCursors(cursors.slice(0, -1))}
                >
                  {t("dnsCredentials.previous")}
                </Button>
                <Button
                  variant="outline"
                  disabled={!query.data.next_cursor || query.isFetching}
                  onClick={() =>
                    query.data?.next_cursor &&
                    setCursors([...cursors, query.data.next_cursor])
                  }
                >
                  {t("dnsCredentials.next")}
                </Button>
              </div>
            )}
          </>
        )}
      </QueryView>
    </div>
  );
}
function CreatedConnection({
  id,
  host,
  onAction,
  onRecover,
  previewable,
}: { id: string } & Omit<RowProps, "connection">) {
  const { t } = useTranslation(),
    query = useCircleQuery("/dns-connections/" + id, dnsConnectionSchema);
  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="text-sm">
        {t("dnsCredentials.created")}
      </p>
      <QueryView query={query}>
        {query.data && !query.isError && (
          <ConnectionCard
            previewable={previewable}
            onRecover={onRecover}
            connection={query.data}
            host={host}
            onAction={onAction}
          />
        )}
      </QueryView>
    </div>
  );
}
