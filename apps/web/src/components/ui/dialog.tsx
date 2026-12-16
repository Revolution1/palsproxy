import { Dialog as Primitive } from "radix-ui";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { cn } from "cn";
import styles from "../arc/dialog/dialog.module.css";

export const Dialog = Primitive.Root;
export const DialogTrigger = Primitive.Trigger;
export const DialogClose = Primitive.Close;

// Arc's CSS motion path lets Radix own dismissal, focus restoration and nested layers.
export function DialogContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof Primitive.Content>) {
  const { t } = useTranslation();
  return (
    <Primitive.Portal>
      <Primitive.Overlay
        data-slot="dialog-overlay"
        className={cn(styles.overlay, styles.keyframes)}
      />
      <Primitive.Content
        data-slot="dialog-content"
        className={cn(
          styles.content,
          styles.keyframes,
          "grid w-[calc(100%-2rem)] max-w-lg min-w-0 gap-4 p-5 sm:p-6",
          className,
        )}
        {...props}
      >
        {children}
        <Primitive.Close
          className={cn(styles.close, "absolute right-4 top-5")}
          aria-label={t("common.close")}
        >
          <X size={16} strokeWidth={1.75} aria-hidden="true" />
        </Primitive.Close>
      </Primitive.Content>
    </Primitive.Portal>
  );
}
export function DialogHeader({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("min-w-0 pr-9", className)}
      {...props}
    />
  );
}
export function DialogFooter({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className,
      )}
      {...props}
    />
  );
}
export function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof Primitive.Title>) {
  return (
    <Primitive.Title
      data-slot="dialog-title"
      className={cn(styles.title, "font-semibold", className)}
      {...props}
    />
  );
}
export function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof Primitive.Description>) {
  return (
    <Primitive.Description
      data-slot="dialog-description"
      className={cn(styles.description, className)}
      {...props}
    />
  );
}
