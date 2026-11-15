import type { Principal } from "../services/principal.ts";

/** The same live subscription boundary powers list counts and dependency details. Alias: sub. */
export function recipeSubscriptionAccess(p: Principal) {
  return {
    sql: `sub.owner_id=? ${p.kind === "key" ? "AND EXISTS(SELECT 1 FROM api_keys k,json_each(k.resource_policy,'$.subscriptions.existing_ids') grants WHERE k.token_hash=? AND grants.value=sub.id AND EXISTS(SELECT 1 FROM json_each(k.scopes) scopes WHERE scopes.value='subscriptions:read'))" : ""}`,
    args: [p.id, ...(p.kind === "key" ? [p.hash] : [])],
  };
}
export function recipeSubscriptionCount(p: Principal, binding: string) {
  const access = recipeSubscriptionAccess(p);
  return {
    sql: `CASE WHEN ${p.kind === "key" ? "EXISTS(SELECT 1 FROM api_keys k,json_each(k.scopes) scopes WHERE k.token_hash=? AND scopes.value='subscriptions:read')" : "1"} THEN (SELECT count(*) FROM subscriptions sub WHERE ${access.sql} AND (${binding})) ELSE NULL END`,
    args: [...(p.kind === "key" ? [p.hash] : []), ...access.args],
  };
}
