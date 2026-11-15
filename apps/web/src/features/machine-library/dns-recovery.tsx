import { useTranslation } from "react-i18next";
import {
  dnsConnectionSchema,
  dnsOperationSchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Alert, AlertDescription } from "../../components/ui/alert";
import { isUnconfirmedMutation } from "../../lib/api";
import type { DNSPreviewTarget } from "./dns-preview";
// Parent action captures both versions when the user chooses a connection.
export function DNSRecoveryDialog({
  target,
  connection,
  operation,
  close,
}: {
  target: DNSPreviewTarget;
  connection: z.infer<typeof dnsConnectionSchema>;
  operation: z.infer<typeof dnsOperationSchema>;
  close: () => void;
}) {
  const { t } = useTranslation(),
    mutation = useCircleCommand(dnsOperationSchema);
  return (
    <Modal
      open
      title={t("dnsRecovery.title")}
      description={t("dnsRecovery.hint")}
      onOpenChange={(open) => !open && !mutation.isPending && close()}
    >
      <div className="min-w-0 rounded-md bg-muted p-3 text-sm">
        <strong className="block break-all">{operation.host}</strong>
        <span className="break-all">
          {connection.name} · {connection.zone_name}
        </span>
      </div>
      {isUnconfirmedMutation(mutation.error) && (
        <Alert>
          <AlertDescription>{t("dnsRecovery.unknown")}</AlertDescription>
        </Alert>
      )}
      <Feedback error={mutation.error} pending={mutation.isPending} />
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={mutation.isPending}
          onClick={() =>
            mutation.error
              ? close()
              : mutation.mutate(
                  {
                    path: `/machines/${target.machineId}/nodes/${target.nodeId}/dns-operation/${operation.id}/recover`,
                    revision: operation.revision,
                    input: {
                      connection_id: connection.id,
                      connection_revision: connection.revision,
                    },
                  },
                  { onSuccess: close },
                )
          }
        >
          {t(mutation.error ? "dnsRecovery.back" : "dnsRecovery.submit")}
        </Button>
        <Button variant="outline" disabled={mutation.isPending} onClick={close}>
          {t("machines.cancel")}
        </Button>
      </div>
    </Modal>
  );
}
