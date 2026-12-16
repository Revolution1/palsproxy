import { cn } from "cn";
import styles from "../arc/skeleton/skeleton.module.css";
export function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn(styles.line, className)}
      {...props}
    />
  );
}
