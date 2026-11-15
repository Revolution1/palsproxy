import { KeyResourceNames } from "./key-resource-names";
import type { KeyPolicy, KeyScope } from "@palsproxy/contracts";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../../components/ui/collapsible";

const prefixes: Record<keyof KeyPolicy, string> = {
  dns_connections: "dns:", recipes: "recipes:", groups: "groups:",
  machines: "machines:", subscriptions: "subscriptions:", sources: "sources:", members: "members:",
};

export function KeyResourceSummary({ policy, scopes }: { policy: KeyPolicy; scopes: KeyScope[] }) {
  const { t } = useTranslation();
  return <div className="space-y-2">
    {Object.entries(prefixes).map(([kind, prefix]) => {
      const selection = policy[kind as keyof KeyPolicy];
      const ids = selection?.existing_ids ?? [];
      const create = !!selection && "allow_create" in selection && selection.allow_create;
      if (!ids.length && !create && !scopes.some(scope => scope.startsWith(prefix))) return null;
      return <Collapsible key={kind} className="rounded-md border px-3 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>{t("keyResources." + kind)} · {t("keyResources.selected", {count: ids.length})}</span>
          {!!ids.length && <CollapsibleTrigger asChild><Button variant="ghost" size="sm">{t("keyResources.inspect")}</Button></CollapsibleTrigger>}
        </div>
        {!ids.length && <p className="text-xs text-muted-foreground mt-1">{t("keyResources.noExisting")}</p>}
        {create && <p className="text-xs text-muted-foreground mt-1">{t("keyResources.createHint")}</p>}
        {!!ids.length && <CollapsibleContent className="pt-2 space-y-2">
          <p className="text-xs text-muted-foreground">{t("keyResources.idHint")}</p>
          <KeyResourceNames kind={kind} ids={ids} />
        </CollapsibleContent>}
      </Collapsible>;
    })}
    <p className="hint">{t("keyResources.scopeHint")}</p>
  </div>;
}
