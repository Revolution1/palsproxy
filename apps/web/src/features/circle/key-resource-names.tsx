import { useContext } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "@palsproxy/contracts";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api";
import { ActorContext } from "./hooks";
import { Button } from "../../components/ui/button";

// Read safe directories, never secret-bearing artifact/detail endpoints.
const directory = z.object({items: z.array(z.object({id: z.string(), name: z.string().optional(), display_name: z.string().optional()})), next_cursor: z.string().nullable()});
export function KeyResourceNames({kind, ids}: {kind: string; ids: string[]}) {
  const actor = useContext(ActorContext), {t} = useTranslation();
  const query = useQuery({
    queryKey: ["circle", actor, "key-resource-names", kind, [...ids].sort()],
    staleTime: 0,
    retry: false,
    queryFn: async ({signal}) => {
      const names: Record<string, string> = {};
      let cursor = "";
      for(let page=0; page<20; page++) {
        const path = kind === "dns_connections" ? "dns-connections" : kind;
        const result = await api("/api/v1/" + path + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""), directory, {signal});
        for(const item of result.items) if(ids.includes(item.id)) names[item.id] = item.name ?? item.display_name ?? item.id;
        if(!result.next_cursor || ids.every(id => id in names)) return {names, complete: !result.next_cursor};
        cursor = result.next_cursor;
      }
      return {names, complete: false};
    },
  });
  return <div className="space-y-2">
    <p className="text-xs text-muted-foreground">{t("keyResources.namesHint")}</p>
    {query.isError && <div role="alert" className="text-xs"><p>{t("keyResources.namesError")}</p><Button variant="outline" size="sm" onClick={() => void query.refetch()}>{t("keyResources.retryNames")}</Button></div>}
    <ul className="space-y-3">{ids.map(id => <li key={id} className="min-w-0">
      <p className="text-sm break-words">{query.isError ? t("keyResources.namesUnknown") : query.isPending ? t("keyResources.namesLoading") : query.data?.names[id] ?? t(query.data?.complete ? "keyResources.namesUnavailable" : "keyResources.namesUnknown")}</p>
      <p className="font-mono text-xs text-muted-foreground break-all">{id}</p>
    </li>)}</ul>
  </div>;
}
