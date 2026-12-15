import { useId } from "react";
import { useTranslation } from "react-i18next";
import {
  subscriptionTargetSchema,
  nodeListTargetSchema,
  isNodeListTarget,
  type SubscriptionTarget,
} from "@palsproxy/contracts";
import { Label } from "../../components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectGroup,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select";

const labels: Record<Exclude<SubscriptionTarget, "auto">, string> = {
  stash: "Stash",
  egern: "Egern",
  surfboard: "Surfboard",
  "surge-mac": "Surge (macOS)",
  loon: "Loon",
  shadowrocket: "Shadowrocket",
  "quantumult-x": "Quantumult X",
  v2ray: "V2Ray",
  uri: "URI",
  json: "JSON",
  "clash-meta": "Clash Verge Rev · Mihomo (Clash Meta)",
  "sing-box": "sing-box",
  surge: "Surge",
};

export function outputLabel(
  target: SubscriptionTarget,
  autoLabel: string,
  compact = true,
) {
  if (target === "auto") return autoLabel;
  return compact && target === "clash-meta" ? "Mihomo" : labels[target];
}

export function OutputFormat({
  value,
  onChange,
  disabled,
  compact,
}: {
  value: SubscriptionTarget;
  onChange: (value: SubscriptionTarget) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  const autoLabel = t("configurationPreview.auto");
  const hint =
    value === "auto"
      ? "autoHint"
      : value === "clash-meta"
        ? "clashFormatHint"
        : isNodeListTarget(value)
          ? "listHint"
          : null;
  const option = (target: SubscriptionTarget) => (
    <SelectItem key={target} value={target}>
      {outputLabel(target, autoLabel, false)}
    </SelectItem>
  );
  return (
    <div
      className={
        compact
          ? "flex min-w-0 items-center gap-2"
          : "grid min-w-0 grid-cols-1 gap-1.5"
      }
    >
      <Label
        htmlFor={id}
        className={compact ? "format-label text-muted-foreground" : undefined}
      >
        {t("configurationPreview.outputFormat")}
      </Label>
      <Select
        value={value}
        disabled={disabled}
        onValueChange={(next) => onChange(subscriptionTargetSchema.parse(next))}
      >
        <SelectTrigger
          id={id}
          aria-describedby={!compact && hint ? id + "-hint" : undefined}
          className={
            compact
              ? "min-w-0 w-full sm:w-40 *:data-[slot=select-value]:truncate"
              : "min-h-11 w-full min-w-0 max-w-full sm:w-fit *:data-[slot=select-value]:truncate"
          }
        >
          <SelectValue>{outputLabel(value, autoLabel, compact)}</SelectValue>
        </SelectTrigger>
        <SelectContent
          position="popper"
          align="start"
          className="max-w-[calc(100vw-2rem)]"
        >
          {option("auto")}
          <SelectSeparator />
          <SelectGroup>
            <SelectLabel>{t("configurationPreview.profiles")}</SelectLabel>
            {subscriptionTargetSchema.options
              .filter((target) => !isNodeListTarget(target))
              .map(option)}
          </SelectGroup>
          <SelectSeparator />
          <SelectGroup>
            <SelectLabel>{t("configurationPreview.lists")}</SelectLabel>
            {nodeListTargetSchema.options.map(option)}
          </SelectGroup>
        </SelectContent>
      </Select>
      {!compact && hint && (
        <p id={id + "-hint"} className="text-sm text-muted-foreground">
          {t("configurationPreview." + hint)}
        </p>
      )}
    </div>
  );
}
