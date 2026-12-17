import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { ClientDns } from "@palsproxy/contracts";
import { advancedDns, dnsForConditions } from "./dns-model";
import { Pick } from "./dns-fields";
import type { Rule } from "./local-routing";
export function useDnsLink(dns: ClientDns | undefined, conditions: Rule[]) {
  const { t } = useTranslation();
  const [id, set] = useState("-");
  const p = advancedDns(dns);
  const { added, profile } = dnsForConditions(
    p,
    conditions,
    id === "-" ? p.default : id,
  );
  const enabled = !!added.length && id !== "-";
  const active = conditions.some(
    (c) =>
      c.type === "DOMAIN" ||
      c.type === "DOMAIN-SUFFIX" ||
      (c.type === "RULE-SET" && c.value === "gfwlist"),
  );
  return {
    dns: enabled ? profile : undefined,
    invalid: enabled && !profile,
    control: active && (
      <div className="grid gap-1">
        {added.length > 0 && (
          <Pick
            title={t("dnsUI.link")}
            value={id}
            options={[["-", t("dnsUI.noLink")], ...Object.keys(p.servers)]}
            onChange={set}
          />
        )}
        <p className="text-xs text-muted-foreground">
          {t(
            !added.length
              ? "dnsUI.skipLink"
              : !enabled
                ? "dnsUI.linkHint"
                : !profile
                  ? "dnsUI.ruleError"
                  : "dnsUI.newLinked",
            { n: added.length, default: p.default },
          )}
        </p>
      </div>
    ),
  };
}
