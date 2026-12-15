import { useFieldArray } from "react-hook-form";
import { Plus, Route, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  z, parseDestinationText, routeDestinationText, sourcePurposesSchema,
  sourceEditSchema,
  sourceUpstreamSchema,
  type Source,
  type SourceUpstreamHeaders,
} from "@palsproxy/contracts";
import { useReplaceSourceUpstream, useUpdateSource } from "./commands";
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
const draftPurpose = z.object({ name: z.string(), target: z.string(), tag: z.string().optional() });
function sourcePurposeInput(rule: z.infer<typeof draftPurpose>) {
  return { name: rule.name, tag: rule.tag, ...parseDestinationText(rule.target) };
}
const sourceEditForm = sourceEditSchema.pick({ name: true }).extend({
  purposes: z.array(draftPurpose).superRefine((rules, ctx) => {
    const result = sourcePurposesSchema.safeParse(rules.map(sourcePurposeInput));
    if (!result.success) {
      for (const issue of result.error.issues) {
        const index = issue.path[0];
        ctx.addIssue({ code: "custom", message: "invalid_purpose",
          path: typeof index === "number" ? [index, issue.path[1] === "name" || issue.path[1] === "tag" ? issue.path[1] : "target"] : [] });
      }
    }
  }),
});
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
    values: { name: source.name, purposes: (source.purposes ?? []).map((rule) => ({ name: rule.name, target: routeDestinationText(rule), tag: rule.tag })) },
    revision: source.revision,
    schema: sourceEditForm,
    readReady,
  });
  const rules = useFieldArray({ control: state.form.control, name: "purposes" });
  const mutation = useUpdateSource(source, state.revision);
  return (
    <ResourcePage
      backTo={"/sources/" + source.id}
      parentTitle={source.name}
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
            await mutation.save({
              ...input,
              purposes: input.purposes.map(sourcePurposeInput),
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
        <fieldset className="space-y-3" disabled={mutation.isPending}>
          <legend className="flex items-center gap-2 text-sm font-medium"><Route aria-hidden="true" className="size-4 text-muted-foreground" />{t("sourceDetail.purposes")}</legend>
          <p className="text-sm text-muted-foreground">{t("sourceDetail.purposesHint")}</p>
          {rules.fields.map((field, index) => (
            <div key={field.id} className="grid gap-3 rounded-lg border p-3">
              {(["name", "target", "tag"] as const).map((key) => {
                const id = field.id + "-" + key;
                const invalid = state.form.formState.errors.purposes?.[index]?.[key];
                return <div key={key} className="grid gap-1.5">
                  <Label htmlFor={id}>{t("sourceDetail.purposeFields." + key)}</Label>
                  <Input id={id} maxLength={key === "target" ? 254 : key === "name" ? 40 : 32}
                    aria-invalid={!!invalid} aria-describedby={invalid ? id + "-error" : undefined}
                    {...state.form.register(`purposes.${index}.${key}`, key === "tag" ? { setValueAs: (value: string) => value?.trim() || undefined } : {})} />
                  <FieldError id={id + "-error"} invalid={invalid} />
                </div>;
              })}
              <Button type="button" variant="ghost" size="sm" className="justify-self-start" onClick={() => rules.remove(index)}>
                <Trash2 aria-hidden="true" />{t("sourceDetail.removePurpose")}
              </Button>
            </div>
          ))}
          {state.form.formState.errors.purposes && <p role="alert" className="text-sm text-destructive">{t("sourceDetail.purposeInvalid")}</p>}
          {rules.fields.length < 16 && <Button type="button" variant="outline" size="sm" onClick={() => rules.append({ name: "", target: "", tag: undefined })}>
            <Plus aria-hidden="true" />{t("sourceDetail.addPurpose")}
          </Button>}
        </fieldset>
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
  const mutation = useReplaceSourceUpstream(source.id, state.revision);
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
            await mutation.save(input);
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
