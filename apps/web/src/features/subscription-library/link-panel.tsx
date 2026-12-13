import { useState } from "react";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "../../components/ui/collapsible";
import { Link2, Ellipsis } from "lucide-react";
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
import { SubscriptionLinkControls } from "./link-controls";

export function SubscriptionLinkPanel({
  subscription,
  summary,
  rename,
}: {
  summary: React.ReactNode;
  rename: () => void;
  subscription: z.infer<typeof subscriptionSchema>;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(
    subscription.default_link_requires_reset ||
      subscription.status === "paused",
  );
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
            <span
              aria-hidden="true"
              className="inline-grid size-9 shrink-0 place-items-center rounded-lg bg-info-soft text-info"
            >
              <Link2 className="size-5" />
            </span>
            {t("subscriptions.link")}
            <HelpTip label={t("subscriptions.link")}>
              {t("subscriptionOverview.linkHelp")}
            </HelpTip>
          </h2>
          <p className="break-words text-sm text-muted-foreground">{summary}</p>
        </div>
        <Badge variant="secondary">
          {t("subscriptionOverview.defaultLink")} ·{" "}
          {t(
            "subscriptions." +
              (subscription.default_link_requires_reset
                ? "revoked"
                : subscription.status === "paused"
                  ? "paused"
                  : subscription.default_link_status),
          )}
        </Badge>
      </div>
      {subscription.default_link_requires_reset && (
        <p role="status" className="text-sm">
          {t("errors.subscription_link_reset_required")}
        </p>
      )}
      <SubscriptionLinkControls
        key={subscription.revision}
        id={subscription.id}
        revision={subscription.revision}
        initialTarget={subscription.target}
        expanded
        disabled={
          command.isPending ||
          subscription.default_link_requires_reset ||
          subscription.status === "paused" ||
          subscription.default_link_status === "paused"
        }
        more={(show) => (
          <Collapsible open={open} onOpenChange={setOpen}>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="sm">
                <Ellipsis />
                {t("detail.more")}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="flex flex-wrap gap-2 pt-2">
              {show}
              <Button type="button" variant="outline" onClick={rename}>
                {t("detail.rename")}
              </Button>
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
                      status:
                        subscription.status === "active" ? "paused" : "active",
                    },
                  })
                }
                trigger={
                  <Button variant="ghost" disabled={command.isPending}>
                    {pauseLabel}
                  </Button>
                }
              />
            </CollapsibleContent>
          </Collapsible>
        )}
      />
      {subscription.status === "paused" && (
        <p role="status" className="text-sm">
          {t("subscriptions.pausedHint")}
        </p>
      )}
    </section>
  );
}
