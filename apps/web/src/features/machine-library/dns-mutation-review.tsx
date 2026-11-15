import { useTranslation } from "react-i18next";
import { dnsMutationPreviewSchema, type z } from "@palsproxy/contracts";
import { DNSRecordRows } from "./dns-record-preview";
import { Alert, AlertDescription } from "../../components/ui/alert";
export type DNSMutationPreview = z.infer<typeof dnsMutationPreviewSchema>;
export function DNSMutationReview({
  preview,
}: {
  preview: DNSMutationPreview;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <strong className="break-all">{preview.host}</strong>
      {preview.action === "delete" && (
        <Alert variant="destructive">
          <AlertDescription>{t("dnsMutation.deleteWarning")}</AlertDescription>
        </Alert>
      )}
      {preview.state === "unchanged" && <p>{t("dnsMutation.unchanged")}</p>}
      {preview.conflicts.map((c, i) => (
        <Alert key={i} variant="destructive">
          <AlertDescription>
            {t(`dnsPreview.conflicts.${c.reason}`)}{" "}
            <span className="break-all">{c.name}</span>
          </AlertDescription>
        </Alert>
      ))}
      {preview.changes.map((change, i) => (
        <div
          key={i}
          className="flex min-w-0 flex-col gap-2 rounded-md border p-3"
        >
          <h4 className="text-sm font-medium">
            {t(`dnsMutation.changes.${change.action}`)}
          </h4>
          {"before" in change && (
            <>
              <p className="text-xs text-muted-foreground">
                {t("dnsMutation.before")}
              </p>
              <DNSRecordRows records={[change.before]} />
            </>
          )}
          {"after" in change && (
            <>
              <p className="text-xs text-muted-foreground">
                {t("dnsMutation.after")}
              </p>
              <DNSRecordRows records={[change.after]} />
            </>
          )}
        </div>
      ))}
    </div>
  );
}
