import {siteDateTimeFormat} from "../../i18n";
import { DNSAddressFields, splitDNSAddresses } from "./dns-address-fields";
import { DNSOperationPanel, useDNSOperation } from "./dns-operation";
import { DNSPreviewRecords } from "./dns-record-preview";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import {
  nodeDNSPreviewInputSchema,
  nodeDNSPreviewSchema,
  type dnsConnectionSchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "../circle/hooks";
import { QueryView, Feedback } from "../circle/common";
import { ApiError } from "../../lib/api";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { Alert, AlertDescription } from "../../components/ui/alert";
import { Modal } from "../../components/ui/common";
import { useUnsavedChanges } from "../../components/unsaved-changes";
import { useMachineClock } from "./clock";
export type DNSPreviewTarget = {
  machineId: string;
  nodeId: string;
  revision: number;
  host: string;
};
const pathFor = (target: DNSPreviewTarget) =>
  `/machines/${target.machineId}/nodes/${target.nodeId}/dns-preview`;
export function DNSPreviewSummary({
  target,
  hidden,
  onRefresh,
}: {
  target: DNSPreviewTarget;
  hidden: boolean;
  onRefresh: () => void;
}) {
  const { t, i18n } = useTranslation(),
    query = useCircleQuery(pathFor(target), nodeDNSPreviewSchema),
    now = useMachineClock(),
    operationQuery = useDNSOperation(target);
  const absent =
    query.error instanceof ApiError && query.error.code === "not_found";
  const stale =
    query.error instanceof ApiError && query.error.code === "revision_conflict";
  const submitted =
    !operationQuery.isError &&
    !operationQuery.isFetching &&
    !!operationQuery.data?.operation &&
    ["submitting", "unconfirmed", "conflict", "confirmed"].includes(
      operationQuery.data.operation.state,
    );
  const data = query.data,
    expired =
      !!data &&
      (data.node_revision !== target.revision || data.expires_at * 1000 <= now);
  if (absent && !query.isFetching && !hidden)
    return (
      <DNSOperationPanel
        target={target}
        preview={null}
        query={operationQuery}
        refreshPreview={() => void query.refetch()}
      />
    );
  return (
    <section
      aria-label={t("dnsPreview.latest")}
      className="flex min-w-0 flex-col gap-3 rounded-lg border bg-muted/20 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-medium">{t("dnsPreview.latest")}</h4>
        <Button
          aria-label={t("dnsPreview.refresh")}
          size="sm"
          variant="ghost"
          disabled={query.isFetching}
          onClick={() => {
            onRefresh();
            void query.refetch();
          }}
        >
          {t("machines.refresh")}
        </Button>
      </div>
      {hidden ? (
        <p className="text-sm text-muted-foreground">
          {t("dnsPreview.hidden")}
        </p>
      ) : absent ? (
        <p className="text-sm text-muted-foreground">
          {t(submitted ? "dnsRecovery.previewUnavailable" : "dnsPreview.empty")}
        </p>
      ) : stale || (expired && !query.isError) ? (
        <Alert>
          <AlertDescription>
            {t(
              submitted
                ? "dnsRecovery.previewUnavailable"
                : "dnsPreview.expired",
            )}
          </AlertDescription>
        </Alert>
      ) : (
        <QueryView query={query}>
          {data && !query.isError && !query.isFetching && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">
                  {t(
                    data.state === "blocked"
                      ? "dnsPreview.blocked"
                      : !operationQuery.isError &&
                          !operationQuery.isFetching &&
                          operationQuery.data?.operation?.preview_id ===
                            data.id &&
                          operationQuery.data.operation.state === "confirmed"
                        ? "dnsOperation.confirmedPreview"
                        : data.consumed
                          ? "dnsMutationStatus.consumed"
                          : "dnsPreview.ready",
                  )}
                </Badge>
                <span className="break-all text-sm">{data.host}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                {t("dnsPreview.checked", {
                  time: siteDateTimeFormat(i18n.language, {
                    dateStyle: "short",
                    timeStyle: "medium",
                  }).format(data.checked_at * 1000),
                })}
              </p>
              {data.conflicts.length > 0 && (
                <ul className="space-y-2 text-sm">
                  {data.conflicts.map((c, index) => (
                    <li key={index}>
                      <span>{t("dnsPreview.conflicts." + c.reason)}</span>
                      {c.name && (
                        <span className="block break-all text-muted-foreground">
                          {c.name}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {data.changes.length > 0 && (
                <DNSPreviewRecords changes={data.changes} />
              )}
              <p className="text-sm text-muted-foreground">
                {t(
                  data.consumed
                    ? "dnsMutationStatus.consumedHint"
                    : "dnsPreview.notApplied",
                )}
              </p>
            </>
          )}
        </QueryView>
      )}
      <DNSOperationPanel
        target={target}
        preview={
          !hidden && !query.isError && !query.isFetching && !expired
            ? (data ?? null)
            : null
        }
        query={operationQuery}
        refreshPreview={() => void query.refetch()}
      />
    </section>
  );
}
export function DNSPreviewEditor({
  target,
  connection,
  close,
  onStart,
  onDone,
}: {
  target: DNSPreviewTarget;
  connection: z.infer<typeof dnsConnectionSchema>;
  close: () => void;
  onStart: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation(),
    mutation = useCircleCommand(nodeDNSPreviewSchema),
    [invalid, setInvalid] = useState(false);
  const form = useForm({ defaultValues: { ipv4: "", ipv6: "", ttl: "300" } }),
    guard = useUnsavedChanges(form.formState.isDirty);

  return (
    <Modal
      open
      title={t("dnsPreview.title")}
      description={t("dnsPreview.hint")}
      onOpenChange={(open) =>
        !open && !mutation.isPending && guard.discard(close)
      }
    >
      <div className="min-w-0 rounded-md bg-muted p-3 text-sm">
        <strong className="block break-all">{target.host}</strong>
        <span className="break-words text-muted-foreground">
          {connection.name} · {connection.zone_name}
        </span>
      </div>
      <form
        onChange={() => {
          setInvalid(false);
          if (!mutation.isPending) mutation.reset();
        }}
        noValidate
        className="dns-credential-form flex flex-col gap-4"
        onSubmit={form.handleSubmit((values) => {
          const parsed = nodeDNSPreviewInputSchema.safeParse({
            node_revision: target.revision,
            connection_id: connection.id,
            connection_revision: connection.revision,
            ipv4: splitDNSAddresses(values.ipv4),
            ipv6: splitDNSAddresses(values.ipv6),
            ttl: Number(values.ttl),
          });
          setInvalid(!parsed.success);
          if (!parsed.success) {
            form.setFocus(
              !values.ipv4 && !values.ipv6
                ? "ipv4"
                : parsed.error.issues[0]?.path[0] === "ttl"
                  ? "ttl"
                  : parsed.error.issues[0]?.path[0] === "ipv6"
                    ? "ipv6"
                    : "ipv4",
            );
            return;
          }
          onStart();
          mutation.mutate(
            { path: pathFor(target), input: parsed.data },
            {
              onSuccess: () =>
                guard.saved(() => {
                  onDone();
                  close();
                }),
            },
          );
        })}
      >
        <DNSAddressFields
          form={form}
          disabled={mutation.isPending}
          prefix="dns-preview"
        />
        {invalid && (
          <Alert role="alert" variant="destructive">
            <AlertDescription>{t("errors.invalid_input")}</AlertDescription>
          </Alert>
        )}
        <Feedback error={mutation.error} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={mutation.isPending}>
            {t(mutation.isPending ? "dnsPreview.checking" : "dnsPreview.title")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={mutation.isPending}
            onClick={() => guard.discard(close)}
          >
            {t("machines.cancel")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
