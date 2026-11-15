import { useState } from "react";
import { useTranslation } from "react-i18next";
import { certificateWorkflowResponseSchema } from "@palsproxy/contracts";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "../../components/ui/dialog";
export function CertificateCancel({
  path,
  revision,
}: {
  path: string;
  revision: number;
}) {
  const { t } = useTranslation(),
    [open, setOpen] = useState(false),
    command = useCircleCommand(certificateWorkflowResponseSchema);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        {t("certificateWorkflow.cancel")}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!command.isPending) setOpen(v);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("certificateWorkflow.cancel")}</DialogTitle>
            <DialogDescription>
              {t("certificateWorkflow.cancelHint")}
            </DialogDescription>
          </DialogHeader>
          <Feedback error={command.error} pending={command.isPending} />
          <DialogFooter>
            <Button
              variant="outline"
              disabled={command.isPending}
              onClick={() => setOpen(false)}
            >
              {t("siteSettings.cancel")}
            </Button>
            <Button
              disabled={command.isPending}
              onClick={() =>
                command.mutate(
                  { path: path + "/cancel", revision },
                  { onSuccess: () => setOpen(false) },
                )
              }
            >
              {t("certificateWorkflow.confirmCancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
