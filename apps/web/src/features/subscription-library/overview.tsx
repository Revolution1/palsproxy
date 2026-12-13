import { Layers, Workflow } from "lucide-react";
import { SubscriptionGenerations } from "./history-generations";
import { ConfigurationDrawer } from "./configuration-drawer";
import { ProcessingSummary } from "./processing-summary";
import { Link } from "react-router-dom";
import { BaseNodeCount } from "./base-node-count";
import { useTranslation } from "react-i18next";
import type { subscriptionSchema, z } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { formatDate } from "../../i18n";
import { SubscriptionLinkPanel } from "./link-panel";
import { SourceSummary } from "./source-summary";

export function SubscriptionOverview({
  subscription,
  edit,
  editDisabled = false,
}: {
  subscription: z.infer<typeof subscriptionSchema>;
  edit: () => void;
  editDisabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-[24px] subscription-overview">
      <SubscriptionLinkPanel subscription={subscription} />
      <div className="overview-grid">
        <section className="panel grid content-start gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2">
              <span aria-hidden="true" className="inline-grid size-9 shrink-0 place-items-center rounded-lg bg-info-soft text-info">
                <Layers className="size-5" />
              </span>
              {t("shell.inputs")}
            </h2>
            <Button variant="ghost" onClick={edit} disabled={editDisabled}>
              {t("subscriptions.edit")}
            </Button>
          </div>
          <p>
            {t("sourceLibrary.selected", { count: subscription.inputs.length })}
          </p>
          <BaseNodeCount
            count={subscription.base_node_count}
            generatedAt={subscription.base_generated_at}
          />
          <ul className="grid gap-3">
            {subscription.inputs.map((input) => (
              <SourceSummary key={input.source_id} input={input} compact />
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">
            {t("subscriptionOverview.candidatesHint")}
          </p>
        </section>
        <section className="panel grid content-start gap-4">
          <h2 className="flex items-center gap-2">
            <span aria-hidden="true" className="inline-grid size-9 shrink-0 place-items-center rounded-lg bg-purpose-soft text-purpose">
              <Workflow className="size-5" />
            </span>
            {t("subscriptionOverview.processing")}
          </h2>
          <p>
            <ProcessingSummary value={subscription} />
          </p>
          <Button asChild variant="outline" className="justify-self-start">
            <Link to={`/subscriptions/${subscription.id}?tab=advanced`}>
              {t("subscriptionBindings.advanced")}
            </Link>
          </Button>
          <ConfigurationDrawer name={subscription.name} id={subscription.id} initialTarget={subscription.target} />
          <p className="text-sm text-muted-foreground">
            {t("subscriptions.updated")} ·{" "}
            <time dateTime={subscription.updated_at}>
              {formatDate(Date.parse(subscription.updated_at) / 1000)}
            </time>
          </p>
          <p className="text-sm text-muted-foreground">
            {t("subscriptionOverview.updatedHint")}
          </p>
        </section>
      </div>
      <SubscriptionGenerations id={subscription.id} compact />
    </div>
  );
}
