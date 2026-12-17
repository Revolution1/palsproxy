import { groupSummary } from "./group-settings";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  recipeVersionContentSchema,
  type z,
  recipeTemplateSchema,
} from "@palsproxy/contracts";
import { formatRuleYaml } from "@palsproxy/subscriptions/rule-yaml";
import { groupIssue } from "@palsproxy/subscriptions/clash-template";
import { parseTemplateSource } from "@palsproxy/subscriptions/template-source";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../../components/ui/dialog";
import { SelectField } from "../../components/fields";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { useMemberLabel } from "./group-editor";
import { upgradePlan, type Choices } from "./upgrade-plan";
import type { Plan, Candidate } from "./local-routing";

export function UpgradeDialog({
  id,
  version,
  current,
  base,
  previous,
  local,
  nodes,
  onUse,
  close,
}: {
  id: string;
  version: number;
  current: number;
  base: Plan;
  previous: Extract<
    z.infer<typeof recipeVersionContentSchema>["bundle"]["payload"],
    { kind: "template" }
  >;
  local: Plan;
  nodes: Candidate[];
  onUse: (merged: Plan, next: Plan, resetParams: boolean) => void;
  close: () => void;
}) {
  const { t } = useTranslation();
  const [choices, setChoices] = useState<Choices>({});
  const query = useCircleQuery(
    "/recipes/" + id + "/versions/" + version,
    recipeVersionContentSchema,
  );
  const payload = query.data?.bundle.payload;
  const parsed =
    payload?.kind === "template" && !query.isError
      ? recipeTemplateSchema.safeParse(parseTemplateSource(payload))
      : undefined;
  const next = parsed?.success ? parsed.data : undefined;
  const original = recipeTemplateSchema.parse(parseTemplateSource(previous));
  const resetParams =
    JSON.stringify(previous.parameterDefinitions ?? {}) !==
    JSON.stringify(payload?.parameterDefinitions ?? {});
  const settingsChanged =
    next && JSON.stringify(original.base) !== JSON.stringify(next.base);
  const bindingsChanged =
    JSON.stringify(original.parameter_bindings ?? {}) !==
    JSON.stringify(next?.parameter_bindings ?? {});
  const diff = next && upgradePlan(base, local, next, choices);
  const issue =
    diff &&
    (groupIssue(diff.plan) ??
      (!recipeTemplateSchema.shape.groups.safeParse(diff.plan.groups).success
        ? "limit"
        : undefined));
  const here = useMemberLabel(local.groups, nodes);
  const there = useMemberLabel(next?.groups ?? [], nodes);
  function describe(key: string, plan: Plan, label: typeof here) {
    if (key === "rules") return formatRuleYaml(plan.rules, plan.groups);
    const g = plan.groups.find((g) => g.id === key.slice(6));
    return g
      ? g.name +
          " · " +
          [t("composer." + g.type), groupSummary(g, t)].filter(Boolean).join(" · ") +
          "\n" +
          g.members.map(label).join(" → ")
      : t("upgrade.absent");
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="max-h-[88dvh] overflow-auto sm:max-w-2xl [&>*]:min-w-0">
        <DialogTitle>
          {t("upgrade.title", { from: current, to: version })}
        </DialogTitle>
        <DialogDescription>{t("upgrade.hint")}</DialogDescription>
        <QueryView query={query}>
          {query.data && !next && <p role="alert">{t("plans.draftOnly")}</p>}
          {next && diff && (
            <>
              <p className="text-sm">
                {t("upgrade.summary", {
                  changed:
                    diff.changed.length +
                    Number(settingsChanged) +
                    Number(resetParams || bindingsChanged),
                  kept: diff.retained.length,
                })}
              </p>
              {resetParams && <p role="status">{t("upgrade.params")}</p>}
              {bindingsChanged && <p>{t("upgrade.bindings")}</p>}
              {settingsChanged && (
                <p className="text-sm">
                  {t("clashFile.base")} {JSON.stringify(original.base)} →{" "}
                  {JSON.stringify(next.base)}
                </p>
              )}
              {diff.conflicts.length > 0 && (
                <p className="text-sm font-medium" role="status">
                  {t("upgrade.conflicts")}
                </p>
              )}
              <div className="grid min-w-0 gap-3">
                {[
                  ...new Set([
                    ...diff.conflicts,
                    ...diff.changed,
                    ...diff.retained,
                  ]),
                ].map((key) => {
                  const title =
                    key === "rules"
                      ? t("upgrade.rules")
                      : ([local, base, next]
                          .flatMap((p) => p.groups)
                          .find((g) => g.id === key.slice(6))?.name ?? key);
                  const conflict = diff.conflicts.includes(key);
                  return (
                    <div
                      key={key}
                      className="grid min-w-0 gap-2 rounded-md border p-3 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="break-all">{title}</strong>
                        {conflict ? (
                          <SelectField
                            aria-label={t("upgrade.choose", { name: title })}
                            value={choices[key] ?? "-"}
                            onChange={(e) =>
                              setChoices({
                                ...choices,
                                [key]: e.target.value as "local" | "next",
                              })
                            }
                          >
                            <option disabled value="-">
                              {t("upgrade.pick")}
                            </option>
                            <option value="local">{t("upgrade.keep")}</option>
                            <option value="next">{t("upgrade.take")}</option>
                          </SelectField>
                        ) : (
                          <span className="text-muted-foreground">
                            {t(
                              diff.retained.includes(key)
                                ? "upgrade.keep"
                                : "upgrade.take",
                            )}
                          </span>
                        )}
                      </div>
                      <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                        {[
                          describe(key, local, here),
                          describe(key, next, there),
                        ].map((text, i) => (
                          <div key={i} className="min-w-0">
                            <p className="text-xs text-muted-foreground">
                              {t(i ? "upgrade.new" : "upgrade.local")}
                            </p>
                            <pre className="max-h-36 overflow-auto whitespace-pre-wrap break-all text-xs">
                              {text}
                            </pre>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
              {issue && (
                <p role="alert">
                  {t("clashFile.errors." + issue)} {t("upgrade.fix")}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" onClick={close}>
                  {t("interaction.cancel")}
                </Button>
                <Button
                  type="button"
                  disabled={diff.unresolved || !!issue || query.isFetching}
                  onClick={() => onUse(diff.plan, next, resetParams)}
                >
                  {t("upgrade.apply")}
                </Button>
              </div>
            </>
          )}
        </QueryView>
      </DialogContent>
    </Dialog>
  );
}
