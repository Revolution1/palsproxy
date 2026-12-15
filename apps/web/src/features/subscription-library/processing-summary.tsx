import { useTranslation } from "react-i18next";
import { officialRouting, type SubscriptionInput } from "@palsproxy/contracts";

export function ProcessingSummary({
  value,
}: {
  value: Pick<SubscriptionInput, "template" | "script" | "routing"> & {has_custom_routing?:boolean};
}) {
  const { t } = useTranslation();
  if (value.has_custom_routing || value.routing?.custom) return <span>{t("composer.local")}</span>;
  if (!value.template && !value.script)
    return (
      <span>
        {t("routing.title")} · {t("routing.official")} {t("routing.script")} v
        {officialRouting.version} · {t("routing.default")}
      </span>
    );
  const mode = value.script
    ? value.template
      ? "combined"
      : "onlyScript"
    : "asset";
  return <span>{t("subscriptionBindings." + mode)}</span>;
}
