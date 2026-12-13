import { useTranslation } from "react-i18next";
import type { subscriptionSchema, z } from "@palsproxy/contracts";
import { useSubscriptionSources } from "./source-queries";
import { previewSourceNodes } from "./node-preview";
import { SubscriptionLinkPanel } from "./link-panel";

export function SubscriptionOverview({
  subscription,
  rename,
}: {
  subscription: z.infer<typeof subscriptionSchema>;
  rename: () => void;
}) {
  const { t } = useTranslation();
  const queries = useSubscriptionSources(
    subscription.inputs.map((i) => i.source_id),
  );
  const names = queries.flatMap((q) =>
    q.data && !q.isError ? [q.data.name] : [],
  );
  const count = queries.reduce(
    (n, q, i) =>
      n +
      (q.data
        ? previewSourceNodes(subscription.inputs[i], q.data).filter(
            (row) => row.reason === "included",
          ).length
        : 0),
    0,
  );
  const summary = queries.some((q) => q.isError)
    ? t("subscriptionNodes.incompleteEmpty")
    : names.length !== queries.length
      ? t("common.loading")
      : t("detail.sources", {
          names: names.slice(0, 2).join(" · ") + (names.length > 2 ? " …" : ""),
          count,
        });
  return (
    <SubscriptionLinkPanel
      subscription={subscription}
      summary={summary}
      rename={rename}
    />
  );
}
