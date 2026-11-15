import { useId } from "react";
import { useTranslation } from "react-i18next";
import {
  multiplexOptionsSchema,
  type MultiplexOptions,
} from "@palsproxy/contracts";
import { CheckField, SelectField } from "./fields";
import { Label } from "./ui/label";
import { Input } from "./ui/input";
import { HelpTip } from "./help-tip";
function Toggle({
  label,
  ...props
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (e: { target: { checked: boolean } }) => void;
}) {
  return (
    <Label className="flex items-center gap-3">
      <CheckField {...props} />
      {label}
    </Label>
  );
}
export function MultiplexFields({
  value,
  onChange,
  disabled = false,
}: {
  value?: MultiplexOptions;
  onChange: (value: MultiplexOptions | undefined) => void;
  disabled?: boolean;
}) {
  const id = useId(),
    { t } = useTranslation();
  return (
    <section className="grid gap-4 rounded-lg border p-4">
      <div className="flex items-center gap-2">
        <Toggle
          checked={!!value}
          disabled={disabled}
          onChange={(e) =>
            onChange(
              e.target.checked
                ? { protocol: "yamux", padding: false }
                : undefined,
            )
          }
          label={t("multiplex.enable")}
        />
        <HelpTip label={t("multiplex.enable")}>{t("multiplex.hint")}</HelpTip>
      </div>
      {value && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor={id + "-protocol"}>
                {t("multiplex.protocol")}
              </Label>
              <SelectField
                id={id + "-protocol"}
                value={value.protocol}
                disabled={disabled}
                onChange={(e) =>
                  onChange({
                    ...value,
                    protocol: e.target.value as MultiplexOptions["protocol"],
                  })
                }
              >
                {["yamux", "smux", "h2mux"].map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </SelectField>
            </div>
            <div className="grid gap-2">
              <Label htmlFor={id + "-connections"}>
                {t("multiplex.connections")}
              </Label>
              <Input
                id={id + "-connections"}
                type="number"
                min={1}
                max={32}
                value={value.max_connections ?? ""}
                disabled={disabled}
                onChange={(e) =>
                  onChange({
                    ...value,
                    max_connections:
                      e.target.value === ""
                        ? undefined
                        : Number(e.target.value),
                  })
                }
              />
            </div>
          </div>
          <Toggle
            label={t("multiplex.padding")}
            checked={value.padding}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, padding: e.target.checked })}
          />
          <Toggle
            label={t("multiplex.brutal")}
            checked={!!value.brutal}
            disabled={disabled}
            onChange={(e) =>
              onChange({
                ...value,
                brutal: e.target.checked
                  ? { up_mbps: 100, down_mbps: 100 }
                  : undefined,
              })
            }
          />
          {value.brutal && (
            <>
              <p className="text-sm text-muted-foreground">
                {t("multiplex.brutalHint")}
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                {(["up_mbps", "down_mbps"] as const).map((key) => (
                  <div className="grid gap-2" key={key}>
                    <Label htmlFor={id + key}>{t("multiplex." + key)}</Label>
                    <Input
                      id={id + key}
                      type="number"
                      min={1}
                      max={1000000}
                      value={value.brutal![key]}
                      disabled={disabled}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          brutal: {
                            ...value.brutal!,
                            [key]: Number(e.target.value),
                          },
                        })
                      }
                    />
                  </div>
                ))}
              </div>
            </>
          )}
          {!multiplexOptionsSchema.safeParse(value).success && (
            <p role="alert" className="text-sm text-destructive">
              {t("multiplex.invalid")}
            </p>
          )}
        </>
      )}
    </section>
  );
}
