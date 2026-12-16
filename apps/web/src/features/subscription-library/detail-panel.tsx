import type { LucideIcon } from "lucide-react";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";

export function DetailPanel({
  id,
  title,
  summary,
  icon: Icon,
  open,
  onOpenChange,
  children,
  nested,
}: {
  id: string;
  title: string;
  summary: ReactNode;
  icon: LucideIcon;
  open: boolean;
  onOpenChange: (value: boolean) => void;
  children: ReactNode;
  nested?: boolean;
}) {
  return (
    <Collapsible
      id={id}
      className={`min-w-0 scroll-mt-20 ${nested ? "border-y" : "rounded-lg border bg-card"}`}
      open={open}
      onOpenChange={onOpenChange}
    >
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          aria-label={title}
          className="h-auto w-full justify-between gap-3 whitespace-normal px-4 py-3.5 text-left sm:px-5"
        >
          <Icon aria-hidden className="size-4! text-muted-foreground" />
          <span className="grow font-semibold">{title}</span>
          <span
            aria-hidden
            className="hidden text-xs font-normal text-muted-foreground sm:block"
          >
            {summary}
          </span>
          <ChevronDown aria-hidden className={open ? "rotate-180" : ""} />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="mx-4 min-w-0 border-t py-4 sm:mx-5">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}
