import { sourceProtocolLabels } from "../../lib/protocols";
import { nodeSlot, sourceSlot } from "./plan-reuse";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  Pencil,
  ArrowUp,
  ArrowDown,
  Plus,
  GripVertical,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { changeGroupType, GroupSettings } from "./group-settings";
import { groupOptions, recipeTemplateSchema } from "@palsproxy/contracts";
import { SelectField } from "../../components/fields";
import { Button } from "../../components/ui/button";
import { MemberPicker } from "./member-picker";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogFooter,
} from "../../components/ui/dialog";
import {
  canNest,
  move,
  memberNodes,
  references,
  type Candidate,
  type Group,
  type Member,
  type Plan,
} from "./local-routing";

export function useMemberLabel(groups: Group[], nodes: Candidate[]) {
  const { t } = useTranslation();
  return (member: Member): string => {
    if (member.kind === "builtin") return member.name;
    if (member.kind === "node")
      return (
        nodes.find((n) => n.ref === member.ref)?.name ?? t("composer.lost")
      );
    if (member.kind === "group")
      return groups.find((g) => g.id === member.id)?.name ?? member.id;
    const source = member.source_alias && sourceSlot.exec(member.source_alias);
    const slot = member.source_alias && nodeSlot.exec(member.source_alias);
    return (
      [
        slot
          ? t("composer.fixed") + " " + slot[1]
          : source
            ? t("subscriptionNodes.source") + " " + source[1]
            : member.source_alias &&
              (nodes.find((n) => n.source_alias === member.source_alias)
                ?.source ??
                member.source_alias),
        member.source_id &&
          (nodes.find((n) => n.source_id === member.source_id)?.source ??
            t("composer.lost")),
        member.upstream_group,
        member.protocol && sourceProtocolLabels[member.protocol],
        member.name_contains,
        member.region,
        member.group_by_region && t("reuse.byRegion"),
        member.tag && "#" + member.tag,
      ]
        .filter(Boolean)
        .join(" · ") || t("composer.all")
    );
  };
}

export function GroupEditor({
  group,
  onChange: set,
  inline,
  tools,
  plan,
  nodes,
  loading,
  onDone,
  onCancel,
}: {
  group: Group;
  onChange: (group: Group) => void;
  plan: Plan;
  nodes: Candidate[];
  loading?: boolean;
} & (
  | { inline: true; tools: ReactNode; onDone?: never; onCancel?: never }
  | {
      inline?: false;
      tools?: never;
      onDone: (group: Group) => void;
      onCancel: () => void;
    }
)) {
  const { t } = useTranslation();
  const [drag, setDrag] = useState<number>();
  const labels = useMemberLabel(plan.groups, nodes);
  const refs = references(plan, group.id);
  const nameId = "name-" + group.id,
    modeId = "mode-" + group.id;
  const members = group.members;
  const update = (members: Member[]) => set({ ...group, members });
  const [picking, setPicking] = useState<number | "add">();
  const valid = recipeTemplateSchema.shape.groups.element.safeParse(group);
  const duplicate = plan.groups.some(
    (g) => g.id !== group.id && g.name === group.name.trim(),
  );
  const title = t(
    plan.groups.some((g) => g.id === group.id)
      ? "composer.editGroup"
      : "composer.createGroup",
  );
  const description = t("composer.refs", {
    count: refs.rules,
    parents: refs.parents.length,
  });
  const fields = (
    <>
      <div
        className={
          inline
            ? "flex min-w-0 items-center gap-1"
            : "grid gap-2 sm:grid-cols-2"
        }
      >
        {tools}
        <div className="grid min-w-0 flex-1 gap-1.5">
          <Label htmlFor={nameId} className={inline ? "sr-only" : ""}>
            {t("composer.name")}
          </Label>
          <Input
            id={nameId}
            className={
              inline
                ? "h-8! border-transparent bg-transparent! px-1! font-medium shadow-none hover:border-border focus:border-border"
                : ""
            }
            placeholder={t("composer.name")}
            aria-invalid={
              duplicate || !group.name.trim() || group.name.includes(",")
            }
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            maxLength={80}
            value={group.name}
            onBlur={() => {
              if (group.name !== group.name.trim())
                set({ ...group, name: group.name.trim() });
            }}
            onChange={(e) => set({ ...group, name: e.target.value })}
          />
        </div>
        <div className="grid min-w-0 gap-1.5">
          <Label htmlFor={modeId} className={inline ? "sr-only" : ""}>
            {t("composer.mode")}
          </Label>
          <SelectField
            id={modeId}
            value={group.type}
            className={
              inline ? "h-8! w-auto gap-1 bg-muted/50 px-2 text-xs" : ""
            }
            onChange={(e) =>
              set(changeGroupType(group, groupOptions.type.parse(e.target.value)))
            }
          >
            {groupOptions.type.options.map((type) => (
              <option key={type} value={type}>
                {t("composer." + type)}
              </option>
            ))}
          </SelectField>
        </div>
      </div>
      {duplicate ||
      group.name.includes(",") ||
      (inline && !group.name.trim()) ? (
        <p role="alert" className="text-xs text-destructive">
          {t("composer.duplicate")}
        </p>
      ) : null}
      {inline && <p className="text-xs text-muted-foreground">{description}</p>}
      {group.type !== "select" && <GroupSettings group={group} onChange={set} />}
      {inline && !members.length && (
        <p className="text-xs text-destructive">{t("reuse.empty")}</p>
      )}
      {(group.type === "fallback" || !inline) && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t(
            group.type === "fallback"
              ? "composer.failHint"
              : "composer.memberHint",
          )}
        </p>
      )}
      <ol className="max-h-[32dvh] min-w-0 divide-y overflow-auto text-sm empty:hidden">
        {members.map((m, i) => {
          const hits = memberNodes(m, nodes);
          return (
            <li
              key={i}
              className="flex items-center gap-1 py-1.5"
              draggable
              onDragStart={(e) => {
                e.stopPropagation();
                e.dataTransfer.setData("text/plain", String(i));
                setDrag(i);
              }}
              onDragOver={(e) => e.preventDefault()}
              onDragEnd={() => setDrag(undefined)}
              onDrop={(e) => {
                e.preventDefault();
                if (drag !== undefined) update(move(members, drag, i));
                setDrag(undefined);
              }}
            >
              <GripVertical
                className="size-4 shrink-0 cursor-grab text-muted-foreground"
                aria-hidden
              />
              <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                {group.type === "fallback" && <strong>{i + 1} · </strong>}
                {m.kind === "nodes" && m.preserve_group && (
                  <span className="mr-1 rounded bg-muted px-1.5 py-0.5 text-xs">
                    {t("picker.upstream")}
                  </span>
                )}
                {labels(m)}
                {m.kind === "nodes" && (
                  <p className="text-xs text-muted-foreground">
                    {loading ? (
                      t("common.loading")
                    ) : m.upstream_group && !hits.length ? (
                      <span className="text-destructive">
                        {t("picker.missing")}
                      </span>
                    ) : (
                      t("composer.dynamic", { count: hits.length })
                    )}
                    {hits.length ? " · " : ""}
                    {hits
                      .slice(0, 3)
                      .map((n) => n.name)
                      .join(", ")}
                    {hits.length > 3 ? " …" : ""}
                  </p>
                )}
                {m.kind === "node" && (
                  <p className="text-xs text-muted-foreground">
                    {hits[0]?.source ?? t("composer.lost")}
                  </p>
                )}
              </div>
              {m.kind === "nodes" && (
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t("picker.edit", { name: labels(m) })}
                  disabled={loading}
                  onClick={() => setPicking(i)}
                >
                  <Pencil />
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={!i}
                aria-label={t("composer.up")}
                onClick={() => update(move(members, i, i - 1))}
              >
                <ArrowUp />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={i === members.length - 1}
                aria-label={t("composer.down")}
                onClick={() => update(move(members, i, i + 1))}
              >
                <ArrowDown />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("composer.remove")}
                onClick={() => update(members.filter((_, j) => j !== i))}
              >
                <X />
              </Button>
            </li>
          );
        })}
      </ol>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={loading || members.length >= 1000}
        className="justify-self-start"
        onClick={() => setPicking("add")}
      >
        <Plus />
        {t("composer.addMember")}
      </Button>
      {picking !== undefined && (
        <MemberPicker
          group={group}
          plan={plan}
          nodes={nodes}
          edit={picking === "add" ? undefined : picking}
          onDismiss={() => setPicking(undefined)}
          onApply={(next) => {
            update(next);
            setPicking(undefined);
          }}
        />
      )}
      {!inline && (
        <DialogFooter className="flex-row justify-end">
          <Button type="button" variant="outline" onClick={onCancel}>
            {t("interaction.cancel")}
          </Button>
          <Button
            type="button"
            disabled={!valid.success || duplicate}
            onClick={() => {
              if (valid.success) onDone(valid.data);
            }}
          >
            {t("composer.done")}
          </Button>
        </DialogFooter>
      )}
    </>
  );
  if (inline) return <div className="grid min-w-0 gap-1.5">{fields}</div>;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        {fields}
      </DialogContent>
    </Dialog>
  );
}

export function GroupLink({
  group,
  onEdit,
}: {
  group: Group;
  onEdit: (group: Group) => void;
}) {
  const { t } = useTranslation();
  return (
    <Button
      type="button"
      variant="link"
      size="xs"
      aria-label={t("composer.editNamed", { name: group.name })}
      className="h-auto max-w-full min-w-0 justify-start gap-1 px-0! py-0 text-left text-sm whitespace-normal [overflow-wrap:anywhere] text-info"
      onClick={() => onEdit(group)}
    >
      {group.name}
    </Button>
  );
}

export function focusGroup(group: Group) {
  const field = document.getElementById("name-" + group.id);
  field?.scrollIntoView({ block: "center" });
  field?.focus({ preventScroll: true });
}
export function canAdd(
  plan: Plan,
  group: Group,
  member: Member,
  nodes: Candidate[],
) {
  if (group.members.length >= 1000) return false;
  if (member.kind === "group")
    return (
      !group.on_empty &&
      canNest(plan.groups, group.id, member.id) &&
      !group.members.some((m) => m.kind === "group" && m.id === member.id)
    );
  if (member.kind === "node") {
    const candidate = nodes.find((n) => n.ref === member.ref);
    return (
      !!candidate?.compatible &&
      !group.members.some((m) => memberNodes(m, [candidate]).length > 0)
    );
  }
  return false;
}

export function GroupList({
  saveGroup,
  plan,
  base,
  nodes,
  onChange,
  onCreate,
  loading,
  selected,
  onSource,
  onRule,
  dragging,
  onDrag,
}: {
  plan: Plan;
  base?: Plan;
  nodes: Candidate[];
  onChange: (plan: Plan) => void;
  onCreate: () => void;
  loading?: boolean;
  selected?: string;
  saveGroup?:ReactNode;
  onSource: (g: Group) => void;
  onRule: (g: Group) => void;
  dragging?: Member;
  onDrag: (member?: Member) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      {!selected && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="m-0! text-base!">
            {t("composer.groups")} · {plan.groups.length}
          </h3>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={plan.groups.length >= 100}
            onClick={onCreate}
          >
            <Plus />
            {t("composer.createGroup")}
          </Button>
        </div>
      )}
      <div className="grid min-w-0 gap-2">
        {plan.groups
          .filter((g) => !selected || g.id === selected)
          .map((g) => {
            const refs = references(plan, g.id);
            const original = base?.groups.find((x) => x.id === g.id);
            const update = (group: Group) =>
              onChange({
                ...plan,
                groups: plan.groups.map((x) => (x.id === g.id ? group : x)),
              });
            const alternatives = plan.groups.filter((x) =>
              canNest(plan.groups, g.id, x.id),
            );
            const accepts = dragging && canAdd(plan, g, dragging, nodes);
            return (
              <section
                key={g.id}
                aria-label={g.name}
                className={
                  "grid min-w-0 gap-1 rounded-lg border p-3 text-sm focus-within:border-ring " +
                  (accepts ? "border-dashed border-primary bg-muted/50" : "")
                }
                onDragOver={(e) => {
                  if (accepts) e.preventDefault();
                }}
                onDrop={(e) => {
                  if (accepts) {
                    e.preventDefault();
                    update({ ...g, members: [...g.members, dragging] });
                    onDrag();
                  }
                }}
              >
                <GroupEditor
                  inline
                  loading={loading}
                  plan={plan}
                  nodes={nodes}
                  group={g}
                  onChange={update}
                  tools={
                    <span
                      draggable
                      title={t("reuse.dragGroup")}
                      className="cursor-grab text-muted-foreground"
                      onDragStart={(e) => {
                        e.dataTransfer.setData(
                          "application/x-palsproxy-member",
                          "group",
                        );
                        onDrag({ kind: "group", id: g.id });
                      }}
                      onDragEnd={() => onDrag()}
                    >
                      <GripVertical className="size-4" />
                    </span>
                  }
                />
                <div className="flex min-w-0 flex-wrap items-center gap-1">
                  {!g.on_empty && alternatives.length > 0 && (
                    <SelectField
                      aria-label={t("composer.bind", { name: g.name })}
                      className="h-7! w-auto max-w-full gap-1 border-none bg-muted/60 px-2 text-xs shadow-none"
                      value="keep"
                      onChange={(e) => {
                        if (e.target.value !== "keep")
                          update({
                            ...g,
                            members: [
                              { kind: "group", id: e.target.value.slice(1) },
                            ],
                          });
                      }}
                    >
                      <option value="keep" disabled>
                        {t("composer.useGroup")}
                      </option>
                      {alternatives.map((x) => (
                        <option key={x.id} value={"#" + x.id}>
                          {x.name}
                        </option>
                      ))}
                    </SelectField>
                  )}
                  <div className="ml-auto flex items-center">
                    {saveGroup}
                    {original &&
                      original.members.every(
                        (m) =>
                          m.kind !== "group" ||
                          alternatives.some((x) => x.id === m.id),
                      ) &&
                      JSON.stringify(original) !== JSON.stringify(g) && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          title={t("composer.restore")}
                          aria-label={t("composer.restore") + " · " + g.name}
                          onClick={() => update(original)}
                        >
                          <RotateCcw />
                        </Button>
                      )}
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      title={t("composer.delete")}
                      aria-label={t("composer.delete") + " · " + g.name}
                      disabled={
                        !!(refs.parents.length || refs.rules) ||
                        plan.groups.length === 1
                      }
                      onClick={() =>
                        onChange({
                          ...plan,
                          groups: plan.groups.filter((x) => x.id !== g.id),
                        })
                      }
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 border-t pt-2">
                  <Button
                    type="button"
                    variant={selected ? "default" : "outline"}
                    size="sm"
                    onClick={() => onSource(g)}
                  >
                    <Plus />
                    {t("draftEditor.add")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={plan.rules.length >= 2000}
                    onClick={() => onRule(g)}
                  >
                    {t("draftEditor.rule")}
                  </Button>
                  {!refs.rules && alternatives.length > 0 && (
                    <SelectField
                      aria-label={t("draftEditor.nest")}
                      className="w-auto"
                      value="none"
                      onChange={(e) => {
                        const id = e.target.value;
                        onChange({
                          ...plan,
                          groups: plan.groups.map((parent) =>
                            parent.id === id
                              ? {
                                  ...parent,
                                  members: [
                                    ...parent.members,
                                    { kind: "group", id: g.id },
                                  ],
                                }
                              : parent,
                          ),
                        });
                      }}
                    >
                      <option value="none" disabled>
                        {t("draftEditor.nest")}
                      </option>
                      {plan.groups
                        .filter((parent) =>
                          canAdd(
                            plan,
                            parent,
                            { kind: "group", id: g.id },
                            nodes,
                          ),
                        )
                        .map((parent) => (
                          <option key={parent.id} value={parent.id}>
                            {parent.name}
                          </option>
                        ))}
                    </SelectField>
                  )}
                </div>
                {!refs.rules && (
                  <p className="rounded-md bg-muted p-2 text-xs">
                    {t("composer.unbound", { name: g.name })}
                  </p>
                )}
                {!!refs.parents.length && (
                  <p className="text-xs text-muted-foreground">
                    {t("composer.used")} ·{" "}
                    {refs.parents.map((x) => x.name).join(", ")}
                  </p>
                )}
              </section>
            );
          })}
      </div>
    </>
  );
}
