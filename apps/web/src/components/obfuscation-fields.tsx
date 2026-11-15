import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { FieldError } from "./form-feedback";
export function ObfuscationFields({
  method = "salamander",
  enabled,
  onEnabledChange,
  disabled,
  credential,
}: {
  method?: "salamander" | "xplus";
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
  disabled?: boolean;
  credential?: {
    value: string;
    onChange: (value: string) => void;
    preserve: boolean;
    error?: unknown;
  };
}) {
  const id = useId(),
    { t } = useTranslation();
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <Checkbox
          id={id}
          checked={enabled}
          disabled={disabled}
          onCheckedChange={(value) => onEnabledChange(value === true)}
        />
        <Label className="m-0!" htmlFor={id}>
          {t(method === "xplus" ? "obfuscation.xplus" : "obfuscation.enabled")}
        </Label>
      </div>
      {enabled && credential ? (
        <div className="space-y-2">
          <Label htmlFor={id + "-secret"}>{t("obfuscation.password")}</Label>
          <Input
            id={id + "-secret"}
            type="password"
            autoComplete="new-password"
            disabled={disabled}
            required={!credential.preserve}
            value={credential.value}
            aria-invalid={!!credential.error}
            onChange={(event) => credential.onChange(event.target.value)}
          />
          <FieldError invalid={credential.error} />
          {credential.preserve && (
            <p className="text-sm text-muted-foreground">
              {t("obfuscation.preserve")}
            </p>
          )}
        </div>
      ) : (
        enabled && (
          <p className="text-sm text-muted-foreground">
            {t("obfuscation.managed")}
          </p>
        )
      )}
    </div>
  );
}
