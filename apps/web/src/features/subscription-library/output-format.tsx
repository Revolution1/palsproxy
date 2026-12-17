import { Braces, Globe, Link2 } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import {
  subscriptionTargetSchema,
  nodeListTargetSchema,
  isNodeListTarget,
  type SubscriptionTarget,
} from "@palsproxy/contracts";
import { HelpTip } from "../../components/help-tip";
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

function FormatIcon({ target }: { target: SubscriptionTarget }) {
  if (target === "auto") return <Globe size={18} aria-hidden />;
  if (target === "uri") return <Link2 size={18} aria-hidden />;
  if (target === "json") return <Braces size={18} aria-hidden />;
  return (
    <img
      src={`/client-icons/${target}.png`}
      width={20}
      height={20}
      className="size-5 shrink-0 rounded-[22%]"
      alt=""
    />
  );
}

export function OutputFormat({
  value,
  onChange,
  disabled,
  compact,
  inline,
}: {
  value: SubscriptionTarget;
  onChange: (value: SubscriptionTarget) => void;
  disabled?: boolean;
  compact?: boolean;
  inline?: boolean;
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
    <SelectItem
      key={target}
      value={target}
      textValue={outputLabel(target, autoLabel)}
    >
      <span className="flex items-center gap-2.5 whitespace-nowrap py-1.5">
        <FormatIcon target={target} />
        {target === "clash-meta" ? (
          <span className="grid leading-5">
            Mihomo
            <span className="text-xs text-muted-foreground">Clash Verge Rev · Clash Meta</span>
          </span>
        ) : outputLabel(target, autoLabel)}
      </span>
    </SelectItem>
  );
  return (
    <div
      className={
        inline
          ? "subscription-format"
          : compact
            ? "flex min-w-0 items-center gap-2"
            : "grid min-w-0 grid-cols-1 gap-1.5"
      }
    >
      <div className={inline ? "flex items-center gap-1" : "contents"}>
        <Label
          htmlFor={id}
          className={compact ? "format-label text-muted-foreground" : undefined}
        >
          {t("configurationPreview.outputFormat")}
        </Label>
        {inline && hint && (
          <HelpTip label={t("configurationPreview.outputFormat")}>
            {t("configurationPreview." + hint)}
          </HelpTip>
        )}
      </div>
      <Select
        value={value}
        disabled={disabled}
        onValueChange={(next) => onChange(subscriptionTargetSchema.parse(next))}
      >
        <SelectTrigger
          id={id}
          aria-describedby={
            !compact && !inline && hint ? id + "-hint" : undefined
          }
          className={
            inline
              ? "min-w-0 w-full"
              : compact
                ? "min-w-0 w-full sm:w-52"
                : "min-h-11 w-full min-w-0 max-w-full sm:w-52"
          }
        >
          <SelectValue>
            <span className="flex items-center gap-2">
              <FormatIcon target={value} />
              <span className="truncate">{outputLabel(value, autoLabel)}</span>
            </span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent
          position="popper"
          align="start"
          className="w-80 min-w-0 max-w-[calc(100vw-1.5rem)] max-h-[min(48rem,var(--radix-select-content-available-height))]"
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
      {!compact && !inline && hint && (
        <p id={id + "-hint"} className="text-sm text-muted-foreground">
          {t("configurationPreview." + hint)}
        </p>
      )}
    </div>
  );
}
