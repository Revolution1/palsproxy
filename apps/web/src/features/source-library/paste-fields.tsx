import type { ClipboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../../i18n";
import { Checkbox } from "../../components/ui/checkbox";
import { Label } from "../../components/ui/label";
import type { PasteResult } from "./create-model";

// Avoid very slow multiline editing in Chromium for large rulesets.
export function pasteLargeText(
  event: ClipboardEvent<HTMLTextAreaElement>,
  setText: (text: string) => void,
) {
  const text = event.clipboardData.getData("text/plain");
  const field = event.currentTarget;
  if (text.length < 65536 || field.disabled) return;
  event.preventDefault();
  field.setRangeText(text, field.selectionStart, field.selectionEnd, "end");
  setText(field.value);
}

export function PasteIssues({
  issues,
  available,
  disabled,
  skip,
  onSkip,
}: {
  issues: PasteResult["issues"];
  available: number;
  disabled: boolean;
  skip: boolean;
  onSkip: (value: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <div id="source-content-error" className="grid gap-2 text-sm">
      <div role="alert" className="grid gap-1 text-destructive">
        <p>
          {t("sourceCreate.rejected", {
            rejected: formatNumber(issues.length),
          })}
        </p>
        <ul className="max-h-24 overflow-y-auto break-words font-mono text-xs">
          {issues.map(({ index, protocol, field }) => (
            <li key={index}>
              {["#" + formatNumber(index), protocol, field]
                .filter(Boolean)
                .join(" · ")}
            </li>
          ))}
        </ul>
      </div>
      {available > 0 && (
        <Label className="flex items-center gap-2">
          <Checkbox
            disabled={disabled}
            checked={skip}
            onCheckedChange={(checked) => onSkip(checked === true)}
          />
          {t("sourceCreate.skipInvalid", {
            available: formatNumber(available),
          })}
        </Label>
      )}
    </div>
  );
}
