import { SourceSummary } from "./source-summary";
import { OfficialScript } from "./official-script";
import { RoutingPreferences } from "./smart-routing";
import { useRoutingPreview } from "./routing-preview";
import { ProcessingPreview } from "./processing-preview";
import { ProcessingSummary } from "./processing-summary";
import { ChevronDown, Plus, Save } from "lucide-react";
import { isUnconfirmedMutation } from "../../lib/api";
import { SourcePicker } from "./source-picker";
import { SourceAliasFields } from "../../components/source-alias-fields";
import { SelectedSource } from "./selected-source";
import { SubscriptionNodes } from "./node-inventory";
import { SubscriptionChangeSummary } from "./change-summary";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";
import { TemplatePicker } from "./template-picker";
import { useEffect, useState } from "react";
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
  rename,
  editing,
  section,
  readReady = true,
}: {
  initial?: SubscriptionInput;
  id?: string;
  revision?: number;
  initialDirty?: boolean;
  saved?: SubscriptionInput;
  onCancel?: () => void;
  onSaved: (id: string) => void;
  rename?: boolean;
  editing?: boolean;
  section?: string;
  readReady?: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [uncertain, setUncertain] = useState<SubscriptionInput | null>(null);
  const [search, setSearch] = useSearchParams();
  const [openCreate, setOpenCreate] = useState(
    !!(initial?.template || initial?.script),
  );
  const advancedOpen = id
    ? search.has("advancedOpen")
      ? search.get("advancedOpen") === "1"
      : section === "advanced"
    : openCreate;
  const setAdvancedOpen = (open: boolean) => {
    if (!id) return setOpenCreate(open);
    setSearch(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("advancedOpen", open ? "1" : "0");
        return next;
      },
      { replace: true },
    );
  };
  const [sourcesOpen, setSourcesOpen] = useState(!!editing);

  useEffect(() => {
    if (editing) setSourcesOpen(true);
  }, [editing]);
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
      routing: initial?.routing,
      target: initial?.target,
      template: initial?.template ?? null,
      script: initial?.script ?? null,
      inputs: initial?.inputs ?? [],
    },
    revision,
    initialDirty,
    schema: subscriptionInputSchema,
  });
  const { form } = state;
  const preview = useRoutingPreview(id, form.watch());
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
      {id && command.isUpdateSuccess && !state.dirty && (
        <p role="status" className="definition-strip">
          {t("detail.saved")}
        </p>
      )}
      <form
        className={
          id
            ? "subscription-form grid min-w-0 gap-5"
            : "subscription-form panel grid min-w-0 gap-5"
        }
        noValidate
        onSubmit={form.handleSubmit(
          async (draft) => {
            const input = uncertain ?? draft;
            if (state.stale || !readReady || (id && !state.dirty)) return;
            await command
              .save(input)
              .then((savedId) =>
                state.accept(input, () => {
                  setSourcesOpen(false);
                  setNodesOpen(
                    input.inputs.some(
                      (i) =>
                        i.selector.mode !== "all" ||
                        i.required ||
                        !!i.output_aliases,
                    ),
                  );
                  onSaved(savedId);
                }),
              )
              .catch((error) => {
                state.report(error);
                if (!id && isUnconfirmedMutation(error)) setUncertain(input);
              });
          },
          (errors) => {
            if (errors.template || errors.script) setAdvancedOpen(true);
            if (errors.inputs) {
              setSourcesOpen(true);
              setNodesOpen(true);
            }
          },
        )}
      >
        {(!id || rename || form.formState.errors.name) && (
          <div className="grid gap-5">
            <div className="grid gap-2">
              <Label htmlFor="subscription-name">
                {t("subscriptions.name")}
              </Label>
              <Input
                className="scroll-mt-24"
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
        <section
          id="subscription-inputs"
          className={id ? "panel min-w-0 space-y-4 scroll-mt-20" : "grid gap-4"}
        >
          {id && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2>{t("shell.inputs")}</h2>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-expanded={sourcesOpen}
                onClick={() => setSourcesOpen(!sourcesOpen)}
              >
                {t("detail.manage")}
              </Button>
            </div>
          )}
          {id && sourcesOpen && (
            <ul className="grid gap-3 sm:grid-cols-2" data-slot="source-usage">
              {inputs.map((input) => (
                <SourceSummary key={input.source_id} input={input} compact />
              ))}
            </ul>
          )}
          {(!id || sourcesOpen) && (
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
          {inputs.length > 0 && (!id || sourcesOpen) && (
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
                    inlineInventory={!!id}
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
          {id && (
            <SubscriptionNodes
              inputs={inputs}
              draft={state.dirty}
              disabled={fieldsDisabled}
              onChange={setInputs}
              preview={preview.data}
            />
          )}
        </section>
        {id &&
          (!template && !form.watch("script") ? (
            <section className="panel min-w-0 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2>{t("detail.routing")}</h2>
                <ProcessingSummary value={form.watch()} />
              </div>
              <RoutingPreferences
                value={form.watch("routing")}
                disabled={fieldsDisabled}
                detail
                preview={preview.data}
                onChange={(value) =>
                  form.setValue("routing", value, { shouldDirty: true })
                }
              />
              {preview.error && (
                <div>
                  <Feedback error={preview.error} />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void preview.retry()}
                  >
                    {t("common.retry")}
                  </Button>
                </div>
              )}
            </section>
          ) : (
            <section className="panel">
              <h2>{t("subscriptionOverview.processing")}</h2>
              <ProcessingSummary value={form.watch()} />
              <p>{t("detail.custom")}</p>
            </section>
          ))}
        {!id && !template && !form.watch("script") && (
          <OfficialScript
            configure={() => {
              setAdvancedOpen(true);
              requestAnimationFrame(() => {
                const field = document.getElementById("routing-openai");
                field?.focus({ preventScroll: true });
                field?.closest("fieldset")?.scrollIntoView({ block: "center" });
              });
            }}
          />
        )}
        <Collapsible
          id="subscription-advanced"
          className={id ? "panel min-w-0 scroll-mt-20" : "min-w-0"}
          open={advancedOpen}
          onOpenChange={setAdvancedOpen}
        >
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              className={id ? "w-full justify-between" : ""}
            >
              {t(
                id
                  ? "subscriptionBindings.advanced"
                  : "subscriptionCreate.advanced",
              )}
              <ChevronDown
                aria-hidden="true"
                className={advancedOpen ? "rotate-180" : ""}
              />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="space-y-4 pt-3">
            {(template || form.watch("script")) && (
              <p className="text-sm text-muted-foreground">
                <ProcessingSummary value={form.watch()} />
              </p>
            )}
            {id && !template && !form.watch("script") && <OfficialScript />}
            {!id && !template && !form.watch("script") && (
              <RoutingPreferences
                value={form.watch("routing")}
                disabled={fieldsDisabled}
                onChange={(value) =>
                  form.setValue("routing", value, { shouldDirty: true })
                }
              />
            )}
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
            {saved && (
              <ProcessingPreview
                saved={saved}
                draft={form.watch()}
                disabled={fieldsDisabled || state.stale}
              />
            )}
          </CollapsibleContent>
        </Collapsible>
        {saved && state.dirty && (
          <SubscriptionChangeSummary saved={saved} draft={form.watch()} />
        )}
        <Feedback error={uncertain ? null : command.error} />

        {(!id || state.dirty) && (
          <p className="hint" id="subscription-usage-privacy">
            {t("subscriptions.usagePrivacySummary")}
            <HelpTip label={t("subscriptions.usagePrivacyDetails")}>
              {t("subscriptions.usagePrivacy")}
            </HelpTip>
          </p>
        )}
        {uncertain && (
          <p role="alert" className="rounded-lg border p-3 text-sm">
            {t("subscriptionCreate.uncertain")}
          </p>
        )}
        {(!id || state.dirty) && (
          <div
            className={
              "flex flex-wrap justify-end gap-2" +
              (id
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
              aria-describedby={"subscription-usage-privacy"}
              disabled={pending || state.stale || !readReady}
            >
              {id ? <Save aria-hidden="true" /> : <Plus aria-hidden="true" />}
              {t(
                pending
                  ? "common.working"
                  : uncertain
                    ? "sourceCreate.retrySame"
                    : id
                      ? "subscriptionBindings.apply"
                      : "subscriptions.create",
              )}
            </Button>
          </div>
        )}
      </form>
    </div>
  );
}
