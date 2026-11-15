import { useTranslation } from "react-i18next";
import type { Source } from "@palsproxy/contracts";
import { formatNumber } from "../i18n";
import { HelpTip } from "./help-tip";

export function ResourceRecordSummary({
  record,
}: {
  record: Source["record"];
}) {
  const { t } = useTranslation();
  return (
    <dl className="m-0! flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
      <div className="flex items-center gap-2">
        <dt className="text-muted-foreground">{t("sources.cost")}</dt>
        <dd className="m-0! font-medium tabular-nums">
          {record.monthly_cost === null
            ? "—"
            : formatNumber(record.monthly_cost) + " " + record.currency}
        </dd>
      </div>
      <div className="flex items-center gap-2">
        <dt className="text-muted-foreground">{t("sources.trafficSummary")}</dt>
        <dd className="m-0! font-medium tabular-nums">
          {record.monthly_traffic_gb === null
            ? "—"
            : formatNumber(record.monthly_traffic_gb) + " GB"}
        </dd>
        <HelpTip label={t("sources.trafficSummary")}>
          {t("sources.recordHint")}
        </HelpTip>
      </div>
    </dl>
  );
}
