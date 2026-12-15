import type { Source } from "@palsproxy/contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { OutputInputs } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { HelpTip } from "../../components/help-tip";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";

export function OutputAliases({
  input,
  nodes,
  nodeLabel,
  disabled,
  onChange,
}: {
  input: OutputInputs[number];
  nodes: Source["nodes"];
  nodeLabel: (node: Source["nodes"][number]) => string;
  disabled: boolean;
  onChange: (input: OutputInputs[number]) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(
    Object.keys(input.output_aliases ?? {}).length > 0,
  );
  const update = (id: string, name: string) => {
    const aliases = { ...input.output_aliases };
    if (name.trim()) aliases[id] = name;
    else delete aliases[id];
    const { output_aliases: previous, ...rest } = input;
    onChange(
      Object.keys(aliases).length ? { ...rest, output_aliases: aliases } : rest,
    );
  };
  const missing = Object.keys(input.output_aliases ?? {}).filter(
    (id) => !nodes.some((node) => node.id === id),
  );
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="grid gap-3">
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="justify-start"
          disabled={disabled}
        >
          {t("subscriptionAliases.title")}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="grid gap-4">
        <div className="flex items-start gap-2 text-sm text-muted-foreground">
          <p>{t("subscriptionAliases.summary")}</p>
          <HelpTip label={t("subscriptionAliases.title")}>
            {t("subscriptionAliases.hint")}
          </HelpTip>
        </div>
        {nodes.map((node) => (
          <div
            key={node.id}
            className="grid min-w-0 gap-2 sm:grid-cols-2 sm:items-center"
          >
            <Label
              htmlFor={`alias-${input.source_id}-${node.id}`}
              className="min-w-0 break-words"
            >
              {t("subscriptionAliases.label", { name: node.name })}
              <span className="ml-2 text-muted-foreground">
                {nodeLabel(node)}
              </span>
            </Label>
            <Input
              id={`alias-${input.source_id}-${node.id}`}
              value={input.output_aliases?.[node.id] ?? ""}
              placeholder={node.name}
              maxLength={80}
              disabled={disabled}
              onChange={(event) => update(node.id, event.target.value)}
            />
          </div>
        ))}
        {missing.length > 0 && (
          <div className="grid gap-2">
            <p className="text-sm text-muted-foreground">
              {t("subscriptionAliases.missing", { count: missing.length })}
            </p>
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              onClick={() => {
                const aliases = { ...input.output_aliases };
                for (const id of missing) delete aliases[id];
                const { output_aliases: previous, ...rest } = input;
                onChange(
                  Object.keys(aliases).length
                    ? { ...rest, output_aliases: aliases }
                    : rest,
                );
              }}
            >
              {t("subscriptionAliases.clearMissing")}
            </Button>
          </div>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
