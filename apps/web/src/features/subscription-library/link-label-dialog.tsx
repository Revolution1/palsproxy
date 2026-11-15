import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  okSchema,
  subscriptionLinkCreatedSchema,
  subscriptionLinkLabelSchema,
  type SubscriptionLinkMetadata,
} from "@palsproxy/contracts";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Button } from "../../components/ui/button";
import { FieldError, RevisionConflict } from "../../components/form-feedback";
import { ApiError } from "../../lib/api";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";

export function LinkLabelDialog({
  id,
  revision,
  limitReached,
  link,
  close,
}: {
  id: string;
  revision: number;
  limitReached: boolean;
  link?: SubscriptionLinkMetadata;
  close: () => void;
}) {
  const { t } = useTranslation();
  const fieldId = useId();
  const opener = useRef(document.activeElement);
  const state = useVersionedForm({
    values: { label: link?.label ?? "" },
    revision,
    schema: subscriptionLinkLabelSchema,
    conflictOnRevision: true,
  });
  const create = useCircleCommand(subscriptionLinkCreatedSchema);
  const rename = useCircleCommand(okSchema);
  const mutation = link ? rename : create;
  const creationBlocked = !link && limitReached;
  const dismiss = () => {
    if (!mutation.isPending) state.discard(close);
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
    >
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (
            opener.current instanceof HTMLElement &&
            opener.current.isConnected
          )
            opener.current.focus();
        }}
      >
        <DialogTitle>
          {t(link ? "subscriptionLinks.rename" : "subscriptionLinks.add")}
        </DialogTitle>
        <DialogDescription>
          {t("subscriptionLinks.labelHint")}
        </DialogDescription>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={state.form.handleSubmit(async (input) => {
            if (state.stale || creationBlocked) return;
            try {
              const path = `/subscriptions/${id}/links`;
              if (link)
                await rename.mutateAsync({
                  path: path + "/" + link.id,
                  method: "PATCH",
                  input,
                  revision: state.revision,
                });
              else
                await create.mutateAsync({
                  path,
                  input,
                  revision: state.revision,
                });
              state.accept(input, close);
            } catch (error) {
              state.report(error);
            }
          })}
        >
          <RevisionConflict
            visible={state.stale && !creationBlocked}
            onReload={state.loadLatest}
            onKeep={state.keepDraft}
            disabled={mutation.isPending}
          />
          <div className="grid gap-2">
            <Label htmlFor={fieldId}>{t("subscriptionLinks.label")}</Label>
            <Input
              id={fieldId}
              maxLength={80}
              {...state.form.register("label")}
              disabled={mutation.isPending}
              aria-invalid={!!state.form.formState.errors.label}
              aria-describedby={fieldId + "-error"}
            />
            <FieldError
              id={fieldId + "-error"}
              invalid={state.form.formState.errors.label}
            />
          </div>
          {creationBlocked && (
            <p role="status" className="text-sm text-muted-foreground">
              {t("subscriptionLinks.limitReached")}
            </p>
          )}
          <Feedback
            error={
              creationBlocked &&
              mutation.error instanceof ApiError &&
              mutation.error.code === "revision_conflict"
                ? null
                : mutation.error
            }
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={mutation.isPending}
              onClick={dismiss}
            >
              {t("interaction.cancel")}
            </Button>
            <Button
              disabled={
                mutation.isPending ||
                state.stale ||
                creationBlocked ||
                !state.dirty
              }
            >
              {t("common.submit")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
