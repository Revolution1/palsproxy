import { useTranslation } from "react-i18next";
import { Button } from "./ui/button";
import { Alert, AlertDescription, AlertTitle } from "./ui/alert";
import { ConfirmAction } from "./confirm-action";

export function FieldError({ invalid, id }: { invalid: unknown; id?: string }) {
  const { t } = useTranslation();
  return invalid ? (
    <p role="alert" data-slot="field-error" id={id} className="text-sm text-destructive">
      {t("forms.invalidField")}
    </p>
  ) : null;
}

export function RevisionConflict({
  visible,
  onReload,
  onKeep,
  disabled = false,
}: {
  visible: boolean;
  onReload: () => void;
  onKeep: () => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  if (!visible) return null;
  return (
    <Alert className="mb-4">
      <AlertTitle>{t("forms.changedTitle")}</AlertTitle>
      <AlertDescription>
        <p>{t("forms.changedHint")}</p>
        <div className="flex flex-wrap gap-2 mt-3">
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            onClick={onReload}
          >
            {t("forms.loadLatest")}
          </Button>
          <ConfirmAction
            title={t("forms.keepTitle")}
            confirmLabel={t("forms.keepDraft")}
            description={t("forms.keepHint")}
            disabled={disabled}
            trigger={
              <Button type="button" variant="outline" disabled={disabled}>
                {t("forms.keepDraft")}
              </Button>
            }
            onConfirm={async () => onKeep()}
          />
        </div>
      </AlertDescription>
    </Alert>
  );
}
