import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Search } from "lucide-react";
import { SelectField } from "../../components/fields";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { sourceProtocolLabels } from "../../lib/protocols";
import { useNodeSearch } from "./node-search";
import type { Candidate, Group, Policy } from "./local-routing";

const limit = 7;
type Item = {
  id: string;
  name: string;
  detail: string;
  source?: string;
  original?: string;
  disabled?: boolean;
};

function nodeOptions(
  nodes: Candidate[],
  blocked?: (ref: string) => boolean,
): Item[] {
  return nodes
    .filter((n) => n.compatible)
    .map((n) => ({
      id: n.ref,
      name: n.name,
      original: n.originalName,
      source: n.source_id,
      disabled: blocked?.(n.ref),
      detail: [
        n.source,
        n.region,
        n.protocol && sourceProtocolLabels[n.protocol],
      ]
        .filter(Boolean)
        .join(" · "),
    }));
}

function SearchChoices({
  title,
  nodes,
  groups,
  value,
  blocked,
  choose,
  close,
}: {
  title: string;
  nodes: Candidate[];
  groups?: Group[];
  value?: string;
  blocked?: (ref: string) => boolean;
  choose: (id: string) => void;
  close: () => void;
}) {
  const { t } = useTranslation();
  const search = useNodeSearch();
  const sources = new Map<string, string>();
  if (!groups)
    for (const n of nodes) if (n.compatible) sources.set(n.source_id, n.source);
  const items: Item[] = groups
    ? groups.map((g) => ({
        id: g.id,
        name: g.name,
        detail: t("composer." + g.type),
      }))
    : nodeOptions(nodes, blocked);
  const matches = items.filter((item) =>
    search.matches(
      item.source ?? "",
      [item.name, item.original, item.detail].join(" "),
    ),
  );
  const { visible, controls } = search.paginate(matches);
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent
        className="sm:max-w-xl gap-3"
        onKeyDown={(e) => {
          if (
            e.target instanceof HTMLInputElement &&
            e.key === "Enter" &&
            !e.nativeEvent.isComposing
          ) {
            e.preventDefault();
            if (matches.length === 1 && !matches[0].disabled)
              choose(matches[0].id);
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="mt-1">
            {t(groups ? "nodeTools.groupHint" : "nodeTools.fixedHint")}
          </DialogDescription>
        </DialogHeader>
        {search.filters(
          sources,
          groups ? t("nodeTools.groupSearch") : undefined,
        )}
        {controls}
        <div
          className="grid min-w-0 max-h-[50dvh] gap-1 overflow-y-auto"
          key={visible[0]?.id}
        >
          {visible.map((item) => (
            <Button
              key={item.id}
              type="button"
              variant={value === item.id ? "secondary" : "ghost"}
              className="h-auto! min-w-0 justify-between! px-2 py-2 text-left whitespace-normal"
              aria-pressed={value === item.id}
              disabled={item.disabled}
              onClick={() => choose(item.id)}
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <span className="block">{item.name}</span>
                <span className="block text-xs font-normal text-muted-foreground">
                  {item.detail}
                </span>
              </span>
              {value === item.id && <Check className="shrink-0" />}
            </Button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Small templates can keep a single-click select. Large inventories use bounded search.
export function FixedNodeField({
  nodes,
  label,
  value,
  blocked,
  onChange,
}: {
  nodes: Candidate[];
  label: string;
  value?: string;
  blocked?: (ref: string) => boolean;
  onChange: (ref: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const current = nodes.find((n) => n.ref === value);
  if (nodes.length <= limit)
    return (
      <SelectField
        aria-label={label}
        value={value || "none"}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="none" disabled>
          {t("reuse.chooseNode")}
        </option>
        {nodes
          .filter((n) => n.compatible)
          .map((n) => (
            <option key={n.ref} value={n.ref} disabled={blocked?.(n.ref)}>
              {n.name + " · " + n.source}
            </option>
          ))}
      </SelectField>
    );
  return (
    <>
      <Button
        variant="outline"
        type="button"
        aria-haspopup="dialog"
        aria-label={label}
        className="min-w-0 justify-start!"
        onClick={() => setOpen(true)}
      >
        <Search />
        <span className="truncate">
          {current
            ? current.name + " · " + current.source
            : t("nodeTools.find")}
        </span>
      </Button>
      {open && (
        <SearchChoices
          title={label}
          nodes={nodes}
          value={value}
          blocked={blocked}
          close={() => setOpen(false)}
          choose={(id) => {
            setOpen(false);
            onChange(id);
          }}
        />
      )}
    </>
  );
}

export function RuleOutlet({
  groups,
  nodes,
  label,
  value,
  onChange,
  className,
}: {
  groups: Group[];
  nodes: Candidate[];
  label: string;
  value: Policy;
  onChange: (p: Policy) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState<"groups" | "nodes">();
  const short = groups.slice(0, limit);
  const group = value.kind === "group" && groups.find((g) => g.id === value.id);
  if (group && !short.includes(group)) short.push(group);
  const node = value.kind === "node" && nodes.find((n) => n.ref === value.ref);
  const current =
    value.kind === "group"
      ? "#" + value.id
      : value.kind === "builtin"
        ? value.name
        : "current";
  return (
    <>
      <SelectField
        aria-label={label}
        className={className}
        value={current}
        onChange={(e) => {
          const next = e.target.value;
          if (next === "nodes" || next === "groups") setSearch(next);
          else if (next.startsWith("#"))
            onChange({ kind: "group", id: next.slice(1) });
          else if (next === "DIRECT" || next === "REJECT")
            onChange({ kind: "builtin", name: next });
        }}
      >
        {value.kind === "node" && (
          <option value="current" disabled>
            {node ? node.name + " · " + node.source : t("composer.lost")}
          </option>
        )}
        {short.map((g) => (
          <option key={g.id} value={"#" + g.id}>
            {g.name}
          </option>
        ))}
        {groups.length > limit && (
          <option value="groups">{t("nodeTools.findGroup")}</option>
        )}
        <option value="DIRECT">{t("nodeTools.direct")}</option>
        <option value="REJECT">{t("nodeTools.reject")}</option>
        <option value="nodes">{t("nodeTools.find")}</option>
      </SelectField>
      {search && (
        <SearchChoices
          title={t(
            search === "groups" ? "nodeTools.findGroup" : "nodeTools.find",
          )}
          groups={search === "groups" ? groups : undefined}
          nodes={nodes}
          value={
            search === "groups"
              ? group
                ? group.id
                : undefined
              : node
                ? node.ref
                : undefined
          }
          choose={(id) => {
            onChange(
              search === "groups"
                ? { kind: "group", id }
                : { kind: "node", ref: id },
            );
            setSearch(undefined);
          }}
          close={() => setSearch(undefined)}
        />
      )}
    </>
  );
}
