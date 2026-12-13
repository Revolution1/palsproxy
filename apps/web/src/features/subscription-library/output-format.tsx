import { useId } from "react";
import { useTranslation } from "react-i18next";
import { subscriptionTargetSchema, type SubscriptionTarget } from "@palsproxy/contracts";
import { Label } from "../../components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../components/ui/select";

const labels: Record<SubscriptionTarget, string> = {
  "clash-meta": "Clash Verge Rev · Mihomo (Clash Meta)",
  "sing-box": "sing-box",
  surge: "Surge",
};

export function OutputFormat({ value, onChange, disabled }: {
  value: SubscriptionTarget;
  onChange: (value: SubscriptionTarget) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div className="grid min-w-0 gap-1.5">
      <Label htmlFor={id}>{t("configurationPreview.outputFormat")}</Label>
      <Select value={value} disabled={disabled} onValueChange={(next) => onChange(subscriptionTargetSchema.parse(next))}>
        <SelectTrigger id={id} aria-describedby={value === "clash-meta" ? id + "-hint" : undefined} className="min-h-11 w-full sm:w-fit">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {subscriptionTargetSchema.options.map((target) => (
            <SelectItem key={target} value={target}>{labels[target]}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {value === "clash-meta" && (
        <p id={id + "-hint"} className="text-sm text-muted-foreground">
          {t("configurationPreview.clashFormatHint")}
        </p>
      )}
    </div>
  );
}
