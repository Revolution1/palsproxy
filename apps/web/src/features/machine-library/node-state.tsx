import { nodePauseAcknowledged } from "./node-state-model";
import { useTranslation } from "react-i18next";
import {
  okSchema,
  type Machine,
  type nodesResponseSchema,
  type nodeSummarySchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { machineSetupState } from "./setup-model";
type Node = z.infer<typeof nodeSummarySchema>;
export function NodeStateBadge({
  node,
  machine,
  now,
}: {
  node: Node;
  machine: Machine;
  now: number;
}) {
  const { t } = useTranslation(),
    state = machineSetupState(machine, now);
  return (
    <Badge variant="secondary" className="self-start">
      {node.paused
        ? t(
            nodePauseAcknowledged(machine, now)
              ? "nodeState.stopped"
              : "nodeState.waitingStop",
          )
        : t("machineSetup.states." + state)}
    </Badge>
  );
}
export function NodeStateDialog({
  machineId,
  snapshot,
  node,
  close,
}: {
  machineId: string;
  snapshot: z.infer<typeof nodesResponseSchema>;
  node: Node;
  close: () => void;
}) {
  const { t } = useTranslation(),
    mutation = useCircleCommand(okSchema);
  return (
    <Modal
      open
      title={t(node.paused ? "nodeState.resumeTitle" : "nodeState.pauseTitle", {
        name: node.name,
      })}
      description={t(
        node.paused ? "nodeState.resumeHint" : "nodeState.pauseHint",
      )}
      onOpenChange={(open) => !open && !mutation.isPending && close()}
    >
      <Feedback error={mutation.error} />
      <div className="flex gap-3">
        <Button variant="outline" disabled={mutation.isPending} onClick={close}>
          {t("machines.cancel")}
        </Button>
        <Button
          disabled={mutation.isPending}
          onClick={() =>
            mutation.mutate(
              {
                path: `/machines/${machineId}/nodes/${node.node_id}/state`,
                method: "PUT",
                revision: snapshot.machine_revision,
                input: { node_revision: node.revision, paused: !node.paused },
              },
              { onSuccess: close },
            )
          }
        >
          {t(node.paused ? "nodeState.resume" : "nodeState.pause")}
        </Button>
      </div>
    </Modal>
  );
}
