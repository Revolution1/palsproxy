import { useTranslation } from "react-i18next";
import { useState, type ReactNode } from "react";
import { CircleHelp } from "lucide-react";
import { Button } from "./ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

/** Supplemental help: essential warnings must remain visible on the page. */
export function HelpTip({
  label,
  trigger,
  children,
}: {
  label: string;
  trigger?: ReactNode;
  children: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size={trigger ? "xs" : "icon-xs"}
          className={
            trigger
              ? "help-tip-trigger min-w-0 max-w-full shrink h-auto whitespace-normal p-0 text-left"
              : "help-tip"
          }
          aria-label={t("common.help", { label })}
          onClick={(event) => {
            event.preventDefault();
            setOpen(true);
          }}
        >
          {trigger ?? <CircleHelp aria-hidden="true" />}
        </Button>
      </TooltipTrigger>
      <TooltipContent
        sideOffset={6}
        collisionPadding={12}
        className="help-tip-content whitespace-pre-line"
      >
        {children}
      </TooltipContent>
    </Tooltip>
  );
}
