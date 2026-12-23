import { ChevronRight } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { activityTargetSchema, z } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { MemberDetails } from "./member-details";

type Target = z.infer<typeof activityTargetSchema>;
function destination(target: Target, action: string) {
  switch (target.kind) {
    case "source":
      return "/sources/" + target.id;
    case "subscription":
      return "/profiles/" + target.id;
    case "subscription_generation":
      return target.version
        ? `/subscriptions/${target.id}?tab=history&generation=${target.version}`
        : null;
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
      return action === "site.routing_rules_updated" ? "/admin/routing-rules" : "/admin/site";
    case "member":
      return null;
  }
}

export function ActivityTarget({
  target,
  action,
}: {
  target: Target | null;
  action: string;
}) {
  const { t } = useTranslation();
  const [memberOpen, setMemberOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const href = target && destination(target, action);
  const name =
    target?.name ??
    (target
      ? t("activityView.targetKinds." + target.kind)
      : t("activityView.unavailable"));
  const hint =
    target && ["node", "group", "api_key", "invitation"].includes(target.kind)
      ? t("activityView.destinations." + target.kind)
      : undefined;
  return (
    <div
      className="flex min-w-0 items-center text-sm"
      title={hint ? name + " · " + hint : name}
    >
      {target?.kind === "member" ? (
        <>
          <Button
            ref={trigger}
            variant="link"
            className="h-auto min-w-0 max-w-full p-0 has-[>svg]:px-0 text-left"
            onClick={() => setMemberOpen(true)}
          >
            <span className="min-w-0 truncate">{name}</span>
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
          className="h-auto min-w-0 max-w-full p-0 has-[>svg]:px-0 text-left text-foreground!"
        >
          <Link to={href} aria-description={hint}>
            <span className="min-w-0 truncate">{name}</span>
            <ChevronRight aria-hidden="true" className="size-3.5" />
          </Link>
        </Button>
      ) : (
        <span className="truncate text-muted-foreground">{name}</span>
      )}
    </div>
  );
}
