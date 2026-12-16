import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { SubscriptionTarget } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { SelectField } from "../../components/fields";
import { regionPlan, presets, appendGroups, type Preset } from "./plan-reuse";
import { simplePlan, type Plan, type Candidate } from "./local-routing";

export function PresetPicker({
  target,
  nodes,
  disabled,
  onUse,
  current,
  onReuse,
  initial,
}: {
  target: SubscriptionTarget;
  nodes: Candidate[];
  disabled: boolean;
  onUse: (plan?: Plan) => void;
  initial?: Preset;
  current?: Plan;
  onReuse?: (p: Plan) => void;
}) {
  const { t } = useTranslation();
  const [backup, setBackup] = useState(initial === "backup");
  const [action, setAction] = useState("add");
  const [region, setRegion] = useState(initial === "region");
  const [primary, setPrimary] = useState("");
  const [secondary, setSecondary] = useState("");
  const available = nodes.filter((n) => n.compatible);
  const name = t("composer.daily");
  const regions = regionPlan(available, name, t("reuse.other"), target);
  const unknown = available.filter((n) => !n.region);
  const reason =
    target === "sing-box"
      ? "composer.incompatible"
      : available.length < 2
        ? "reuse.two"
        : undefined;
  return (
    <div className="grid min-w-0 gap-2">
      {presets.map((p) => {
        const selected = p === initial;
        const impossible =
          p === "backup"
            ? reason
            : p === "region" && regions.groups.length > 100
              ? "reuse.limit"
              : p === "region" && !available.length
                ? "composer.needNodes"
                : undefined;
        return (
          <div key={p} className="grid min-w-0 gap-2">
            <Button
              type="button"
              disabled={disabled || !!impossible}
              variant={
                selected || (p === "backup" && backup) ? "secondary" : "outline"
              }
              className="h-auto w-full flex-col items-start gap-1 whitespace-normal py-2 text-left"
              onClick={() => {
                if (p === "backup") {
                  setRegion(false);
                  return setBackup(!backup);
                }
                if (p === "region" && current && onReuse) {
                  setBackup(false);
                  return setRegion(!region);
                }
                onUse(
                  p === "simple"
                    ? simplePlan(name, target)
                    : p === "region"
                      ? regions
                      : undefined,
                );
              }}
            >
              <span>
                {p === "simple"
                  ? t("composer.simple")
                  : p === "smart"
                    ? t("routing.title") + " · " + t("routing.official")
                    : t("reuse." + p)}
              </span>
              <span className="text-xs font-normal text-muted-foreground">
                {impossible
                  ? t(impossible)
                  : !available.length
                    ? t("composer.needNodes")
                    : p === "region"
                      ? regions.groups
                          .slice(1)
                          .map((g) => g.name)
                          .join(" · ")
                      : p === "simple"
                        ? t("composer.ready")
                        : t("reuse." + p + "Info")}
              </span>
            </Button>
            {p === "region" && !!unknown.length && (
              <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                {t("reuse.unknown", {
                  count: unknown.length,
                  names: unknown
                    .slice(0, 3)
                    .map((n) => n.name)
                    .join(", "),
                })}
              </p>
            )}
            {p === "region" && region && current && onReuse && !impossible && (
              <div className="grid gap-2 rounded-md border p-3">
                <Button
                  type="button"
                  disabled={
                    disabled ||
                    regions.groups.length - 1 + current.groups.length > 100
                  }
                  onClick={() =>
                    onReuse(
                      appendGroups(
                        current,
                        regions,
                        regions.groups.slice(1).map((g) => g.id),
                      ),
                    )
                  }
                >
                  {t("reuse.addRegions")}
                </Button>
                <Button
                  type="button"
                  disabled={disabled}
                  variant="outline"
                  onClick={() => onUse(regions)}
                >
                  {t("reuse.replaceAll")}
                </Button>
              </div>
            )}
            {p === "backup" && backup && !reason && (
              <div className="grid gap-2 rounded-md border p-3">
                {current && onReuse && (
                  <SelectField
                    aria-label={t("reuse.backupAction")}
                    value={action}
                    onChange={(e) => setAction(e.target.value)}
                  >
                    <option value="add" disabled={current.groups.length >= 100}>
                      {t("reuse.keep")}
                    </option>
                    {current.groups.map((g) => (
                      <option key={g.id} value={"#" + g.id}>
                        {t("reuse.replaceGroup", { name: g.name })}
                      </option>
                    ))}
                    <option value="replace">{t("reuse.replaceAll")}</option>
                  </SelectField>
                )}
                {(["primary", "secondary"] as const).map((key, i) => (
                  <div
                    key={key}
                    className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2"
                  >
                    <span className="text-xs text-muted-foreground">
                      {t("reuse." + key)}
                    </span>
                    <SelectField
                      aria-label={t("reuse." + key)}
                      value={(i ? secondary : primary) || "none"}
                      onChange={(e) =>
                        (i ? setSecondary : setPrimary)(e.target.value)
                      }
                    >
                      <option value="none" disabled>
                        {t("reuse." + key)}
                      </option>
                      {available.map((n) => (
                        <option
                          key={n.ref}
                          value={n.ref}
                          disabled={n.ref === (i ? primary : secondary)}
                        >
                          {n.name + " · " + n.source}
                        </option>
                      ))}
                    </SelectField>
                  </div>
                ))}
                <Button
                  type="button"
                  disabled={
                    disabled ||
                    (action === "add" &&
                      !!current &&
                      current.groups.length >= 100) ||
                    !primary ||
                    !secondary ||
                    primary === secondary ||
                    ![primary, secondary].every((ref) =>
                      available.some((n) => n.ref === ref),
                    )
                  }
                  onClick={() => {
                    const plan = simplePlan(t("reuse.backup"), target);
                    plan.groups[0].type = "fallback";
                    plan.groups[0].members = [primary, secondary].map(
                      (ref) => ({ kind: "node", ref }),
                    );
                    if (!current || !onReuse || action === "replace")
                      return onUse(plan);
                    if (action === "add")
                      return onReuse(appendGroups(current, plan, ["daily"]));
                    onReuse({
                      ...current,
                      groups: current.groups.map((g) =>
                        "#" + g.id === action
                          ? {
                              ...g,
                              type: "fallback",
                              members: plan.groups[0].members,
                            }
                          : g,
                      ),
                    });
                  }}
                >
                  {t(
                    current && action !== "replace"
                      ? "reuse.applyBackup"
                      : "composer.use",
                  )}
                </Button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
