import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "./dialog";
import { cn } from "cn";
import { Drawer, DrawerContent } from "../arc/drawer/drawer";
import { EmptyState } from "../arc/empty-state/empty-state";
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
  presentation = "dialog",
  focusTitle = presentation === "drawer",
}: {
  className?: string;
  title: string;
  description: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus?: ComponentProps<typeof DialogContent>["onCloseAutoFocus"];
  children: ReactNode;
  presentation?: "dialog" | "drawer";
  focusTitle?: boolean;
}) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const focus: Pick<
    ComponentProps<typeof DialogContent>,
    "onOpenAutoFocus" | "onCloseAutoFocus" | "onPointerDownOutside"
  > = {
    // The discard prompt is portalled outside the form. Its cancel press
    // must not dismiss the parent again while the prompt animates out.
    onPointerDownOutside(event) {
      if (event.target instanceof Element && event.target.closest('[role="alertdialog"], [data-slot="alert-dialog-overlay"]'))
        event.preventDefault();
    },
    onCloseAutoFocus:
      onCloseAutoFocus ??
      ((event) => {
        // Controlled dialogs have no Radix Trigger; restore the real opener.
        // A route change may have removed it, in which case do not steal focus.
        if (returnFocus.current?.isConnected) {
          event.preventDefault();
          returnFocus.current.focus();
        }
      }),
    onOpenAutoFocus: (event) => {
      const active = document.activeElement;
      returnFocus.current =
        active instanceof HTMLElement && active !== document.body
          ? active
          : null;
      if (focusTitle) {
        event.preventDefault();
        titleRef.current?.focus();
      }
    },
  };
  if (presentation === "drawer") {
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent
          {...focus}
          titleRef={titleRef}
          title={title}
          description={description}
          className={cn("w-full sm:max-w-xl", className)}
        >
          {children}
        </DrawerContent>
      </Drawer>
    );
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        {...focus}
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
    <EmptyState title={title} icon={<Inbox size={28} />} action={children} />
  );
}
export function Arrow() {
  return <ArrowUpRight size={17} />;
}
export type LoadingLayout = "list" | "detail" | "form" | "compact";
export function Skeleton({ variant = "compact" }: { variant?: LoadingLayout }) {
  const { t } = useTranslation();
  return (
    <div
      className="space-y-4 py-3"
      role="status"
      aria-label={t("common.loading")}
    >
      {variant === "list" ? (
        Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex items-center gap-5 border-b px-3 pb-4">
            <div className="flex-1 space-y-2">
              <LibrarySkeleton className="skeleton h-4 w-2/5 max-w-52" />
              <LibrarySkeleton className="h-3 w-3/5 max-w-xs" />
            </div>
            <LibrarySkeleton className="h-6 w-16" />
          </div>
        ))
      ) : variant === "form" ? (
        <div className="max-w-xl space-y-5">
          {[0, 1, 2].map((i) => (
            <div className="space-y-2" key={i}>
              <LibrarySkeleton className="skeleton h-4 w-24" />
              <LibrarySkeleton className="h-10 w-full" />
            </div>
          ))}
          <LibrarySkeleton className="h-9 w-28" />
        </div>
      ) : (
        <>
          {variant === "detail" && (
            <>
              <LibrarySkeleton className="h-8 w-48" />
              <LibrarySkeleton className="h-5 w-3/4 max-w-lg" />
            </>
          )}
          <div
            className={
              variant === "detail"
                ? "space-y-5 rounded-xl border p-6"
                : "space-y-3"
            }
          >
            <LibrarySkeleton className="skeleton h-4 w-1/3" />
            <LibrarySkeleton className="h-4 w-4/5" />
            <LibrarySkeleton className="h-4 w-1/2" />
          </div>
        </>
      )}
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
