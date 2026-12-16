import { Tooltip as Primitive } from "radix-ui";
import { cn } from "cn";
import styles from "../arc/tooltip/tooltip.module.css";
export function TooltipProvider(
  props: React.ComponentProps<typeof Primitive.Provider>,
) {
  return <Primitive.Provider delayDuration={300} {...props} />;
}
export const Tooltip = Primitive.Root;
export const TooltipTrigger = Primitive.Trigger;
export function TooltipContent({
  className,
  ...props
}: React.ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        sideOffset={6}
        {...props}
        data-slot="tooltip-content"
        className={cn(styles.tooltip, className)}
      />
    </Primitive.Portal>
  );
}
