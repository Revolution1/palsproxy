import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronLeft,
  ChevronRight,
  Search,
  X,
  Layers,
  Network,
} from "lucide-react";
import { formatNumber } from "../../i18n";
import { sourceProtocolLabels } from "../../lib/protocols";
import { Label } from "../../components/ui/label";
import { SelectField } from "../../components/fields";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../../components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "../../components/ui/tabs";
import { Input } from "../../components/ui/input";
import { Checkbox } from "../../components/ui/checkbox";
import { Badge } from "../../components/ui/badge";
import {
  canNest,
  memberNodes,
  resolveGroups,
  type Candidate,
  type Group,
  type Member,
  type Plan,
} from "./local-routing";

type Filter = Extract<Member, { kind: "nodes" }>;
type View = "dynamic" | "upstream" | "fixed" | "local";
const keyOf = (m: Member) => JSON.stringify(m, Object.keys(m).sort());
const pageSize = 40;

function FilterField({
  label,
  options,
  value,
  change,
}: {
  label: string;
  options: Map<string, string>;
  value: string;
  change: (value: string) => void;
}) {
  return (
    <SelectField
      aria-label={label}
      value={value || "*"}
      onChange={(e) => change(e.target.value === "*" ? "" : e.target.value)}
    >
      <option value="*">{label}</option>
      {Array.from(options, ([id, label]) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </SelectField>
  );
}

export function MemberPicker({
  group,
  plan,
  nodes,
  edit,
  scope,
  onDismiss,
  onApply,
}: {
  group: Group;
  plan: Plan;
  nodes: Candidate[];
  edit?: number;
  scope?: string;
  onDismiss: () => void;
  onApply: (next: Member[]) => void;
}) {
  const { t } = useTranslation();
  const current = edit === undefined ? undefined : group.members[edit];
  const original = current?.kind === "nodes" ? current : undefined;
  const candidates = nodes.filter((n) => n.compatible);
  const sources = new Map<string, Candidate[]>();
  for (const n of candidates) {
    const list = sources.get(n.source_id) ?? [];
    list.push(n);
    sources.set(n.source_id, list);
  }
  const upstream = Array.from(sources, ([id, list]) => {
    const first = list[0],
      catalog = first.upstream?.groups;
    const names = catalog
      ? first.upstream!.names
      : [...new Set(list.flatMap((n) => n.upstream_groups ?? []))];
    return names.map((name) => {
      const info = catalog?.get(name);
      const size = list.filter((n) =>
        info ? info.ids.has(n.node_id!) : n.upstream_groups?.includes(name),
      ).length;
      const nested =
        info?.policy.members.filter(
          (m) => typeof m === "string" && catalog?.has(m),
        ).length ?? 0;
      const reason =
        !info || info.unsupported
          ? "unavailable"
          : first.target === "sing-box" && info.balance
            ? "noBalance"
            : first.target === "sing-box" && info.fallback
              ? "fallback"
              : first.target === "surge" && info.mihomoStrategy
                ? "noStrategy"
                : undefined;
      return {
        id,
        source: first.source,
        name,
        info,
        nested,
        size,
        reason,
        total: list.length,
        key: JSON.stringify([id, name]),
      };
    });
  })
    .flat()
    .filter((g) => g.size > 0);
  const [view, setView] = useState<View>(
    original?.upstream_group || (!original && upstream.length)
      ? "upstream"
      : "dynamic",
  );
  const originalId =
    original?.source_id ??
    (original?.source_alias
      ? candidates.find((n) => n.source_alias === original.source_alias)
          ?.source_id
      : undefined);
  const [source, setSource] = useState(
    scope ?? (originalId && sources.has(originalId) ? originalId : ""),
  );
  const [preserve, setPreserve] = useState(
    !group.on_empty &&
      (original ? !!original.preserve_group : upstream.some((g) => !g.reason)),
  );
  const [query, setQuery] = useState("");
  const [byRegion, setByRegion] = useState(!!original?.group_by_region);
  const [region, setRegion] = useState(original?.region ?? "");
  const [protocol, setProtocol] = useState<
    NonNullable<Filter["protocol"]> | ""
  >(original?.protocol ?? "");
  const [tag, setTag] = useState(original?.tag ?? "");
  const [name, setName] = useState(original?.name_contains ?? "");
  const [page, setPage] = useState(0);
  const [checked, setChecked] = useState(
    () =>
      new Set<string>(
        original?.upstream_group && originalId
          ? [JSON.stringify([originalId, original.upstream_group])]
          : [],
      ),
  );
  const remaining = group.members.filter((_, i) => i !== edit);
  function identity(m: Member) {
    if (m.kind !== "nodes" || !m.source_alias) return keyOf(m);
    const id = candidates.find(
      (n) => n.source_alias === m.source_alias,
    )?.source_id;
    const { source_alias, ...rest } = m;
    return id ? keyOf({ ...rest, source_id: id }) : keyOf(m);
  }
  const existing = new Set(remaining.map(identity));
  const matches = (value: string) =>
    value.toLowerCase().includes(query.trim().toLowerCase());
  const options = (values: (string | null | undefined)[]) =>
    new Map(
      [...new Set(values.filter((v): v is string => !!v))]
        .sort()
        .map((v) => [v, v]),
    );
  const criteria: Filter = {
    kind: "nodes",
    ...(byRegion ? { group_by_region: true as const } : {}),
    ...(region ? { region } : {}),
    ...(protocol ? { protocol } : {}),
    ...(tag ? { tag } : {}),
    ...(name.trim() ? { name_contains: name.trim() } : {}),
  };
  function condition(id: string, groupName?: string): Filter {
    const binding =
      id && original?.source_alias && originalId === id
        ? { source_alias: original.source_alias }
        : id
          ? { source_id: id }
          : {};
    return {
      kind: "nodes",
      ...binding,
      ...(groupName ? { upstream_group: groupName } : {}),
      ...(groupName && preserve ? { preserve_group: true as const } : criteria),
    };
  }
  const dynamic = condition(source);
  const filtered = memberNodes(dynamic, candidates);
  const local =
    view === "local"
      ? resolveGroups(plan, candidates)
      : new Map<string, Map<string, Candidate>>();
  const visibleGroups = upstream.filter(
    (g) => (!source || source === g.id) && matches(g.name + " " + g.source),
  );
  const upstreamPicked = upstream.filter((g) => checked.has(g.key));
  const hiddenGroups =
    view === "upstream"
      ? upstreamPicked.filter((g) => !visibleGroups.includes(g))
      : [];
  const outgoing: Member[] =
    view === "upstream"
      ? upstreamPicked.map((g) => condition(g.id, g.name))
      : view === "fixed"
        ? candidates
            .filter((n) => checked.has(n.ref))
            .map((n) => ({ kind: "node", ref: n.ref }))
        : view === "local"
          ? plan.groups
              .filter((g) => checked.has(g.id))
              .map((g) => ({ kind: "group", id: g.id }))
          : [dynamic];
  const hits = new Set<string>();
  let empty = false;
  for (const m of outgoing) {
    const refs =
      m.kind === "node"
        ? [m.ref]
        : m.kind === "group"
          ? [...(local.get(m.id)?.keys() ?? [])]
          : memberNodes(m, candidates).map((n) => n.ref);
    if (!refs.length && m.kind !== "group") empty = true;
    for (const ref of refs) hits.add(ref);
  }
  const tooMany = remaining.length + outgoing.length > 1000;
  const duplicate = outgoing.some((m) => existing.has(identity(m)));
  const unscoped =
    group.on_empty && view === "dynamic" && Object.keys(dynamic).length === 1;
  const incompatible =
    view === "upstream" && preserve && upstreamPicked.some((g) => g.reason);
  const invalid =
    tooMany ||
    empty ||
    duplicate ||
    incompatible ||
    unscoped ||
    !outgoing.length;
  const fixed = filtered.filter((n) =>
    matches(n.name + " " + n.source + " " + n.region + " " + n.protocol),
  );
  const available = fixed.filter(
    (n) => !existing.has(keyOf({ kind: "node", ref: n.ref })),
  );
  const all =
    available.length > 0 && available.every((n) => checked.has(n.ref));
  const change = (keys: string[], on: boolean) => {
    const next = new Set(checked);
    for (const key of keys)
      if (on) next.add(key);
      else next.delete(key);
    setChecked(next);
  };
  const pages = Math.max(
    1,
    Math.ceil((view === "dynamic" ? filtered : fixed).length / pageSize),
  );
  const index = Math.min(page, pages - 1);
  const filters =
    view === "dynamic" ||
    view === "fixed" ||
    (view === "upstream" && !preserve);
  const search = view !== "dynamic";
  const rows = view === "dynamic" ? filtered : fixed;
  const hint =
    view === "upstream"
      ? preserve
        ? "keepHint"
        : "followHint"
      : view + "Hint";
  const hasFixedSource = candidates.some(
    (n) => n.fixedSource && hits.has(n.ref),
  );
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) onDismiss();
      }}
    >
      <DialogContent
        className="flex! max-h-[94dvh] max-w-3xl flex-col gap-3 overflow-auto p-4 sm:p-6"
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target instanceof HTMLInputElement)
            e.preventDefault();
        }}
      >
        <div className="pr-8">
          <DialogTitle>
            {t(edit === undefined ? "picker.title" : "picker.replace", {
              name: group.name,
            })}
          </DialogTitle>
          <DialogDescription>{t("picker." + hint)}</DialogDescription>
        </div>
        <Tabs
          value={view}
          onValueChange={(v) => {
            setView(v as View);
            setChecked(new Set());
            setQuery("");
            setName("");
            setPage(0);
          }}
        >
          <TabsList variant="line" aria-label={t("composer.addMember")}>
            {(["dynamic", "upstream", "fixed", "local"] as const).map((k) => (
              <TabsTrigger
                key={k}
                value={k}
                className="min-w-0! px-2! sm:px-3!"
                disabled={k === "local" && (!!scope || !!group.on_empty)}
              >
                {t("picker." + k)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {view === "upstream" && (
          <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
            {[true, false].map((keep) => (
              <Button
                key={String(keep)}
                type="button"
                disabled={!!group.on_empty && keep}
                size="sm"
                className="h-auto min-h-8 flex-1 whitespace-normal text-xs"
                variant={preserve === keep ? "outline" : "ghost"}
                aria-pressed={preserve === keep}
                onClick={() => setPreserve(keep)}
              >
                {keep ? <Network /> : <Layers />}
                {t(keep ? "picker.keep" : "picker.follow")}
              </Button>
            ))}
          </div>
        )}
        <div className="grid min-w-0 grid-cols-2 gap-2 sm:flex">
          {view !== "local" && !scope && (
            <div className="min-w-0 sm:w-56">
              <FilterField
                label={t("picker.sources")}
                value={source}
                change={(v) => {
                  setSource(v);
                  setPage(0);
                }}
                options={
                  new Map([...sources].map(([id, n]) => [id, n[0].source]))
                }
              />
            </div>
          )}
          <div
            className={
              "relative min-w-0 flex-1 " +
              (view === "local" || scope ? "col-span-2" : "")
            }
          >
            <Search
              className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              className="pl-9!"
              aria-label={t(search ? "picker.search" : "picker.name")}
              placeholder={t(search ? "picker.search" : "picker.name")}
              maxLength={80}
              value={search ? query : name}
              onChange={(e) => {
                (search ? setQuery : setName)(e.target.value);
                setPage(0);
              }}
            />
          </div>
        </div>
        {filters && (
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={byRegion} onCheckedChange={(v) => setByRegion(v === true)} />
            {t("reuse.byRegion")}
          </label>
        )}
        {filters && (
          <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4">
            <FilterField
              label={t("picker.region")}
              value={region}
              change={(v) => {
                setRegion(v);
                setPage(0);
              }}
              options={options(candidates.map((n) => n.region))}
            />
            <FilterField
              label={t("picker.protocol")}
              value={protocol}
              change={(v) => {
                setProtocol((v as Filter["protocol"]) ?? "");
                setPage(0);
              }}
              options={
                new Map(
                  candidates.flatMap((n) =>
                    n.protocol
                      ? [
                          [
                            n.protocol,
                            sourceProtocolLabels[n.protocol],
                          ] as const,
                        ]
                      : [],
                  ),
                )
              }
            />
            <FilterField
              label={t("picker.tag")}
              value={tag}
              change={(v) => {
                setTag(v);
                setPage(0);
              }}
              options={options(candidates.flatMap((n) => n.tags ?? []))}
            />
            {view === "upstream" && (
              <Input
                aria-label={t("picker.name")}
                placeholder={t("picker.name")}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </div>
        )}
        {view === "fixed" && (
          <Label className="flex cursor-pointer items-center gap-2 text-sm">
            <Checkbox
              checked={
                all ||
                (available.some((n) => checked.has(n.ref))
                  ? "indeterminate"
                  : false)
              }
              disabled={!available.length}
              onCheckedChange={() =>
                change(
                  available.map((n) => n.ref),
                  !all,
                )
              }
            />
            {t("picker.selectAll", { total: formatNumber(available.length) })}
          </Label>
        )}
        {!!hiddenGroups.length && (
          <div className="flex shrink-0 items-center gap-2 overflow-x-auto text-xs">
            <span className="shrink-0 text-muted-foreground">
              {t("picker.hidden")}
            </span>
            {hiddenGroups.map((g) => (
              <Button
                key={g.key}
                type="button"
                variant="secondary"
                size="xs"
                className="max-w-56 shrink-0"
                aria-label={
                  t("composer.remove") + " · " + g.source + " / " + g.name
                }
                onClick={() => change([g.key], false)}
              >
                <span className="truncate">
                  {g.source} / {g.name}
                </span>
                <X />
              </Button>
            ))}
          </div>
        )}
        <div
          key={view + index + query + source + region + protocol + tag}
          className="h-[40dvh] min-h-32 min-w-0 divide-y overflow-y-auto overscroll-contain rounded-lg border text-sm"
        >
          {view === "upstream"
            ? visibleGroups.map((g) => {
                const member = condition(g.id, g.name);
                const disabled =
                  existing.has(identity(member)) || (preserve && !!g.reason);
                const count = preserve
                  ? g.size
                  : memberNodes(member, candidates).length;
                const mode = g.info?.policy.type;
                return (
                  <Label
                    key={g.key}
                    className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-muted/60 has-[[data-state=checked]]:bg-muted"
                  >
                    <Checkbox
                      className="shrink-0"
                      aria-label={g.source + " / " + g.name}
                      checked={checked.has(g.key)}
                      disabled={disabled && !checked.has(g.key)}
                      onCheckedChange={(v) => change([g.key], v === true)}
                    />
                    <span className="min-w-0 flex-1 space-y-1 [overflow-wrap:anywhere]">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <strong className="font-medium">{g.name}</strong>
                        {mode && (
                          <Badge variant="secondary">
                            {t(
                              mode === "unsupported" ? "picker.partial" : "composer." + mode,
                            )}
                          </Badge>
                        )}
                        {count === g.total && (
                          <span className="text-xs text-muted-foreground">
                            {t("picker.same")}
                          </span>
                        )}
                      </span>
                      <span className="block text-xs font-normal text-muted-foreground">
                        {[
                          g.source,
                          g.nested
                            ? t("picker.nested", {
                                total: formatNumber(g.nested),
                              })
                            : "",
                          ...(g.info?.builtins ?? []),
                          g.info?.policy.interval
                            ? t("picker.interval", {
                                seconds: formatNumber(g.info.policy.interval),
                              })
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      {disabled && (
                        <span className="block text-xs font-normal text-muted-foreground">
                          {t(
                            "picker." +
                              (existing.has(identity(member))
                                ? "duplicate"
                                : g.reason),
                          )}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-sm tabular-nums">
                      {formatNumber(count)} / {formatNumber(g.total)}
                    </span>
                  </Label>
                );
              })
            : view === "local"
              ? plan.groups
                  .filter(
                    (g) =>
                      matches(g.name) && canNest(plan.groups, group.id, g.id),
                  )
                  .map((g) => (
                    <Label
                      key={g.id}
                      className="flex cursor-pointer items-center gap-3 p-3 hover:bg-muted/60"
                    >
                      <Checkbox
                        checked={checked.has(g.id)}
                        disabled={existing.has(
                          keyOf({ kind: "group", id: g.id }),
                        )}
                        onCheckedChange={(v) => change([g.id], v === true)}
                      />
                      <span className="min-w-0 flex-1 break-words">
                        {g.name}
                      </span>
                      <span>
                        {t("composer." + g.type)} ·{" "}
                        {formatNumber(local.get(g.id)?.size ?? 0)}
                      </span>
                    </Label>
                  ))
              : rows
                  .slice(index * pageSize, (index + 1) * pageSize)
                  .map((n) => (
                    <Label
                      key={n.ref}
                      className="flex items-center gap-3 px-3 py-2 hover:bg-muted/60"
                    >
                      {view === "fixed" && (
                        <Checkbox
                          checked={checked.has(n.ref)}
                          disabled={existing.has(
                            keyOf({ kind: "node", ref: n.ref }),
                          )}
                          onCheckedChange={(v) => change([n.ref], v === true)}
                        />
                      )}
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                        {n.name}
                        <span className="block text-xs font-normal text-muted-foreground">
                          {n.source}
                        </span>
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {[
                          n.region,
                          n.protocol && sourceProtocolLabels[n.protocol],
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </Label>
                  ))}
          {(view === "upstream"
            ? !visibleGroups.length
            : view === "local"
              ? !plan.groups.some(
                  (g) =>
                    matches(g.name) && canNest(plan.groups, group.id, g.id),
                )
              : !rows.length) && (
            <p className="p-5 text-sm text-muted-foreground">
              {t(
                view === "upstream" && !upstream.length
                  ? "picker.noGroups"
                  : "picker.none",
              )}
            </p>
          )}
        </div>
        {(view === "fixed" || view === "dynamic") && rows.length > pageSize && (
          <div className="flex items-center justify-end gap-2 text-sm">
            <Button
              type="button"
              size="icon-sm"
              variant="outline"
              aria-label={t("picker.prev")}
              disabled={!index}
              onClick={() => setPage(index - 1)}
            >
              <ChevronLeft />
            </Button>
            {formatNumber(index + 1)} /{" "}
            {formatNumber(Math.ceil(rows.length / pageSize))}
            <Button
              type="button"
              size="icon-sm"
              variant="outline"
              aria-label={t("picker.next")}
              disabled={(index + 1) * pageSize >= rows.length}
              onClick={() => setPage(index + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
        )}
        {(tooMany ||
          unscoped ||
          duplicate ||
          incompatible ||
          empty ||
          hasFixedSource) && (
          <p role="status" className="text-xs text-muted-foreground">
            {t(
              "picker." +
                (tooMany
                  ? "limit"
                  : unscoped
                    ? "restricted"
                    : duplicate
                      ? "duplicate"
                      : incompatible
                        ? "unavailable"
                        : empty
                          ? "none"
                          : "fixedHintSource"),
            )}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
          <span className="mr-auto text-sm" aria-live="polite">
            {t("picker.summary", { total: formatNumber(hits.size) })}
          </span>
          <Button type="button" variant="outline" onClick={onDismiss}>
            {t("interaction.cancel")}
          </Button>
          <Button
            type="button"
            disabled={!!invalid}
            onClick={() =>
              onApply(
                edit === undefined
                  ? [...remaining, ...outgoing]
                  : [
                      ...group.members.slice(0, edit),
                      ...outgoing,
                      ...group.members.slice(edit + 1),
                    ],
              )
            }
          >
            {t(edit === undefined ? "picker.add" : "picker.apply", {
              total: formatNumber(outgoing.length),
            })}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
