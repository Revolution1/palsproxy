import { useTranslation } from "react-i18next";
import { okSchema, nodeDNSBindingSchema, type z } from "@palsproxy/contracts";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Alert, AlertDescription } from "../../components/ui/alert";
import { isUnconfirmedMutation } from "../../lib/api";
import { DNSRecordRows } from "./dns-record-preview";
export function DNSBindingDetach({
  machineId,
  nodeId,
  snapshot,
  close,
  refresh,
}: {
  machineId: string;
  nodeId: string;
  snapshot: NonNullable<z.infer<typeof nodeDNSBindingSchema>["active"]>;
  close: () => void;
  refresh: () => unknown;
}) {
  const { t } = useTranslation(),
    mutation = useCircleCommand(okSchema),
    uncertain = isUnconfirmedMutation(mutation.error);
  return (
    <Modal
      open
      title={t("dnsDetach.title")}
      description={t("dnsDetach.hint")}
      onOpenChange={(open) => !open && !mutation.isPending && close()}
    >
      <strong className="break-all">{snapshot.host}</strong>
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
        {t("dnsDetach.recordsRemain")}
      </p>
      {uncertain && (
        <Alert>
          <AlertDescription>{t("dnsDetach.uncertain")}</AlertDescription>
        </Alert>
      )}
      <Feedback error={mutation.error} pending={mutation.isPending} />
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={mutation.isPending}
          variant="destructive"
          onClick={() =>
            mutation.error && !uncertain
              ? close()
              : mutation.mutate(
                  {
                    path: `/machines/${machineId}/nodes/${nodeId}/dns-binding/detach`,
                    revision: snapshot.revision,
                    input: {
                      operation_id: snapshot.operation_id,
                      retain_dns_records: true,
                    },
                  },
                  {
                    onSuccess: close,
                    onError: () => {
                      refresh();
                    },
                  },
                )
          }
        >
          {t(
            mutation.error && !uncertain
              ? "dnsRecovery.back"
              : uncertain
                ? "dnsDetach.retry"
                : "dnsDetach.confirm",
          )}
        </Button>
        <Button variant="outline" disabled={mutation.isPending} onClick={close}>
          {t("machines.cancel")}
        </Button>
      </div>
    </Modal>
  );
}
