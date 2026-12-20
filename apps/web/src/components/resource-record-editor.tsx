import { useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  okSchema,
  sourceRecordSchema,
  z,
  type Source,
} from "@palsproxy/contracts";
import { useCircleCommand } from "../features/circle/hooks";
import { Feedback } from "../features/circle/common";
import { ResourceRecordFields } from "./resource-record-fields";
import { Button } from "./ui/button";
import { HelpTip } from "./help-tip";
import { useVersionedForm } from "../lib/use-versioned-form";
import { RevisionConflict } from "./form-feedback";
const optionalSchema = z.object({ record: sourceRecordSchema.nullable() });
const requiredSchema = z.object({ record: sourceRecordSchema });

const emptyRecord = (): Source["record"] => ({
  monthly_cost: null,
  currency: "CNY",
  monthly_traffic_gb: null,
  notes: "",
});
export function ResourceRecordEditor({
  initial,remote,
  nullable = false,
  path,
  revision,
  hint,
  onSaved,
  onCancel,
}: {
  remote?:boolean;
  initial: Source["record"] | null;
  nullable?: boolean;
  path: string;
  revision: number;
  hint: string;
  onSaved?: () => void;
  onCancel?: () => void;
}) {
  const { t } = useTranslation();
  const state = useVersionedForm<{ record: Source["record"] | null }>({
    values: { record: initial },
    revision,
    schema: nullable ? optionalSchema : requiredSchema,
  });
  const { form, dirty } = state;
  const value = form.watch("record");
  const setValue = (record: Source["record"] | null) =>
    form.setValue("record", record, {
      shouldDirty: true,
      shouldValidate: form.formState.isSubmitted,
    });
  const element = useRef<HTMLFormElement>(null);
  const mutation = useCircleCommand(okSchema);
  return (
    <form
      className="rounded-lg border p-4 space-y-3"
      ref={element}
      noValidate
      onSubmit={form.handleSubmit(
        async (submitted) => {
          if (state.stale) return;
          try {
            await mutation.mutateAsync({
              path,
              method: "PUT",
              revision: state.revision,
              input: submitted.record,
            });
            state.accept(submitted, onSaved);
          } catch (error) {
            state.report(error, "record");
          }
        },
        () =>
          requestAnimationFrame(() =>
            element.current
              ?.querySelector<HTMLElement>('[aria-invalid="true"]')
              ?.focus(),
          ),
      )}
    >
      <h3>
        {t("sources.record")}
        <HelpTip label={t("sources.record")}>{hint}</HelpTip>
      </h3>
      <p className="hint">{hint}</p>
      <RevisionConflict
        visible={state.stale}
        onReload={state.loadLatest}
        onKeep={state.keepDraft}
        disabled={mutation.isPending}
      />
      <ResourceRecordFields remote={remote} machine={path.startsWith("/machines/")}
        value={value ?? emptyRecord()}
        onChange={setValue}
        disabled={mutation.isPending}
        errors={form.formState.errors.record ?? {}}
      />
      <Feedback error={mutation.error} success={mutation.isSuccess && !dirty} />
      <div className="flex flex-wrap gap-2">
        <Button disabled={!dirty || mutation.isPending || state.stale}>
          {t(mutation.isPending ? "common.working" : "interaction.saveRecord")}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={(!dirty && !onCancel) || mutation.isPending}
          onClick={() => {
            form.reset();
            mutation.reset();
            onCancel?.();
          }}
        >
          {t("interaction.cancelChanges")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={mutation.isPending}
          onClick={() => {
            setValue(nullable ? null : emptyRecord());
            mutation.reset();
          }}
        >
          {t("interaction.clearDraft")}
        </Button>
      </div>
    </form>
  );
}
