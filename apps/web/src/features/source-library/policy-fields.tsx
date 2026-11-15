import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { DistributionPolicy } from "@palsproxy/contracts";
import { CheckField, SelectField } from "../../components/fields";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { HelpTip } from "../../components/help-tip";
import { FieldError } from "../../components/form-feedback";
import { formatNumber } from "../../i18n";

export function PolicyFields({
  value,
  onChange,
  disabled,
  invalid,
}: {
  value: DistributionPolicy;
  onChange: (value: DistributionPolicy) => void;
  disabled: boolean;
  invalid?: { max_unique_ips?: unknown; window_seconds?: unknown };
}) {
  const { t } = useTranslation(),
    id = useId();
  const periods = [
    ...new Set([
      300,
      1800,
      3600,
      21600,
      43200,
      86400,
      604800,
      value.window_seconds,
    ]),
  ].sort((a, b) => a - b);
  return (
    <div className="grid gap-4">
      <Label className="flex items-center gap-2">
        <CheckField
          aria-label={t("distribution.enabled")}
          checked={value.enabled}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, enabled: e.target.checked })}
        />
        {t("distribution.enabled")}
        <HelpTip label={t("distribution.enabled")}>
          {t("distribution.behavior")}
        </HelpTip>
      </Label>
      <div className="grid gap-2">
        <Label htmlFor={id + "max"}>{t("distribution.max")}</Label>
        <Input
          id={id + "max"}
          type="number"
          min={1}
          max={1000}
          step={1}
          value={
            Number.isFinite(value.max_unique_ips) ? value.max_unique_ips : ""
          }
          disabled={disabled}
          aria-invalid={!!invalid?.max_unique_ips}
          aria-describedby={id + "max-error"}
          onChange={(e) =>
            onChange({
              ...value,
              max_unique_ips:
                e.target.value === "" ? NaN : Number(e.target.value),
            })
          }
        />
        <FieldError id={id + "max-error"} invalid={invalid?.max_unique_ips} />
      </div>
      <div className="grid gap-2">
        <Label>{t("distribution.window")}</Label>
        <SelectField
          aria-label={t("distribution.window")}
          value={String(value.window_seconds)}
          disabled={disabled}
          onChange={(e) =>
            onChange({ ...value, window_seconds: Number(e.target.value) })
          }
        >
          {periods.map((s) => (
            <option key={s} value={String(s)}>
              {t(
                s % 86400 === 0
                  ? "distribution.days"
                  : s % 3600 === 0
                    ? "distribution.hours"
                    : "distribution.minutes",
                {
                  value: formatNumber(
                    s / (s % 86400 === 0 ? 86400 : s % 3600 === 0 ? 3600 : 60),
                  ),
                },
              )}
            </option>
          ))}
        </SelectField>
        <FieldError invalid={invalid?.window_seconds} />
      </div>
      <p className="hint">{t("distribution.lowerHint")}</p>
    </div>
  );
}
