import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  sourceEditSchema,
  sourceUpstreamSchema,
  okSchema,
  type Source,
  type SourceUpstreamHeaders,
} from "@palsproxy/contracts";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { ResourcePage } from "../../components/resource-page";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { SourceCreateEditor } from "./create";
import { SourceURLField } from "./url-field";
import { SourceHeaderFields } from "./header-fields";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { FieldError, RevisionConflict } from "../../components/form-feedback";
export function SourceEditor({
  source,
  close,
  readReady = true,
  readFeedback,
}: {
  readReady?: boolean;
  readFeedback?: ReactNode;
  source?: Source;
  close: () => void;
}) {
  return source ? (
    <SourceMetadataEditor
      source={source}
      close={close}
      readReady={readReady}
      readFeedback={readFeedback}
    />
  ) : (
    <SourceCreateEditor close={close} />
  );
}
function SourceMetadataEditor({
  source,
  close,
  readReady,
  readFeedback,
}: {
  readReady: boolean;
  readFeedback?: ReactNode;
  source: Source;
  close: () => void;
}) {
  const { t } = useTranslation();
  const state = useVersionedForm({
    values: { name: source.name },
    revision: source.revision,
    schema: sourceEditSchema.pick({ name: true }),
    readReady,
  });
  const mutation = useCircleCommand(okSchema);
  return (
    <ResourcePage
      backTo={"/sources/" + source.id}
      backLabel={t("sourceDetail.backToSource")}
      onBack={() => state.discard(close)}
      title={t("sources.edit")}
      description={t("sharingSettings.metadataHint")}
    >
      {readFeedback}
      <form
        className="grid gap-4 max-w-xl"
        noValidate
        onSubmit={state.form.handleSubmit(async (input) => {
          if (state.stale || !readReady) return;
          try {
            await mutation.mutateAsync({
              path: "/sources/" + source.id,
              method: "PATCH",
              revision: state.revision,
              input: {
                ...input,
                sharing: source.sharing,
                status: source.status,
              },
            });
            state.accept(input, close);
          } catch (error) {
            state.report(error);
          }
        })}
      >
        <RevisionConflict
          visible={state.stale}
          onReload={state.loadLatest}
          onKeep={() => {
            state.keepDraft();
            mutation.reset();
          }}
          disabled={!readReady || mutation.isPending}
        />
        <Label htmlFor="source-edit-name">{t("sources.name")}</Label>
        <Input
          id="source-edit-name"
          {...state.form.register("name")}
          maxLength={80}
          disabled={mutation.isPending}
          aria-invalid={!!state.form.formState.errors.name}
          aria-describedby="source-edit-name-error"
        />
        <FieldError
          id="source-edit-name-error"
          invalid={state.form.formState.errors.name}
        />
        <Feedback error={mutation.error} pending={mutation.isPending} />
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={
              !readReady || !state.dirty || state.stale || mutation.isPending
            }
          >
            {t("common.submit")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={mutation.isPending}
            onClick={() => state.discard(close)}
          >
            {t("interaction.cancel")}
          </Button>
        </div>
      </form>
    </ResourcePage>
  );
}
export function ChangeURL({
  source,
  close,
}: {
  source: Source;
  close: () => void;
}) {
  const { t } = useTranslation();
  const state = useVersionedForm({
    values: {
      url: "",
      upstream_headers: undefined as SourceUpstreamHeaders | undefined,
    },
    revision: source.revision,
    conflictOnRevision: true,
    schema: sourceUpstreamSchema,
  });
  const mutation = useCircleCommand(okSchema);
  return (
    <Modal
      open
      onOpenChange={(open) =>
        !open && !mutation.isPending && state.discard(close)
      }
      title={t("sources.changeURL")}
      description={t("sources.changeURLHint")}
    >
      <form
        noValidate
        className="source-form-fields grid gap-4"
        onSubmit={state.form.handleSubmit(async (input) => {
          if (state.stale) return;
          try {
            await mutation.mutateAsync({
              path: "/sources/" + source.id + "/upstream",
              method: "PUT",
              revision: state.revision,
              input,
            });
            state.accept({ url: "", upstream_headers: undefined }, close);
          } catch (error) {
            state.report(error);
          }
        })}
      >
        <RevisionConflict
          visible={state.stale}
          onReload={state.loadLatest}
          onKeep={() => {
            state.keepDraft();
            mutation.reset();
          }}
          disabled={mutation.isPending}
        />
        <SourceURLField
          field={state.form.register("url")}
          disabled={mutation.isPending}
          invalid={state.form.formState.errors.url}
          optional
        />
        <SourceHeaderFields
          value={state.form.watch("upstream_headers")}
          onChange={(headers) =>
            state.form.setValue("upstream_headers", headers, {
              shouldDirty: true,
              shouldValidate: state.form.formState.isSubmitted,
            })
          }
          configured={source.remote?.header_names}
          disabled={mutation.isPending}
          invalid={state.form.formState.errors.upstream_headers}
        />
        <Feedback error={mutation.error} pending={mutation.isPending} />
        <div className="flex flex-wrap gap-2">
          <Button disabled={!state.dirty || state.stale || mutation.isPending}>
            {t("common.submit")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={mutation.isPending}
            onClick={() => state.discard(close)}
          >
            {t("interaction.cancel")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
