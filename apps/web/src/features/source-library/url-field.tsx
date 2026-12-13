import type { UseFormRegisterReturn } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { HelpTip } from "../../components/help-tip";
import { FieldError } from "../../components/form-feedback";

export function SourceURLField({
  field,
  disabled,
  invalid,
  optional = false,
}: {
  field: UseFormRegisterReturn<"url">;
  disabled: boolean;
  invalid?: unknown;
  optional?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-1">
        <Label htmlFor="upstream-url">{t("sources.url")}</Label>
        <HelpTip label={t("sources.url")}>{t("sources.urlHint")}</HelpTip>
      </div>
      <Input
        {...field}
        id="upstream-url"
        type="url"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={4096}
        disabled={disabled}
        aria-invalid={!!invalid}
        aria-describedby="upstream-url-hint upstream-url-error"
      />
      <FieldError id="upstream-url-error" invalid={invalid} />
      <p id="upstream-url-hint" className="hint">
        {t(optional ? "sourceCreate.keepURL" : "sourceCreate.urlHint")}
      </p>
    </div>
  );
}
