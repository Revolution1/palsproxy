import { NotebookPen, ReceiptText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useState } from "react";
import type { Source } from "@palsproxy/contracts";
import { ResourceRecordEditor } from "./resource-record-editor";
import { Button } from "./ui/button";
import { HelpTip } from "./help-tip";
import { formatNumber } from "../i18n";
export function ResourceRecordPanel({
  record,
  path,
  revision,
  hint,
  nullable = false,
  compact = false,
}: {
  record: Source["record"] | null;
  path: string;
  revision: number;
  hint: string;
  nullable?: boolean;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  if (compact && !editing)
    return (
      <section className="resource-record-panel m-0!">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex items-center gap-2">
            <ReceiptText aria-hidden className="size-4 text-info" />
            {t("sources.record")}
            <HelpTip label={t("sources.record")}>{hint}</HelpTip>
          </h3>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setEditing(true)}
          >
            <NotebookPen aria-hidden />
            {t(
              record
                ? "subscriptionOverview.editRecord"
                : "subscriptionOverview.addRecord",
            )}
          </Button>
        </div>
        <p className="hint">{hint}</p>
        <div className="resource-record-summary">
          <span>
            {t("sources.cost")}{" "}
            <strong>
              {record?.monthly_cost == null
                ? "—"
                : formatNumber(record.monthly_cost) + " " + record.currency}
            </strong>
          </span>
          <span>
            {t("sources.traffic")}{" "}
            <strong>
              {record?.monthly_traffic_gb == null
                ? "—"
                : formatNumber(record.monthly_traffic_gb) + " GB"}
            </strong>
          </span>
        </div>
        {record && path.startsWith("/machines/") && (
          <p className="text-sm text-muted-foreground">
            {t("plan.reset", {
              day: record.reset_day ?? 1,
              factor: record.billing_direction === "both" ? 2 : 1,
            })}
          </p>
        )}
        {record?.notes && <p className="break-words">{record.notes}</p>}
      </section>
    );
  return (
    <ResourceRecordEditor
      initial={record}
      nullable={nullable}
      path={path}
      revision={revision}
      hint={hint}
      onSaved={compact ? () => setEditing(false) : undefined}
      onCancel={compact ? () => setEditing(false) : undefined}
    />
  );
}
