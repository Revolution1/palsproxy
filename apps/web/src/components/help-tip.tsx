import { useTranslation } from "react-i18next";
import { useState } from "react";
import { CircleHelp } from "lucide-react";
import { Button } from "./ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

/** Supplemental help: essential warnings must remain visible on the page. */
export function HelpTip({
  label,
  children,
}: {
  label: string;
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
          size="icon-xs"
          className="help-tip"
          aria-label={t("common.help", { label })}
          onClick={(event) => {
            event.preventDefault();
            setOpen(true);
          }}
        >
          <CircleHelp aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent
        sideOffset={6}
        collisionPadding={12}
        className="help-tip-content"
      >
        {children}
      </TooltipContent>
    </Tooltip>
  );
}
