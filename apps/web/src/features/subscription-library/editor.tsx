import {
  dnsCompatibility,
  resolveClientDns,
  type ClientDns,
  type DnsProfile,
} from "@palsproxy/contracts";
import { resolverKey } from "./profile-presets";
import {QuotaFields} from "./quota";
import { Globe } from "lucide-react";
import { RoutingWorkspace, usePlanDraft } from "./routing-workspace";
import { CopyGroups } from "./copy-groups";
import { GroupSources } from "./source-bindings";
import { Picker as RulePicker } from "./rule-presets";
import { simplePlan, localChanges, type Plan } from "./local-routing";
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
import { Suspense, lazy, useEffect, useRef, useState } from "react";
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

const SubscriptionYamlEditor = lazy(() => import("./subscription-yaml-editor"));
const UpgradeDialog = lazy(() =>
  import("./upgrade-dialog").then((m) => ({ default: m.UpgradeDialog })),
);

const DnsEditor = lazy(() => import("./client-dns"));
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
  initial?: SubscriptionInput & {usage?:import("@palsproxy/contracts").QuotaSummary};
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
  const take = search.get("take");
  const [dnsOpen, showDns] = useState(take === "dns");
  const initialItem = search.get("item") ?? undefined;
  const [copiedId, setCopiedId] = useState<string>();
  const [copy, setCopy] = useState(() =>
    id && (take === "groups" || take === "rules") ? take : "",
  );
  const dismissCopy = () => {
    setCopy("");
    if (!take) return;
    const next = new URLSearchParams(search);
    next.delete("take");
    next.delete("item");
    setSearch(next, { replace: true });
  };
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
      routing: initial?.routing ?? (id ? undefined : { dns: "recommended" }),
      target: initial?.target,
      template: initial?.template ?? null,
      script: initial?.script ?? null,
      inputs: initial?.inputs ?? [],
      quota:initial?.quota,disclose_usage:initial?.disclose_usage,expires_at:initial?.expires_at,
    },
    revision,
    initialDirty,
    schema: subscriptionInputSchema,
  });
  const { form } = state;
  const draft = form.watch();
  const preview = useRoutingPreview(id, draft);
  const model = usePlanDraft(draft, !!id);
  const [yamlOpen, setYamlOpen] = useState(false);
  type Snapshot = {
    inputs: OutputInputs;
    template: SubscriptionInput["template"];
    script: SubscriptionInput["script"];
    routing: SubscriptionInput["routing"];
  };
  const [history, setHistory] = useState<Snapshot[]>([]);
  useEffect(() => {
    setHistory([]);
  }, [state.revision]);
  const typing = useRef<string | undefined>(undefined);
  function remember() {
    const field = document.activeElement;
    const name =
      field instanceof HTMLInputElement && field.id.startsWith("name-")
        ? field.id
        : undefined;
    if (name && typing.current === name) return;
    typing.current = name;
    const snapshot = structuredClone({
      inputs: draft.inputs,
      template: draft.template,
      script: draft.script,
      routing: draft.routing,
    });
    setHistory((h) => [...h.slice(-19), snapshot]);
  }
  const undo = history.at(-1);
  const restore = undo
    ? () => {
        typing.current = undefined;
        form.setValue("inputs", undo.inputs, {
          shouldDirty: true,
          shouldValidate: form.formState.isSubmitted,
        });
        form.setValue("template", undo.template, { shouldDirty: true });
        form.setValue("script", undo.script, { shouldDirty: true });
        form.setValue(
          "routing",
          withNodeId(undo.routing, !!draft.routing?.append_node_id),
          { shouldDirty: true },
        );
        setHistory((h) => h.slice(0, -1));
      }
    : undefined;
  function withDns(routing: SubscriptionInput["routing"], dns?: ClientDns) {
    const next = { ...routing };
    if (dns) next.dns = dns;
    else delete next.dns;
    return saved?.routing || Object.keys(next).length ? next : undefined;
  }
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
  const updatePlan = (
    plan: Plan,
    nextInputs?: OutputInputs,
    linked?: DnsProfile,
  ) => {
    remember();
    if (nextInputs)
      form.setValue("inputs", nextInputs, {
        shouldDirty: true,
        shouldValidate: form.formState.isSubmitted,
      });
    const custom = localChanges(plan, model.base, draft.routing?.custom?.client_groups);
    form.setValue(
      "routing",
      withDns(
        custom ? { ...draft.routing, custom } : withoutCustom(),
        linked ?? draft.routing?.dns,
      ),
      { shouldDirty: true },
    );
  };
  const [upgrade, setUpgrade] =
    useState<NonNullable<SubscriptionInput["template"]>>();
  const [replacement, setReplacement] =
    useState<Pick<SubscriptionInput, "template" | "script" | "routing">>();
  const applyPlan = (
    next: Pick<SubscriptionInput, "template" | "script" | "routing">,
  ) => {
    remember();
    form.setValue("template", next.template, { shouldDirty: true });
    form.setValue("script", next.script, { shouldDirty: true });
    form.setValue("routing", next.routing, { shouldDirty: true });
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
      if (plan !== model.plan) return updatePlan(plan, next);
    }
    remember();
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
      {model.plan &&
        !model.loading &&
        !model.incomplete &&
        !fieldsDisabled &&
        inputs.length > 1 && (
          <GroupSources
            plan={model.plan}
            inputs={inputs}
            sources={model.sources}
            onChange={updatePlan}
          />
        )}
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
        affected={model.loading ? undefined : model.result?.sourceUsage}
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
  const sourceTools = !model.plan && (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={fieldsDisabled || model.loading || !!model.templateError}
        onClick={() => setYamlOpen(true)}
      >
        {t("draftEditor.sourceYaml")}
      </Button>
      {restore && (
        <Button type="button" size="sm" variant="ghost" onClick={restore}>
          {t("draftEditor.undo")}
        </Button>
      )}
    </div>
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
            {sourceTools}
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
          {sourceTools}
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
  const recipient =
    model.plan ??
    (official
      ? simplePlan(t("composer.daily"), draft.target ?? "clash-meta")
      : undefined);
  const copyReady =
    !fieldsDisabled &&
    !model.loading &&
    !model.incomplete &&
    !!model.nodes.length;
  const applyCopy = (p: Plan, linked?: DnsProfile) => {
    if (copy === "groups")
      setCopiedId(p.groups[recipient?.groups.length ?? 0]?.id);
    updatePlan(p, undefined, linked);
    dismissCopy();
  };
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
  const dns = draft.routing?.dns;
  const dnsProblem =
    typeof dns === "object" &&
    !model.loading &&
    dnsCompatibility(
      dns,
      draft.target ?? "clash-meta",
      model.plan?.groups ?? [],
    );
  function closeDns() {
    showDns(false);
    if (take === "dns") dismissCopy();
    requestAnimationFrame(() =>
      document
        .getElementById("subscription-dns")
        ?.scrollIntoView({ block: "center" }),
    );
  }
  const dnsButton = (
    <Button
      id="subscription-dns"
      type="button"
      variant={model.plan ? "ghost" : "outline"}
      size="sm"
      disabled={fieldsDisabled}
      onClick={() => showDns(true)}
    >
      <Globe />
      {typeof dns === "object"
        ? t("dnsUI.title")
        : "DNS · " +
          (resolverKey(dns) === "custom"
            ? dns
            : t("clientDns." + resolverKey(dns)))}
    </Button>
  );
  if (dnsOpen)
    return (
      <Suspense fallback={<p>{t("common.loading")}</p>}>
        <DnsEditor
          value={dns}
          initial={take === "dns" ? initialItem : undefined}
          exclude={id}
          plan={model.plan}
          nodes={model.nodes}
          target={draft.target ?? "clash-meta"}
          disabled={fieldsDisabled || state.stale || model.loading}
          close={closeDns}
          apply={(v) => {
            remember();
            form.setValue("routing", withDns(draft.routing, v), {
              shouldDirty: true,
            });
            closeDns();
          }}
        />
      </Suspense>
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
      {yamlOpen && (
        <Suspense fallback={<p>{t("common.loading")}</p>}>
          <SubscriptionYamlEditor
            input={draft}
            plan={model.plan}
            currentSources={model.sources}
            baseline={model.result?.groups}
            disabled={fieldsDisabled || state.stale || model.loading}
            onClose={() => setYamlOpen(false)}
            onApply={({ inputs, plan, dns }) => {
              if (plan) updatePlan(plan, inputs);
              else setInputs(inputs);
              form.setValue(
                "routing",
                withDns(form.getValues("routing"), dns),
                { shouldDirty: true },
              );
              setYamlOpen(false);
            }}
          />
        </Suspense>
      )}
      <form
        onBlur={(e) => {
          if (e.target.id.startsWith("name-")) typing.current = undefined;
        }}
        className={
          id
            ? "subscription-form grid min-w-0 gap-5"
            : "subscription-form panel grid min-w-0 gap-5"
        }
        noValidate
        onSubmit={form.handleSubmit(
          async (draft) => {
            // Preserve a deliberate switch to client defaults on a new subscription.
            const input =
              uncertain ??
              (!id && !draft.routing ? { ...draft, routing: {} } : draft);
            if (
              dnsProblem ||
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
                  setHistory([]);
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
            {model.queries.map(
              (query, index) =>
                query.isError && (
                  <div key={inputs[index].source_id}>
                    <p>
                      {t("subscriptionNodes.unavailableSource", {
                        index: index + 1,
                      })}
                    </p>
                    <Feedback error={query.error} />
                  </div>
                ),
            )}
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
              ? "min-w-0 space-y-3"
              : "panel min-w-0 space-y-3 px-4! py-3!"
          }
        >
          {(take === "rules" || take === "groups") &&
            (!copy || !recipient || !copyReady) && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
                <span className="mr-auto">
                  {t(
                    model.loading
                      ? "common.loading"
                      : !recipient
                        ? "copyFlow.noTarget"
                        : !copyReady
                          ? "copyFlow.selectFirst"
                          : "copyFlow.ready",
                  )}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={dismissCopy}
                >
                  {t("interaction.cancel")}
                </Button>
                {recipient && copyReady && (
                  <Button type="button" size="sm" onClick={() => setCopy(take)}>
                    {t(take === "groups" ? "copyFlow.add" : "rulePacks.title")}
                  </Button>
                )}
              </div>
            )}
          {copy && recipient && copyReady && (
            <Dialog
              open
              onOpenChange={(v) => {
                if (!v) dismissCopy();
              }}
            >
              {copy === "groups" ? (
                <CopyGroups
                  initial={initialItem}
                  exclude={id}
                  target={draft.target}
                  plan={recipient}
                  nodes={model.nodes}
                  onUse={applyCopy}
                  smart={official}
                />
              ) : (
                <RulePicker
                  smart={official}
                  initial={initialItem}
                  exclude={id}
                  plan={recipient}
                  singBox={draft.target === "sing-box"}
                  dns={resolveClientDns(
                    draft.routing?.dns,
                    draft.target ?? "clash-meta",
                  )}
                  apply={(rules, _i, dns) =>
                    applyCopy({ ...recipient, rules }, dns)
                  }
                  close={dismissCopy}
                />
              )}
            </Dialog>
          )}
          <TemplatePicker
            summary={
              draft.routing?.custom ? (
                <span className="text-sm text-muted-foreground">
                  {t("composer.local")}
                </span>
              ) : id && official ? (
                <OfficialScript />
              ) : undefined
            }
            tools={!model.plan && dnsButton}
            routing={draft.routing}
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
              if (
                binding &&
                kind === "template" &&
                template?.recipe_id === binding.recipe_id &&
                template.version !== binding.version &&
                model.base &&
                model.plan
              ) {
                setUpgrade({ ...template, version: binding.version });
                return;
              }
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
          {upgrade &&
            model.base &&
            model.plan &&
            template &&
            model.payload?.kind === "template" && (
              <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
                <UpgradeDialog
                  id={upgrade.recipe_id}
                  current={template.version}
                  version={upgrade.version}
                  base={model.base}
                  local={model.plan}
                  nodes={model.nodes}
                  previous={model.payload}
                  close={() => setUpgrade(undefined)}
                  onUse={(merged, next, resetParams) => {
                    const custom = localChanges(merged, next, draft.routing?.custom?.client_groups);
                    applyPlan({
                      template: resetParams
                        ? { ...upgrade, params: {} }
                        : upgrade,
                      script: null,
                      routing: custom
                        ? { ...draft.routing, custom }
                        : withoutCustom(),
                    });
                    setUpgrade(undefined);
                  }}
                />
              </Suspense>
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
        {dnsProblem && (
          <p role="alert" className="text-sm text-destructive">
            {t("errors." + dnsProblem)}{" "}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => showDns(true)}
            >
              {t("dnsUI.title")}
            </Button>
          </p>
        )}
        {model.plan && (
          <RoutingWorkspace
            dnsButton={dnsButton}
            copiedId={copiedId}
            onTake={() => setCopy("groups")}
            owner={id}
            key={(template?.recipe_id ?? "custom") + "-" + template?.version}
            input={draft}
            model={model}
            saved={saved}
            plan={model.plan}
            dirty={state.dirty}
            disabled={fieldsDisabled}
            onChange={updatePlan}
            onClientGroups={(options) => {
              const plan = model.plan;
              if (!plan) return;
              remember();
              const custom = localChanges(plan, model.base, options);
              form.setValue("routing", custom ? { ...draft.routing, custom } : withoutCustom(), {
                shouldDirty: true,
              });
            }}
            onUndo={restore}
            onYaml={() => setYamlOpen(true)}
            onTarget={(value) =>
              form.setValue("target", value, { shouldDirty: true })
            }
            onInputs={setInputs}
          >
            {sources}
          </RoutingWorkspace>
        )}
        <FieldError invalid={form.formState.errors.routing} />
        <QuotaFields key={state.revision} draft={draft} usage={initial?.usage} disabled={fieldsDisabled} nested={!id}
          sources={model.sources} change={patch=>{
            for(const k of Object.keys(patch) as (keyof SubscriptionInput)[])
              form.setValue(k,patch[k],{shouldDirty:true});
          }}/>
        {form.formState.errors.quota&&<p role="alert" className="text-sm text-destructive">{t("quota.invalid")}</p>}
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
                groups={model.plan?.groups}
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
          <SubscriptionChangeSummary
            saved={saved}
            draft={form.watch()}
            draftQueries={model.queries}
          />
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
              disabled={
                pending ||
                state.stale ||
                !readReady ||
                !!dnsProblem ||
                model.invalid
              }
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
