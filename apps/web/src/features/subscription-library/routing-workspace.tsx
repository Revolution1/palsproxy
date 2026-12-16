import { useNodeDescriptions } from "../source-library/use-node-label";
import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  recipeVersionContentSchema,
  subscriptionDefaultTargetSchema,
  recipeTemplateSchema,
  type SubscriptionInput,
  type OutputInputs,
} from "@palsproxy/contracts";
import { Label } from "../../components/ui/label";
import { SelectField } from "../../components/fields";
import { Button } from "../../components/ui/button";
import { GripVertical, Plus, Undo2, ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
} from "../../components/ui/dropdown-menu";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "../../components/ui/collapsible";
import { nodeSlot, sourceSlot, bindSlot } from "./plan-reuse";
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
import { RuleList } from "./rule-editor";
import { outputLabel } from "./output-format";
import {
  candidates,
  planFor,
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
  const nodes = candidates(input, sources);
  const plan = planFor(input, base);
  // Keep machine reads alive when the plan replaces the initial inventory.
  const describeNode = useNodeDescriptions(detail || plan ? sources : []);
  const failed = queries.filter((q) => q.isError);
  const templateFailed = !!binding && template.isError;
  const incomplete = failed.length > 0 || templateFailed;
  const result = plan && !incomplete ? usage(plan, nodes) : undefined;
  const incompatible =
    input.target === "sing-box" &&
    plan?.groups.some((g) => g.type === "fallback");
  const loading =
    queries.some((q) => q.isPending || (q.isError && q.isFetching)) ||
    (!!binding &&
      (template.isPending || (template.isError && template.isFetching)));
  const geoip =
    input.target === "sing-box" && plan?.rules.some((r) => r.type === "GEOIP");
  const invalidGroups =
    plan &&
    (!recipeTemplateSchema.shape.groups.safeParse(plan.groups).success ||
      new Set(plan.groups.map((g) => g.name.trim())).size !==
        plan.groups.length);
  const invalid =
    ((loading || incomplete) && !!(binding || plan)) ||
    !!invalidGroups ||
    !!incompatible ||
    !!geoip ||
    !!result?.missing.size ||
    (!!input.routing?.custom && !plan);
  return {
    nodes,
    plan,
    base,
    sources,
    result,
    incompatible,
    geoip,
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

function Mapping({
  plan,
  input,
  model,
  onInputs,
  onChange,
}: {
  onChange: (plan: Plan) => void;
  plan: Plan;
  input: SubscriptionInput;
  model: Draft;
  onInputs: (inputs: OutputInputs) => void;
}) {
  const { t } = useTranslation();
  const slots = new Map<string, Set<string>>();
  for (const g of plan.groups)
    for (const m of g.members)
      if (m.kind === "nodes" && m.source_alias) {
        const names = slots.get(m.source_alias) ?? new Set<string>();
        names.add(g.name);
        slots.set(m.source_alias, names);
      }
  if (!slots.size) return null;
  return (
    <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {[...slots].map(([alias, names]) => {
        const slot = nodeSlot.exec(alias);
        if (slot) {
          const label = t("reuse.slot", {
            name: [...names].join(" / "),
            number: slot[1],
          });
          return (
            <div className="grid min-w-0 gap-1 text-sm" key={alias}>
              <span className="break-words">{label}</span>
              <SelectField
                aria-label={label}
                value="none"
                onChange={(e) => {
                  const ref = e.target.value;
                  if (ref !== "none") onChange(bindSlot(plan, alias, ref));
                }}
              >
                <option value="none" disabled>
                  {t("reuse.chooseNode")}
                </option>
                {model.nodes
                  .filter((n) => n.compatible)
                  .map((n) => (
                    <option
                      key={n.ref}
                      value={n.ref}
                      disabled={plan.groups.some(
                        (g) =>
                          g.members.some(
                            (m) =>
                              m.kind === "nodes" && m.source_alias === alias,
                          ) &&
                          g.members.some(
                            (m) => m.kind === "node" && m.ref === n.ref,
                          ),
                      )}
                    >
                      {n.name + " · " + n.source}
                    </option>
                  ))}
              </SelectField>
            </div>
          );
        }
        const source = sourceSlot.exec(alias);
        const value = input.inputs.find(
          (i) => i.source_alias === alias,
        )?.source_id;
        const title =
          t("composer.map", { name: [...names].join(" / ") }) +
          (source ? " · " + source[1] : "");
        return (
          <div key={alias} className="grid min-w-0 gap-1 text-sm">
            <span className="break-words">
              {title}{" "}
              {!source && (
                <span className="text-xs text-muted-foreground">
                  {" "}
                  · {alias}
                </span>
              )}
            </span>
            <SelectField
              aria-label={title}
              value={source ? "none" : (value ?? "none")}
              onChange={(e) =>
                source
                  ? onChange(bindSlot(plan, alias, e.target.value))
                  : onInputs(
                      input.inputs.map((i) => {
                        if (i.source_id === e.target.value)
                          return { ...i, source_alias: alias };
                        if (i.source_alias === alias)
                          return { ...i, source_alias: undefined };
                        return i;
                      }),
                    )
              }
            >
              <option value="none" disabled={!!source}>
                {t("composer.chooseSource")}
              </option>
              {input.inputs.map((i, index) => (
                <option
                  key={i.source_id}
                  value={i.source_id}
                  disabled={
                    !model.sources[index] ||
                    (!source &&
                      !!i.source_alias &&
                      i.source_alias !== alias &&
                      slots.has(i.source_alias))
                  }
                >
                  {model.sources[index]?.name ?? t("sourceAliases.unavailable")}
                  {i.source_alias && " · " + i.source_alias}
                </option>
              ))}
            </SelectField>
          </div>
        );
      })}
    </div>
  );
}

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
        return (
          <p key={g.id} className="break-words">
            <strong>{g.name}</strong> ·{" "}
            {old && describe(old, previous, was) + " → "}
            {describe(g, nodes, label)} · {t("composer." + g.type)} ·{" "}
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
  input,
  saved,
  model,
  plan,
  dirty,
  disabled,
  onInputs,
  onChange,
  onTarget,
  onUndo,
  children,
}: {
  input: SubscriptionInput;
  saved?: SubscriptionInput;
  model: Draft;
  plan: Plan;
  dirty: boolean;
  disabled: boolean;
  onInputs: (v: OutputInputs) => void;
  onChange: (plan: Plan) => void;
  onTarget: (v: NonNullable<SubscriptionInput["target"]>) => void;
  onUndo?: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { nodes, result, base } = model;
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
        <div className="flex min-w-0 flex-wrap gap-x-1 whitespace-normal [overflow-wrap:anywhere]">
          {names ? (
            [...names].slice(0, 4).map((name) => {
              const group = plan.groups.find((g) => g.name === name);
              return group ? (
                <GroupLink key={name} group={group} onEdit={focusGroup} />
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
  const previous = saved && oldSources ? candidates(saved, oldSources) : [];
  const canCompare = oldSources?.every(Boolean);
  const unused = nodes.filter((n) => n.compatible && !result?.used.has(n.ref));
  return (
    <fieldset disabled={disabled} className="panel grid min-w-0 gap-4">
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
        {onUndo && (
          <Button type="button" size="sm" variant="ghost" onClick={onUndo}>
            <Undo2 />
            {t("reuse.undo")}
          </Button>
        )}
      </div>
      {!model.loading && !model.incomplete && (
        <Mapping
          onChange={onChange}
          plan={plan}
          input={input}
          model={model}
          onInputs={onInputs}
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
          {t("composer.incompatible")}
        </p>
      )}
      {model.geoip && (
        <p role="alert" className="text-sm text-destructive">
          {t("errors.sing_box_unsupported_geoip")}
        </p>
      )}
      {model.invalidGroups && (
        <p role="alert" className="text-sm text-destructive">
          {t("reuse.invalid")}
        </p>
      )}
      <div className="grid min-w-0 gap-4">
        <div
          data-slot="composition"
          className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(22rem,39%)]"
        >
          <div className="grid min-w-0 gap-2 [&_[data-slot=table-cell]]:py-2!">
            {children}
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
              queries={model.queries}
              describe={model.describeNode}
              inputs={input.inputs}
              draft={dirty}
              disabled={disabled}
              onChange={onInputs}
              usage={renderUsage}
            />
          </div>
          <aside
            aria-label={t("composer.groups")}
            className="grid min-w-0 gap-2 xl:sticky xl:top-20 xl:max-h-[calc(100dvh-10rem)] xl:overflow-y-auto xl:pr-1"
          >
            <GroupList
              plan={plan}
              nodes={nodes}
              base={base}
              onChange={onChange}
              onCreate={() => join(selected)}
              dragging={dragging}
              onDrag={setDragging}
            />
          </aside>
        </div>
        <Collapsible
          open={preview}
          onOpenChange={setPreview}
          className="grid min-w-0 gap-2 border-y py-2"
        >
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" className="justify-between">
              {t("composer.preview")}
              <ChevronDown className={preview ? "rotate-180" : ""} />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="grid min-w-0 gap-4">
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
              key={JSON.stringify(input)}
              input={input}
              compact
              disabled={disabled || !nodes.length || model.invalid}
            />
          </CollapsibleContent>
        </Collapsible>
        <RuleList
          plan={plan}
          nodes={nodes}
          onChange={onChange}
          onEditGroup={focusGroup}
        />
      </div>
    </fieldset>
  );
}
