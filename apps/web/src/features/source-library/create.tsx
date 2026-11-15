import { SourceRefreshFields } from "./refresh-fields";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  sourceSchema,
  defaultDistributionPolicy,
  type SourceInput,
  type Source,
} from "@palsproxy/contracts";
import { isUnconfirmedMutation } from "../../lib/api";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { SelectField } from "../../components/fields";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "../../components/ui/collapsible";
import { HelpTip } from "../../components/help-tip";
import { FieldError } from "../../components/form-feedback";
import { ResourceRecordFields } from "../../components/resource-record-fields";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { SharingFields, NodeFields } from "./forms";
import { PolicyFields } from "./policy-fields";
import { SourceURLField } from "./url-field";
import { SourceImportFields } from "./import-fields";
import { SourceHeaderFields } from "./header-fields";
import {
  blankSourceDraft,
  sourceCreateDraftSchema,
  sourceCreateInput,
} from "./create-model";

export function SourceCreateEditor({
  close,
  onCreated,
}: {
  close: () => void;
  onCreated?: (source: Source) => void;
}) {
  const { t } = useTranslation(),
    navigate = useNavigate();
  const [initial] = useState(blankSourceDraft),
    [uncertain, setUncertain] = useState<SourceInput | null>(null),
    [advancedOpen, setAdvancedOpen] = useState(false),
    [policyOpen, setPolicyOpen] = useState(false),
    [recordOpen, setRecordOpen] = useState(false);
  const state = useVersionedForm({
      values: initial,
      schema: sourceCreateDraftSchema,
    }),
    mutation = useCircleCommand(sourceSchema);
  const value = state.form.watch(),
    errors = state.form.formState.errors;
  const fieldsDisabled = mutation.isPending || uncertain !== null;
  const setOptions = {
    shouldDirty: true,
    shouldValidate: state.form.formState.isSubmitted,
  };
  return (
    <Modal
      open
      focusTitle
      className="flex flex-col overflow-hidden sm:max-w-[680px] max-sm:inset-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:p-4"
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) state.discard(close);
      }}
      title={t("sources.add")}
      description={t("sources.createHint")}
    >
      <form
        noValidate
        className="source-create-form flex min-h-0 flex-col max-w-3xl max-sm:flex-1"
        onSubmit={state.form.handleSubmit(
          async (draft) => {
            const input = uncertain ?? sourceCreateInput(draft);
            try {
              const saved = await mutation.mutateAsync({
                path: "/sources",
                input,
              });
              state.accept(blankSourceDraft(), () =>
                onCreated ? onCreated(saved) : navigate("/sources/" + saved.id),
              );
            } catch (error) {
              state.report(error);
              if (isUnconfirmedMutation(error)) setUncertain(input);
            }
          },
          (invalid) => {
            if (invalid.refresh_interval_seconds || invalid.upstream_headers)
              setAdvancedOpen(true);
            if (invalid.distribution) setPolicyOpen(true);
            if (invalid.record) setRecordOpen(true);
          },
        )}
      >
        <div className="grid min-h-0 gap-5 overflow-y-auto -mx-1 px-1 pb-4">
          <div className="grid gap-2">
            <Label htmlFor="source-create-name">{t("sources.name")}</Label>
            <Input
              {...state.form.register("name")}
              id="source-create-name"
              maxLength={80}
              disabled={fieldsDisabled}
              aria-invalid={!!errors.name}
              aria-describedby="source-create-name-error"
            />
            <FieldError id="source-create-name-error" invalid={errors.name} />
          </div>
          <div className="grid gap-2">
            <Label>{t("sources.kind")}</Label>
            <SelectField
              aria-label={t("sources.kind")}
              value={value.kind}
              disabled={fieldsDisabled}
              onChange={(e) => {
                state.form.setValue(
                  "kind",
                  e.target.value as typeof value.kind,
                  setOptions,
                );
                mutation.reset();
              }}
            >
              <option value="subscription_url">{t("sources.fromURL")}</option>
              <option value="manual">{t("sources.manual")}</option>
            </SelectField>
          </div>
          {value.kind === "subscription_url" ? (
            <div className="grid gap-3">
              <div className="flex items-start gap-1">
                <p className="hint">{t("sourceCreate.syncHint")}</p>
                <HelpTip label={t("sourceSync.help")}>
                  {t("sourceSync.hint")}
                </HelpTip>
              </div>
              <SourceURLField
                field={state.form.register("url")}
                invalid={errors.url}
                disabled={fieldsDisabled}
              />
              <SourceImportFields
                value={value.input_format ?? "auto"}
                onChange={(format) =>
                  state.form.setValue("input_format", format, setOptions)
                }
                disabled={fieldsDisabled}
                invalid={errors.input_format}
              />
              <Collapsible
                open={advancedOpen}
                onOpenChange={setAdvancedOpen}
                className="rounded-lg border border-border p-3"
              >
                <CollapsibleTrigger asChild>
                  <Button type="button" variant="ghost">
                    {t("sourceCreate.advanced")}
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent className="grid gap-3 pt-3">
                  <SourceRefreshFields
                    value={value.refresh_interval_seconds}
                    onChange={(interval) =>
                      state.form.setValue(
                        "refresh_interval_seconds",
                        interval,
                        setOptions,
                      )
                    }
                    disabled={fieldsDisabled}
                    invalid={errors.refresh_interval_seconds}
                  />
                  <SourceHeaderFields
                    value={value.upstream_headers}
                    onChange={(headers) =>
                      state.form.setValue(
                        "upstream_headers",
                        headers,
                        setOptions,
                      )
                    }
                    disabled={fieldsDisabled}
                    invalid={errors.upstream_headers}
                  />
                </CollapsibleContent>
              </Collapsible>
            </div>
          ) : (
            <NodeFields
              nodes={value.nodes}
              onChange={(nodes) =>
                state.form.setValue("nodes", nodes, setOptions)
              }
              disabled={fieldsDisabled}
              errors={Array.isArray(errors.nodes) ? errors.nodes : undefined}
            />
          )}
          <section className="grid gap-3 rounded-lg border border-border p-4">
            <h2 className="text-sm font-medium">
              {t("sharingSettings.audience")}
            </h2>
            <SharingFields
              sharing={value.sharing}
              onChange={(sharing) =>
                state.form.setValue("sharing", sharing, setOptions)
              }
              disabled={fieldsDisabled}
            />
            <FieldError invalid={errors.sharing} />
          </section>
          <Collapsible
            open={policyOpen}
            onOpenChange={setPolicyOpen}
            className="rounded-lg border border-border p-4"
          >
            <CollapsibleTrigger asChild>
              <Button type="button" variant="ghost">
                {t("sourceCreate.policy")}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-3 grid gap-3">
              <p className="hint">{t("sourceCreate.policyHint")}</p>
              <PolicyFields
                value={value.distribution ?? defaultDistributionPolicy}
                onChange={(distribution) =>
                  state.form.setValue("distribution", distribution, setOptions)
                }
                invalid={errors.distribution}
                disabled={fieldsDisabled}
              />
            </CollapsibleContent>
          </Collapsible>
          <Collapsible
            open={recordOpen}
            onOpenChange={setRecordOpen}
            className="rounded-lg border border-border p-4"
          >
            <CollapsibleTrigger asChild>
              <Button type="button" variant="ghost">
                {t("sources.record")}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-3 grid gap-3">
              <p className="hint">{t("sources.recordHint")}</p>
              <ResourceRecordFields
                value={value.record}
                onChange={(record) =>
                  state.form.setValue("record", record, setOptions)
                }
                errors={errors.record}
                disabled={fieldsDisabled}
              />
            </CollapsibleContent>
          </Collapsible>
        </div>
        <div className="grid shrink-0 gap-3 border-t border-border bg-background pt-3">
          <Feedback
            error={uncertain ? null : mutation.error}
            pending={mutation.isPending}
          />
          {uncertain && (
            <p role="alert" className="hint">
              {t("sourceCreate.uncertain")}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => state.discard(close)}
            >
              {t("interaction.cancel")}
            </Button>
            <Button disabled={mutation.isPending}>
              {t(uncertain ? "sourceCreate.retrySame" : "sourceCreate.save")}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
