import { ChevronRight } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { activityTargetSchema, z } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { HelpTip } from "../../components/help-tip";
import { MemberDetails } from "./member-details";

type Target = z.infer<typeof activityTargetSchema>;
function destination(target: Target) {
  switch (target.kind) {
    case "source":
      return "/sources/" + target.id;
    case "subscription":
      return "/profiles/" + target.id;
    case "subscription_generation":
      return target.version ? `/subscriptions/${target.id}?tab=history&generation=${target.version}` : null;
    case "subscription_link":
      return target.parent_id
        ? "/profiles/" + target.parent_id + "?tab=overview"
        : null;
    case "machine":
      return "/machines/" + target.id;
    case "node":
      return target.parent_id
        ? "/machines/" + target.parent_id + "/nodes/" + target.id
        : null;
    case "recipe":
      return target.version
        ? "/recipes?recipe=" + target.id + "&version=" + target.version
        : null;
    case "group":
      return "/circle?group_id=" + target.id;
    case "account":
      return "/settings/account";
    case "api_key":
      return "/automation";
    case "invitation":
      return "/admin/invites";
    case "site":
      return "/admin/site";
    case "member":
      return null;
  }
}

export function ActivityTarget({
  target,
  resourceId,
}: {
  target: Target | null;
  resourceId: string;
}) {
  const { t } = useTranslation();
  const [memberOpen, setMemberOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const href = target && destination(target);
  const name =
    target?.name ??
    (target
      ? t("activityView.targetKinds." + target.kind)
      : t("activityView.unavailable"));
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      {target?.kind === "member" ? (
        <>
          <Button
            ref={trigger}
            variant="link"
            className="h-auto max-w-full whitespace-normal break-words p-0 text-left"
            onClick={() => setMemberOpen(true)}
          >
            <span className="min-w-0 break-words">{name}</span>
            <ChevronRight aria-hidden="true" className="size-3.5" />
          </Button>
          {memberOpen && (
            <MemberDetails
              member={{ id: target.id, display_name: name }}
              close={() => setMemberOpen(false)}
              restoreFocus={() => trigger.current?.focus()}
            />
          )}
        </>
      ) : href ? (
        <Button
          asChild
          variant="link"
          className="h-auto max-w-full whitespace-normal p-0 text-left text-foreground!"
        >
          <Link to={href}>
            <span className="min-w-0 break-words">{name}</span>
            <ChevronRight aria-hidden="true" className="size-3.5" />
          </Link>
        </Button>
      ) : (
        <span className="text-muted-foreground">{name}</span>
      )}
      {target &&
        ["node", "group", "api_key", "invitation"].includes(target.kind) && (
          <span className="text-xs text-muted-foreground">
            {t("activityView.destinations." + target.kind)}
          </span>
        )}
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <code>{resourceId.slice(0, 8)}</code>
        <HelpTip label={t("activityView.resource")}>{resourceId}</HelpTip>
      </span>
    </div>
  );
}
