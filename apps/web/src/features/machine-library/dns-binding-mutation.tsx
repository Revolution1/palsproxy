import { useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import {
  dnsConnectionSchema,
  dnsMutationPreviewSchema,
  dnsMutationPreviewInputSchema,
  dnsOperationSchema,
  nodeDNSBindingSchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "../circle/hooks";
import { QueryView, Feedback } from "../circle/common";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Checkbox } from "../../components/ui/checkbox";
import { Label } from "../../components/ui/label";
import { Alert, AlertDescription } from "../../components/ui/alert";
import { useUnsavedChanges } from "../../components/unsaved-changes";
import { isUnconfirmedMutation } from "../../lib/api";
import { useMachineClock } from "./clock";
import { DNSAddressFields, splitDNSAddresses } from "./dns-address-fields";
import {
  DNSMutationReview,
  type DNSMutationPreview,
} from "./dns-mutation-review";
export function DNSBindingMutation({
  machineId,
  nodeId,
  revision,
  snapshot,
  action,
  close,
}: {
  machineId: string;
  nodeId: string;
  revision: number;
  snapshot: NonNullable<z.infer<typeof nodeDNSBindingSchema>["active"]>;
  action: "update" | "delete";
  close: () => void;
}) {
  const { t } = useTranslation(),
    base = `/machines/${machineId}/nodes/${nodeId}`;
  const connection = useCircleQuery(
    `/dns-connections/${snapshot.connection.id}`,
    dnsConnectionSchema,
  );
  const checking = useCircleCommand(dnsMutationPreviewSchema),
    confirming = useCircleCommand(dnsOperationSchema);
  const [preview, setPreview] = useState<DNSMutationPreview | null>(null),
    [ack, setAck] = useState(false),
    [invalid, setInvalid] = useState(false);
  const form = useForm({
    defaultValues: {
      ipv4: snapshot.records
        .filter((r) => r.type === "A")
        .map((r) => r.address)
        .join("\n"),
      ipv6: snapshot.records
        .filter((r) => r.type === "AAAA")
        .map((r) => r.address)
        .join("\n"),
      ttl: String(snapshot.records[0]?.ttl ?? 300),
    },
  });
  const guard = useUnsavedChanges(form.formState.isDirty && !preview),
    now = useMachineClock();
  const pending = checking.isPending || confirming.isPending,
    uncertain = isUnconfirmedMutation(confirming.error);
  const leave = () => guard.discard(close);
  const expired = !!preview && preview.expires_at * 1000 <= now;
  return (
    <Modal
      open
      title={t(
        action === "delete" ? "dnsMutation.delete" : "dnsMutation.update",
      )}
      description={t("dnsMutation.hint")}
      onOpenChange={(open) => !open && !pending && leave()}
    >
      {!preview ? (
        <QueryView query={connection}>
          {connection.data && !connection.isError && !connection.isFetching && (
            <form
              className="dns-credential-form flex flex-col gap-4"
              noValidate
              onSubmit={form.handleSubmit((values) => {
                const common = {
                  action,
                  node_revision: revision,
                  connection_id: snapshot.connection.id,
                  connection_revision: connection.data!.revision,
                  binding_operation_id: snapshot.operation_id,
                  binding_revision: snapshot.revision,
                };
                const parsed = dnsMutationPreviewInputSchema.safeParse(
                  action === "delete"
                    ? common
                    : {
                        ...common,
                        ipv4: splitDNSAddresses(values.ipv4),
                        ipv6: splitDNSAddresses(values.ipv6),
                        ttl: Number(values.ttl),
                      },
                );
                setInvalid(!parsed.success);
                if (!parsed.success) return;
                checking.mutate(
                  { path: base + "/dns-mutation-preview", input: parsed.data },
                  {
                    onSuccess: (value) => {
                      setPreview(value);
                      setAck(false);
                    },
                  },
                );
              })}
            >
              <strong className="break-all">{snapshot.host}</strong>
              {action === "update" ? (
                <DNSAddressFields
                  form={form}
                  disabled={pending}
                  prefix="dns-mutation"
                />
              ) : (
                <Alert variant="destructive">
                  <AlertDescription>
                    {t("dnsMutation.deleteWarning")}
                  </AlertDescription>
                </Alert>
              )}
              {connection.data.status !== "active" && (
                <p>{t("dnsMutation.accessRequired")}</p>
              )}
              {invalid && (
                <p role="alert" className="text-sm text-destructive">
                  {t("errors.invalid_input")}
                </p>
              )}
              <Feedback error={checking.error} pending={checking.isPending} />
              <Button
                type="submit"
                disabled={pending || connection.data.status !== "active"}
              >
                {t("dnsMutation.preview")}
              </Button>
            </form>
          )}
        </QueryView>
      ) : (
        <>
          <DNSMutationReview preview={preview} />
          {expired && <p role="alert">{t("dnsPreview.expired")}</p>}
          {action === "delete" && preview.state === "changes" && (
            <Label className="checkbox-label">
              <Checkbox
                checked={ack}
                disabled={pending || !!confirming.error}
                onCheckedChange={(value) => setAck(value === true)}
              />
              {t("dnsMutation.acknowledge")}
            </Label>
          )}
          {uncertain && (
            <Alert>
              <AlertDescription>{t("dnsMutation.uncertain")}</AlertDescription>
            </Alert>
          )}
          <Feedback error={confirming.error} pending={confirming.isPending} />
          <div className="flex flex-wrap gap-2">
            {(!confirming.error || uncertain) && (
              <Button
                variant={action === "delete" ? "destructive" : "default"}
                disabled={
                  pending ||
                  (!uncertain &&
                    (expired ||
                      preview.consumed ||
                      preview.state !== "changes" ||
                      (action === "delete" && !ack)))
                }
                onClick={() =>
                  confirming.mutate(
                    {
                      path: base + "/dns-mutation",
                      input:
                        action === "delete"
                          ? {
                              preview_id: preview.id,
                              action,
                              acknowledge_dns_deletion: true,
                            }
                          : { preview_id: preview.id, action },
                    },
                    { onSuccess: close },
                  )
                }
              >
                {t(
                  uncertain
                    ? "dnsOperation.retryOriginal"
                    : "dnsMutation.confirm",
                )}
              </Button>
            )}
            {!confirming.error && (
              <Button
                variant="outline"
                disabled={pending}
                onClick={() => {
                  setPreview(null);
                  checking.reset();
                }}
              >
                {t("dnsMutation.back")}
              </Button>
            )}
          </div>
        </>
      )}
      <Button variant="outline" disabled={pending} onClick={leave}>
        {t(confirming.error ? "dnsRecovery.back" : "machines.cancel")}
      </Button>
    </Modal>
  );
}
