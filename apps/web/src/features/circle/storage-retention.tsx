import { Alert, AlertDescription } from "../../components/ui/alert";
import { useTranslation } from "react-i18next";
import {
  storageRetentionSchema,
  storageRetentionInputSchema,
  okSchema,
  type StorageRetentionInput,
  type z,
} from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "./hooks";
import { QueryView, Feedback } from "./common";
import { Input } from "../../components/ui/input";
import { Checkbox } from "../../components/ui/checkbox";
import { Label } from "../../components/ui/label";
import { Button } from "../../components/ui/button";
import { RevisionConflict, FieldError } from "../../components/form-feedback";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { formatNumber, formatDate } from "../../i18n";
export function StorageRetentionSettings() {
  const { t } = useTranslation(),
    query = useCircleQuery("/admin/storage-retention", storageRetentionSchema);
  return (
    <section
      className="panel space-y-4"
      aria-label={t("storageRetention.title")}
    >
      <div className="flex flex-wrap justify-between gap-2">
        <h2>{t("storageRetention.title")}</h2>
        <Button
          variant="outline"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          {t("machines.refresh")}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {t("storageRetention.description")}
      </p>
      <QueryView query={query}>
        {query.data && <RetentionEditor data={query.data} />}
      </QueryView>
    </section>
  );
}
function RetentionEditor({
  data,
}: {
  data: z.infer<typeof storageRetentionSchema>;
}) {
  const { t } = useTranslation(),
    { revision, ...values } = data.policy,
    state = useVersionedForm({
      values,
      revision,
      schema: storageRetentionInputSchema,
    }),
    command = useCircleCommand(okSchema),
    draft = state.form.watch();
  const fields = [
    "budget_bytes",
    "high_percent",
    "low_percent",
    "minimum_days",
  ] as const;
  return (
    <>
      <p className="text-sm">
        {t("storageRetention.usage", {
          mb: formatNumber(data.database_bytes / 1000000),
          budget: formatNumber(data.effective_budget_bytes / 1000000),
        })}
      </p>
      {data.status === "protected" ? (
        <Alert variant="destructive">
          <AlertDescription>
            {t("storageRetention.status.protected")}
          </AlertDescription>
        </Alert>
      ) : (
        <p role="status" className="text-sm">
          {t("storageRetention.status." + data.status)}
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        {t("storageRetention.protected", {
          date: formatDate(Date.parse(data.protected_from) / 1000),
        })}
      </p>
      {data.last_run_at && (
        <p className="text-xs text-muted-foreground">
          {t("storageRetention.last", {
            date: formatDate(Date.parse(data.last_run_at) / 1000),
            count: formatNumber(data.last_compacted_rows),
          })}
        </p>
      )}
      <form
        aria-label={t("storageRetention.title")}
        className="space-y-4"
        noValidate
        onSubmit={state.form.handleSubmit(async (input) => {
          if (state.stale) return;
          try {
            await command.mutateAsync({
              path: "/admin/storage-retention",
              method: "PATCH",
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
          disabled={command.isPending}
        />
        <div className="flex items-center gap-2">
          <Checkbox
            id="retention-enabled"
            disabled={command.isPending}
            checked={draft.enabled}
            onCheckedChange={(v) =>
              state.form.setValue("enabled", v === true, {
                shouldDirty: true,
                shouldValidate: true,
              })
            }
          />
          <Label htmlFor="retention-enabled">
            {t("storageRetention.enabled")}
          </Label>
        </div>
        <fieldset
          disabled={command.isPending}
          className="grid gap-4 sm:grid-cols-2"
        >
          {fields.map((field) => (
            <div className="space-y-2" key={field}>
              <Label htmlFor={"retention-" + field}>
                {t("storageRetention.fields." + field)}
              </Label>
              {field === "budget_bytes" ? (
                <Input
                  id={"retention-" + field}
                  aria-invalid={!!state.form.formState.errors[field]}
                  aria-describedby={
                    state.form.formState.errors[field]
                      ? "retention-" + field + "-error"
                      : undefined
                  }
                  type="number"
                  min={1}
                  max={data.maximum_budget_bytes / 1000000}
                  step={1}
                  value={
                    Number.isFinite(draft.budget_bytes)
                      ? draft.budget_bytes / 1000000
                      : ""
                  }
                  onChange={(e) =>
                    state.form.setValue(
                      field,
                      e.target.value === ""
                        ? NaN
                        : Number(e.target.value) * 1000000,
                      { shouldDirty: true, shouldValidate: true },
                    )
                  }
                />
              ) : (
                <Input
                  id={"retention-" + field}
                  aria-invalid={!!state.form.formState.errors[field]}
                  aria-describedby={
                    state.form.formState.errors[field]
                      ? "retention-" + field + "-error"
                      : undefined
                  }
                  type="number"
                  {...state.form.register(field, { valueAsNumber: true })}
                />
              )}
              <FieldError
                invalid={state.form.formState.errors[field]}
                id={"retention-" + field + "-error"}
              />
            </div>
          ))}
        </fieldset>
        <p className="text-sm text-muted-foreground">
          {t("storageRetention.watermarks")}
        </p>
        <p className="text-sm text-muted-foreground">
          {t("storageRetention.safety")}
        </p>
        <Feedback
          error={command.error}
          success={command.isSuccess && !state.dirty}
        />
        <div className="flex gap-2">
          <Button disabled={!state.dirty || state.stale || command.isPending}>
            {t("common.submit")}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={state.loadLatest}
            disabled={!state.dirty || command.isPending}
          >
            {t("siteSettings.cancel")}
          </Button>
        </div>
      </form>
    </>
  );
}
