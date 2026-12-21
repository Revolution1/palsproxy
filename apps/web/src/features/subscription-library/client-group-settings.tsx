import { useTranslation } from "react-i18next";
import type { ClientGroups, SubscriptionInput } from "@palsproxy/contracts";
import { Label } from "../../components/ui/label";
import { Checkbox } from "../../components/ui/checkbox";
import type { Plan, usage } from "./local-routing";

export function ClientGroupSettings({
  input,
  plan,
  result,
  onChange,
}: {
  input: SubscriptionInput;
  plan: Plan;
  result?: ReturnType<typeof usage>;
  onChange: (value: ClientGroups) => void;
}) {
  const { t } = useTranslation();
  const last = plan.rules.at(-1);
  const match = last?.type === "MATCH" ? last.policy : undefined;
  const group =
    match?.kind === "group"
      ? plan.groups.find((g) => g.id === match.id)
      : undefined;
  const custom = input.routing?.custom;
  const value = custom?.client_groups ?? {};
  const enabled = value.enabled ?? !!custom;
  const count = group && result?.groups.get(group.id)?.size;
  const manual = group?.type === "select";
  const full = plan.groups.length >= 100;
  const toggle = (key: keyof ClientGroups, checked: boolean, fixed = false) => (
    <Label className="min-h-9 cursor-pointer text-sm">
      <Checkbox
        checked={checked}
        disabled={fixed}
        onCheckedChange={(v) => onChange({ ...value, [key]: v === true })}
      />
      <span>{t("clientGroups." + key)}</span>
    </Label>
  );
  return (
    <section
      aria-label={t("clientGroups.title")}
      className="grid min-w-0 gap-1 rounded-lg border bg-muted/20 px-4 py-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <div className="font-medium">
          {toggle("enabled", !!group && enabled, !group)}
        </div>
        {group && count !== undefined && (
          <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {t("clientGroups.scope", { name: group.name, count })}
          </span>
        )}
      </div>
      <p className="pb-1 text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">
        {!group
          ? t("clientGroups.noGroup")
          : !enabled
            ? t("clientGroups.off")
            : t(manual ? "clientGroups.reuse" : "clientGroups.hint", {
                name: group.name,
              })}
        {group &&
          enabled &&
          !manual &&
          (input.target ?? "clash-meta") === "clash-meta" &&
          t("clientGroups.global")}
      </p>
      {group && enabled && (
        <div className="flex flex-wrap items-center gap-x-4 border-t pt-1 sm:gap-x-6">
          {group.type === "url-test" ? (
            <span className="text-xs text-muted-foreground">
              {t("clientGroups.hasTest")}
            </span>
          ) : (
            toggle("url_test", value.url_test !== false)
          )}
          {group.type === "fallback" ? (
            <span className="text-xs text-muted-foreground">
              {t("clientGroups.hasFallback")}
            </span>
          ) : (
            input.target !== "sing-box" &&
            toggle("fallback", value.fallback !== false)
          )}
          {toggle("by_region", !!value.by_region)}
        </div>
      )}
      {group && enabled && (full || (count !== undefined && count < 2)) && (
        <p className="text-xs text-muted-foreground">
          {t(full ? "clientGroups.full" : "clientGroups.few")}
        </p>
      )}
    </section>
  );
}
