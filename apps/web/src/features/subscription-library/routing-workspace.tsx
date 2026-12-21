import { ClientGroupSettings } from "./client-group-settings";
import { groupSummary } from "./group-settings";
import { useNodeDescriptions } from "../source-library/use-node-label";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  resolveClientDns,
  recipeVersionContentSchema,
  subscriptionDefaultTargetSchema,
  recipeTemplateSchema,
  type ClientGroups,
  type SubscriptionInput,
  type OutputInputs,
} from "@palsproxy/contracts";
import { Label } from "../../components/ui/label";
import { SelectField } from "../../components/fields";
import { Button } from "../../components/ui/button";
import {
  GripVertical,
  Plus,
  Undo2,
  ListTree,
  Table2,
  FileCode2,
  FileDiff,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
} from "../../components/ui/dropdown-menu";
import { SavePlan } from "./save-plan";
import { groupPlan } from "./plan-reuse";
import { MissingBindings } from "./source-bindings";
import { Checkbox } from "../../components/ui/checkbox";
import { useCircleQuery } from "../circle/hooks";
import { SubscriptionNodes } from "./node-inventory";
import type { PreviewNode } from "./node-preview";
import { useSubscriptionSources } from "./source-queries";
import { ProcessingTrial } from "./processing-preview";
import {
  focusGroup,
  canAdd,
  GroupLink,
  GroupList,
  useMemberLabel,
} from "./group-editor";
import { SubscriptionDraftDrawer } from "./subscription-drawers";
import { GroupRail, GroupReasons } from "./group-overview";
import { GroupSource } from "./group-source";
import { RuleList, RuleDialog } from "./rule-editor";
import { outputLabel } from "./output-format";
import {
  candidates,
  sourceRows,
  planFor,
  planIssue,
  readPlan,
  usage,
  memberNodes,
  references,
  type Candidate,
  type Group,
  type Member,
  type Plan,
} from "./local-routing";

export function usePlanDraft(input: SubscriptionInput, detail: boolean) {
  const binding = input.template;
  const template = useCircleQuery(
    "/recipes/" + binding?.recipe_id + "/versions/" + binding?.version,
    recipeVersionContentSchema,
    "",
    undefined,
    { enabled: !!binding },
  );
  const payload =
    binding && !template.isError ? template.data?.bundle.payload : undefined;
  const base = useMemo(() => readPlan(payload), [payload]);
  const queries = useSubscriptionSources(input.inputs.map((i) => i.source_id));
  const sources = queries.map((q) => (q.isError ? undefined : q.data));
  const rows = sourceRows(input.inputs, sources);
  const nodes = candidates(input, sources, rows);
  const plan = planFor(input, base);
  // Keep machine reads alive when the plan replaces the initial inventory.
  const describeNode = useNodeDescriptions(detail || plan ? sources : []);
  const failed = queries.filter((q) => q.isError);
  const templateFailed = !!binding && template.isError;
  const incomplete = failed.length > 0 || templateFailed;

  const incompatible = plan && planIssue(plan, input.target, nodes);
  const loading =
    queries.some((q) => q.isPending || (q.isError && q.isFetching)) ||
    (!!binding &&
      (template.isPending || (template.isError && template.isFetching)));
  const result =
    plan && !incomplete && !loading ? usage(plan, nodes) : undefined;
  const invalidGroups =
    plan &&
    (!recipeTemplateSchema.shape.groups.safeParse(plan.groups).success ||
      new Set(plan.groups.map((g) => g.name.trim())).size !==
        plan.groups.length);
  const invalid =
    ((loading || incomplete) && !!(binding || plan)) ||
    !!invalidGroups ||
    !!incompatible ||
    !!result?.missing.size ||
    (!!input.routing?.custom && !plan);
  return {
    rows,
    nodes,
    plan,
    base,
    payload,
    sources,
    result,
    incompatible,
    loading,
    incomplete,
    queries,
    describeNode,
    templateError: templateFailed ? template.error : null,
    retry() {
      for (const query of failed) void query.refetch();
      if (templateFailed) void template.refetch();
    },
    invalidGroups,
    invalid,
  };
}
type Draft = ReturnType<typeof usePlanDraft>;

function Changes({
  before,
  plan,
  previous,
  nodes,
}: {
  before?: Plan;
  plan: Plan;
  previous: Candidate[];
  nodes: Candidate[];
}) {
  const { t } = useTranslation();
  const label = useMemberLabel(plan.groups, nodes);
  const was = useMemberLabel(before?.groups ?? [], previous);
  const same =
    before && JSON.stringify(before.rules) === JSON.stringify(plan.rules);
  function describe(
    group: Group,
    candidates: Candidate[],
    name: (member: Member) => string,
  ) {
    return group.members
      .map((m) => {
        if (m.kind !== "nodes") return name(m);
        const hits = memberNodes(m, candidates);
        return (
          name(m) +
          " (" +
          hits.length +
          ") · " +
          hits
            .slice(0, 4)
            .map((n) => n.name)
            .join(", ") +
          (hits.length > 4 ? " …" : "")
        );
      })
      .join(", ");
  }
  const changed = plan.groups.filter((g) => {
    const old = before?.groups.find((b) => b.id === g.id);
    return (
      !old ||
      JSON.stringify(old) !== JSON.stringify(g) ||
      describe(g, nodes, label) !== describe(old, previous, was)
    );
  });
  const removed =
    before?.groups.filter((g) => !plan.groups.some((x) => x.id === g.id)) ?? [];
  const previousCount = before ? usage(before, previous).used.size : undefined;
  const currentCount = before ? usage(plan, nodes).used.size : undefined;
  return (
    <div className="grid gap-2 rounded-lg border p-4 text-sm">
      <strong>{t("composer.scope")}</strong>
      {previousCount !== currentCount && (
        <p>
          {t("composer.delta", {
            from: previousCount,
            to: currentCount,
          })}
        </p>
      )}
      <p>
        {t(same ? "composer.same" : "composer.ruleCount", {
          count: plan.rules.length,
        })}
      </p>
      {changed.map((g) => {
        const old = before?.groups.find((x) => x.id === g.id);
        const strategy = (group: Group) =>
          [t("composer." + group.type), groupSummary(group, t)]
            .filter(Boolean)
            .join(" · ");
        const from = old && describe(old, previous, was);
        const to = describe(g, nodes, label);
        return (
          <p key={g.id} className="break-words">
            <strong>{g.name}</strong> ·{" "}
            {old && strategy(old) !== strategy(g) && strategy(old) + " → "}
            {strategy(g)} ·{" "}
            {from !== to && (
              <>
                {from && from + " → "}
                {to} ·{" "}
              </>
            )}
            {t("composer.affected", { count: references(plan, g.id).rules })}
          </p>
        );
      })}
      {removed.map((g) => (
        <p key={g.id}>
          {t("composer.delete")} · {g.name}
        </p>
      ))}
    </div>
  );
}

export function RoutingWorkspace({
  dnsButton,
  onTake,
  owner,
  copiedId,
  input,
  saved,
  model,
  plan,
  dirty,
  disabled,
  onInputs,
  onChange,
  onClientGroups,
  onTarget,
  onUndo,
  onYaml,
  children,
}: {
  dnsButton: React.ReactNode;
  onTake: () => void;
  owner?: string;
  copiedId?: string;
  input: SubscriptionInput;
  saved?: SubscriptionInput;
  model: Draft;
  plan: Plan;
  dirty: boolean;
  disabled: boolean;
  onInputs: (v: OutputInputs) => void;
  onChange: (
    plan: Plan,
    inputs?: OutputInputs,
    dns?: import("@palsproxy/contracts").DnsProfile,
  ) => void;
  onYaml: () => void;
  onClientGroups: (value: ClientGroups) => void;
  onTarget: (v: NonNullable<SubscriptionInput["target"]>) => void;
  onUndo?: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { nodes, result, base } = model;
  const [inventory, showInventory] = useState(false);
  const [drawer, showDrawer] = useState(false);
  const [active, activate] = useState<string>();
  useEffect(() => {
    if (copiedId) activate(copiedId);
  }, [copiedId]);
  const [sourceGroup, addSource] = useState<string>();
  const [ruleGroup, addRule] = useState<string>();
  const focused = plan.groups.find((g) => g.id === active) ?? plan.groups[0];
  const sourceTarget = plan.groups.find((g) => g.id === sourceGroup);
  const ruleTarget = plan.groups.find((g) => g.id === ruleGroup);
  const unusedGroups = plan.groups.filter((g) => !references(plan, g.id).rules);
  function selectGroup(g: Group) {
    activate(g.id);
    if (!inventory && window.matchMedia("(max-width: 1023px)").matches)
      showDrawer(true);
  }
  function editGroup(g: Group) {
    selectGroup(g);
    requestAnimationFrame(() => focusGroup(g));
  }
  const [checked, setChecked] = useState<string[]>([]);
  const [batch, setBatch] = useState(false);
  const [dragging, setDragging] = useState<Member>();
  const [preview, setPreview] = useState(false);
  const selected = checked.filter((ref) =>
    nodes.some((n) => n.compatible && n.ref === ref),
  );
  function join(refs: string[], group?: Group) {
    const members = [...(group?.members ?? [])];
    for (const ref of refs) {
      const m = { kind: "node", ref } as const;
      if (!group || canAdd(plan, group, m, nodes)) members.push(m);
    }
    if (members.length > 1000) return;
    let name = t("composer.newGroup");
    for (let n = 2; plan.groups.some((g) => g.name === name); n++)
      name = t("composer.newGroup") + " " + n;
    const g: Group = group
      ? { ...group, members }
      : { id: crypto.randomUUID(), name, type: "select", members };
    onChange({
      ...plan,
      groups: group
        ? plan.groups.map((x) => (x.id === g.id ? g : x))
        : [...plan.groups, g],
    });
    selectGroup(g);
    setChecked([]);
    setBatch(false);
    requestAnimationFrame(() => {
      focusGroup(g);
      if (!group)
        (
          document.getElementById("name-" + g.id) as HTMLInputElement | null
        )?.select();
    });
  }
  function renderUsage(row: PreviewNode) {
    const ref = row.sourceId + ":" + row.id;
    const node = nodes.find((n) => n.ref === ref);
    if (!node) return "—";
    if (!node.compatible) return t("composer.protocol");
    const member = { kind: "node", ref } as const;
    const names = result?.used.get(ref);
    return (
      <div className="flex min-w-0 items-center gap-1.5">
        {batch ? (
          <Checkbox
            aria-label={t("composer.pick", { name: row.name })}
            checked={selected.includes(ref)}
            onCheckedChange={(v) =>
              setChecked(
                v ? [...selected, ref] : selected.filter((r) => r !== ref),
              )
            }
          />
        ) : (
          <>
            <span
              draggable
              title={t("reuse.dragNode")}
              className="hidden cursor-grab text-muted-foreground lg:inline-flex"
              onDragStart={(e) => {
                e.dataTransfer.setData(
                  "application/x-palsproxy-member",
                  "node",
                );
                setDragging(member);
              }}
              onDragEnd={() => setDragging(undefined)}
            >
              <GripVertical className="size-4" />
            </span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  aria-label={t("reuse.addTo", { name: row.name })}
                >
                  <Plus />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {plan.groups.map((g) => (
                  <DropdownMenuItem
                    key={g.id}
                    disabled={!canAdd(plan, g, member, nodes)}
                    onSelect={() => join([ref], g)}
                  >
                    {g.name}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem
                  disabled={plan.groups.length >= 100}
                  onSelect={() => join([ref])}
                >
                  <Plus />
                  {t("composer.createGroup")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
        <div className="flex min-w-0 max-h-24 overflow-auto flex-wrap gap-x-1 whitespace-normal [overflow-wrap:anywhere]">
          {names ? (
            [...names].map((name) => {
              const group = plan.groups.find((g) => g.name === name);
              return group ? (
                <GroupLink key={name} group={group} onEdit={editGroup} />
              ) : (
                <span key={name}>{name}</span>
              );
            })
          ) : (
            <span className="text-xs text-muted-foreground">
              {t("composer.unused")}
            </span>
          )}
        </div>
      </div>
    );
  }
  const before =
    saved &&
    saved.template?.recipe_id === input.template?.recipe_id &&
    saved.template?.version === input.template?.version
      ? planFor(saved, base)
      : undefined;
  const oldSources = saved?.inputs.map((i) =>
    model.sources.find((s) => s?.id === i.source_id),
  );
  const previous =
    preview && saved && oldSources ? candidates(saved, oldSources) : [];
  const canCompare = oldSources?.every(Boolean);
  const unused = nodes.filter((n) => n.compatible && !result?.used.has(n.ref));
  const groupPanel = (
    <aside
      aria-label={t("composer.groups")}
      className={
        inventory
          ? "grid min-w-0 gap-2 xl:sticky xl:top-20 xl:max-h-[calc(100dvh-10rem)] xl:overflow-y-auto xl:pr-1"
          : "grid min-w-0 gap-2"
      }
    >
      <GroupList
        saveGroup={
          !inventory &&
          focused && (
            <SavePlan
              group={focused.name}
              plan={groupPlan(plan, focused.id)}
              inputs={input.inputs}
              disabled={disabled || model.invalid || !focused.name.trim()}
            />
          )
        }
        loading={model.loading}
        selected={inventory ? undefined : focused?.id}
        onSource={(g) => addSource(g.id)}
        onRule={(g) => addRule(g.id)}
        plan={plan}
        nodes={nodes}
        base={base}
        onChange={onChange}
        onCreate={() => join(selected)}
        dragging={dragging}
        onDrag={setDragging}
      />
      {!inventory && result && !model.loading && focused && (
        <GroupReasons
          key={focused.id}
          group={focused}
          nodes={nodes}
          plan={plan}
          result={result}
        />
      )}
    </aside>
  );
  return (
    <fieldset disabled={disabled} className="panel grid min-w-0 gap-4">
      <div className="flex flex-wrap items-center gap-1.5 border-b pb-3">
        <Button
          type="button"
          variant={!inventory && !preview ? "default" : "ghost"}
          size="sm"
          aria-pressed={!inventory && !preview}
          onClick={() => {
            showInventory(false);
            setPreview(false);
            setBatch(false);
            setChecked([]);
            setDragging(undefined);
          }}
        >
          <ListTree />
          {t("draftEditor.groups")}
        </Button>
        <Button
          type="button"
          variant={inventory && !preview ? "default" : "ghost"}
          size="sm"
          aria-pressed={inventory && !preview}
          onClick={() => {
            showInventory(true);
            setPreview(false);
          }}
        >
          <Table2 />
          {t("draftEditor.inventory")}
        </Button>
        {dnsButton}
        <Button type="button" size="sm" variant="ghost" onClick={onYaml}>
          <FileCode2 />
          {t("draftEditor.yaml")}
        </Button>
        <Button
          type="button"
          variant={preview ? "default" : "ghost"}
          size="sm"
          aria-expanded={preview}
          onClick={() => setPreview(!preview)}
        >
          <FileDiff />
          {t("draftEditor.review")}
        </Button>
        {onUndo && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="ml-auto"
            onClick={onUndo}
          >
            <Undo2 />
            {t("reuse.undo")}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <strong>
          {model.loading
            ? t("common.loading")
            : model.incomplete
              ? t("composer.unknownCount")
              : t("composer.count", {
                  selected: nodes.length,
                  used: result?.used.size ?? 0,
                  groups: plan.groups.length,
                  rules: plan.rules.length,
                })}
        </strong>
        <span className="text-muted-foreground">
          {t(dirty ? "composer.pending" : "composer.scope")}
        </span>
        {!!unusedGroups.length && (
          <span className="text-xs text-warning">
            {t("draftEditor.orphans", { count: unusedGroups.length })}
          </span>
        )}
      </div>
      <ClientGroupSettings input={input} plan={plan} result={result} onChange={onClientGroups} />
      {children}
      {!model.loading && !model.incomplete && (
        <MissingBindings
          plan={plan}
          inputs={input.inputs}
          sources={model.sources}
          nodes={nodes}
          onChange={onChange}
        />
      )}
      {!model.loading && !!result?.missing.size && (
        <p role="alert" className="text-sm text-destructive">
          {t("composer.missing", { names: [...result.missing].join(", ") })}
        </p>
      )}
      {!model.loading && !!result?.restricted.size && (
        <p className="text-sm text-muted-foreground">
          {t("composer.reject", { names: [...result.restricted].join(", ") })}
        </p>
      )}
      {model.incompatible && (
        <p role="alert" className="text-sm text-destructive">
          {t(model.incompatible)}
        </p>
      )}
      {model.invalidGroups && (
        <p role="alert" className="text-sm text-destructive">
          {t("reuse.invalid")}
        </p>
      )}
      <div className="grid min-w-0 gap-4">
        {preview && (
          <section
            data-slot="draft-review"
            className="grid min-w-0 gap-4 border-y py-3"
          >
            <Changes
              before={canCompare ? before : undefined}
              plan={plan}
              previous={previous}
              nodes={nodes}
            />
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="routing-default-format">
                {t("configurationPreview.defaultFormat")}
              </Label>
              <SelectField
                id="routing-default-format"
                value={input.target ?? "clash-meta"}
                onChange={(e) =>
                  onTarget(
                    subscriptionDefaultTargetSchema.parse(e.target.value),
                  )
                }
                disabled={disabled}
              >
                {subscriptionDefaultTargetSchema.options.map((target) => (
                  <option key={target} value={target}>
                    {outputLabel(target, "", false)}
                  </option>
                ))}
              </SelectField>
            </div>
            <ProcessingTrial
              key={
                JSON.stringify(input) +
                model.queries.map((q) => q.dataUpdatedAt).join()
              }
              input={input}
              compact
              disabled={disabled || !nodes.length || model.invalid}
            />
          </section>
        )}
        {sourceTarget && (
          <GroupSource
            input={input}
            plan={plan}
            group={sourceTarget}
            nodes={nodes}
            close={() => addSource(undefined)}
            onChange={onChange}
          />
        )}
        {ruleTarget && (
          <RuleDialog
            target={ruleTarget}
            plan={plan}
            nodes={nodes}
            indices={[]}
            dns={resolveClientDns(
              input.routing?.dns,
              input.target ?? "clash-meta",
            )}
            onChange={(next, dns) => onChange(next, undefined, dns)}
            close={() => addRule(undefined)}
          />
        )}
        <div
          data-slot="composition"
          className={
            inventory
              ? "grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(22rem,39%)]"
              : "grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(15rem,32%)_minmax(0,1fr)]"
          }
        >
          {!inventory ? (
            <GroupRail
              plan={plan}
              selected={focused?.id}
              result={model.loading ? undefined : result}
              onCreate={() => join([])}
              onTake={onTake}
              onSelect={selectGroup}
            />
          ) : (
            <div className="grid min-w-0 gap-2 [&_[data-slot=table-cell]]:py-2!">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="min-w-0 flex-1 basis-40 [overflow-wrap:anywhere]">
                  {batch
                    ? t("composer.selection", { count: selected.length })
                    : !model.loading && !model.incomplete && unused.length
                      ? t("composer.unusedList", {
                          names: unused
                            .slice(0, 3)
                            .map((n) => n.name)
                            .join(", "),
                          count: unused.length,
                        })
                      : t("reuse.dragHint")}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-pressed={batch}
                  onClick={() => {
                    setChecked([]);
                    setBatch(!batch);
                  }}
                >
                  {t(batch ? "interaction.cancel" : "reuse.batch")}
                </Button>
              </div>
              {batch && (
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <SelectField
                    value="add"
                    disabled={!selected.length || disabled}
                    className="w-auto max-w-full"
                    aria-label={t("composer.join")}
                    onChange={(e) =>
                      join(
                        selected,
                        plan.groups.find((g) => "#" + g.id === e.target.value),
                      )
                    }
                  >
                    <option value="add" disabled>
                      {t("composer.join")}
                    </option>
                    {plan.groups.map((g) => {
                      const additional = selected.filter((ref) =>
                        canAdd(plan, g, { kind: "node", ref }, nodes),
                      ).length;
                      return (
                        <option
                          key={g.id}
                          value={"#" + g.id}
                          disabled={
                            !additional || additional + g.members.length > 1000
                          }
                        >
                          {g.name}
                        </option>
                      );
                    })}
                  </SelectField>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!selected.length || plan.groups.length >= 100}
                    onClick={() => join(selected)}
                  >
                    {t("reuse.build")}
                  </Button>
                </div>
              )}
              <SubscriptionNodes
                inventory={model.rows}
                queries={model.queries}
                describe={model.describeNode}
                inputs={input.inputs}
                draft={dirty}
                disabled={disabled}
                onChange={onInputs}
                usage={renderUsage}
              />
            </div>
          )}
          {drawer && focused ? (
            <SubscriptionDraftDrawer
              title={t("composer.groups")}
              close={() => showDrawer(false)}
            >
              {groupPanel}
            </SubscriptionDraftDrawer>
          ) : (
            <div className={inventory ? "contents" : "hidden min-w-0 lg:block"}>
              {groupPanel}
            </div>
          )}
        </div>
        <RuleList
          exclude={owner}
          singBox={input.target === "sing-box"}
          plan={plan}
          nodes={nodes}
          dns={resolveClientDns(
            input.routing?.dns,
            input.target ?? "clash-meta",
          )}
          onChange={(next, dns) => onChange(next, undefined, dns)}
          onEditGroup={editGroup}
        />
      </div>
    </fieldset>
  );
}
