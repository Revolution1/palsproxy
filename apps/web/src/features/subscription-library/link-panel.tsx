import { useTranslation } from "react-i18next";
import {
  okSchema,
  type subscriptionSchema,
  type z,
} from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { ConfirmAction } from "../../components/confirm-action";
import { HelpTip } from "../../components/help-tip";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { SubscriptionLinkManager } from "./link-manager";
import { SubscriptionLinkControls } from "./link-controls";

export function SubscriptionLinkPanel({
  subscription,
}: {
  subscription: z.infer<typeof subscriptionSchema>;
}) {
  const { t } = useTranslation();
  const command = useCircleCommand(okSchema);
  const path = "/subscriptions/" + subscription.id;
  const pauseLabel = t(
    subscription.status === "active"
      ? "subscriptions.pause"
      : "subscriptions.resume",
  );
  return (
    <section
      className="panel subscription-link-panel grid gap-4"
      aria-label={t("subscriptions.link")}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-2">
          <h2 className="flex items-center gap-2">
            {t("subscriptions.link")}
            <HelpTip label={t("subscriptions.link")}>
              {t("subscriptionOverview.linkHelp")}
            </HelpTip>
          </h2>
          <p className="text-sm text-muted-foreground">
            {t("subscriptionOverview.linkHint")}
          </p>
        </div>
        <Badge variant="secondary">
          {t("subscriptionOverview.defaultLink")} ·{" "}
          {t("subscriptions." + (subscription.status === "paused" ? "paused" : subscription.default_link_status))}
        </Badge>
      </div>
      <SubscriptionLinkControls
        key={subscription.revision}
        id={subscription.id}
        revision={subscription.revision}
        expanded
        disabled={command.isPending || subscription.status === "paused" || subscription.default_link_status === "paused"}
      />
      <div className="flex flex-wrap gap-2 border-t pt-4">
        <ConfirmAction
          title={t("subscriptions.reset")}
          description={t("subscriptions.resetHint")}
          disabled={command.isPending}
          error={<Feedback error={command.error} />}
          onConfirm={() =>
            command.mutateAsync({
              path: path + "/link/reset",
              revision: subscription.revision,
            })
          }
          trigger={
            <Button variant="outline" disabled={command.isPending}>
              {t("subscriptions.reset")}
            </Button>
          }
        />
        <ConfirmAction
          title={pauseLabel}
          description={t(
            subscription.status === "active"
              ? "interaction.pauseHint"
              : "interaction.resumeHint",
          )}
          disabled={command.isPending}
          error={<Feedback error={command.error} />}
          onConfirm={() =>
            command.mutateAsync({
              path: path + "/status",
              method: "PUT",
              revision: subscription.revision,
              input: {
                status: subscription.status === "active" ? "paused" : "active",
              },
            })
          }
          trigger={
            <Button variant="ghost" disabled={command.isPending}>
              {pauseLabel}
            </Button>
          }
        />
      </div>
      {subscription.status === "paused" && (
        <p role="status" className="text-sm">
          {t("subscriptions.pausedHint")}
        </p>
      )}
      <SubscriptionLinkManager id={subscription.id} />
    </section>
  );
}
