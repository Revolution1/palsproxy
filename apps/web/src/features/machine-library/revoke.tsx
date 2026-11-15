import { useTranslation } from "react-i18next";
import { okSchema, type Machine } from "@palsproxy/contracts";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";

export function RevokeMachine({
  machine,
  close,
}: {
  machine: Machine;
  close: () => void;
}) {
  const { t } = useTranslation();
  const mutation = useCircleCommand(okSchema);
  return (
    <Modal
      open
      title={t("machines.revokeTitle", { name: machine.name })}
      description={t("machines.revokeHint")}
      onOpenChange={(open) => !open && !mutation.isPending && close()}
    >
      <p className="text-sm mb-4">{t("machines.revokeRecovery")}</p>
      <Feedback error={mutation.error} pending={mutation.isPending} />
      <div className="flex justify-end gap-2 mt-4">
        <Button variant="outline" disabled={mutation.isPending} onClick={close}>
          {t("machines.cancel")}
        </Button>
        <Button
          variant="destructive"
          disabled={mutation.isPending}
          onClick={() =>
            mutation.mutate(
              {
                path: "/machines/" + machine.id + "/revoke",
                revision: machine.revision,
              },
              { onSuccess: close },
            )
          }
        >
          {t("machines.revokeConfirm")}
        </Button>
      </div>
    </Modal>
  );
}
