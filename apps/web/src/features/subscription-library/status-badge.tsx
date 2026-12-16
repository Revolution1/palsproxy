import { Pause } from "lucide-react";
import { useTranslation } from "react-i18next";
import { StatusBadge } from "../../components/status-badge";

const tones = { active: "success", paused: "warning", revoked: "error" } as const;

export function SubscriptionStatusBadge({
  status,
  defaultLink,
}: {
  status: keyof typeof tones;
  defaultLink?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <StatusBadge
      tone={tones[status]}
      icon={status === "paused" ? Pause : undefined}
      className="max-w-full whitespace-normal"
    >
      {defaultLink && t("subscriptionOverview.defaultLink") + " · "}
      {t("subscriptions." + status)}
    </StatusBadge>
  );
}
