import { Dialog as Primitive } from "radix-ui";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { cn } from "cn";
import styles from "../arc/drawer/drawer.module.css";

export const Sheet = Primitive.Root;
export const SheetTrigger = Primitive.Trigger;
export const SheetClose = Primitive.Close;

// Composite headers (navigation, member profile and configuration) own their title and actions.
export function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  ...props
}: React.ComponentProps<typeof Primitive.Content> & {
  side?: "left" | "right";
  showCloseButton?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Primitive.Portal>
      <Primitive.Overlay
        data-slot="sheet-overlay"
        className={cn(styles.overlay, styles.keyframes)}
      />
      <Primitive.Content
        data-slot="sheet-content"
        data-side={side}
        className={cn(
          styles.content,
          styles.keyframes,
          "gap-4 overflow-y-auto",
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <Primitive.Close
            className={cn(styles.close, "absolute right-4 top-5")}
            aria-label={t("common.close")}
          >
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </Primitive.Close>
        )}
      </Primitive.Content>
    </Primitive.Portal>
  );
}
export function SheetHeader({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn("shrink-0 p-5 pr-12", className)}
      {...props}
    />
  );
}
export function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof Primitive.Title>) {
  return (
    <Primitive.Title
      data-slot="sheet-title"
      className={cn(styles.title, "font-semibold", className)}
      {...props}
    />
  );
}
export function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof Primitive.Description>) {
  return (
    <Primitive.Description
      data-slot="sheet-description"
      className={cn(styles.description, className)}
      {...props}
    />
  );
}
