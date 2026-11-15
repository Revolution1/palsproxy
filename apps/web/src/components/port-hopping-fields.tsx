import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { FieldError } from "./form-feedback";
type Hopping = { ports?: string; hop_interval?: number };
export function PortHoppingFields({
  value,
  onChange,
  protocol,
  managed = false,
  disabled = false,
  error,
}: {
  value: Hopping;
  onChange: (value: Hopping) => void;
  protocol: "hysteria" | "hysteria2";
  managed?: boolean;
  disabled?: boolean;
  error?: unknown;
}) {
  const id = useId(),
    { t } = useTranslation(),
    enabled = value.ports !== undefined;
  const interval = value.hop_interval ?? (protocol === "hysteria" ? 10 : 30);
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <Checkbox
          id={id}
          checked={enabled}
          disabled={disabled}
          onCheckedChange={(checked) =>
            onChange(
              checked === true
                ? { ports: "", hop_interval: interval }
                : { ports: undefined, hop_interval: undefined },
            )
          }
        />
        <Label htmlFor={id} className="m-0!">
          {t("portHopping.enabled")}
        </Label>
      </div>
      {enabled && (
        <>
          <div className="space-y-2">
            <Label htmlFor={id + "-ports"}>{t("portHopping.ports")}</Label>
            <Input
              id={id + "-ports"}
              value={value.ports ?? ""}
              disabled={disabled}
              placeholder="10000-20000,30000"
              required
              aria-invalid={!!error}
              onChange={(event) =>
                onChange({
                  ports: event.target.value,
                  hop_interval: value.hop_interval,
                })
              }
            />
            <FieldError invalid={error} />
          </div>
          <div className="space-y-2">
            <Label htmlFor={id + "-interval"}>
              {t("portHopping.interval")}
            </Label>
            <Input
              id={id + "-interval"}
              type="number"
              min={protocol === "hysteria" ? 1 : 5}
              max={2147483647}
              step={1}
              value={interval}
              disabled={disabled}
              required
              onChange={(event) =>
                onChange({
                  ports: value.ports,
                  hop_interval: Number(event.target.value),
                })
              }
            />
          </div>
          <p className="text-sm text-muted-foreground">
            {t(managed ? "portHopping.managed" : "portHopping.source")}
          </p>
        </>
      )}
    </div>
  );
}
