import { Slot } from "radix-ui";
import { cn } from "cn";
import { Button as ArcButton, type ButtonProps } from "../arc/button/button";
import styles from "../arc/button/button.module.css";

const variants = {
  default: "primary",
  outline: "secondary",
  secondary: "secondary",
  destructive: "danger",
  ghost: "ghost",
  dangerGhost: "ghost",
  recovery: "secondary",
  link: "ghost",
} as const;

export function Button({
  variant = "default",
  size = "default",
  asChild,
  className,
  children,
  ...props
}: Omit<ButtonProps, "variant" | "size" | "direct"> & {
  variant?: keyof typeof variants;
  size?:
    "default" | "sm" | "xs" | "lg" | "icon" | "icon-xs" | "icon-sm" | "icon-lg";
  asChild?: boolean;
  ref?: React.Ref<HTMLButtonElement>;
}) {
  const tone = variants[variant];
  const scale =
    size === "sm" || size === "xs" ? "sm" : size === "lg" ? "lg" : "md";
  const shared = {
    "data-slot": "button",
    "data-size": size,
    "data-variant": variant,
    className: cn(
      "shrink-0 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
      variant === "link" && "underline-offset-4 hover:underline",
      variant === "secondary" && "bg-muted border-transparent",
      size.startsWith("icon") && "size-(--control-height) p-0",
      size === "icon-xs" && "sm:size-6 sm:min-h-6 sm:[&_svg]:size-3",
      size === "icon-sm" && "sm:size-8 sm:min-h-8",
      size === "icon-lg" && "size-10",
      size === "xs" && "px-2 text-xs sm:min-h-6",
      className,
    ),
  };
  if (asChild)
    return (
      <Slot.Root
        {...props}
        {...shared}
        className={cn(
          styles.button,
          styles[tone],
          styles[scale],
          shared.className,
        )}
      >
        {children}
      </Slot.Root>
    );
  return (
    <ArcButton
      {...props}
      {...shared}
      variant={tone}
      size={scale}
      direct={typeof children !== "string" || !!className}
    >
      {children}
    </ArcButton>
  );
}
