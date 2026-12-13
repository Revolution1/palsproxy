import type { Source } from "@palsproxy/contracts";
import { Route } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "../../components/ui/dialog";

export function UpstreamNodeDetails({ node }: { node: Source["nodes"][number] }) {
  const { t } = useTranslation();
  const { upstream_groups: groups, upstream_routes: routes } = node;
  if (!groups?.length && !routes?.length) return null;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="link" size="sm" className="px-0 has-[>svg]:px-0"
          aria-label={t("sourceNodes.upstreamFor", { name: node.name })}>
          <Route aria-hidden="true" />{t("sourceNodes.upstream")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="break-words pr-5">{node.name}</DialogTitle>
          <DialogDescription>{t("sourceNodes.upstreamDescription")}</DialogDescription>
        </DialogHeader>
        {!!routes?.length && (
          <section className="min-w-0 space-y-2">
            <h3 className="text-sm font-medium">{t("sourceNodes.domainHints")}</h3>
            <ul className="divide-y rounded-md border px-3">
              {routes.map((route) => (
                <li key={route.hostname} className="flex items-start justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 break-all">{route.hostname}</span>
                  <Badge variant="secondary">{t(`sourceNodes.purposes.${route.purpose}`)}</Badge>
                </li>
              ))}
            </ul>
          </section>
        )}
        {!!groups?.length && (
          <section className="min-w-0 space-y-2">
            <h3 className="text-sm font-medium">{t("sourceNodes.importedGroups")}</h3>
            <ul className="flex flex-wrap gap-1.5">
              {groups.map((name) => (
                <li key={name} className="min-w-0 max-w-full">
                  <Badge variant="outline" className="max-w-full whitespace-normal break-all text-muted-foreground">{name}</Badge>
                </li>
              ))}
            </ul>
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}
