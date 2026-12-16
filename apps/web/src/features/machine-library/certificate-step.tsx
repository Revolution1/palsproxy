import { useTranslation } from "react-i18next";
import {
  certificateDeploymentSchema,
  type certificateWorkflowSchema,
  type z,
} from "@palsproxy/contracts";
import { siteDateTimeFormat } from "../../i18n";
import { useCircleQuery } from "../circle/hooks";

export function CertificateStep({
  workflow,
  base,
  production,
}: {
  workflow: z.infer<typeof certificateWorkflowSchema>;
  base: string;
  production: boolean;
}) {
  const { t, i18n } = useTranslation();
  const delivery = workflow.stage === "delivery" && workflow.state === "active";
  const receipt = useCircleQuery(
    base + "/" + workflow.request_id + "/deployment",
    certificateDeploymentSchema,
    "",
    () => 30000,
    { enabled: delivery },
  );
  const time = siteDateTimeFormat(i18n.language, { timeStyle: "medium" });
  const checkTrust =
    production &&
    delivery &&
    workflow.attempts >= 3 &&
    !receipt.isError &&
    receipt.data?.received_at === null;
  const received =
    delivery && !receipt.isError && receipt.data?.received_at != null;
  const active = workflow.state === "active" && !workflow.last_error;
  return (
    <div className="space-y-1 text-sm" role="status">
      <p>
        {active
          ? received
            ? t("machineSetup.received")
            : t("certificateWorkflow.stages." + workflow.stage)
          : t("certificateWorkflow.states." + workflow.state)}
      </p>
      {delivery && receipt.isError ? (
        <p>{t("certificateDeployment.unavailable")}</p>
      ) : (
        active &&
        !received &&
        !(delivery && receipt.isPending) && (
          <p className={checkTrust ? "font-medium" : "text-muted-foreground"}>
            {t(
              checkTrust ? "machineSetup.checkTrust" : "machineSetup.automatic",
            )}
          </p>
        )
      )}
      {["attention", "failed"].includes(workflow.state) && (
        <p>{t("machineSetup.action")}</p>
      )}
      <p className="text-muted-foreground">
        {t("machineSetup.checked", {
          time: time.format(new Date(workflow.updated_at * 1000)),
        })}
      </p>
    </div>
  );
}
