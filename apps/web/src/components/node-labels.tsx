import type { sourceRegion } from "@palsproxy/subscriptions/selection";
import { ShieldBan } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { NodeMetadata } from "@palsproxy/contracts";
import { Badge } from "./ui/badge";

export function NodeLabels({
  metadata,
  hint,
}: {
  metadata?: NodeMetadata;
  hint: {
    region?: string;
    region_source?: ReturnType<typeof sourceRegion>["region_source"];
  };
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap gap-1.5 pt-1 text-xs text-muted-foreground">
      <span>{hint.region ?? t("nodeMetadata.unknown")}</span>
      {hint.region_source && <span>{t("routing." + hint.region_source)}</span>}
      {!!metadata?.blocked_hostnames?.length && (
        <Badge
          variant="outline"
          className="gap-1 border-destructive/30 text-destructive"
        >
          <ShieldBan aria-hidden="true" className="size-3" />
          {t("nodeMetadata.blockedCount", {
            count: metadata.blocked_hostnames.length,
          })}
        </Badge>
      )}
      {metadata?.tags.map((tag) => (
        <Badge key={tag} variant="secondary" className="max-w-full break-all">
          {tag}
        </Badge>
      ))}
    </div>
  );
}
