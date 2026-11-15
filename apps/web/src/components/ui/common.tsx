import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "./dialog";
import { HelpTip } from "../help-tip";
import { Badge as LibraryBadge } from "./badge";
import { Skeleton as LibrarySkeleton } from "./skeleton";
import { ArrowUpRight, Inbox } from "lucide-react";
import { useRef, type ReactNode, type ComponentProps } from "react";

export function Modal({
  title,
  description,
  open,
  onOpenChange,
  children,
  className = "",
  onCloseAutoFocus,
  focusTitle = false,
}: {
  className?: string;
  title: string;
  description: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus?: ComponentProps<typeof DialogContent>["onCloseAutoFocus"];
  children: ReactNode;
  focusTitle?: boolean;
}) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onCloseAutoFocus={onCloseAutoFocus ?? ((event) => {
          // Controlled dialogs have no Radix Trigger; restore the real opener.
          // A route change may have removed it, in which case do not steal focus.
          if (returnFocus.current?.isConnected) {
            event.preventDefault();
            returnFocus.current.focus();
          }
        })}
        onOpenAutoFocus={(event) => {
          const active = document.activeElement;
          returnFocus.current = active instanceof HTMLElement && active !== document.body ? active : null;
          if (focusTitle) {
            event.preventDefault();
            titleRef.current?.focus();
          }
        }}
        className={`max-h-[90dvh] overflow-y-auto ${className}`}
      >
        <DialogHeader>
          <DialogTitle
            ref={titleRef}
            tabIndex={focusTitle ? -1 : undefined}
            className={focusTitle ? "outline-none" : undefined}
          >
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function Heading({
  eyebrow,
  help,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  help?: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <div className="flex items-center gap-2">
          <h1>{title}</h1>
          {help && <HelpTip label={title}>{help}</HelpTip>}
        </div>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}
export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "green" | "amber" | "red";
}) {
  return (
    <LibraryBadge variant="secondary" className={`badge ${tone}`}>
      {children}
    </LibraryBadge>
  );
}
export function Empty({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <Inbox size={32} />
      <h3>{title}</h3>
      {children}
    </div>
  );
}
export function Arrow() {
  return <ArrowUpRight size={17} />;
}
export function Skeleton() {
  const { t } = useTranslation();
  return (
    <div className="skeleton-page" aria-label={t("common.loading")}>
      <LibrarySkeleton className="skeleton" />
      <LibrarySkeleton className="skeleton" />
      <LibrarySkeleton className="skeleton" />
    </div>
  );
}
export async function copyText(text: string, notify: (s: string) => void) {
  try {
    await navigator.clipboard.writeText(text);
    notify("已复制演示文本；示例地址不可连接。");
  } catch {
    notify("浏览器无法访问剪贴板，请选中文字手动复制。");
  }
}
