import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  dnsMutationPreviewSchema,
  dnsOperationSchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "../circle/hooks";
import { QueryView, Feedback } from "../circle/common";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Checkbox } from "../../components/ui/checkbox";
import { Label } from "../../components/ui/label";
import { DNSMutationReview } from "./dns-mutation-review";
import { useMachineClock } from "./clock";
export function DNSMutationResume({
  op,
  close,
}: {
  op: z.infer<typeof dnsOperationSchema>;
  close: () => void;
}) {
  const { t } = useTranslation(),
    [ack, setAck] = useState(false),
    now = useMachineClock();
  const base = `/machines/${op.machine_id}/nodes/${op.node_id}`;
  const query = useCircleQuery(
      base + "/dns-mutation-preview",
      dnsMutationPreviewSchema,
    ),
    command = useCircleCommand(dnsOperationSchema);
  const preview = query.data;
  const usable =
    preview &&
    preview.id === op.preview_id &&
    preview.node_revision === op.node_revision &&
    preview.action === op.kind &&
    preview.state === "changes" &&
    preview.expires_at * 1000 > now;
  return (
    <Modal
      open
      title={t("dnsOperation.resume")}
      description={t("dnsMutation.resumeHint")}
      onOpenChange={(open) => !open && !command.isPending && close()}
    >
      <QueryView query={query}>
        {preview &&
          !query.isError &&
          !query.isFetching &&
          (usable ? (
            <>
              <DNSMutationReview preview={preview} />
              {op.kind === "delete" && (
                <Label className="checkbox-label">
                  <Checkbox
                    checked={ack}
                    disabled={command.isPending}
                    onCheckedChange={(value) => setAck(value === true)}
                  />
                  {t("dnsMutation.acknowledge")}
                </Label>
              )}
              <Button
                variant={op.kind === "delete" ? "destructive" : "default"}
                disabled={
                  command.isPending ||
                  !!command.error ||
                  (op.kind === "delete" && !ack)
                }
                onClick={() =>
                  command.mutate(
                    {
                      path: base + `/dns-operation/${op.id}/retry`,
                      revision: op.revision,
                    },
                    { onSuccess: close },
                  )
                }
              >
                {t("dnsMutation.confirm")}
              </Button>
            </>
          ) : (
            <p>{t("dnsPreview.expired")}</p>
          ))}
      </QueryView>
      <Feedback error={command.error} pending={command.isPending} />
      {command.error && (
        <p className="text-sm text-muted-foreground">
          {t("dnsMutation.resumeError")}
        </p>
      )}
      <Button variant="outline" disabled={command.isPending} onClick={close}>
        {t(command.error ? "dnsRecovery.back" : "machines.cancel")}
      </Button>
    </Modal>
  );
}
