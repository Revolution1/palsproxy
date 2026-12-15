import { useTranslation } from "react-i18next";
import { HelpTip } from "../../components/help-tip";
import { formatDate, formatNumber } from "../../i18n";

export function BaseNodeCount({
  compact = false,
  count,
  generatedAt,
}: {
  compact?: boolean;
  count?: number | null;
  generatedAt?: string | null;
}) {
  const { t } = useTranslation();
  return (
    <div className={compact ? "flex items-center gap-1" : "grid gap-1"}>
      {compact && t("subscriptionList.baseNodes")}
      <strong
        className={
          compact
            ? "text-foreground font-semibold"
            : "block text-2xl font-semibold"
        }
      >
        {count == null ? "—" : formatNumber(count)}
      </strong>
      <span
        className={
          compact
            ? "flex items-center"
            : "flex items-center gap-1 text-xs text-muted-foreground"
        }
      >
        {!compact && t("subscriptionList.baseNodes")}
        <HelpTip label={t("subscriptionList.baseNodes")}>
          {t("subscriptionList.baseNodesHint") +
            (generatedAt
              ? " " +
                t("subscriptionList.generatedAt") +
                " " +
                formatDate(Date.parse(generatedAt) / 1000)
              : "")}
        </HelpTip>
      </span>
    </div>
  );
}
