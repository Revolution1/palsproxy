import { ConfigurationDrawer } from "./configuration-drawer";
import { ProcessingPreview } from "./processing-preview";
import { ProcessingSummary } from "./processing-summary";
import { ChevronDown, Plus, Save } from "lucide-react";
import { isUnconfirmedMutation } from "../../lib/api";
import { SourcePicker } from "./source-picker";
import { SourceAliasFields } from "../../components/source-alias-fields";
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
  subscriptionSourceLimit,
  subscriptionInputSchema,
  type SubscriptionInput,
  type OutputInputs,
} from "@palsproxy/contracts";
import { useSaveSubscription } from "./commands";
import { Feedback } from "../circle/common";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { FieldError, RevisionConflict } from "../../components/form-feedback";
import { HelpTip } from "../../components/help-tip";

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
  const command = useSaveSubscription(id, state.revision);
  const pending = command.isPending;
  const fieldsDisabled = pending || uncertain !== null;
  return (
    <div className="grid min-w-0 gap-6">
      <form
        className="subscription-form panel grid min-w-0 gap-5"
        noValidate
        onSubmit={form.handleSubmit(
          async (draft) => {
            const input = uncertain ?? draft;
            if (state.stale || !readReady) return;
            await command
              .save(input)
              .then((savedId) => state.accept(input, () => onSaved(savedId)))
              .catch((error) => {
                state.report(error);
                if (!id && isUnconfirmedMutation(error)) setUncertain(input);
              });
          },
          (errors) => {
            if (errors.template || errors.script) setAdvancedOpen(true);
            if (errors.inputs) setNodesOpen(true);
          },
        )}
      >
        {mode === "sources" && (
          <div className="grid gap-5">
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
                <ChevronDown
                  aria-hidden="true"
                  className={nodesOpen ? "rotate-180" : ""}
                />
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
                <ChevronDown
                  aria-hidden="true"
                  className={advancedOpen ? "rotate-180" : ""}
                />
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
            <p className="text-sm text-muted-foreground">
              <ProcessingSummary value={form.watch()} />
            </p>
            <SourceAliasFields
              inputs={inputs}
              onChange={setInputs}
              disabled={fieldsDisabled}
            />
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
        {saved && state.dirty && (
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
            <ConfigurationDrawer name={saved?.name ?? initial?.name ?? ""} id={id} />
          </div>
        )}
        <Feedback
          error={uncertain ? null : command.error}
          success={
            mode === "processing" && command.isUpdateSuccess && !state.dirty
          }
        />
        {mode !== "processing" && (
          <div>
            <p className="hint" id="subscription-usage-privacy">
              {t("subscriptions.usagePrivacySummary")}
              <HelpTip label={t("subscriptions.usagePrivacyDetails")}>
                {t("subscriptions.usagePrivacy")}
              </HelpTip>
            </p>
          </div>
        )}
        {uncertain && (
          <p role="alert" className="rounded-lg border p-3 text-sm">
            {t("subscriptionCreate.uncertain")}
          </p>
        )}
        <div
          className={
            "flex flex-wrap justify-end gap-2" +
            (id && mode === "sources"
              ? " sticky bottom-0 z-10 border-t border-border bg-card py-3"
              : "")
          }
        >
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
            {id ? <Save aria-hidden="true" /> : <Plus aria-hidden="true" />}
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
    </div>
  );
}
