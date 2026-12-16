import { Select as Primitive } from "radix-ui";
import { cn } from "cn";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import styles from "../arc/select/select.module.css";

export const Select = Primitive.Root;
export const SelectGroup = Primitive.Group;
export function SelectValue(
  props: React.ComponentProps<typeof Primitive.Value>,
) {
  return <Primitive.Value data-slot="select-value" {...props} />;
}
export function SelectTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof Primitive.Trigger>) {
  return (
    <Primitive.Trigger
      {...props}
      data-slot="select-trigger"
      className={cn(styles.trigger, "min-w-0", className)}
    >
      <span className={styles.valueText}>{children}</span>
      <Primitive.Icon className={styles.chevron}>
        <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" />
      </Primitive.Icon>
    </Primitive.Trigger>
  );
}
export function SelectContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        position="popper"
        sideOffset={4}
        collisionPadding={12}
        {...props}
        data-slot="select-content"
        className={cn(styles.content, className)}
      >
        <Primitive.ScrollUpButton className={styles.scrollButton}>
          <ChevronUp size={16} />
        </Primitive.ScrollUpButton>
        <Primitive.Viewport className={styles.viewport}>
          {children}
        </Primitive.Viewport>
        <Primitive.ScrollDownButton className={styles.scrollButton}>
          <ChevronDown size={16} />
        </Primitive.ScrollDownButton>
      </Primitive.Content>
    </Primitive.Portal>
  );
}
export function SelectItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof Primitive.Item>) {
  return (
    <Primitive.Item
      {...props}
      data-slot="select-item"
      className={cn(styles.item, className)}
    >
      <Primitive.ItemText>{children}</Primitive.ItemText>
      <Primitive.ItemIndicator className={styles.indicator}>
        <Check size={16} strokeWidth={1.75} aria-hidden="true" />
      </Primitive.ItemIndicator>
    </Primitive.Item>
  );
}
export function SelectLabel({
  className,
  ...props
}: React.ComponentProps<typeof Primitive.Label>) {
  return (
    <Primitive.Label
      {...props}
      className={cn(
        "px-3 py-2 text-xs font-medium text-muted-foreground",
        className,
      )}
    />
  );
}
export function SelectSeparator(
  props: React.ComponentProps<typeof Primitive.Separator>,
) {
  return <Primitive.Separator className="my-1 h-px bg-border" {...props} />;
}
