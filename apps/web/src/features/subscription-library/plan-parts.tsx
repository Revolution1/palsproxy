import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Label } from "../../components/ui/label";
import { Button } from "../../components/ui/button";
import { SelectField, CheckField } from "../../components/fields";
import { CopyReview } from "./copy-review";
import { withDependencies, reuseRules } from "./plan-reuse";
import { useMemberLabel } from "./group-editor";
import { planIssue, type Candidate, type Plan } from "./local-routing";

export function PlanParts({
  onlyGroups = false,
  current,
  from,
  nodes,
  onUse,
  target,
}: {
  onlyGroups?: boolean;
  current: Plan;
  from: Plan;
  nodes: Candidate[];
  onUse: (plan: Plan) => void;
  target?: Candidate["target"];
}) {
  const { t } = useTranslation();
  const [mode, setMode] = useState("groups");
  const [chosen, setChosen] = useState<string[]>(() =>
    from.groups.length === 1 ? [from.groups[0].id] : [],
  );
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
  const groups = withDependencies(from, chosen);
  const next = groupsOnly
    ? undefined
    : reuseRules(current, from, outlets, subset);
  const reason =
    next &&
    (next.rules.length > 2000 || next.groups.length > 100
      ? "reuse.limit"
      : planIssue(next, target, nodes));
  return (
    <div className="grid min-w-0 gap-3 border-t pt-3">
      {!onlyGroups && (
        <SelectField
          aria-label={t("reuse.part")}
          value={mode}
          onChange={(e) => setMode(e.target.value)}
        >
          <option value="groups">{t("reuse.groups")}</option>
          <option value="rules">{t("reuse.rules")}</option>
        </SelectField>
      )}
      {groupsOnly ? (
        <>
          <div className="grid max-h-52 gap-2 overflow-auto">
            {from.groups.map((g) => (
              <Label
                key={g.id}
                className="m-0! flex! cursor-pointer items-center gap-2 rounded-md px-2 py-2 break-words hover:bg-muted"
              >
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
              </Label>
            ))}
          </div>
          {!!groups.length && (
            <>
              {groups.length > chosen.length && (
                <p>
                  {t("copyFlow.deps", {
                    names: groups
                      .filter((g) => !chosen.includes(g.id))
                      .map((g) => g.name)
                      .join(" / "),
                  })}
                </p>
              )}
              <CopyReview
                current={current}
                from={{ groups, rules: [] }}
                nodes={nodes}
                target={target}
                onUse={onUse}
              />
            </>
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
      {!groupsOnly && (
        <Button
          type="button"
          disabled={!next || !!reason}
          onClick={() => next && onUse(next)}
        >
          {t(subset ? "reuse.addRules" : "reuse.useRules")}
        </Button>
      )}
    </div>
  );
}
