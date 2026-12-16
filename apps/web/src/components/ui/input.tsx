import { cn } from "cn";
import styles from "../arc/input/input.module.css";
export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      {...props}
      data-slot="input"
      className={cn(styles.input, "min-w-0", className)}
    />
  );
}
