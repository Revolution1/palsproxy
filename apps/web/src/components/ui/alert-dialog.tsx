import styles from "../arc/dialog/dialog.module.css";
import * as React from "react";
import { AlertDialog as Primitive } from "radix-ui";
import { cn } from "cn";
import { Button } from "./button";

export const AlertDialog = Primitive.Root;
export const AlertDialogTrigger = Primitive.Trigger;
export const AlertDialogTitle = Primitive.Title;
export const AlertDialogDescription = Primitive.Description;
export const AlertDialogCancel = Primitive.Cancel;
export const AlertDialogAction = Primitive.Action;

export function AlertDialogContent({
  className,
  ...props
}: React.ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay
        data-slot="alert-dialog-overlay"
        className={cn(styles.overlay, styles.keyframes, "z-[70]")}
      />
      <Primitive.Content
        data-slot="alert-dialog-content"
        className={cn(
          styles.content,
          styles.keyframes,
          "z-[71] grid w-[calc(100%-2rem)] max-w-lg gap-4 p-6",
          className,
        )}
        {...props}
      />
    </Primitive.Portal>
  );
}

export function AlertDialogFooter({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      {children}
    </div>
  );
}

export function AlertCancelButton({
  children,
  disabled,
}: {
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <AlertDialogCancel asChild>
      <Button
        type="button"
        variant="outline"
        className="border-border"
        disabled={disabled}
      >
        {children}
      </Button>
    </AlertDialogCancel>
  );
}
