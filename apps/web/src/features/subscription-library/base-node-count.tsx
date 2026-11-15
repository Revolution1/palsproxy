import { useTranslation } from "react-i18next";
import { HelpTip } from "../../components/help-tip";
import { formatDate, formatNumber } from "../../i18n";

export function BaseNodeCount({
  count,
  generatedAt,
}: {
  count?: number | null;
  generatedAt?: string | null;
}) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-1">
      <strong className="block text-2xl font-semibold">
        {count == null ? "—" : formatNumber(count)}
      </strong>
      <span className="flex items-center gap-1 text-xs text-muted-foreground">
        {t("subscriptionList.baseNodes")}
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
