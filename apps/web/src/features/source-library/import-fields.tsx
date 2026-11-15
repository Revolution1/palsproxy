import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { SourceImportFormat } from "@palsproxy/contracts";
import { Label } from "../../components/ui/label";
import { SelectField } from "../../components/fields";
import { HelpTip } from "../../components/help-tip";
import { FieldError } from "../../components/form-feedback";

export function SourceImportFields({
  value,
  onChange,
  disabled = false,
  invalid,
}: {
  value: SourceImportFormat;
  onChange: (value: SourceImportFormat) => void;
  disabled?: boolean;
  invalid?: unknown;
}) {
  const { t } = useTranslation(),
    id = useId();
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-2">
        <Label htmlFor={id}>{t("sourceImport.format")}</Label>
        <HelpTip label={t("sourceImport.formatHelp")}>
          {t("sourceImport.formatHint")}
        </HelpTip>
      </div>
      <SelectField
        id={id}
        value={value}
        disabled={disabled}
        aria-invalid={!!invalid}
        aria-describedby={id + "-error"}
        onChange={(e) => onChange(e.target.value as SourceImportFormat)}
      >
        {(["auto", "clash", "uri", "base64-uri"] as const).map((format) => (
          <option key={format} value={format}>
            {t("sourceImport.formats." + format)}
          </option>
        ))}
      </SelectField>
      <FieldError id={id + "-error"} invalid={invalid} />
    </div>
  );
}
