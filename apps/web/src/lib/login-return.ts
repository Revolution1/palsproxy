const fallback = {to: "/subscriptions", probe: null} as const;
const pages = new Set([
  "/subscriptions", "/subscriptions/new", "/sources", "/sources/new",
  "/machines", "/recipes", "/circle", "/automation", "/activity",
  "/settings/account", "/invitations", "/notices", "/sharing", "/domains", "/pools", "/keys",
  "/admin", "/admin/users", "/admin/invites", "/admin/invitations", "/admin/groups",
  "/admin/updates", "/admin/site", "/admin/access", "/admin/limits", "/admin/resources",
  "/admin/routing-rules", "/admin/refresh-egresses",
  "/admin/operations", "/admin/notices", "/admin/audit",
]);

export type LoginReturn = {to: string; probe: string | null};

/** Only metadata reads may authorize a login destination. Query parameters must
 * never turn the probe into an action or a secret-link retrieval. */
export function loginReturn(value: string | null): LoginReturn {
  if (!value || !value.startsWith("/") || value.startsWith("//") || /[\\#\u0000-\u0020]/.test(value)) return fallback;
  const url = new URL(value, "https://palsproxy.invalid");
  if (url.origin !== "https://palsproxy.invalid") return fallback;
  const path = url.pathname;
  if (pages.has(path)) return {to: path + url.search, probe: null};
  const resource = path.match(/^\/(subscriptions|profiles|sources|machines)\/([a-fA-F0-9-]{36})$/);
  if (resource) {
    const kind = resource[1] === "profiles" ? "subscriptions" : resource[1];
    const target = "/" + kind + "/" + resource[2];
    return {to: target + url.search, probe: target};
  }
  const node = path.match(/^\/machines\/([a-fA-F0-9-]{36})\/nodes\/([a-fA-F0-9-]{36})$/);
  if (node) return {to: path + url.search, probe: path};
  const shared = path.match(/^\/recipes\/shared\/([a-fA-F0-9-]{36})$/);
  if (shared) return {to: path + url.search, probe: "/recipe-shares/" + shared[1]};
  const version = path.match(/^\/recipes\/([a-fA-F0-9-]{36})\/versions\/([1-9][0-9]*)(?:\/apply)?$/);
  if (version) return {to: path + url.search, probe: "/recipes/" + version[1] + "/versions/" + version[2]};
  const builtin = path.match(/^\/recipes\/builtin\/([a-z0-9-]+)\/versions\/([1-9][0-9]*)$/);
  if (builtin) return {to: path + url.search, probe: "/builtin-recipes/" + builtin[1] + "/versions/" + builtin[2]};
  return fallback;
}
