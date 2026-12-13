import { SourceRefreshFields, SourceRefreshStatus } from "./refresh-fields";
import { useTranslation } from "react-i18next";
import {
  sourceImportSettingsSchema,
  okSchema,
  type Source,
  type SourceUpstreamHeaders,
} from "@palsproxy/contracts";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { Button } from "../../components/ui/button";
import { RevisionConflict } from "../../components/form-feedback";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { SourceImportFields } from "./import-fields";
import { SourceHeaderFields } from "./header-fields";

export function SourceImportSettings({
  source,
  busy,
  onBusyChange,
  reload,
}: {
  source: Source;
  busy: boolean;
  onBusyChange: (value: boolean) => void;
  reload: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const state = useVersionedForm({
    values: {
      input_format: source.remote?.input_format ?? "auto",
      refresh_interval_seconds: undefined as
        3600 | 21600 | 43200 | 86400 | null | undefined,
      upstream_headers: undefined as SourceUpstreamHeaders | undefined,
    },
    conflictOnRevision: true,
    schema: sourceImportSettingsSchema,
    revision: source.revision,
  });
  const command = useCircleCommand(okSchema),
    disabled = command.isPending || busy || source.status !== "active";
  const refreshOnSave = state.form.watch("input_format") !== (source.remote?.input_format ?? "auto") ||
    state.form.watch("upstream_headers") !== undefined;
  return (
    <section className="source-form-fields grid gap-4 rounded-lg border border-border p-4">
      <h2>{t("sourceImport.title")}</h2>
      <p className="hint">{t("sourceImport.saveHint")}</p>
      <SourceRefreshStatus source={source} />
      <form
        className="grid gap-4 max-w-xl"
        noValidate
        onSubmit={state.form.handleSubmit(async (input) => {
          if (state.stale || disabled) return;
          onBusyChange(true);
          try {
            await command.mutateAsync({
              path: "/sources/" + source.id + "/import-settings",
              method: "PUT",
              revision: state.revision,
              input,
            });
            state.accept({
              input_format: input.input_format,
              refresh_interval_seconds: undefined,
              upstream_headers: undefined,
            });
          } catch (error) {
            state.report(error);
          } finally {
            // Keep adjacent refresh/replacement actions disabled until they use
            // the saved revision, including when a conflict requires a reread.
            await reload();
            onBusyChange(false);
          }
        })}
      >
        <RevisionConflict
          visible={state.stale}
          onReload={() => {
            command.reset();
            state.loadLatest();
          }}
          onKeep={() => {
            state.keepDraft();
            command.reset();
          }}
          disabled={disabled}
        />
        <SourceRefreshFields
          preserve
          value={state.form.watch("refresh_interval_seconds")}
          onChange={(interval) => {
            command.reset();
            state.form.setValue("refresh_interval_seconds", interval, {
              shouldDirty: true,
              shouldValidate: true,
            });
          }}
          disabled={disabled}
          invalid={state.form.formState.errors.refresh_interval_seconds}
        />
        <SourceImportFields
          value={state.form.watch("input_format")}
          onChange={(value) => {
            command.reset();
            state.form.setValue("input_format", value, {
              shouldDirty: true,
              shouldValidate: true,
            });
          }}
          disabled={disabled}
          invalid={state.form.formState.errors.input_format}
        />
        <SourceHeaderFields
          value={state.form.watch("upstream_headers")}
          onChange={(headers) => {
            command.reset();
            state.form.setValue("upstream_headers", headers, {
              shouldDirty: true,
              shouldValidate: state.form.formState.isSubmitted,
            });
          }}
          configured={source.remote?.header_names}
          disabled={disabled}
          invalid={state.form.formState.errors.upstream_headers}
        />
        <Feedback
          error={command.error}
          pending={command.isPending}
          success={command.isSuccess}
        />
        <div className="flex flex-wrap gap-2">
          <Button disabled={disabled || !state.dirty || state.stale}>
            {t(refreshOnSave ? "sourceImport.saveAndRefresh" : "sourceImport.save")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={disabled || !state.dirty}
            onClick={() => {
              command.reset();
              state.loadLatest();
            }}
          >
            {t("interaction.cancel")}
          </Button>
        </div>
      </form>
    </section>
  );
}
