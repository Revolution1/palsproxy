import { useTranslation } from "react-i18next";
import type { SubscriptionInput } from "@palsproxy/contracts";

export function ProcessingSummary({
  value,
}: {
  value: Pick<SubscriptionInput, "template" | "script">;
}) {
  const { t } = useTranslation();
  const mode = value.script
    ? value.template
      ? "combined"
      : "onlyScript"
    : value.template
      ? "asset"
      : "builtin";
  return <span>{t("subscriptionBindings." + mode)}</span>;
}
