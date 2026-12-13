import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui/button";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertCancelButton,
} from "./ui/alert-dialog";

/** Failed actions keep their confirmation open, with the calling form's feedback. */
export function ConfirmAction({
  title,
  confirmLabel = title,
  variant = "destructive",
  description,
  trigger,
  disabled,
  onConfirm,
  error,
  open: controlledOpen,
  onOpenChange,
  onCloseAutoFocus,
}: {
  title: string;
  confirmLabel?: string;
  variant?: "default" | "destructive";
  description: string;
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
  disabled?: boolean;
  onConfirm: () => Promise<unknown>;
  error?: ReactNode;
}) {
  const { t } = useTranslation();
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (value: boolean) => {
    setInternalOpen(value);
    onOpenChange?.(value);
  };
  const [pending, setPending] = useState(false);
  return (
    <AlertDialog
      open={open}
      onOpenChange={(value) => {
        if (!pending) setOpen(value);
      }}
    >
      {trigger && <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>}
      <AlertDialogContent className="border-border" onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogTitle className="text-lg font-semibold">
          {title}
        </AlertDialogTitle>
        <AlertDialogDescription className="text-sm text-muted-foreground">
          {description}
        </AlertDialogDescription>
        {error}
        <AlertDialogFooter>
          <AlertCancelButton disabled={pending}>{t("interaction.cancel")}</AlertCancelButton>
          <Button
            disabled={disabled || pending}
            variant={variant}
            onClick={async () => {
              setPending(true);
              try {
                await onConfirm();
                setOpen(false);
              } catch {
                /* Caller renders its error. */
              } finally {
                setPending(false);
              }
            }}
          >
            {pending ? t("common.working") : confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
