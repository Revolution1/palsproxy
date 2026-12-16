import { cn } from "cn";
import styles from "../arc/textarea/textarea.module.css";
export function Textarea({
  className,
  ...props
}: React.ComponentProps<"textarea">) {
  return (
    <textarea
      {...props}
      data-slot="textarea"
      className={cn(styles.control, "field-sizing-content", className)}
    />
  );
}
