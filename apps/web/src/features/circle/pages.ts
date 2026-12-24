// Only load code. The authenticated route owns the queries and error UI.
export const pages = {
  "/sources": () =>
    import("../source-library/library").then((m) => ({
      default: m.SourceLibrary,
    })),
  "/subscriptions": () =>
    import("../subscription-library/library").then((m) => ({
      default: m.SubscriptionLibrary,
    })),
  "/machines": () =>
    import("../machine-library/library").then((m) => ({
      default: m.MachineLibrary,
    })),
  "/machines/nodes": () => import("../machine-library/node-detail"),
  "/recipes": () => import("../recipe-library/library"),
  "/admin/users": () =>
    import("./members").then((m) => ({ default: m.Members })),
  "/circle": () =>
    import("./directory").then((m) => ({ default: m.CircleDirectory })),
  "/automation": () => import("./keys").then((m) => ({ default: m.ApiKeys })),
  "/activity": () =>
    import("./activity").then((m) => ({ default: m.Activity })),
  "/settings/account": () =>
    import("../auth/account").then((m) => ({ default: m.Account })),
  "/invitations": () =>
    import("./invitations").then((m) => ({ default: m.Invitations })),
  "/admin/operations": () =>
    import("./operations").then((m) => ({ default: m.Operations })),
  "/admin/resources": () =>
    import("./source-governance").then((m) => ({
      default: m.SourceGovernance,
    })),
  "/admin/routing-rules": () =>
    import("./routing-rules").then((m) => ({ default: m.RoutingRulesPage })),
  "/admin/refresh-egresses": () =>
    import("./refresh-egresses").then((m) => ({ default: m.RefreshEgresses })),
  "/admin/limits": () =>
    import("./usage-settings").then((m) => ({ default: m.UsageSettings })),
  "/admin/access": () =>
    import("./access-settings").then((m) => ({ default: m.AccessSettings })),
  "/notices": () => import("./notices").then((m) => ({ default: m.Notices })),
  "/admin": () =>
    import("./admin-overview").then((m) => ({ default: m.AdminOverview })),
  "/admin/updates": () => import("./site-upgrade"),
  "/admin/site": () =>
    import("./settings").then((m) => ({ default: m.SiteSettings })),
};

export function preloadPage(path: string) {
  const target =
    path === "/admin/audit"
      ? "/activity"
      : path === "/admin/invites"
        ? "/invitations"
        : path === "/admin/notices"
          ? "/notices"
          : /^\/machines\/[^/]+\/nodes\/[^/]+$/.test(path)
            ? "/machines/nodes"
            : (path.match(
                /^\/(machines|subscriptions|sources|recipes)(?=\/|$)/,
              )?.[0] ?? path);
  if (target === "/subscriptions" && /^\/subscriptions\/[^/]+$/.test(path)) {
    const module = path === "/subscriptions/new"
      ? import("../subscription-library/editor")
      : import("../subscription-library/detail");
    void module.catch(() => {});
  }
  if (Object.hasOwn(pages, target))
    void pages[target as keyof typeof pages]().catch(() => {});
}
