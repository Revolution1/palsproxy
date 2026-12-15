import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/button";
import { SelectField, CheckField } from "../../components/fields";
import { appendGroups, reuseRules } from "./plan-reuse";
import { useMemberLabel } from "./group-editor";
import { usage, type Candidate, type Plan } from "./local-routing";

export function PlanParts({
  current,
  from,
  nodes,
  onUse,
  singBox,
}: {
  current: Plan;
  from: Plan;
  nodes: Candidate[];
  onUse: (plan: Plan) => void;
  singBox: boolean;
}) {
  const { t } = useTranslation();
  const [mode, setMode] = useState("groups");
  const [chosen, setChosen] = useState<string[]>([]);
  const [outlets, setOutlets] = useState(new Map<string, string>());
  const [subset, setSubset] = useState("");
  const label = useMemberLabel(from.groups, nodes);
  const exits = new Map<
    string,
    { name: string; count: number; builtin: boolean }
  >();
  for (const rule of from.rules) {
    const key = JSON.stringify(rule.policy);
    const entry = exits.get(key) ?? {
      name: label(rule.policy),
      count: 0,
      builtin: rule.policy.kind === "builtin",
    };
    if (rule.type !== "MATCH") entry.count++;
    exits.set(key, entry);
  }
  const groupsOnly = mode === "groups";
  const next = groupsOnly
    ? appendGroups(current, from, chosen)
    : reuseRules(current, from, outlets, subset);
  const added = (next?.groups.length ?? 0) - current.groups.length;
  const missing =
    next && groupsOnly
      ? [
          ...usage(
            { ...next, groups: next.groups.slice(current.groups.length) },
            nodes,
          ).missing,
        ]
      : [];
  const reason =
    next &&
    (next.rules.length > 2000 || next.groups.length > 100
      ? "reuse.limit"
      : singBox && next.groups.some((g) => g.type === "fallback")
        ? "composer.incompatible"
        : singBox && next.rules.some((r) => r.type === "GEOIP")
          ? "errors.sing_box_unsupported_geoip"
          : undefined);
  return (
    <div className="grid min-w-0 gap-3 border-t pt-3">
      <SelectField
        aria-label={t("reuse.part")}
        value={mode}
        onChange={(e) => setMode(e.target.value)}
      >
        <option value="groups">{t("reuse.groups")}</option>
        <option value="rules">{t("reuse.rules")}</option>
      </SelectField>
      {groupsOnly ? (
        <>
          <div className="grid max-h-52 gap-2 overflow-auto">
            {from.groups.map((g) => (
              <label key={g.id} className="flex items-center gap-2 break-words">
                <CheckField
                  checked={chosen.includes(g.id)}
                  onChange={(v) =>
                    setChosen(
                      v.target.checked
                        ? [...chosen, g.id]
                        : chosen.filter((id) => id !== g.id),
                    )
                  }
                />
                {g.name + " · " + t("composer." + g.type)}
              </label>
            ))}
          </div>
          <p className="text-muted-foreground">
            {t("reuse.groupHint", { count: added })}
          </p>
          {!!missing.length && (
            <p>{t("composer.needs", { names: missing.join(", ") })}</p>
          )}
        </>
      ) : (
        <>
          <SelectField
            aria-label={t("reuse.range")}
            value={subset || "all"}
            onChange={(e) =>
              setSubset(e.target.value === "all" ? "" : e.target.value)
            }
          >
            <option value="all">
              {t("reuse.all", { count: from.rules.length })}
            </option>
            {[...exits]
              .filter(([, e]) => e.count)
              .map(([key, e]) => (
                <option key={key} value={key}>
                  {t("reuse.subset", { name: e.name, count: e.count })}
                </option>
              ))}
          </SelectField>
          <p className="text-muted-foreground">
            {t(subset ? "reuse.prepend" : "reuse.replaceRules")}
          </p>
          {[...exits]
            .filter(([key, e]) => !e.builtin && (!subset || key === subset))
            .map(([key, e]) => (
              <div
                key={key}
                className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-2"
              >
                <span className="break-words">{e.name} →</span>
                <SelectField
                  aria-label={t("reuse.route", { name: e.name })}
                  value={outlets.get(key) ?? "-"}
                  onChange={(ev) =>
                    setOutlets(new Map(outlets).set(key, ev.target.value))
                  }
                >
                  <option value="-" disabled>
                    {t("reuse.choose")}
                  </option>
                  {current.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </SelectField>
              </div>
            ))}
        </>
      )}
      {reason && <p role="alert">{t(reason)}</p>}
      <Button
        type="button"
        disabled={!next || !!reason || (groupsOnly && !added)}
        onClick={() => next && onUse(next)}
      >
        {t(
          groupsOnly
            ? "reuse.addGroups"
            : subset
              ? "reuse.addRules"
              : "reuse.useRules",
        )}
      </Button>
    </div>
  );
}
