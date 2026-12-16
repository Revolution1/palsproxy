import { Collapsible as Primitive } from "radix-ui";
import { cn } from "cn";
import styles from "../arc/accordion/accordion.module.css";
export const Collapsible = Primitive.Root;
export const CollapsibleTrigger = Primitive.Trigger;
export function CollapsibleContent({
  className,
  ...props
}: React.ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Content {...props} className={cn(styles.panel, className)} />
  );
}
