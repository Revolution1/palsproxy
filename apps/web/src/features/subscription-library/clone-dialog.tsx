import { useId } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  subscriptionCloneSchema,
  subscriptionSchema,
  type subscriptionSummarySchema,
  type z,
} from "@palsproxy/contracts";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "../../components/ui/dialog";
import { Label } from "../../components/ui/label";
import { Input } from "../../components/ui/input";
import { Button } from "../../components/ui/button";
import { FieldError, RevisionConflict } from "../../components/form-feedback";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
export function CloneSubscriptionDialog({
  item,
  close,
  restoreFocus,
}: {
  item: z.infer<typeof subscriptionSummarySchema>;
  close: () => void;
  restoreFocus: (event: Event) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const field = useId();
  const state = useVersionedForm({
    values: {
      name: t("subscriptionActions.copyName", { name: item.name.slice(0, 65) }),
    },
    revision: item.revision,
    schema: subscriptionCloneSchema,
    conflictOnRevision: true,
  });
  const command = useCircleCommand(subscriptionSchema);
  const dismiss = () => {
    if (!command.isPending) state.discard(close);
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
    >
      <DialogContent onCloseAutoFocus={restoreFocus}>
        <DialogTitle>{t("subscriptionActions.clone")}</DialogTitle>
        <DialogDescription>
          {t("subscriptionActions.cloneHint", {
            name: item.name,
            count: item.source_count ?? 0,
          })}
        </DialogDescription>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={state.form.handleSubmit(async (input) => {
            if (state.stale) return;
            try {
              const result = await command.mutateAsync({
                path: `/subscriptions/${item.id}/clone`,
                input,
                revision: state.revision,
              });
              state.accept(input, () =>
                navigate("/subscriptions/" + result.id, {
                  state: { created: true },
                }),
              );
            } catch (error) {
              state.report(error);
            }
          })}
        >
          <RevisionConflict
            visible={state.stale}
            onReload={state.loadLatest}
            onKeep={state.keepDraft}
            disabled={command.isPending}
          />
          <div className="grid gap-2">
            <Label htmlFor={field}>{t("subscriptions.name")}</Label>
            <Input
              id={field}
              maxLength={80}
              {...state.form.register("name")}
              disabled={command.isPending}
              aria-invalid={!!state.form.formState.errors.name}
              aria-describedby={field + "-error"}
            />
            <FieldError
              id={field + "-error"}
              invalid={state.form.formState.errors.name}
            />
          </div>
          <Feedback error={command.error} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={command.isPending}
              onClick={dismiss}
            >
              {t("interaction.cancel")}
            </Button>
            <Button disabled={command.isPending || state.stale}>
              {t("subscriptionActions.clone")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
