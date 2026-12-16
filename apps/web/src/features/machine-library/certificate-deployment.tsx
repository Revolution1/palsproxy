import { siteDateTimeFormat } from "../../i18n";
import { useTranslation } from "react-i18next";
import {
  latestCertificateTaskSchema,
  certificateDeploymentSchema,
  machineSchema,
  type certificateTaskSchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "../circle/hooks";
import { QueryView, Feedback } from "../circle/common";
import { Button } from "../../components/ui/button";
import { StatusBadge } from "../../components/status-badge";
import { HelpTip } from "../../components/help-tip";
import { useObservationClock } from "./observation-clock";
import { certificateDeploymentState } from "./certificate-deployment-state";
const deploymentTones = {
  loaded: "success",
  stale: "warning",
  changed: "warning",
  blocked: "error",
  waiting: "info",
  preparing: "info",
  received: "info",
} as const;

export function CertificateDeployment({
  machineId,
  nodeId,
}: {
  machineId: string;
  nodeId: string;
}) {
  const { t } = useTranslation();
  const query = useCircleQuery(
    `/machines/${machineId}/nodes/${nodeId}/certificate-tasks`,
    latestCertificateTaskSchema,
  );
  useObservationClock(query.refetch);
  if (
    (query.data?.task === null || query.data?.task?.state === "cancelled") &&
    !query.isError
  )
    return null;
  return (
    <div className="min-w-0 border-b pb-4">
      <QueryView query={query}>
        {query.data?.task && !query.isError && (
          <DeploymentTask
            key={query.data.task.request_id}
            machineId={machineId}
            task={query.data.task}
          />
        )}
      </QueryView>
      {query.isError && (
        <p className="text-sm text-muted-foreground">
          {t("certificateDeployment.unavailable")}
        </p>
      )}
    </div>
  );
}
function DeploymentTask({
  machineId,
  task,
}: {
  machineId: string;
  task: z.infer<typeof certificateTaskSchema>;
}) {
  const { t, i18n } = useTranslation(),
    path = `/machines/${machineId}/nodes/${task.node_id}/certificate-tasks/${task.request_id}/deployment`;
  const query = useCircleQuery(path, certificateDeploymentSchema),
    machine = useCircleQuery(`/machines/${machineId}`, machineSchema),
    command = useCircleCommand(certificateDeploymentSchema);
  const now = useObservationClock(query.refetch),
    data = query.isError ? undefined : query.data;
  const state = data ? certificateDeploymentState(task, data, now) : null;
  const date = siteDateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-medium">
          {t("certificateDeployment.title")}
          <HelpTip label={t("certificateDeployment.title")}>
            {t("certificateDeployment.hint")}
          </HelpTip>
        </h4>
        {state && (
          <StatusBadge tone={deploymentTones[state]}>
            {t("certificateDeployment." + state)}
          </StatusBadge>
        )}
      </div>
      <QueryView query={query}>
        {data && state && (
          <>
            <p className="text-sm text-muted-foreground">
              {t("certificateDeployment." + state + "Hint")}
            </p>
            {data.loading.sampled_at && (
              <p className="text-xs text-muted-foreground">
                {t("certificateDeployment.observed")}:{" "}
                {date.format(new Date(data.loading.sampled_at))}
              </p>
            )}
            {data.deployment && (
              <p className="text-xs text-muted-foreground">
                {t("certificateDeployment.version", {
                  version: data.deployment.desired_revision,
                })}
              </p>
            )}
            {state === "received" && (
              <Button
                variant="outline"
                disabled={command.isPending || machine.isError || !machine.data}
                onClick={() => {
                  if (machine.data)
                    command.mutate({ path, revision: machine.data.revision });
                }}
              >
                {command.isPending
                  ? t("certificateDeployment.sending")
                  : t("certificateDeployment.deploy")}
              </Button>
            )}
          </>
        )}
      </QueryView>
      {state === "received" && <Feedback error={machine.error} />}
      <Feedback error={command.error} pending={command.isPending} />
    </div>
  );
}
