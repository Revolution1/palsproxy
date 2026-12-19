import { useRef, useState } from "react";
import {
  Link2,
  Ellipsis,
  Eye,
  Pencil,
  RefreshCw,
  Play,
  Pause,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  okSchema,
  type subscriptionSchema,
  type z,
} from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { SubscriptionStatusBadge } from "./status-badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "../../components/ui/dropdown-menu";
import { ConfirmAction } from "../../components/confirm-action";
import { HelpTip } from "../../components/help-tip";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { SubscriptionLinkControls } from "./link-controls";

export function SubscriptionLinkPanel({
  subscription,
  rename,
}: {
  rename: () => void;
  subscription: z.infer<typeof subscriptionSchema>;
}) {
  const { t } = useTranslation();
  const [action, setAction] = useState<"reset" | "status">();
  const menu = useRef<HTMLButtonElement>(null);
  const command = useCircleCommand(okSchema);
  const path = "/subscriptions/" + subscription.id;
  const paused = subscription.status === "paused";
  const reset = subscription.default_link_requires_reset;
  const linkPaused = subscription.default_link_status === "paused";
  const pauseLabel = t(paused ? "subscriptions.resume" : "subscriptions.pause");
  const resetLabel = t("subscriptions.reset");
  const confirm = (choice: typeof action) => {
    command.reset();
    setAction(choice);
  };
  return (
    <section
      className="panel subscription-link-panel grid min-w-0 gap-4"
      aria-label={t("subscriptions.link")}
    >
      <SubscriptionLinkControls
        key={subscription.id + ":" + subscription.revision}
        id={subscription.id}
        revision={subscription.revision}
        initialTarget={subscription.target}
        expanded
        disabled={command.isPending || reset || paused || linkPaused}
        header={(show, unavailable) => (
          <>
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex min-w-0 items-center gap-2">
                <Link2 className="size-5" aria-hidden />
                {t("subscriptions.link")}
                <HelpTip label={t("subscriptions.link")}>
                  {t("detail.linkHint") +
                    " " +
                    t("subscriptionOverview.linkHelp")}
                </HelpTip>
              </h2>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    ref={menu}
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground"
                  >
                    <Ellipsis aria-hidden />
                    <span className="subscription-more-label">
                      {t("detail.more")}
                    </span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem disabled={unavailable} onSelect={show}>
                    <Eye aria-hidden />
                    {t("subscriptionOverview.showLink")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={rename}>
                    <Pencil aria-hidden />
                    {t("detail.rename")}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={command.isPending}
                    variant="destructive"
                    onSelect={() => confirm("reset")}
                  >
                    <RefreshCw aria-hidden />
                    {resetLabel}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={command.isPending}
                    variant={paused ? "default" : "destructive"}
                    onSelect={() => confirm("status")}
                  >
                    {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
                    {pauseLabel}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {(reset || paused || linkPaused) && (
              <div
                className="flex flex-wrap items-center gap-2 text-sm"
                role="status"
              >
                {reset ? (
                  <span className="text-error">{t("errors.subscription_link_reset_required")}</span>
                ) : paused ? (
                  <span className="text-warning">{t("subscriptions.pausedHint")}</span>
                ) : (
                  <SubscriptionStatusBadge defaultLink status="paused" />
                )}
                {reset && (
                  <Button
                    variant="dangerGhost"
                    disabled={command.isPending}
                    onClick={() => confirm("reset")}
                  >
                    {resetLabel}
                  </Button>
                )}
                {paused && (
                  <Button
                    variant="recovery"
                    disabled={command.isPending}
                    onClick={() => confirm("status")}
                  >
                    {pauseLabel}
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      />
      {action && (
        <ConfirmAction
          open
          onOpenChange={(open) => {
            if (!open) setAction(undefined);
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            menu.current?.focus();
          }}
          title={action === "reset" ? resetLabel : pauseLabel}
          description={t(
            action === "reset"
              ? "subscriptions.resetHint"
              : paused
                ? "interaction.resumeHint"
                : "interaction.pauseHint",
          )}
          disabled={command.isPending}
          error={<Feedback error={command.error} />}
          onConfirm={() =>
            command.mutateAsync(
              action === "reset"
                ? {
                    path: path + "/credentials/reset",
                    revision: subscription.revision,
                  }
                : {
                    path: path + "/status",
                    method: "PUT",
                    revision: subscription.revision,
                    input: { status: paused ? "active" : "paused" },
                  },
            )
          }
        />
      )}
    </section>
  );
}
