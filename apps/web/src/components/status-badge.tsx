import {
  CircleCheck,
  CircleX,
  Clock3,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "./ui/badge";

export const statusIcon = {
  success: CircleCheck,
  info: Clock3,
  warning: TriangleAlert,
  error: CircleX,
  secondary: null,
};
export type StatusTone = keyof typeof statusIcon;

export const statusText = {
  success: "text-success",
  info: "text-info",
  warning: "text-warning",
  error: "text-error",
  secondary: "text-muted-foreground",
} satisfies Record<StatusTone, string>;

export function StatusBadge({
  tone,
  icon: Icon = statusIcon[tone],
  children,
  className,
}: {
  tone: StatusTone;
  icon?: LucideIcon | null;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Badge variant={tone} className={className}>
      {Icon && <Icon aria-hidden />}
      {children}
    </Badge>
  );
}
