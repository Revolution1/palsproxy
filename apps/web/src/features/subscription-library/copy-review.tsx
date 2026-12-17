import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { recipeTemplateSchema } from "@palsproxy/contracts";
import { SelectField } from "../../components/fields";
import { Button } from "../../components/ui/button";
import { formatNumber } from "../../i18n";
import { mapCopy, appendGroups, nodeSlot, sourceSlot } from "./plan-reuse";
import { type Plan, type Candidate, planIssue, usage } from "./local-routing";
import { FixedNodeField } from "./policy-picker";

export function CopyReview({
  from,
  current,
  nodes,
  target,
  onUse,
  preview,
}: {
  preview?: (p: Plan) => ReactNode;
  from: Plan;
  current?: Plan;
  nodes: Candidate[];
  target?: Candidate["target"];
  onUse: (p: Plan) => void;
}) {
  const { t } = useTranslation();
  const [adjust, setAdjust] = useState(false);
  const [picks, setPicks] = useState(new Map<string, string>());
  const pick = (k: string, v: string) =>
    setPicks((old) => new Map(old).set(k, v));
  const { mapped, needs, upstream } = mapCopy(from, nodes, picks);
  const sources = new Map(
    nodes.filter((n) => n.compatible).map((n) => [n.source_id, n.source]),
  );
  const unbound = [...needs.values()].some((n) => !n.choice);
  const result = usage(mapped, nodes);
  const next = current
    ? appendGroups(
        current,
        mapped,
        mapped.groups.map((g) => g.id),
      )
    : mapped;
  const added = next.groups.slice(current?.groups.length ?? 0);
  const missing = new Set(result.missing);
  const groupNames = new Map(
    mapped.groups.map((g, i) => [g.id, added[i].name]),
  );
  const problems =
    next.groups.length > 100 || next.rules.length > 2000
      ? "reuse.limit"
      : !recipeTemplateSchema.shape.groups.safeParse(next.groups).success
        ? "reuse.invalid"
        : planIssue(next, target, nodes);
  const final = next.rules.at(-1)?.policy;
  const upstreamNames = (source: string) => {
    const list = nodes.filter((n) => n.source_id === source && n.compatible);
    const index = list[0]?.upstream;
    return index
      ? [...index.groups.keys()]
      : [...new Set(list.flatMap((n) => n.upstream_groups ?? []))];
  };
  const invalidUpstream = [...upstream.values()].some(
    (u) => !upstreamNames(u.source).includes(u.choice),
  );
  const auto =
    needs.size > 0 &&
    !adjust &&
    !unbound &&
    !invalidUpstream &&
    !missing.size &&
    picks.size === 0;
  return (
    <div className="grid min-w-0 gap-3 text-sm">
      <div className="grid gap-1 rounded-lg bg-muted/60 p-3">
        {mapped.groups.map((g) => (
          <div
            className="flex flex-wrap items-center justify-between gap-1"
            key={g.id}
          >
            <span className="font-medium [overflow-wrap:anywhere]">
              {groupNames.get(g.id)}
            </span>
            <span className="text-xs text-muted-foreground">
              {t("composer." + g.type)} ·{" "}
              {t("copyFlow.hits", {
                n: formatNumber(result.groups.get(g.id)?.size ?? 0),
              })}
            </span>
          </div>
        ))}
        <p className="text-xs leading-5 text-muted-foreground">
          {current
            ? t("copyFlow.keep")
            : t("copyFlow.wholeHint", {
                n: formatNumber(next.rules.length),
                outlet:
                  final?.kind === "group"
                    ? groupNames.get(final.id)
                    : final?.kind === "builtin"
                      ? final.name
                      : t("composer.fixed"),
              })}
        </p>
      </div>
      {auto && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
          <div className="min-w-0 flex-1 space-y-1 text-xs">
            <strong>{t("copyFlow.matched")}</strong>
            {[...needs].map(([key, need]) => (
              <div
                key={key}
                className="text-muted-foreground [overflow-wrap:anywhere]"
              >
                {[sources.get(need.choice), ...need.upstream]
                  .filter(Boolean)
                  .join(" / ")}
              </div>
            ))}
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setAdjust(true)}
          >
            {t("copyFlow.adjust")}
          </Button>
        </div>
      )}
      {!auto && !!needs.size && (
        <div className="grid max-h-[34dvh] gap-2 overflow-auto">
          {[...needs].map(([key, need], i) => {
            const label =
              need.type === "node"
                ? t("copyFlow.fixed", { n: i + 1 })
                : need.alias &&
                    !sourceSlot.test(need.alias) &&
                    !nodeSlot.test(need.alias)
                  ? t("copyFlow.forAlias", { alias: need.alias })
                  : t("copyFlow.source", { n: i + 1 });
            return (
              <div
                key={key}
                className="grid min-w-0 gap-1.5 rounded-lg border p-2.5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-1">
                  <span className="font-medium [overflow-wrap:anywhere]">
                    {label}
                  </span>
                  <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    {[...need.groups].join(" / ")}
                  </span>
                </div>
                {!!need.upstream.size && (
                  <span className="break-words text-xs text-muted-foreground">
                    {[...need.upstream].join(" · ")}
                  </span>
                )}
                {need.type === "node" ? (
                  <FixedNodeField
                    label={label}
                    nodes={nodes}
                    value={need.choice}
                    onChange={(v) => pick(key, v)}
                  />
                ) : (
                  <SelectField
                    aria-label={label}
                    value={need.choice || "-"}
                    onChange={(e) => pick(key, e.target.value)}
                  >
                    <option value="-" disabled>
                      {t("composer.chooseSource")}
                    </option>
                    {[...sources].map(([id, name]) => (
                      <option value={id} key={id}>
                        {name}
                      </option>
                    ))}
                  </SelectField>
                )}
                {[...need.upstream].map((name) => {
                  const k = JSON.stringify([key, need.choice, name]);
                  const u = upstream.get(k);
                  if (!u) return null;
                  const names = upstreamNames(u.source);
                  if (names.includes(name)) return null;
                  return (
                    <div key={k} className="grid gap-1">
                      <span
                        className={
                          names.includes(u.choice)
                            ? "text-xs"
                            : "text-xs text-destructive"
                        }
                      >
                        {t(
                          names.includes(u.choice)
                            ? "copyFlow.remap"
                            : names.length
                              ? "copyFlow.upstream"
                              : "copyFlow.noUpstream",
                          { name },
                        )}
                      </span>
                      {!!names.length && (
                        <SelectField
                          aria-label={t("copyFlow.remap", { name })}
                          value={names.includes(u.choice) ? u.choice : "-"}
                          onChange={(e) => pick(k, e.target.value)}
                        >
                          <option disabled value="-">
                            {t("copyFlow.remap", { name })}
                          </option>
                          {names.map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </SelectField>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
      {unbound ? (
        <p className="text-xs text-muted-foreground">{t("copyFlow.need")}</p>
      ) : (
        !!missing.size && (
          <p role="alert">
            {t("composer.needs", { names: [...missing].join(" / ") })}
          </p>
        )
      )}
      {!!result.restricted.size && (
        <p role="status">
          {t("composer.reject", { names: [...result.restricted].join(" / ") })}
        </p>
      )}
      {problems && <p role="alert">{t(problems)}</p>}
      {!unbound &&
        !missing.size &&
        !problems &&
        !invalidUpstream &&
        preview?.(mapped)}
      <Button
        type="button"
        disabled={
          !!problems ||
          !!missing.size ||
          unbound ||
          invalidUpstream ||
          !nodes.length
        }
        onClick={() => onUse(next)}
      >
        {t(current ? "reuse.addGroups" : "copyFlow.copy")}
      </Button>
    </div>
  );
}
