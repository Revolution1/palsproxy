import { useTranslation } from "react-i18next";
import type { nodeDNSPreviewSchema, z } from "@palsproxy/contracts";
type Record = z.infer<typeof nodeDNSPreviewSchema>["changes"][number]["after"];
export function DNSRecordRows({
  records,
  proposed = false,
}: {
  records: Record[];
  proposed?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {records.map((record, index) => (
        <div
          key={index}
          className="grid min-w-0 gap-1 rounded-md border bg-background p-3 text-sm sm:grid-cols-[5rem_1fr]"
        >
          <strong>
            {proposed ? `${t("dnsPreview.add")} ` : ""}
            {record.type}
          </strong>
          <div className="min-w-0">
            <p className="break-all font-mono">{record.content}</p>
            <p className="text-xs text-muted-foreground">
              DNS-only · TTL{" "}
              {record.ttl === 1 ? t("dnsPreview.auto") : record.ttl}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}
export function DNSPreviewRecords({
  changes,
}: {
  changes: z.infer<typeof nodeDNSPreviewSchema>["changes"];
}) {
  return (
    <DNSRecordRows proposed records={changes.map((change) => change.after)} />
  );
}
