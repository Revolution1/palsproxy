import type { Source } from "@palsproxy/contracts";
import { useTranslation } from "react-i18next";
import { ResourceRecordSummary } from "../../components/resource-record-summary";

export function SubscriptionRecord({ record }: { record: Source["record"] }) {
  const { t } = useTranslation();
  const title = t("subscriptions.historicalRecord");
  return (
    <section aria-label={title} className="grid min-w-0 gap-3">
      <h2>{title}</h2>
      <ResourceRecordSummary record={record} />
      {record.notes && <p className="whitespace-pre-wrap break-words text-sm">{record.notes}</p>}
    </section>
  );
}
