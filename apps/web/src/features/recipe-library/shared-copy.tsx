import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  recipeShareContentSchema,
  recipeVersionSchema,
  recipeCopyInputSchema,
  type z,
} from "@palsproxy/contracts";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { isUnconfirmedMutation } from "../../lib/api";
import { FieldError } from "../../components/form-feedback";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "../../components/ui/dialog";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { recipeVersionHref } from "./links";
export function CopyShared({
  data,
  close,
  refresh,
}: {
  data: z.infer<typeof recipeShareContentSchema>;
  close: () => void;
  refresh: () => Promise<unknown>;
}) {
  return (
    <CopyRecipe
      data={data}
      path={`/recipe-shares/${data.id}/copies`}
      revision={data.share_revision}
      close={close}
      refresh={refresh}
    />
  );
}
export function CopyRecipe({
  data,
  close,
  refresh,
  path,
  revision,
  hint,
  onCopied,
}: {
  data: { name: string; version: number };
  path: string;
  revision?: number;
  hint?: string;
  onCopied?: (href:string) => void;
  close: () => void;
  refresh?: () => Promise<unknown>;
}) {
  const { t } = useTranslation(),
    navigate = useNavigate();
  const state = useVersionedForm({
    values: { name: data.name, version: data.version },
    schema: recipeCopyInputSchema,
  });
  const command = useCircleCommand(recipeVersionSchema);
  const [uncertain, setUncertain] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !command.isPending) state.discard(close);
      }}
    >
      <DialogContent onSubmit={event => event.stopPropagation()}>
        <DialogTitle>{t("assetSharing.copy")}</DialogTitle>
        <DialogDescription>
          {hint ?? t("assetSharing.copyHint")}
        </DialogDescription>
        <form
          className="space-y-4"
          noValidate
          onSubmit={state.form.handleSubmit(async (input) => {
            try {
              const result = await command.mutateAsync({
                path,
                input,
                revision,
              });
              state.accept(input, () =>
                (onCopied ?? navigate)(recipeVersionHref(result.id, result.version)),
              );
            } catch (error) {
              state.report(error);
              if (isUnconfirmedMutation(error)) setUncertain(true);
              else void refresh?.();
            }
          })}
        >
          <Label htmlFor="recipe-copy-name">{t("assetSharing.copyName")}</Label>
          <Input
            id="recipe-copy-name"
            {...state.form.register("name")}
            aria-invalid={!!state.form.formState.errors.name}
            aria-describedby="recipe-copy-name-error"
            required
            maxLength={80}
            disabled={command.isPending || uncertain}
          />
          <FieldError
            id="recipe-copy-name-error"
            invalid={state.form.formState.errors.name}
          />
          <Feedback error={command.error} />
          {uncertain && (
            <p role="alert" className="text-sm">
              {t("assetSharing.uncertain")}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={command.isPending}
              onClick={() => state.discard(close)}
            >
              {t("interaction.cancel")}
            </Button>
            <Button disabled={command.isPending}>
              {t(
                command.isPending
                  ? "common.working"
                  : uncertain
                    ? "assetSharing.retry"
                    : "assetSharing.copy",
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
