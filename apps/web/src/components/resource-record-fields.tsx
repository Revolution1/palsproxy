import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { z, sourceRecordSchema } from "@palsproxy/contracts";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";
import { SelectField } from "./fields";
import { FieldError } from "./form-feedback";
type RecordValue = z.infer<typeof sourceRecordSchema>;
export function ResourceRecordFields({
  machine, remote,
  value,
  onChange,
  disabled = false,
  errors = {},
}: {
  machine?: boolean; remote?:boolean;
  value: RecordValue;
  onChange: (value: RecordValue) => void;
  disabled?: boolean;
  errors?: Partial<Record<keyof RecordValue, unknown>>;
}) {
  const { t } = useTranslation(),
    prefix = useId();
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {machine&&<div className="grid gap-1">
        <Label htmlFor={prefix+"billing"}>{t("quota.direction")}</Label>
        <SelectField id={prefix+"billing"} value={value.billing_direction??"unknown"} disabled={disabled}
          onChange={e=>onChange({...value,billing_direction:e.target.value as RecordValue["billing_direction"]})}>
          {["unknown","in","out","both"].map(k=><option key={k} value={k}>{t("quota."+k)}</option>)}
        </SelectField>
        <p className="hint">{t("quota.directionHint")}</p>
      </div>}
      {remote&&<div className="grid gap-1 sm:col-span-2">
        <Label htmlFor={prefix+"account"}>{t("quota.account")}</Label>
        <Input id={prefix+"account"} maxLength={64} disabled={disabled} value={value.traffic_account??""} onChange={e=>onChange({...value,traffic_account:e.target.value||undefined})}/>
        <p className="hint">{t("quota.accountHint")}</p>
      </div>}
      {machine && (
        <div>
          <Label>{t("traffic.reset")}</Label>
          <SelectField
            aria-label={t("traffic.reset")}
            disabled={disabled}
            value={String(value.reset_day ?? 1)}
            onChange={(e) =>
              onChange({ ...value, reset_day: Number(e.target.value) })
            }
          >
            {Array.from({ length: 31 }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </SelectField>
        </div>
      )}
      <div>
        <Label htmlFor={prefix + "cost"}>{t("sources.cost")}</Label>
        <Input
          id={prefix + "cost"}
          aria-invalid={!!errors.monthly_cost}
          aria-describedby={
            errors.monthly_cost ? prefix + "cost-error" : undefined
          }
          type="number"
          min="0"
          max="100000000"
          step="0.01"
          disabled={disabled}
          value={value.monthly_cost ?? ""}
          onChange={(e) =>
            onChange({
              ...value,
              monthly_cost:
                e.target.value === "" ? null : Number(e.target.value),
            })
          }
        />
        <FieldError invalid={errors.monthly_cost} id={prefix + "cost-error"} />
      </div>
      <div>
        <Label>{t("sources.currency")}</Label>
        <SelectField
          aria-label={t("sources.currency")}
          aria-invalid={!!errors.currency}
          aria-describedby={
            errors.currency ? prefix + "currency-error" : undefined
          }
          disabled={disabled}
          value={value.currency}
          onChange={(e) =>
            onChange({
              ...value,
              currency: e.target.value as RecordValue["currency"],
            })
          }
        >
          {["CNY", "USD", "EUR", "HKD", "JPY"].map((currency) => (
            <option key={currency} value={currency}>
              {currency}
            </option>
          ))}
        </SelectField>
        <FieldError invalid={errors.currency} id={prefix + "currency-error"} />
      </div>
      <div>
        <Label htmlFor={prefix + "traffic"}>{t("sources.traffic")}</Label>
        <Input
          id={prefix + "traffic"}
          aria-invalid={!!errors.monthly_traffic_gb}
          aria-describedby={
            errors.monthly_traffic_gb ? prefix + "traffic-error" : undefined
          }
          type="number"
          min="0"
          max="1000000000"
          step="any"
          disabled={disabled}
          value={value.monthly_traffic_gb ?? ""}
          onChange={(e) =>
            onChange({
              ...value,
              monthly_traffic_gb:
                e.target.value === "" ? null : Number(e.target.value),
            })
          }
        />
        <FieldError
          invalid={errors.monthly_traffic_gb}
          id={prefix + "traffic-error"}
        />
      </div>
      <div>
        <Label htmlFor={prefix + "notes"}>{t("sources.notes")}</Label>
        <Textarea
          id={prefix + "notes"}
          aria-invalid={!!errors.notes}
          aria-describedby={errors.notes ? prefix + "notes-error" : undefined}
          maxLength={500}
          disabled={disabled}
          value={value.notes}
          onChange={(e) => onChange({ ...value, notes: e.target.value })}
        />
        <FieldError invalid={errors.notes} id={prefix + "notes-error"} />
      </div>
    </div>
  );
}
