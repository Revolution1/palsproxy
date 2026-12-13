import { sourceRegion } from "@palsproxy/subscriptions/selection";
import { sourceProtocolNames } from "@palsproxy/contracts";
import { sourceProtocolLabels } from "../../lib/protocols";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { NodeSelector, Source } from "@palsproxy/contracts";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { CheckField } from "../../components/fields";
import { HelpTip } from "../../components/help-tip";

type Rules = Extract<NodeSelector, { mode: "rules" }>;

export function SelectionRules({
  value,
  onChange,
  disabled,
  nodes,
}: {
  value: Rules;
  onChange: (value: Rules) => void;
  disabled: boolean;
  nodes: Source["nodes"];
}) {
  const { t } = useTranslation();
  const id = useId();
  const groups = [
    {
      field: "regions" as const,
      title: "nodeMetadata.regions",
      choices: nodes.flatMap((node) => sourceRegion(node).region ?? []),
    },
    {
      field: "tags" as const,
      title: "nodeMetadata.tagRules",
      choices: nodes.flatMap((node) => node.metadata?.tags ?? []),
    },
  ];
  return (
    <div className="grid gap-3 rounded-lg bg-muted/40 p-3">
      <div className="flex items-start gap-2">
        <p className="text-sm text-muted-foreground">
          {t("subscriptionRules.hint")}
        </p>
        <HelpTip label={t("subscriptionRules.title")}>
          {t("subscriptionRules.details")}
        </HelpTip>
      </div>
      <div className="grid gap-2">
        <Label htmlFor={id}>{t("subscriptionRules.name")}</Label>
        <Input
          id={id}
          maxLength={80}
          disabled={disabled}
          value={value.name_contains}
          onChange={(event) =>
            onChange({ ...value, name_contains: event.target.value })
          }
        />
      </div>
      <fieldset className="grid gap-2" disabled={disabled}>
        <legend className="mb-2 text-sm font-medium">
          {t("subscriptionRules.protocols")}
        </legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {sourceProtocolNames.map((protocol) => (
            <Label
              key={protocol}
              className="checkbox-label min-h-9 items-center gap-2"
            >
              <CheckField
                disabled={disabled}
                checked={value.protocols.includes(protocol)}
                onChange={(event) =>
                  onChange({
                    ...value,
                    protocols: event.target.checked
                      ? [...value.protocols, protocol]
                      : value.protocols.filter((p) => p !== protocol),
                  })
                }
              />
              {sourceProtocolLabels[protocol]}
            </Label>
          ))}
        </div>
      </fieldset>
      <p className="text-sm text-muted-foreground">
        {t("nodeMetadata.ruleHint")}
      </p>
      {groups.map(({ field, title, choices }) => {
        const selected = value[field] ?? [];
        const options = [...new Set([...choices, ...selected])].sort();
        return (
          <fieldset key={field} disabled={disabled} className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">{t(title)}</legend>
            {options.length ? (
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {options.map((option) => (
                  <Label
                    key={option}
                    className="checkbox-label min-h-9 items-center gap-2"
                  >
                    <CheckField
                      disabled={disabled}
                      checked={selected.includes(option)}
                      onChange={(event) =>
                        onChange({
                          ...value,
                          [field]: event.target.checked
                            ? [...selected, option]
                            : selected.filter((item) => item !== option),
                        })
                      }
                    />
                    {option}
                  </Label>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("nodeMetadata.noLabels")}
              </p>
            )}
          </fieldset>
        );
      })}
    </div>
  );
}
