import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  okSchema,
  machineInputSchema,
  siteInputSchema,
} from "@palsproxy/contracts";
import { useCircleCommand } from "../features/circle/hooks";
import { Feedback } from "../features/circle/common";
import { useVersionedForm } from "../lib/use-versioned-form";
import { FieldError, RevisionConflict } from "./form-feedback";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Button } from "./ui/button";

export function VersionedNameEditor({
  value,
  revision,
  field = "name",
  path,
  method = "PUT",
  label,
  inputId,
  submitLabel,
}: {
  value: string;
  revision: number;
  field?: "name" | "site_name";
  path: string;
  method?: string;
  label: ReactNode;
  inputId: string;
  submitLabel: string;
}) {
  const { t } = useTranslation();
  const state = useVersionedForm<Record<string, string>>({
    values: { [field]: value },
    revision,
    schema: field === "site_name" ? siteInputSchema : machineInputSchema,
  });
  const mutation = useCircleCommand(okSchema);
  const invalid = state.form.formState.errors[field];
  return (
    <form
      className="instance-form"
      noValidate
      onSubmit={state.form.handleSubmit(async (input) => {
        if (state.stale) return;
        try {
          await mutation.mutateAsync({
            path,
            method,
            revision: state.revision,
            input,
          });
          state.accept(input);
        } catch (error) {
          state.report(error);
        }
      })}
    >
      <RevisionConflict
        visible={state.stale}
        onReload={state.loadLatest}
        onKeep={state.keepDraft}
        disabled={mutation.isPending}
      />
      <Label htmlFor={inputId}>{label}</Label>
      <Input
        id={inputId}
        {...state.form.register(field)}
        maxLength={80}
        disabled={mutation.isPending}
        aria-invalid={!!invalid}
        aria-describedby={invalid ? inputId + "-error" : undefined}
      />
      <FieldError invalid={invalid} id={inputId + "-error"} />
      <Feedback
        error={mutation.error}
        success={mutation.isSuccess && !state.dirty}
      />
      <div className="flex gap-2 flex-wrap">
        <Button disabled={!state.dirty || state.stale || mutation.isPending}>
          {mutation.isPending ? t("common.working") : submitLabel}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!state.dirty || mutation.isPending}
          onClick={() => {
            state.form.reset();
            mutation.reset();
          }}
        >
          {t("interaction.cancelChanges")}
        </Button>
      </div>
    </form>
  );
}
