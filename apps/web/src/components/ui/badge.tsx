import { Badge as ArcBadge, type BadgeProps } from "../arc/badge/badge";
const tones = {
  default: "neutral",
  secondary: "neutral",
  outline: "neutral",
  error: "danger",
  success: "success",
  warning: "warning",
  info: "info",
  purpose: "neutral",
  destructive: "danger",
} as const;
export function Badge({
  variant = "default",
  ...props
}: Omit<BadgeProps, "color"> & { variant?: keyof typeof tones }) {
  return (
    <ArcBadge
      {...props}
      data-slot="badge"
      data-variant={variant}
      tone={tones[variant]}
      color={variant === "purpose" ? "violet" : undefined}
      outline={variant === "outline"}
    />
  );
}
