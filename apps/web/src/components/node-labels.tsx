import { useTranslation } from "react-i18next";
import type { NodeMetadata } from "@palsproxy/contracts";
import { Badge } from "./ui/badge";

export function NodeLabels({ metadata }: { metadata?: NodeMetadata }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap gap-1.5 pt-1 text-xs text-muted-foreground">
      <span>{metadata?.region ?? t("nodeMetadata.unknown")}</span>
      {metadata?.tags.map((tag) => (
        <Badge key={tag} variant="secondary" className="max-w-full break-all">
          {tag}
        </Badge>
      ))}
    </div>
  );
}
