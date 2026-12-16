import { RoutingWorkspace, usePlanDraft } from "./routing-workspace";
import { localChanges, type Plan } from "./local-routing";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "../../components/ui/dialog";
import { AddedSourceGroups, removeAddedSources } from "./added-source-groups";
import { SourceSummary } from "./source-summary";
import { OfficialScript } from "./official-script";
import { RoutingPreferences } from "./smart-routing";
import { useRoutingPreview } from "./routing-preview";
import { ProcessingPreview, ProcessingTrial } from "./processing-preview";

import { DetailPanel } from "./detail-panel";
import {
  SubscriptionDraftDrawer,
  NodeAliases,
  RenameSubscription,
} from "./subscription-drawers";
import {
  ChevronDown,
  Plus,
  Save,
  SlidersHorizontal,
  Settings2,
} from "lucide-react";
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
import { useEffect, useRef, useState } from "react";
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
import { Checkbox } from "../../components/ui/checkbox";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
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
  rename,
  closeRename,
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
  closeRename?: () => void;
  editing?: boolean;
  section?: string;
  readReady?: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [uncertain, setUncertain] = useState<SubscriptionInput | null>(null);
  const [search, setSearch] = useSearchParams();
  const [openCreate, setOpenCreate] = useState(false);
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
  const groupChoices = useRef<HTMLDivElement>(null);
  const [namingOpen, setNamingOpen] = useState(false);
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
  const draft = form.watch();
  const preview = useRoutingPreview(id, draft);
  const model = usePlanDraft(draft, !!id);
  const [undo, setUndo] = useState<Pick<SubscriptionInput, "routing">>();
  const withNodeId = (
    routing: SubscriptionInput["routing"],
    enabled: boolean,
  ) => {
    const next = { ...routing };
    if (enabled) next.append_node_id = true;
    else delete next.append_node_id;
    return saved?.routing || Object.keys(next).length ? next : undefined;
  };
  const withoutCustom = () => {
    const routing = { ...draft.routing };
    delete routing.custom;
    // Omission retains saved routing on update. Clearing a saved override needs {}.
    return saved?.routing || Object.keys(routing).length ? routing : undefined;
  };
  const updatePlan = (plan: Plan) => {
    setUndo({ routing: draft.routing });
    const custom = localChanges(plan, model.base);
    form.setValue(
      "routing",
      custom ? { ...draft.routing, custom } : withoutCustom(),
      { shouldDirty: true },
    );
  };
  const [replacement, setReplacement] =
    useState<Pick<SubscriptionInput, "template" | "script" | "routing">>();
  const applyPlan = (
    next: Pick<SubscriptionInput, "template" | "script" | "routing">,
  ) => {
    form.setValue("template", next.template, { shouldDirty: true });
    form.setValue("script", next.script, { shouldDirty: true });
    form.setValue("routing", next.routing, { shouldDirty: true });
    setUndo(undefined);
    setReplacement(undefined);
  };
  const replacePlan = (
    next: Pick<SubscriptionInput, "template" | "script" | "routing">,
  ) => {
    if (draft.routing?.custom) setReplacement(next);
    else applyPlan(next);
  };
  const template = form.watch("template"),
    inputs = form.watch("inputs");
  const savedIds = new Set(saved?.inputs.map((input) => input.source_id));
  const addedIds = new Set(
    saved
      ? inputs.map((input) => input.source_id).filter((id) => !savedIds.has(id))
      : [],
  );
  const script = form.watch("script");
  const setInputs = (
    update: OutputInputs | ((previous: OutputInputs) => OutputInputs),
  ) => {
    const next =
      typeof update === "function" ? update(form.getValues("inputs")) : update;
    const removed = [...addedIds].filter(
      (id) => !next.some((i) => i.source_id === id),
    );
    if (model.plan && removed.length) {
      const plan = removeAddedSources(model.plan, removed, model.base);
      if (plan !== model.plan) updatePlan(plan);
      setUndo(undefined);
    }
    form.setValue("inputs", next, {
      shouldDirty: true,
      shouldValidate: form.formState.isSubmitted,
    });
  };
  const command = useSaveSubscription(id, state.revision);
  const pending = command.isPending;
  const fieldsDisabled = pending || uncertain !== null;
  const namingTrigger = (
    <Button
      type="button"
      variant="outline"
      className="node-naming-trigger"
      aria-haspopup="dialog"
      onClick={() => setNamingOpen(true)}
    >
      <Settings2 aria-hidden="true" />
      {t("detail.naming")}
      {draft.routing?.append_node_id && (
        <span className="text-xs text-muted-foreground">
          {t("detail.namingOn")}
        </span>
      )}
    </Button>
  );
  const nodeIdOption = (
    <div className="flex items-start gap-2">
      <Checkbox
        id="append-node-id"
        className="mt-0.5"
        checked={draft.routing?.append_node_id ?? false}
        disabled={fieldsDisabled}
        aria-describedby="append-node-id-hint"
        onCheckedChange={(checked) =>
          form.setValue(
            "routing",
            withNodeId(draft.routing, checked === true),
            {
              shouldDirty: true,
            },
          )
        }
      />
      <div className="grid gap-1">
        <Label htmlFor="append-node-id">
          {t("subscriptionCreate.appendNodeId")}
        </Label>
        <p className="text-xs text-muted-foreground" id="append-node-id-hint">
          {t("subscriptionCreate.nodeIdHint")}
        </p>
      </div>
    </div>
  );
  const picker = (
    <>
      {id && (
        <ul
          className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
          data-slot="source-usage"
        >
          {inputs.map((input, index) => (
            <SourceSummary
              query={model.queries[index]}
              key={input.source_id}
              input={input}
              added={addedIds.has(input.source_id)}
              compact
            />
          ))}
        </ul>
      )}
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
      <FieldError invalid={form.formState.errors.inputs} />
      {inputs.length > 0 && (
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
                query={model.queries[index]}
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
    </>
  );
  const sources = (
    <section
      id="subscription-inputs"
      className={
        model.plan
          ? "min-w-0 space-y-4"
          : id
            ? "min-w-0 space-y-4 scroll-mt-20"
            : "grid gap-4"
      }
    >
      {id && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="subscription-sources-title flex flex-wrap items-center gap-3">
            <h2>{t("shell.inputs")}</h2>
            <span className="border-l pl-3 text-sm text-muted-foreground">
              {t("detail.sourcesCount", { count: inputs.length })}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {model.plan && namingTrigger}
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-haspopup="dialog"
              onClick={() => setSourcesOpen(true)}
            >
              {t("detail.manage")}
            </Button>
          </div>
        </div>
      )}
      {addedIds.size > 0 && (
        <p
          role="status"
          className="mb-3! max-w-none! rounded-md bg-info-soft px-3 py-2 text-sm"
        >
          {t("libraryUX.review", { count: addedIds.size })}
        </p>
      )}
      {model.plan && addedIds.size > 0 && (
        <div
          ref={groupChoices}
          tabIndex={-1}
          className="grid gap-2 scroll-my-24"
        >
          <AddedSourceGroups
            plan={model.plan}
            inputs={inputs}
            sources={model.sources}
            addedIds={addedIds}
            onChange={updatePlan}
            disabled={fieldsDisabled || model.loading || model.incomplete}
          />
        </div>
      )}
      {id ? (
        <>
          {sourcesOpen && (
            <SubscriptionDraftDrawer
              title={t("detail.manage")}
              close={() => setSourcesOpen(false)}
              wide
            >
              {picker}
            </SubscriptionDraftDrawer>
          )}
          {namingOpen && (
            <SubscriptionDraftDrawer
              title={t("detail.naming")}
              close={() => setNamingOpen(false)}
            >
              {nodeIdOption}
              <FieldError invalid={form.formState.errors.inputs} />
              <NodeAliases
                inputs={inputs}
                sources={model.sources}
                loading={model.loading}
                disabled={fieldsDisabled}
                onChange={setInputs}
              />
            </SubscriptionDraftDrawer>
          )}
          {!sourcesOpen && !namingOpen && (
            <FieldError invalid={form.formState.errors.inputs} />
          )}
        </>
      ) : (
        <>
          {picker}
          {nodeIdOption}
        </>
      )}
      {id && !model.plan && (
        <SubscriptionNodes
          queries={model.queries}
          describe={model.describeNode}
          naming={namingTrigger}
          inputs={inputs}
          draft={initialDirty || !!form.formState.dirtyFields.inputs}
          disabled={fieldsDisabled}
          onChange={setInputs}
          preview={preview.data}
        />
      )}
    </section>
  );
  const official = !template && !script && !draft.routing?.custom;
  const trial = !model.plan &&
    (!advancedOpen || !saved) &&
    inputs.length > 0 && (
      <ProcessingTrial
        compact
        key={JSON.stringify(form.watch())}
        input={form.watch()}
        disabled={fieldsDisabled || state.stale}
      />
    );
  return (
    <div className="grid min-w-0 gap-6">
      {id && rename && closeRename && (
        <RenameSubscription
          name={draft.name}
          close={closeRename}
          apply={(value) =>
            form.setValue("name", value, {
              shouldDirty: true,
              shouldValidate: true,
            })
          }
        />
      )}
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
            if (
              model.invalid ||
              state.stale ||
              !readReady ||
              (id && !state.dirty)
            )
              return;
            await command
              .save(input)
              .then((savedId) =>
                state.accept(input, () => {
                  setUndo(undefined);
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
              if (
                inputs.some((_, i) => errors.inputs?.[i]?.source_alias) ||
                errors.inputs.message === "duplicate_source_alias" ||
                errors.inputs.root?.message === "duplicate_source_alias"
              ) {
                setAdvancedOpen(true);
                requestAnimationFrame(() =>
                  document
                    .querySelector<HTMLInputElement>(
                      '#subscription-advanced input[aria-invalid="true"]',
                    )
                    ?.focus(),
                );
              } else {
                if (
                  id &&
                  errors.inputs.some?.((error) => error?.output_aliases)
                ) {
                  setNamingOpen(true);
                } else {
                  setSourcesOpen(true);
                  setNodesOpen(true);
                }
              }
            }
          },
        )}
      >
        {(!id || (!rename && form.formState.errors.name)) && (
          <div className="grid gap-5">
            <div className="grid gap-2">
              <Label htmlFor="subscription-name">
                {t("subscriptions.name")}
              </Label>
              <Input
                className="scroll-mt-24 scroll-mb-28"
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
        {model.incomplete && (
          <div className="space-y-2 rounded-lg border p-3 text-sm">
            <p role="status">
              {t(model.loading ? "common.loading" : "composer.loadFailed")}
            </p>
            {model.templateError && (
              <div>
                <p>{t("composer.templateFailed")}</p>
                <Feedback error={model.templateError} />
              </div>
            )}
            {model.queries.map((query, index) => query.isError && (
              <div key={inputs[index].source_id}>
                <p>{t("subscriptionNodes.unavailableSource", { index: index + 1 })}</p>
                <Feedback error={query.error} />
              </div>
            ))}
            <Button
              type="button"
              variant="recovery"
              size="sm"
              disabled={model.loading}
              onClick={model.retry}
            >
              {t("composer.retryFailed")}
            </Button>
          </div>
        )}
        {!model.plan && sources}
        <section
          className={
            id && official
              ? "routing-section min-w-0 space-y-3"
              : "panel min-w-0 space-y-4"
          }
        >
          <TemplatePicker
            summary={id && official ? <OfficialScript /> : undefined}
            value={template ?? script ?? null}
            selectedKind={template ? "template" : script ? "script" : undefined}
            disabled={fieldsDisabled}
            inputs={inputs}
            candidates={model.nodes}
            local={!!draft.routing?.custom}
            target={draft.target}
            plan={model.plan}
            invalid={model.invalid || model.loading}
            onReset={() =>
              replacePlan({
                template,
                script,
                routing: withoutCustom(),
              })
            }
            onReuse={updatePlan}
            onPreset={(plan) =>
              replacePlan({
                template: null,
                script: null,
                routing: { ...draft.routing, custom: plan },
              })
            }
            onChange={(binding, kind) => {
              const current = template ?? script;
              const next = {
                template: kind === "template" ? binding : null,
                script: kind === "script" ? binding : null,
              };
              if (
                binding &&
                current?.recipe_id === binding.recipe_id &&
                current.version === binding.version
              )
                applyPlan({ ...next, routing: draft.routing });
              else
                replacePlan({
                  ...next,
                  routing: withoutCustom(),
                });
            }}
          />
          <FieldError invalid={form.formState.errors.template} />
          <FieldError invalid={form.formState.errors.script} />
          {draft.routing?.custom && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <strong>{t("composer.local")}</strong>
              <Button
                type="button"
                variant="outline"
                disabled={fieldsDisabled}
                onClick={() =>
                  replacePlan({
                    template,
                    script,
                    routing: withoutCustom(),
                  })
                }
              >
                {t(template ? "composer.reset" : "plans.restore")}
              </Button>
            </div>
          )}
          {replacement && (
            <Dialog
              open
              onOpenChange={(open) => {
                if (!open) setReplacement(undefined);
              }}
            >
              <DialogContent>
                <DialogTitle>{t("composer.resetTitle")}</DialogTitle>
                <DialogDescription>
                  {t("composer.replace", {
                    groups: model.plan?.groups.length,
                    rules: model.plan?.rules.length,
                  })}
                </DialogDescription>
                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setReplacement(undefined)}
                  >
                    {t("interaction.cancel")}
                  </Button>
                  <Button type="button" onClick={() => applyPlan(replacement)}>
                    {t("composer.confirm")}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
          {official && (
            <>
              {!id && (
                <OfficialScript
                  configure={() =>
                    document.getElementById("routing-openai")?.focus()
                  }
                />
              )}
              <RoutingPreferences
                value={form.watch("routing")}
                disabled={fieldsDisabled}
                detail={!!id}
                preview={preview.data}
                pending={!!inputs.length && !preview.error && !preview.data}
                trial={id ? trial : null}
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
            </>
          )}
          {(!id || !official) && trial}
        </section>
        {model.plan && (
          <RoutingWorkspace
            key={(template?.recipe_id ?? "custom") + "-" + template?.version}
            input={draft}
            model={model}
            saved={saved}
            plan={model.plan}
            dirty={state.dirty}
            disabled={fieldsDisabled}
            onChange={updatePlan}
            onUndo={
              state.dirty && undo
                ? () => {
                    form.setValue(
                      "routing",
                      withNodeId(undo.routing, !!draft.routing?.append_node_id),
                      {
                        shouldDirty: true,
                      },
                    );
                    setUndo(undefined);
                  }
                : undefined
            }
            onTarget={(value) =>
              form.setValue("target", value, { shouldDirty: true })
            }
            onInputs={setInputs}
          >
            {sources}
          </RoutingWorkspace>
        )}
        <FieldError invalid={form.formState.errors.routing} />
        <DetailPanel
          id="subscription-advanced"
          title={t("plans.developer")}
          summary={
            saved ? t("detailTools.developerSummary") : t("sourceAliases.title")
          }
          nested={!id}
          icon={SlidersHorizontal}
          open={advancedOpen}
          onOpenChange={setAdvancedOpen}
        >
          <div className="@container">
            <div
              className={
                saved
                  ? "grid min-w-0 gap-4 @min-[48rem]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @min-[48rem]:gap-6"
                  : "max-w-xl"
              }
            >
              <SourceAliasFields
                sources={model.sources}
                compact
                inputs={inputs}
                onChange={setInputs}
                disabled={fieldsDisabled}
              />
              {saved && (
                <ProcessingPreview
                  saved={saved}
                  draft={draft}
                  dirty={state.dirty}
                  disabled={fieldsDisabled || state.stale}
                />
              )}
            </div>
          </div>
        </DetailPanel>
        {saved && state.dirty && (
          <SubscriptionChangeSummary saved={saved} draft={form.watch()} draftQueries={model.queries} />
        )}
        <Feedback error={uncertain ? null : command.error} />

        {(!id || state.dirty) && (
          <Collapsible className="space-y-2">
            <div className="flex flex-wrap items-center gap-x-2">
              <p className="hint" id="subscription-usage-privacy">
                {t("subscriptions.usagePrivacySummary")}
              </p>
              <CollapsibleTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="[&[aria-expanded=true]>svg]:rotate-180"
                >
                  {t("subscriptions.usagePrivacyDetails")}
                  <ChevronDown aria-hidden="true" />
                </Button>
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent className="max-w-prose text-sm leading-6 text-muted-foreground">
              {t("subscriptions.usagePrivacy")}
            </CollapsibleContent>
          </Collapsible>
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
            {addedIds.size > 0 && model.plan && (
              <Button
                type="button"
                variant="outline"
                className="mr-auto"
                disabled={model.loading || model.incomplete}
                onClick={() => {
                  groupChoices.current?.focus({ preventScroll: true });
                  groupChoices.current?.scrollIntoView({ block: "center" });
                }}
              >
                {t("composer.assignNew", { count: addedIds.size })}
              </Button>
            )}
            {addedIds.size > 0 && !model.plan && (
              <span className="mr-auto self-center text-sm">
                {t("libraryUX.review", { count: addedIds.size })}
              </span>
            )}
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
              disabled={pending || state.stale || !readReady || model.invalid}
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
