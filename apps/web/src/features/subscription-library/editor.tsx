import { ProcessingSummary } from "./processing-summary";
import { ConfigurationDrawer } from "./configuration-drawer";
import { ProcessingPreview } from "./processing-preview";
import { isUnconfirmedMutation } from "../../lib/api";
import { SourcePicker } from "./source-picker";
import {SourceAliasFields} from "../../components/source-alias-fields";
import { SelectedSource } from "./selected-source";
import { SubscriptionNodes } from "./node-inventory";
import { SubscriptionChangeSummary } from "./change-summary";
import { useNavigate } from "react-router-dom";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";
import { TemplatePicker } from "./template-picker";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  subscriptionSchema,
  subscriptionSourceLimit,
  subscriptionInputSchema,
  okSchema,
  type SubscriptionInput,
  type OutputInputs,
} from "@palsproxy/contracts";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { SelectField } from "../../components/fields";
import { HelpTip } from "../../components/help-tip";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { FieldError, RevisionConflict } from "../../components/form-feedback";

export function SubscriptionEditor({
  initial,
  id,
  revision,
  initialDirty = false,
  saved,
  onCancel,
  onSaved,
  mode = "sources",
  readReady = true,
}: {
  initial?: SubscriptionInput;
  id?: string;
  revision?: number;
  initialDirty?: boolean;
  saved?: SubscriptionInput;
  onCancel?: () => void;
  onSaved: (id: string) => void;
  mode?: "sources" | "processing";
  readReady?: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [uncertain, setUncertain] = useState<SubscriptionInput | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(
    !!(initial?.template || initial?.script),
  );
  const [nodesOpen, setNodesOpen] = useState(
    (initial?.inputs.length ?? 0) > subscriptionSourceLimit ||
      (initial?.inputs.some(
        (input) =>
          input.required ||
          input.selector.mode !== "all" ||
          Object.keys(input.output_aliases ?? {}).length > 0,
      ) ??
        false),
  );
  const state = useVersionedForm<SubscriptionInput>({
    readReady,
    values: {
      name: initial?.name || t("subscriptionCreate.defaultName"),
      template: initial?.template ?? null,
      script: initial?.script ?? null,
      inputs: initial?.inputs ?? [],
      target: initial?.target ?? "clash-meta",
    },
    revision,
    initialDirty,
    schema: subscriptionInputSchema,
  });
  const { form } = state;
  const template = form.watch("template"),
    inputs = form.watch("inputs");
  const setTemplate = (value: SubscriptionInput["template"]) =>
    form.setValue("template", value, { shouldDirty: true });
  const setInputs = (
    update: OutputInputs | ((previous: OutputInputs) => OutputInputs),
  ) =>
    form.setValue(
      "inputs",
      typeof update === "function" ? update(form.getValues("inputs")) : update,
      { shouldDirty: true, shouldValidate: form.formState.isSubmitted },
    );
  const create = useCircleCommand(subscriptionSchema),
    update = useCircleCommand(okSchema),
    pending = create.isPending || update.isPending;
  const fieldsDisabled = pending || uncertain !== null;
  return (
    <div className={!id ? "create-layout" : "grid min-w-0 gap-6"}>
      <form
        className="subscription-form panel grid min-w-0 gap-6"
        noValidate
        onSubmit={form.handleSubmit(
          async (draft) => {
            const input = uncertain ?? draft;
            if (state.stale || !readReady) return;
            if (id) {
              await update
                .mutateAsync({
                  path: "/subscriptions/" + id,
                  method: "PUT",
                  revision: state.revision,
                  input,
                })
                .then(() => state.accept(input, () => onSaved(id)))
                .catch(state.report);
            } else {
              await create
                .mutateAsync({ path: "/subscriptions", input })
                .then((result) => state.accept(input, () => onSaved(result.id)))
                .catch((error) => {
                  state.report(error);
                  if (isUnconfirmedMutation(error)) setUncertain(input);
                });
            }
          },
          (errors) => {
            if (errors.template || errors.script) setAdvancedOpen(true);
            if (errors.inputs) setNodesOpen(true);
          },
        )}
      >
        {mode === "sources" && (
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="subscription-name">
                {t("subscriptions.name")}
              </Label>
              <Input
                id="subscription-name"
                {...form.register("name")}
                aria-invalid={!!form.formState.errors.name}
                aria-describedby={
                  form.formState.errors.name
                    ? "subscription-name-error"
                    : undefined
                }
                required
                maxLength={80}
                disabled={fieldsDisabled}
              />
              <FieldError
                invalid={form.formState.errors.name}
                id="subscription-name-error"
              />
            </div>
            <div className="grid gap-2 content-start">
              <Label htmlFor="subscription-target">
                {t("subscriptionCreate.client")}
              </Label>
              <SelectField
                id="subscription-target"
                value={form.watch("target")}
                disabled={fieldsDisabled}
                onChange={(event) =>
                  form.setValue(
                    "target",
                    event.target.value as SubscriptionInput["target"],
                    { shouldDirty: true },
                  )
                }
              >
                <option value="clash-meta">Mihomo (Clash Meta)</option>
                <option value="sing-box">sing-box</option>
                <option value="surge">Surge</option>
              </SelectField>
              <div className="flex items-center gap-1 text-sm text-muted-foreground">
                <span>{t("subscriptionCreate.supported")}</span>
                <HelpTip label={t("subscriptionCreate.client")}>
                  {t("subscriptions.target")}
                </HelpTip>
              </div>
            </div>
          </div>
        )}
        <RevisionConflict
          visible={state.stale}
          onReload={state.loadLatest}
          onKeep={state.keepDraft}
          disabled={fieldsDisabled || !readReady}
        />
        {mode === "sources" && (
          <SourcePicker
            selected={inputs.map((i) => i.source_id)}
            disabled={fieldsDisabled}
            onCreated={(sourceId) =>
              setInputs((previous) =>
                previous.length >= subscriptionSourceLimit ||
                previous.some((input) => input.source_id === sourceId)
                  ? previous
                  : [
                      ...previous,
                      {
                        source_id: sourceId,
                        required: false,
                        selector: { mode: "all" },
                      },
                    ],
              )
            }
            toggle={(id) =>
              setInputs((v) =>
                v.some((i) => i.source_id === id)
                  ? v.filter((i) => i.source_id !== id)
                  : v.length >= subscriptionSourceLimit
                    ? v
                    : [
                        ...v,
                        {
                          source_id: id,
                          required: false,
                          selector: { mode: "all" },
                        },
                      ],
              )
            }
          />
        )}
        <FieldError invalid={form.formState.errors.inputs} />
        {mode === "sources" && inputs.length > 0 && (
          <Collapsible open={nodesOpen} onOpenChange={setNodesOpen}>
            <CollapsibleTrigger asChild>
              <Button type="button" variant="outline">
                {t("subscriptionCreate.adjustNodes")}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="grid gap-3 pt-4">
              {inputs.map((input, index) => (
                <SelectedSource
                  key={input.source_id}
                  input={input}
                  disabled={fieldsDisabled}
                  onChange={(next) =>
                    setInputs((v) =>
                      v.map((entry, i) => (i === index ? next : entry)),
                    )
                  }
                  remove={() =>
                    setInputs((v) =>
                      v.filter((i) => i.source_id !== input.source_id),
                    )
                  }
                />
              ))}
            </CollapsibleContent>
          </Collapsible>
        )}
        <Collapsible
          className="min-w-0"
          open={mode === "processing" || advancedOpen}
          onOpenChange={setAdvancedOpen}
        >
          {mode === "sources" ? (
            <CollapsibleTrigger asChild>
              <Button type="button" variant="ghost">
                {t("subscriptionCreate.advanced")}
              </Button>
            </CollapsibleTrigger>
          ) : (
            <div className="space-y-2">
              <h2>{t("subscriptionBindings.advanced")}</h2>
              <p className="text-sm text-muted-foreground">
                {t("subscriptionBindings.order")}
              </p>
            </div>
          )}
          <CollapsibleContent className="space-y-4 pt-3">
            <SourceAliasFields inputs={inputs} onChange={setInputs} disabled={fieldsDisabled}/>
            <div className="grid min-w-0 items-start gap-4 xl:grid-cols-2">
              <div className="min-w-0 space-y-2">
                <TemplatePicker
                  value={template ?? null}
                  onChange={setTemplate}
                  disabled={fieldsDisabled}
                />
                <FieldError invalid={form.formState.errors.template} />
              </div>
              <div className="min-w-0 space-y-2">
                <TemplatePicker
                  kind="script"
                  value={form.watch("script") ?? null}
                  onChange={(value) =>
                    form.setValue("script", value, { shouldDirty: true })
                  }
                  disabled={fieldsDisabled}
                />
                <FieldError invalid={form.formState.errors.script} />
              </div>
            </div>
            <p className="text-sm text-muted-foreground">
              {t("subscriptionBindings.hint")}
            </p>
          </CollapsibleContent>
        </Collapsible>
        {saved && (
          <SubscriptionChangeSummary
            saved={saved}
            draft={form.watch()}
            includeNodeChanges={mode !== "processing"}
          />
        )}
        {mode === "processing" && saved && (
          <ProcessingPreview
            saved={saved}
            draft={form.watch()}
            disabled={fieldsDisabled || state.stale}
          />
        )}
        {mode === "processing" && id && (
          <div>
            <ConfigurationDrawer id={id} />
          </div>
        )}
        <Feedback
          error={uncertain ? null : (create.error ?? update.error)}
          success={mode === "processing" && update.isSuccess && !state.dirty}
        />
        {mode !== "processing" && (
          <p className="hint" id="subscription-usage-privacy">
            {t("subscriptions.usagePrivacy")}
          </p>
        )}
        {uncertain && (
          <p role="alert" className="rounded-lg border p-3 text-sm">
            {t("subscriptionCreate.uncertain")}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {id && onCancel && (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => state.discard(onCancel)}
            >
              {t("subscriptionChanges.discard")}
            </Button>
          )}
          {!id && (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => state.discard(() => navigate("/subscriptions"))}
            >
              {t("interaction.cancel")}
            </Button>
          )}
          <Button
            aria-describedby={
              mode !== "processing" ? "subscription-usage-privacy" : undefined
            }
            disabled={pending || state.stale || !readReady}
          >
            {t(
              pending
                ? "common.working"
                : uncertain
                  ? "sourceCreate.retrySame"
                  : mode === "processing"
                    ? "subscriptionBindings.apply"
                    : id
                      ? "subscriptions.save"
                      : "subscriptions.create",
            )}
          </Button>
        </div>
      </form>
      {id && mode === "sources" && <SubscriptionNodes inputs={inputs} draft />}
      {!id && (
        <aside
          className="panel create-summary subscription-create-summary"
          aria-label={t("subscriptionCreate.summary")}
        >
          <h2>{t("subscriptionCreate.summary")}</h2>
          <p>{t("sourceLibrary.selected", { count: inputs.length })}</p>
          <p>{form.watch("target") === "surge" ? "Surge" : form.watch("target") === "sing-box" ? "sing-box" : "Mihomo (Clash Meta)"}</p>
          <p>
            {t(
              inputs.some((input) => input.selector.mode !== "all")
                ? "subscriptionCreate.customNodes"
                : "subscriptions.followAll",
            )}
          </p>
          <p>
            <ProcessingSummary value={form.watch()} />
          </p>
          <hr />
          <h3>{t("subscriptionCreate.result")}</h3>
          <p>{t("subscriptionCreate.resultHint")}</p>
        </aside>
      )}
    </div>
  );
}
