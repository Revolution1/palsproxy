import { LoginDestination } from "./login-destination";
import { MemberAvatar } from "../../components/member-avatar";
import { GitHubMark } from "../../components/github-mark";
import { Brand } from "../../components/brand";
import {
  createContext,
  useContext,
  lazy,
  Suspense,
  useState,
  useRef,
  useEffect,
} from "react";
import {
  createHashRouter,
  RouterProvider,
  Routes,
  Route,
  Navigate,
  NavLink,
  Link,
  useLocation,
  useNavigationType,
} from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Layers,
  Radio,
  Users,
  Code2,
  Server,
  TerminalSquare,
  Activity,
  Settings2,
  Mail,
  LogOut,
  UserRound,
  Menu,
  ArrowLeft,
  LayoutDashboard,
  ClipboardList,
  Network,
  ListFilter,
  Waypoints,
  Gauge,
  ShieldCheck,
  Megaphone,
} from "lucide-react";
import type { z, sessionSchema } from "@palsproxy/contracts";
import { useAvailableUpdate, updateVersion } from "./available-update";
import { Badge } from "../../components/ui/badge";
import { ActorContext } from "./hooks";
import { Skeleton } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "../../components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "../../components/ui/dropdown-menu";
import { LanguageSwitch } from "../../components/language-switch";
import {
  PageBreadcrumbs,
  PageTrailContext,
  type PageTrail,
} from "../../components/page-trail";
import { PageBoundary } from "../../components/page-boundary";
import { useInstanceStatus } from "../instance/hooks";
import { useLogout } from "../auth/hooks";
import { errorKey } from "../../i18n";
import { useUnsavedChanges, UnsavedChangesProvider } from "../../components/unsaved-changes";
import { preservesSubscriptionDraft } from "../../lib/subscription-node-view";
import { pages, preloadPage } from "./pages";
const Sources = lazy(pages["/sources"]);
const Subscriptions = lazy(pages["/subscriptions"]);
const Machines = lazy(pages["/machines"]);
const NodeDetail = lazy(pages["/machines/nodes"]);
const Recipes = lazy(pages["/recipes"]);
const Members = lazy(pages["/admin/users"]);
const Directory = lazy(pages["/circle"]);
const Keys = lazy(pages["/automation"]);
const ActivityPage = lazy(pages["/activity"]);
const Account = lazy(pages["/settings/account"]);
const Invitations = lazy(pages["/invitations"]);
const Operations = lazy(pages["/admin/operations"]);
const SourceGovernance = lazy(pages["/admin/resources"]);
const RoutingRulesPage = lazy(pages["/admin/routing-rules"]);
const RefreshEgresses = lazy(pages["/admin/refresh-egresses"]);
const UsageSettings = lazy(pages["/admin/limits"]);
const AccessSettings = lazy(pages["/admin/access"]);
const Notices = lazy(pages["/notices"]);
const AdminOverview = lazy(pages["/admin"]);
const Updates = lazy(pages["/admin/updates"]);
const Site = lazy(pages["/admin/site"]);
type Props = {
  session: z.infer<typeof sessionSchema>;
  passwordEnabled: boolean;
};
const personalNav = [
  ["/subscriptions", "subscriptions.title", Layers],
  ["/sources", "sources.title", Radio],
  ["/circle", "circle.title", Users],
  ["/notices", "notices.title", Megaphone],
  ["/invitations", "circle.invitations", Mail],
  ["/recipes", "recipes.title", Code2],
  ["/machines", "machines.title", Server],
  ["/automation", "shell.automation", TerminalSquare],
] as const;
const adminNavGroups = [
  {
    label: "shell.adminOverview",
    items: [["/admin", "adminOverview.title", LayoutDashboard]],
  },
  {
    label: "shell.adminPeople",
    items: [
      ["/admin/users", "circle.memberAdmin", Users],
      ["/admin/invites", "circle.invitations", Mail],
    ],
  },
  {
    label: "shell.adminSite",
    items: [
      ["/admin/site", "circle.site", Settings2],
      ["/admin/access", "accessSettings.title", ShieldCheck],
      ["/admin/notices", "notices.adminTitle", Megaphone],
    ],
  },
  {
    label: "shell.adminResources",
    items: [
      ["/admin/resources", "governance.title", Network],
      ["/admin/routing-rules", "hotRules.title", ListFilter],
      ["/admin/refresh-egresses", "egress.title", Waypoints],
      ["/admin/limits", "usageSettings.title", Gauge],
      ["/admin/operations", "operations.title", Activity],
      ["/admin/audit", "adminAudit.title", ClipboardList],
    ],
  },
] as const;
type AdminNavItem = (typeof adminNavGroups)[number]["items"][number];
const adminNav = adminNavGroups.flatMap<AdminNavItem>((group) => group.items);
export function Workspace(props: Props) {
  const [router] = useState(() =>
    createHashRouter([{ path: "*", element: <WorkspaceRoute /> }]),
  );
  return (
    <ActorContext.Provider value={props.session.member.id}>
      <WorkspaceContext.Provider value={props}>
        <RouterProvider router={router} />
      </WorkspaceContext.Provider>
    </ActorContext.Provider>
  );
}
const WorkspaceContext = createContext<Props | null>(null);
function WorkspaceRoute() {
  const props = useContext(WorkspaceContext)!;
  return (
    <UnsavedChangesProvider
      preservesForms={(from, to) =>
        (from.pathname === "/admin/routing-rules" && to.pathname === from.pathname) ||
        preservesSubscriptionDraft(from, to)
      }
    >
      <WorkspaceLayout {...props} />
    </UnsavedChangesProvider>
  );
}
function LegacyResourcePage({ kind }: { kind: "domains" | "pools" }) {
  const { t } = useTranslation();
  return (
    <section className="panel space-y-4">
      <h1>{t("legacy." + kind + "Title")}</h1>
      <p className="text-muted-foreground">{t("legacy." + kind + "Hint")}</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link to={kind === "domains" ? "/machines" : "/sources"}>
            {t(kind === "domains" ? "machines.title" : "sources.title")}
          </Link>
        </Button>
        {kind === "pools" && (
          <Button asChild variant="outline">
            <Link to="/subscriptions">{t("subscriptions.title")}</Link>
          </Button>
        )}
      </div>
    </section>
  );
}
function WorkspaceLayout({ session, passwordEnabled }: Props) {
  const { t } = useTranslation();
  const location = useLocation();
  const site = useInstanceStatus();
  const logout = useLogout();
  const guard = useUnsavedChanges(false);
  const [menu, setMenu] = useState(false);
  const manager = session.member.role !== "member";
  const admin = location.pathname.startsWith("/admin");
  const update = useAvailableUpdate(session.member.role === "owner" && !admin);
  const version =
    session.member.role === "owner" && !update.isError && updateVersion(update.data);
  const layout =
    /\/(new|site|updates|routing-rules|limits|access|account)$/.test(location.pathname) ||
    location.search.includes("tab=settings")
      ? "form"
      : /^\/(sources|machines|subscriptions)\//.test(location.pathname)
        ? "detail"
        : "list";
  useEffect(() => {
    try {
      sessionStorage.setItem("palsproxy.layout", layout);
    } catch {}
  }, [layout]);
  const nav = admin && manager ? adminNav : personalNav;
  const navGroups =
    admin && manager
      ? adminNavGroups
      : [{ label: "shell.personal", items: personalNav }];
  const [resource, setResource] = useState<PageTrail | null>(null);
  const path = location.pathname.replace(/\/+$/, "") || "/";
  const current = nav.find(
    ([base]) =>
      path === base ||
      (["/subscriptions", "/sources", "/machines", "/recipes"].includes(base) &&
        path.startsWith(base + "/")),
  );
  const secondary: Record<string, string> = {
    "/admin/updates": "siteUpgrade.title",
    "/login": "auth.returnTitle",
    "/join": "auth.returnTitle",
    "/activity": "circle.activity",
    "/settings/account": "sessions.accountTitle",
    "/domains": "legacy.domainsTitle",
    "/pools": "legacy.poolsTitle",
  };
  const section = {
    label: t(current?.[1] ?? secondary[path] ?? "shell.notFound"),
    to: current?.[0],
  };
  const page =
    path === "/sources/new"
      ? {
          pathname: path,
          title: t("sources.add"),
          backTo: "/sources" + location.search,
        }
      : resource?.pathname === location.pathname
        ? resource
        : undefined;
  const navigationType = useNavigationType();
  const previousLocation = useRef(location);
  useEffect(() => {
    setMenu(false);
    const previous = previousLocation.current;
    previousLocation.current = location;
    const returningFromAnchor =
      navigationType === "POP" &&
      previous.pathname === location.pathname &&
      previous.hash;
    const switchingExample = previous.pathname === "/automation" &&
      location.pathname === previous.pathname &&
      new URLSearchParams(previous.search).get("task") !== new URLSearchParams(location.search).get("task");
    // Disclosure, filter and pagination URLs still refer to the same editor.
    if (
      !location.hash &&
      !returningFromAnchor &&
      !switchingExample &&
      !preservesSubscriptionDraft(previous, location)
    ) {
      window.scrollTo(0, 0);
    }
  }, [location, navigationType]);
  const navigation = (
    <>
      <Link className="brand" to="/subscriptions">
        <Brand />
      </Link>
      <nav
        className={admin ? "admin-nav" : undefined}
        aria-label={t(admin ? "shell.adminNav" : "shell.mainNav")}
      >
        {navGroups.map((group) => (
          <div className="nav-group" key={group.label}>
            <p>{t(group.label)}</p>
            {group.items.map(([path, label, Icon]) => (
              <NavLink
                key={path}
                to={path}
                onMouseEnter={() => preloadPage(path)}
                onFocus={() => preloadPage(path)}
                end={path === "/admin"}
                onClick={() => setMenu(false)}
              >
                <Icon size={18} aria-hidden="true" />
                {t(label)}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="sidebar-bottom">
        {manager && (
          <div className="admin-entry">
            <Link to={admin ? "/subscriptions" : "/admin/users"}>
              {admin ? <ArrowLeft size={17} /> : <Settings2 size={17} />}{" "}
              {t(admin ? "shell.backPersonal" : "circle.admin")}
            </Link>
            {!admin && version && (
              <Link
                to="/admin/updates"
                className="inline-flex min-h-11 items-center"
                title={t(update.data?.source === "recommended" && update.data.status === "agentUpdate"
                  ? "updates.newAgent" : "updates.newVersion", { version })}
              >
                <Badge variant="info" className="whitespace-nowrap">{t("updates.badge")}</Badge>
              </Link>
            )}
          </div>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="account-trigger">
              <MemberAvatar
                member={session.member}
                className="size-9 shrink-0"
              />
              <span className="min-w-0 truncate text-left">
                {session.member.display_name}
                <small>{t("auth." + session.member.role)}</small>
              </span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem asChild>
              <Link to="/settings/account">
                <UserRound size={16} />
                {t("circle.account")}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link to="/activity">
                <Activity size={16} />
                {t("circle.activity")}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={logout.isPending} onSelect={()=>{setMenu(false);guard.discard(()=>logout.mutate())}}>
              <LogOut size={16}/>{t("common.logout")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="mt-1 flex items-center justify-between gap-1 pl-3 pr-1">
          <p className="text-xs text-muted-foreground">
            PalsProxy v{__PP_BUILD__.version} · {t("release." + __PP_BUILD__.channel)}
          </p>
          <Button asChild variant="ghost" size="icon-sm">
            <a
              href="https://github.com/Revolution1/palsproxy"
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t("shell.githubRepo")}
              title={t("shell.githubRepo")}
            >
              <GitHubMark />
            </a>
          </Button>
        </div>
        {logout.error && <p role="alert" className="text-sm text-destructive">{t(errorKey(logout.error))}</p>}
      </div>
    </>
  );
  return (
    <div className="live-workspace">
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        {t("shell.skip")}
      </a>
      <aside className="sidebar">{navigation}</aside>
      <Sheet open={menu} onOpenChange={setMenu}>
        <SheetContent side="left" className="w-72 overflow-y-auto p-5">
          <SheetHeader>
            <SheetTitle>{t("shell.navigation")}</SheetTitle>
            <SheetDescription>{t("shell.chooseTask")}</SheetDescription>
          </SheetHeader>
          <div className="mobile-nav">{navigation}</div>
        </SheetContent>
      </Sheet>
      <div className="app-content">
        <header className="topbar">
          <div className="row min-w-0">
            <Button
              variant="ghost"
              className="mobile-menu"
              aria-label={t("shell.openNav")}
              onClick={() => setMenu(true)}
            >
              <Menu size={20} />
            </Button>
            <PageBreadcrumbs
              site={site.data?.site_name ?? "PalsProxy"}
              section={section}
              page={page}
              admin={admin && manager}
            />
          </div>
          <div className="live-language">
            <LanguageSwitch />
          </div>
        </header>
        <main id="main" tabIndex={-1} className="page">
          <PageBoundary key={location.pathname}>
            <PageTrailContext.Provider value={setResource}>
              <Suspense fallback={<Skeleton variant={layout} />}>
                <Routes>
                  <Route
                    path="/"
                    element={<Navigate replace to="/subscriptions" />}
                  />
                  <Route path="/login" element={<LoginDestination />} />
                  <Route path="/join" element={<LoginDestination />} />
                  <Route
                    path="/sharing"
                    element={<Navigate replace to="/circle?tab=shares" />}
                  />
                  <Route
                    path="/domains"
                    element={<LegacyResourcePage kind="domains" />}
                  />
                  <Route
                    path="/pools"
                    element={<LegacyResourcePage kind="pools" />}
                  />
                  <Route
                    path="/subscriptions/:id?"
                    element={<Subscriptions />}
                  />
                  <Route path="/profiles/:id" element={<Subscriptions />} />
                  <Route path="/sources/:id?" element={<Sources />} />
                  <Route path="/machines/:id?" element={<Machines />} />
                  <Route
                    path="/machines/:id/nodes/:nodeId"
                    element={<NodeDetail />}
                  />
                  <Route path="/recipes/*" element={<Recipes />} />
                  <Route
                    path="/circle"
                    element={<Directory />}
                  />
                  <Route path="/automation" element={<Keys />} />
                  <Route
                    path="/keys"
                    element={<Navigate replace to="/automation" />}
                  />
                  <Route
                    path="/admin/audit"
                    element={
                      manager ? (
                        <ActivityPage audit />
                      ) : (
                        <Navigate replace to="/subscriptions" />
                      )
                    }
                  />
                  <Route path="/invitations" element={<Invitations />} />
                  <Route
                    path="/admin/operations"
                    element={
                      manager ? (
                        <Operations />
                      ) : (
                        <Navigate replace to="/subscriptions" />
                      )
                    }
                  />
                  <Route
                    path="/admin/resources"
                    element={
                      manager ? (
                        <SourceGovernance />
                      ) : (
                        <Navigate replace to="/subscriptions" />
                      )
                    }
                  />
                  <Route
                    path="/admin/routing-rules"
                    element={
                      manager ? (
                        <RoutingRulesPage />
                      ) : (
                        <Navigate replace to="/subscriptions" />
                      )
                    }
                  />
                  <Route
                    path="/admin/refresh-egresses"
                    element={
                      manager ? (
                        <RefreshEgresses />
                      ) : (
                        <Navigate replace to="/subscriptions" />
                      )
                    }
                  />
                  <Route
                    path="/admin/limits"
                    element={
                      manager ? (
                        <UsageSettings />
                      ) : (
                        <Navigate replace to="/subscriptions" />
                      )
                    }
                  />
                  <Route
                    path="/admin/access"
                    element={
                      manager ? (
                        <AccessSettings
                          owner={session.member.role === "owner"}
                        />
                      ) : (
                        <Navigate replace to="/subscriptions" />
                      )
                    }
                  />
                  <Route path="/notices" element={<Notices />} />
                  <Route
                    path="/admin/notices"
                    element={
                      manager ? (
                        <Notices managed />
                      ) : (
                        <Navigate replace to="/subscriptions" />
                      )
                    }
                  />
                  <Route path="/activity" element={<ActivityPage />} />
                  <Route
                    path="/settings/account"
                    element={
                      <Account
                        session={session}
                        passwordEnabled={passwordEnabled}
                      />
                    }
                  />
                  <Route
                    path="/admin"
                    element={
                      manager ? (
                        <AdminOverview />
                      ) : (
                        <Navigate replace to="/subscriptions" />
                      )
                    }
                  />
                  <Route
                    path="/admin/users"
                    element={
                      manager ? (
                        <Members
                          manager
                          owner={session.member.role === "owner"}
                        />
                      ) : (
                        <Navigate replace to="/subscriptions" />
                      )
                    }
                  />
                  <Route
                    path="/admin/invites"
                    element={
                      manager ? (
                        <Invitations managed />
                      ) : (
                        <Navigate replace to="/subscriptions" />
                      )
                    }
                  />
                  <Route
                    path="/admin/invitations"
                    element={<Navigate replace to="/admin/invites" />}
                  />
                  <Route
                    path="/admin/groups"
                    element={<Navigate replace to="/circle?tab=groups" />}
                  />
                  <Route
                    path="/admin/updates"
                    element={
                      session.member.role === "owner" ? (
                        <Updates />
                      ) : (
                        <Navigate replace to="/subscriptions" />
                      )
                    }
                  />
                  <Route
                    path="/admin/site"
                    element={
                      manager ? (
                        <Site owner={session.member.role === "owner"} />
                      ) : (
                        <Navigate replace to="/subscriptions" />
                      )
                    }
                  />
                  <Route
                    path="*"
                    element={
                      <section className="panel">
                        <h1>{t("shell.notFound")}</h1>
                        <Button asChild variant="outline">
                          <Link to="/subscriptions">
                            {t("shell.backPersonal")}
                          </Link>
                        </Button>
                      </section>
                    }
                  />
                </Routes>
              </Suspense>
            </PageTrailContext.Provider>
          </PageBoundary>
        </main>
        <footer className="footer">
          <span>PalsProxy · Built for your circle.</span>
          <span className="max-w-lg whitespace-pre-wrap break-words">
            {site.data?.description || t("common.tagline")}
          </span>
          {site.data?.help_url?.startsWith("https://") && (
            <a href={site.data.help_url} target="_blank" rel="noreferrer">
              {t("siteSettings.helpLink")}
            </a>
          )}
        </footer>
      </div>
    </div>
  );
}
