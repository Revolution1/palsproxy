import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { MoreHorizontal, Copy, Pause, Play, Trash2 } from "lucide-react";
import {
  okSchema,
  type subscriptionSummarySchema,
  type z,
} from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "../../components/ui/dropdown-menu";
import { ConfirmAction } from "../../components/confirm-action";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { CloneSubscriptionDialog } from "./clone-dialog";
export function SubscriptionActions({
  item,
}: {
  item: z.infer<typeof subscriptionSummarySchema>;
}) {
  const { t } = useTranslation();
  const [action, setAction] = useState<"clone" | "status" | "delete" | null>(
    null,
  );
  const trigger = useRef<HTMLButtonElement>(null);
  const command = useCircleCommand(okSchema);
  const statusLabel = t(
    item.status === "active" ? "subscriptions.pause" : "subscriptions.resume",
  );
  const restoreFocus = (event: Event) => {
    event.preventDefault();
    const target = trigger.current?.isConnected
      ? trigger.current
      : document.getElementById("main");
    target?.focus();
  };
  const choose = (value: typeof action) => {
    command.reset();
    setAction(value);
  };
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={trigger}
            variant="ghost"
            size="icon"
            aria-label={t("subscriptionActions.more", { name: item.name })}
          >
            <MoreHorizontal size={18} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={(event) => {
            if (action) event.preventDefault();
          }}
        >
          <DropdownMenuItem onSelect={() => choose("clone")}>
            <Copy size={15} />
            {t("subscriptionActions.clone")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => choose("status")}>
            {item.status === "active" ? (
              <Pause size={15} />
            ) : (
              <Play size={15} />
            )}
            {statusLabel}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => choose("delete")}
          >
            <Trash2 size={15} />
            {t("subscriptionActions.delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {action === "clone" && (
        <CloneSubscriptionDialog
          item={item}
          close={() => setAction(null)}
          restoreFocus={restoreFocus}
        />
      )}
      <ConfirmAction
        open={action === "status" || action === "delete"}
        onOpenChange={(open) => {
          if (!open) setAction(null);
        }}
        onCloseAutoFocus={restoreFocus}
        title={
          action === "delete" ? t("subscriptionActions.delete") : statusLabel
        }
        description={t(
          action === "delete"
            ? "subscriptionActions.deleteHint"
            : item.status === "active"
              ? "subscriptionActions.pauseHint"
              : "subscriptionActions.resumeHint",
          { name: item.name, count: item.link_count ?? 1 },
        )}
        disabled={command.isPending}
        error={<Feedback error={command.error} />}
        onConfirm={() =>
          command.mutateAsync({
            path:
              `/subscriptions/${item.id}` +
              (action === "delete" ? "" : "/status"),
            method: action === "delete" ? "DELETE" : "PUT",
            revision: item.revision,
            input:
              action === "delete"
                ? {}
                : { status: item.status === "active" ? "paused" : "active" },
          })
        }
      />
    </>
  );
}
