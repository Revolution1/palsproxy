import { useTranslation } from "react-i18next";
import type { Machine } from "@palsproxy/contracts";
import { ResourceRecordPanel } from "../../components/resource-record-panel";
export function MachineRecord({
  machine,
  compact = false,
}: {
  machine: Machine;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <ResourceRecordPanel
      record={machine.record}
      path={"/machines/" + machine.id + "/record"}
      revision={machine.revision}
      hint={t("sources.recordHint")}
      compact={compact}
    />
  );
}
