import { DropdownMenu as Menu } from "radix-ui";
import { cn } from "cn";
import styles from "../arc/dropdown-menu/dropdown-menu.module.css";
export const DropdownMenu = Menu.Root;
export const DropdownMenuTrigger = Menu.Trigger;
export function DropdownMenuContent({
  className,
  ...props
}: React.ComponentProps<typeof Menu.Content>) {
  return (
    <Menu.Portal>
      <Menu.Content
        sideOffset={6}
        collisionPadding={10}
        {...props}
        data-slot="dropdown-menu-content"
        className={cn(
          styles.menu,
          "max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto",
          className,
        )}
      />
    </Menu.Portal>
  );
}
export function DropdownMenuItem({
  variant = "default",
  className,
  ...props
}: React.ComponentProps<typeof Menu.Item> & {
  variant?: "default" | "destructive";
}) {
  return (
    <Menu.Item
      data-slot="dropdown-menu-item"
      {...props}
      className={cn(
        styles.item,
        "data-highlighted:bg-muted [&_svg]:size-4",
        variant === "destructive" && styles.destructive,
        className,
      )}
    />
  );
}
export function DropdownMenuSeparator({
  className,
  ...props
}: React.ComponentProps<typeof Menu.Separator>) {
  return (
    <Menu.Separator {...props} className={cn(styles.separator, className)} />
  );
}
