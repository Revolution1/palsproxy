import { useNodeLabel } from "../source-library/use-node-label";
import { useTranslation } from "react-i18next";
import { sourceSchema, type OutputInputs } from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";
import { Label } from "../../components/ui/label";
import { Button } from "../../components/ui/button";
import { CheckField, SelectField } from "../../components/fields";
import { HelpTip } from "../../components/help-tip";
import { OutputAliases } from "./output-aliases";
import { SelectionRules } from "./selection-rules";
export function SelectedSource({
  input,
  inlineInventory,
  onChange,
  remove,
  disabled,
}: {
  inlineInventory?: boolean;
  input: OutputInputs[number];
  onChange: (input: OutputInputs[number]) => void;
  remove: () => void;
  disabled: boolean;
}) {
  const { t } = useTranslation(),
    query = useCircleQuery("/sources/" + input.source_id, sourceSchema);
  const label = useNodeLabel(query.data);
  const exclusions =
    input.selector.mode !== "fixed" && input.selector.excluded_node_ids?.length
      ? { excluded_node_ids: input.selector.excluded_node_ids }
      : {};
  return (
    <section className="rounded-lg border p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <strong>{query.data?.name ?? t("subscriptions.selectedSource")}</strong>
        <Button
          type="button"
          variant="ghost"
          onClick={remove}
          disabled={disabled}
        >
          {t("subscriptions.remove")}
        </Button>
      </div>
      <QueryView query={query}>
        <div className="flex items-center gap-2">
          <Label className="checkbox-label items-center gap-2">
            <CheckField
              checked={input.required}
              onChange={(e) =>
                onChange({ ...input, required: e.target.checked })
              }
              disabled={disabled}
            />
            {t("subscriptions.required")}
          </Label>
          <HelpTip label={t("subscriptions.required")}>
            {t("subscriptions.requiredHint")}
          </HelpTip>
        </div>
        <SelectField
          aria-label={t("subscriptions.selection")}
          value={input.selector.mode}
          disabled={disabled}
          onChange={(e) =>
            onChange({
              ...input,
              selector:
                e.target.value === "all"
                  ? { mode: "all", ...exclusions }
                  : e.target.value === "rules"
                    ? {
                        mode: "rules",
                        name_contains: "",
                        protocols: [],
                        ...exclusions,
                      }
                    : { mode: "fixed", node_ids: [] },
            })
          }
        >
          <option value="all">{t("subscriptions.followAll")}</option>
          <option value="rules">{t("subscriptionRules.title")}</option>
          <option value="fixed">{t("subscriptions.fixed")}</option>
        </SelectField>
        {input.selector.mode === "rules" && (
          <SelectionRules
            nodes={query.data?.nodes ?? []}
            value={input.selector}
            disabled={disabled}
            onChange={(selector) => onChange({ ...input, selector })}
          />
        )}
        {input.selector.mode === "fixed" && (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <p className="text-sm text-muted-foreground sm:col-span-2 lg:col-span-3">
              {t("subscriptions.fixedHint")}
            </p>
            {!inlineInventory &&
              query.data?.nodes.map((node) => (
                <Label
                  key={node.id}
                  className="checkbox-label min-h-[44px] min-w-0 gap-2 items-center sm:min-h-8"
                >
                  <CheckField
                    disabled={disabled}
                    checked={
                      input.selector.mode === "fixed" &&
                      input.selector.node_ids.includes(node.id)
                    }
                    onChange={(e) => {
                      if (input.selector.mode === "fixed")
                        onChange({
                          ...input,
                          selector: {
                            mode: "fixed",
                            node_ids: e.target.checked
                              ? [...input.selector.node_ids, node.id]
                              : input.selector.node_ids.filter(
                                  (id) => id !== node.id,
                                ),
                          },
                        });
                    }}
                  />
                  <span className="min-w-0 break-words">{node.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {label(node)}
                  </span>
                </Label>
              ))}
            {input.selector.node_ids.some(
              (id) => !query.data?.nodes.some((n) => n.id === id),
            ) && <p role="alert">{t("subscriptions.missingNodes")}</p>}
          </div>
        )}
        {!inlineInventory && (
          <OutputAliases
            nodeLabel={label}
            input={input}
            nodes={query.data?.nodes ?? []}
            disabled={disabled}
            onChange={onChange}
          />
        )}
      </QueryView>
    </section>
  );
}
