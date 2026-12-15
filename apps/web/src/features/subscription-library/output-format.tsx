import { useId } from "react";
import { useTranslation } from "react-i18next";
import {
  subscriptionTargetSchema,
  type SubscriptionTarget,
} from "@palsproxy/contracts";
import { Label } from "../../components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select";

const labels: Record<SubscriptionTarget, string> = {
  "clash-meta": "Clash Verge Rev · Mihomo (Clash Meta)",
  "sing-box": "sing-box",
  surge: "Surge",
};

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
  return (
    <div
      className={
        compact ? "flex min-w-0 items-center gap-2" : "grid min-w-0 grid-cols-1 gap-1.5"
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
          aria-describedby={
            !compact && value === "clash-meta" ? id + "-hint" : undefined
          }
          className={compact ? "w-full sm:w-32" : "min-h-11 w-full min-w-0 max-w-full sm:w-fit *:data-[slot=select-value]:truncate"}
        >
          <SelectValue>
            {compact && value === "clash-meta" ? "Mihomo" : undefined}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {subscriptionTargetSchema.options.map((target) => (
            <SelectItem key={target} value={target}>
              {labels[target]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {!compact && value === "clash-meta" && (
        <p id={id + "-hint"} className="text-sm text-muted-foreground">
          {t("configurationPreview.clashFormatHint")}
        </p>
      )}
    </div>
  );
}
