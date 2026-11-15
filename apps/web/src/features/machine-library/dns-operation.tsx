import {siteDateTimeFormat} from "../../i18n";
import { DNSMutationResume } from "./dns-mutation-resume";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  nodeDNSBindingSchema,
  dnsOperationSchema,
  latestDNSOperationSchema,
  nodeDNSPreviewSchema,
  okSchema,
  z,
} from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "../circle/hooks";
import { QueryView, Feedback } from "../circle/common";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { Alert, AlertDescription } from "../../components/ui/alert";
import { Modal } from "../../components/ui/common";
import { isUnconfirmedMutation } from "../../lib/api";
import { DNSPreviewRecords } from "./dns-record-preview";
import { useMachineClock } from "./clock";
import type { DNSPreviewTarget } from "./dns-preview";
type Preview = z.infer<typeof nodeDNSPreviewSchema>;
type Operation = z.infer<typeof dnsOperationSchema>;
const pathFor = (target: DNSPreviewTarget) =>
  `/machines/${target.machineId}/nodes/${target.nodeId}/dns-operation`;
export const useDNSOperation = (target: DNSPreviewTarget) =>
  useCircleQuery(
    pathFor(target),
    latestDNSOperationSchema,
    "",
    (data) =>
      data?.operation?.state === "submitting" &&
      Date.now() - data.operation.updated_at * 1000 < 30000,
  );
const responseSchema = z.union([dnsOperationSchema, okSchema]);
export function DNSOperationPanel({
  target,
  preview,
  query,
  refreshPreview,
}: {
  target: DNSPreviewTarget;
  preview: Preview | null;
  query: ReturnType<typeof useDNSOperation>;
  refreshPreview: () => unknown;
}) {
  const { t, i18n } = useTranslation(),
    [action, setAction] = useState<
      "confirm" | "resume" | "cancel" | "mutation-resume" | null
    >(null),
    mutation = useCircleCommand(dnsOperationSchema),
    now = useMachineClock(),
    binding = useCircleQuery(
      `/machines/${target.machineId}/nodes/${target.nodeId}/dns-binding`,
      nodeDNSBindingSchema,
    );
  const op = query.data?.operation,
    fresh =
      !!preview &&
      preview.state === "changes" &&
      preview.expires_at * 1000 > now &&
      preview.node_revision === target.revision;
  const current = !op || op.node_revision === target.revision;
  const confirm =
    fresh &&
    !preview!.consumed &&
    (!op ||
      ((op.state === "cancelled" ||
        (op.state === "confirmed" &&
          binding.data &&
          !binding.data.active &&
          !binding.isError &&
          !binding.isFetching)) &&
        op.preview_id !== preview!.id));
  const resume =
    !!op &&
    op.state === "prepared" &&
    current &&
    (op.kind === "create"
      ? fresh && op.preview_id === preview!.id
      : op.preview_expires_at * 1000 > now);
  const refresh = () => {
    void query.refetch();
    refreshPreview();
  };
  if (
    !action &&
    !mutation.isPending &&
    !preview &&
    !op &&
    query.data &&
    !query.isError &&
    !query.isFetching
  )
    return null;
  return (
    <section
      aria-label={t("dnsOperation.title")}
      className="flex min-w-0 flex-col gap-3 border-t pt-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-medium">{t("dnsOperation.title")}</h4>
        <Button
          variant="ghost"
          size="sm"
          disabled={query.isFetching || mutation.isPending}
          onClick={refresh}
        >
          {t("machines.refresh")}
        </Button>
      </div>
      <QueryView query={query}>
        {query.data && !query.isError && !query.isFetching && (
          <>
            {op ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">
                    {t(
                      op.kind === "delete" && op.state === "confirmed"
                        ? "dnsMutationStatus.deleted"
                        : "dnsOperation.states." + op.state,
                    )}
                  </Badge>
                  <span className="break-all text-sm">{op.host}</span>
                  <span className="text-xs text-muted-foreground">
                    {t("dnsMutationStatus.kinds." + op.kind)}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {t(
                    op.kind === "delete" && op.state === "confirmed"
                      ? "dnsMutationStatus.deletedHint"
                      : "dnsOperation.hints." + op.state,
                    {
                      count: op.confirmed_record_count,
                    },
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t("dnsOperation.updated", {
                    time: siteDateTimeFormat(i18n.language, {
                      dateStyle: "short",
                      timeStyle: "medium",
                    }).format(op.updated_at * 1000),
                  })}
                </p>
                {!current && (
                  <Alert>
                    <AlertDescription>
                      {t(
                        op.state === "prepared"
                          ? "dnsOperation.changed"
                          : "dnsOperation.changedRecovery",
                      )}
                    </AlertDescription>
                  </Alert>
                )}
                {op.state === "prepared" && !resume && (
                  <p className="text-sm text-muted-foreground">
                    {t(
                      op.kind === "create"
                        ? "dnsOperation.stale"
                        : "dnsMutationStatus.preparedHint",
                    )}
                  </p>
                )}
                {["submitting", "unconfirmed", "conflict"].includes(
                  op.state,
                ) && (
                  <p className="text-sm text-muted-foreground">
                    {t("dnsRecovery.help")}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {resume && (
                    <Button
                      disabled={mutation.isPending}
                      onClick={() =>
                        setAction(
                          op.kind === "create" ? "resume" : "mutation-resume",
                        )
                      }
                    >
                      {t("dnsOperation.resume")}
                    </Button>
                  )}
                  {op.state === "prepared" && (
                    <Button
                      variant="outline"
                      disabled={mutation.isPending}
                      onClick={() => setAction("cancel")}
                    >
                      {t("dnsOperation.cancel")}
                    </Button>
                  )}
                  {["submitting", "unconfirmed", "conflict"].includes(
                    op.state,
                  ) && (
                    <Button
                      variant="outline"
                      disabled={mutation.isPending}
                      onClick={() =>
                        mutation.mutate(
                          {
                            path: pathFor(target) + `/${op.id}/retry`,
                            revision: op.revision,
                          },
                          { onError: () => void query.refetch() },
                        )
                      }
                    >
                      {t("dnsOperation.recover")}
                    </Button>
                  )}
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("dnsOperation.empty")}
              </p>
            )}
            {confirm && (
              <Button
                className="self-start"
                onClick={() => setAction("confirm")}
              >
                {t("dnsOperation.confirm")}
              </Button>
            )}
            {op?.state === "cancelled" && !confirm && (
              <p className="text-sm text-muted-foreground">
                {t("dnsOperation.regenerate")}
              </p>
            )}
          </>
        )}
      </QueryView>
      <Feedback error={mutation.error} pending={mutation.isPending} />
      {action === "mutation-resume" && op && (
        <DNSMutationResume
          op={op}
          close={() => {
            setAction(null);
            refresh();
          }}
        />
      )}
      {action && action !== "mutation-resume" && (
        <DNSOperationDialog
          target={target}
          preview={preview}
          op={op ?? null}
          action={action}
          query={query}
          close={() => {
            setAction(null);
            refresh();
          }}
        />
      )}
    </section>
  );
}
function DNSOperationDialog({
  target,
  preview: initialPreview,
  op: initialOperation,
  action,
  query,
  close,
}: {
  target: DNSPreviewTarget;
  preview: Preview | null;
  op: Operation | null;
  action: "confirm" | "resume" | "cancel";
  query: ReturnType<typeof useDNSOperation>;
  close: () => void;
}) {
  const { t } = useTranslation(),
    mutation = useCircleCommand(responseSchema),
    [preview] = useState(initialPreview),
    [op] = useState(initialOperation),
    [checked, setChecked] = useState(false),
    now = useMachineClock();
  const uncertain = isUnconfirmedMutation(mutation.error),
    stale =
      action !== "cancel" &&
      (!preview ||
        preview.expires_at * 1000 <= now ||
        preview.node_revision !== target.revision);
  const command =
    action === "confirm"
      ? { path: pathFor(target), input: { preview_id: preview!.id } }
      : {
          path:
            pathFor(target) +
            `/${op!.id}/${action === "cancel" ? "cancel" : "retry"}`,
          revision: op!.revision,
        };
  const title = t(
    action === "cancel" ? "dnsOperation.cancel" : "dnsOperation.confirm",
  );
  const checking = query.isFetching;
  const submit = async () => {
    if (uncertain && !checked) {
      const result = await query.refetch();
      if (result.isError) return;
      const found = result.data?.operation;
      if (
        found &&
        (action === "confirm"
          ? found.preview_id === preview?.id
          : found.id === op?.id) &&
        (action !== "cancel" || found.state !== "prepared")
      ) {
        close();
        return;
      }
      setChecked(true);
      return;
    }
    if (mutation.error && !uncertain) {
      close();
      return;
    }
    mutation.mutate(command, {
      onSuccess: close,
      onError: () => void query.refetch(),
    });
  };
  return (
    <Modal
      open
      title={title}
      description={t(
        action === "cancel"
          ? "dnsOperation.cancelHint"
          : "dnsOperation.confirmHint",
      )}
      onOpenChange={(open) => !open && !mutation.isPending && close()}
    >
      <strong className="break-all">
        {op?.host ?? preview?.host ?? target.host}
      </strong>
      {action !== "cancel" && preview && (
        <DNSPreviewRecords changes={preview.changes} />
      )}
      {stale && !uncertain && (
        <Alert>
          <AlertDescription>{t("dnsOperation.stale")}</AlertDescription>
        </Alert>
      )}
      {uncertain && (
        <Alert>
          <AlertDescription>
            {t(checked ? "dnsOperation.retrySame" : "dnsOperation.uncertain")}
          </AlertDescription>
        </Alert>
      )}
      <Feedback error={mutation.error} pending={mutation.isPending} />
      {uncertain && <Feedback error={query.error} />}
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={
            mutation.isPending || checking || (stale && !mutation.error)
          }
          onClick={() => void submit()}
        >
          {t(
            uncertain && !checked
              ? "dnsOperation.checkResult"
              : mutation.error && !uncertain
                ? "dnsOperation.backRefresh"
                : uncertain
                  ? "dnsOperation.retryOriginal"
                  : action === "cancel"
                    ? "dnsOperation.confirmCancel"
                    : "dnsOperation.confirmWrite",
          )}
        </Button>
        <Button variant="outline" disabled={mutation.isPending} onClick={close}>
          {t("machines.cancel")}
        </Button>
      </div>
    </Modal>
  );
}
