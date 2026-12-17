import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { OutputInputs, Source } from "@palsproxy/contracts";
import { SelectField } from "../../components/fields";
import { Button } from "../../components/ui/button";
import { FixedNodeField } from "./policy-picker";
import { nodeSlot, sourceSlot, bindSlot } from "./plan-reuse";
import { type Candidate, type Plan } from "./local-routing";

type Props = {
  plan: Plan;
  inputs: OutputInputs;
  sources: (Source | undefined)[];
  onChange: (plan: Plan, inputs?: OutputInputs) => void;
};

// Only unresolved template references need attention in the workspace.
export function MissingBindings({
  plan,
  inputs,
  sources,
  nodes,
  onChange,
}: Props & { nodes: Candidate[] }) {
  const { t } = useTranslation();
  const missing = new Map<string, Set<string>>();
  for (const group of plan.groups)
    for (const m of group.members) {
      if (
        m.kind !== "nodes" ||
        !m.source_alias ||
        inputs.some((i) => i.source_alias === m.source_alias)
      )
        continue;
      const names = missing.get(m.source_alias) ?? new Set<string>();
      names.add(group.name);
      missing.set(m.source_alias, names);
    }
  if (!missing.size) return null;
  return (
    <section className="grid gap-2 rounded-md border p-3 text-sm">
      <strong>{t("nodeTools.needs")}</strong>
      <p className="text-xs text-muted-foreground">
        {t("nodeTools.needsHint")}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {[...missing].map(([alias, names]) => {
          const slot = nodeSlot.exec(alias);
          const name = [...names].join(" / ");
          const source = sourceSlot.exec(alias);
          const label = slot
            ? t("reuse.slot", { name, number: slot[1] })
            : t("composer.map", { name }) +
              " · " +
              (source ? source[1] : alias);
          return (
            <div className="grid min-w-0 gap-1" key={alias}>
              <span className="break-words">{label}</span>
              {slot ? (
                <FixedNodeField
                  label={label}
                  nodes={nodes}
                  blocked={(ref) =>
                    plan.groups.some(
                      (g) =>
                        names.has(g.name) &&
                        g.members.some(
                          (m) => m.kind === "node" && m.ref === ref,
                        ),
                    )
                  }
                  onChange={(ref) => onChange(bindSlot(plan, alias, ref))}
                />
              ) : (
                <SelectField
                  value="none"
                  aria-label={label}
                  onChange={(e) => {
                    const id = e.target.value;
                    // Keep other references intact when the chosen source already has a name.
                    if (
                      source ||
                      inputs.find((i) => i.source_id === id)?.source_alias
                    )
                      onChange(bindSlot(plan, alias, id));
                    else
                      onChange(
                        plan,
                        inputs.map((i) =>
                          i.source_id === id
                            ? { ...i, source_alias: alias }
                            : i,
                        ),
                      );
                  }}
                >
                  <option disabled value="none">
                    {t("composer.chooseSource")}
                  </option>
                  {inputs.map((i, index) => (
                    <option
                      key={i.source_id}
                      value={i.source_id}
                      disabled={!sources[index]}
                    >
                      {sources[index]?.name ?? t("sourceAliases.unavailable")}
                    </option>
                  ))}
                </SelectField>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function GroupSources({ plan, inputs, sources, onChange }: Props) {
  const { t } = useTranslation();
  const [notice, notify] = useState("");
  const [from, setFrom] = useState("");
  const [scope, setScope] = useState("all");
  const [to, setTo] = useState("");
  const rows = inputs.map((i, index) => {
    const matches = (m: Plan["groups"][number]["members"][number]) =>
      m.kind === "nodes" &&
      (m.source_id === i.source_id ||
        (!!i.source_alias && m.source_alias === i.source_alias));
    return {
      id: i.source_id,
      source: sources[index],
      matches,
      groups: plan.groups.filter((g) => g.members.some(matches)),
    };
  });
  const used = rows.filter((r) => r.groups.length);
  if (!used.length) return null;
  const selected = used.find((r) => r.id === from) ?? used[0];
  const target = rows.find((r) => r.id === to);
  const affected = selected.groups.filter(
    (g) => scope === "all" || scope === g.id,
  );
  return (
    <details className="min-w-0 rounded-md border p-3 text-sm">
      <summary className="cursor-pointer font-medium">
        {t("nodeTools.swap")}
      </summary>
      <p className="my-2 text-xs leading-5 text-muted-foreground">
        {t("nodeTools.swapHint")}
      </p>
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="grid min-w-0 gap-1">
          <span>{t("nodeTools.from")}</span>
          <SelectField
            aria-label={t("nodeTools.from")}
            value={selected.id}
            onChange={(e) => {
              setFrom(e.target.value);
              setScope("all");
              setTo("");
            }}
          >
            {used.map((r) => (
              <option value={r.id} key={r.id}>
                {r.source?.name ?? t("sourceAliases.unavailable")}
              </option>
            ))}
          </SelectField>
        </div>
        <div className="grid min-w-0 gap-1">
          <span>{t("nodeTools.scope")}</span>
          <SelectField
            aria-label={t("nodeTools.scope")}
            value={scope}
            onChange={(e) => setScope(e.target.value)}
          >
            <option value="all">{t("nodeTools.all")}</option>
            {selected.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </SelectField>
        </div>
        <div className="grid min-w-0 gap-1">
          <span>{t("nodeTools.to")}</span>
          <SelectField
            aria-label={t("nodeTools.to")}
            value={to || "none"}
            onChange={(e) => setTo(e.target.value)}
          >
            <option value="none" disabled>
              {t("composer.chooseSource")}
            </option>
            {rows
              .filter((r) => r.id !== selected.id && r.source)
              .map((r) => (
                <option value={r.id} key={r.id}>
                  {r.source?.name}
                </option>
              ))}
          </SelectField>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {t("nodeTools.affected", {
            names: affected.map((g) => g.name).join(" / "),
          })}
        </span>
        <Button
          type="button"
          size="sm"
          disabled={
            !target?.source || target.id === selected.id || !affected.length
          }
          onClick={() => {
            onChange({
              ...plan,
              groups: plan.groups.map((g) =>
                !affected.includes(g)
                  ? g
                  : {
                      ...g,
                      members: g.members.map((m) => {
                        if (m.kind !== "nodes" || !selected.matches(m))
                          return m;
                        const { source_alias, ...rest } = m;
                        return { ...rest, source_id: to };
                      }),
                    },
              ),
            });
            notify(
              t("nodeTools.swapped", {
                names: affected.map((g) => g.name).join(" / "),
                target: target?.source?.name,
              }),
            );
            setScope("all");
            setTo("");
            setFrom("");
          }}
        >
          {t("nodeTools.replace")}
        </Button>
      </div>
      {notice && (
        <p role="status" className="mt-2 text-xs">
          {notice}
        </p>
      )}
    </details>
  );
}
