import { useTranslation } from "react-i18next";
import type { subscriptionSchema, z } from "@palsproxy/contracts";
import { ResourceRecordPanel } from "../../components/resource-record-panel";
export function SubscriptionRecord({
  subscription,
  compact = false,
}: {
  subscription: z.infer<typeof subscriptionSchema>;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <ResourceRecordPanel
      record={subscription.record}
      path={"/subscriptions/" + subscription.id + "/record"}
      revision={subscription.revision}
      hint={t("subscriptions.recordHint")}
      nullable
      compact={compact}
    />
  );
}
