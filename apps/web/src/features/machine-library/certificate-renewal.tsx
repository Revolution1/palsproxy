import { useState } from "react";
import { useTranslation } from "react-i18next";
import { certificateRenewalResponseSchema } from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "../circle/hooks";
import { QueryView, Feedback } from "../circle/common";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "../../components/ui/dialog";
import { siteDateTimeFormat } from "../../i18n";
export function CertificateRenewal({
  machineId,
  nodeId,
  requestId,
  canEnable,
}: {
  machineId: string;
  nodeId: string;
  requestId: string;
  canEnable: boolean;
}) {
  const { t, i18n } = useTranslation(),
    [open, setOpen] = useState(false),
    path = `/machines/${machineId}/nodes/${nodeId}/certificate-renewal`;
  const query = useCircleQuery(
      path,
      certificateRenewalResponseSchema,
      "",
      (data) => (data?.policy?.active_request_id ? 10000 : false),
    ),
    command = useCircleCommand(certificateRenewalResponseSchema),
    policy = query.data?.policy;
  const enabled = policy?.state === "active";
  return (
    <section
      aria-label={t("certificateRenewal.title")}
      className="space-y-3 border-t pt-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-medium">{t("certificateRenewal.title")}</h4>
        <Badge variant="outline">
          {t("certificateRenewal." + (policy?.state ?? "disabled"))}
        </Badge>
      </div>
      <QueryView query={query}>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {t("certificateRenewal.hint")}
          </p>
          {policy?.state === "active" && !policy.active_request_id && (
            <p className="text-sm">
              {t("certificateRenewal.next", {
                time: siteDateTimeFormat(i18n.language, {
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date(policy.next_run_at * 1000)),
              })}
            </p>
          )}
          {policy?.active_request_id && (
            <p className="text-sm">{t("certificateRenewal.running")}</p>
          )}
          {policy?.last_error && (
            <p role="status" className="text-sm">
              {t("certificateRenewal.errors." + policy.last_error)}
            </p>
          )}
          {!canEnable && !enabled && !policy && (
            <p className="text-sm text-muted-foreground">
              {t("certificateRenewal.requiresLoaded")}
            </p>
          )}
          {query.data && (
            <Button
              variant="outline"
              disabled={!enabled && !canEnable && !policy}
              onClick={() => setOpen(true)}
            >
              {t(
                enabled
                  ? "certificateRenewal.disable"
                  : "certificateRenewal.enable",
              )}
            </Button>
          )}
        </div>
      </QueryView>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!command.isPending) setOpen(v);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t(
                enabled
                  ? "certificateRenewal.disable"
                  : "certificateRenewal.enable",
              )}
            </DialogTitle>
            <DialogDescription>
              {t(
                enabled
                  ? "certificateRenewal.disableHint"
                  : "certificateRenewal.enableHint",
              )}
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
                  {
                    path,
                    method: "PUT",
                    input: {
                      enabled: !enabled,
                      request_id: policy?.base_request_id ?? requestId,
                      revision: policy?.revision ?? 0,
                    },
                  },
                  { onSuccess: () => setOpen(false) },
                )
              }
            >
              {t("certificateRenewal.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
