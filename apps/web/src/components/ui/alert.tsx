import { cn } from "cn";
import styles from "../arc/alert/alert.module.css";
export function Alert({
  variant = "default",
  className,
  ...props
}: React.ComponentProps<"div"> & { variant?: "default" | "destructive" }) {
  return (
    <div
      data-slot="alert"
      role="alert"
      {...props}
      className={cn(
        styles.alert,
        "grid w-full grid-cols-[0_1fr] gap-y-1 gap-x-0 has-[>svg]:grid-cols-[18px_1fr] has-[>svg]:gap-x-3 [&>svg]:size-5",
        variant === "destructive" &&
          "text-destructive border-destructive/25 [&_[data-slot=alert-description]]:text-destructive",
        className,
      )}
    />
  );
}
export function AlertTitle({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-title"
      {...props}
      className={cn(styles.title, "col-start-2 min-w-0", className)}
    />
  );
}
export function AlertDescription({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-description"
      {...props}
      className={cn(
        styles.description,
        "col-start-2 min-w-0 text-sm",
        className,
      )}
    />
  );
}
