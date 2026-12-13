import { LoginDestination } from "./login-destination";
import { MemberAvatar } from "../../components/member-avatar";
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
  UserRound,
  Menu,
  ArrowLeft,
  ChevronRight,
  LayoutDashboard,
  ClipboardList,
  FolderTree,
  Network,
  Gauge,
  ShieldCheck,
  Megaphone,
} from "lucide-react";
import type { z, sessionSchema } from "@palsproxy/contracts";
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
} from "../../components/ui/dropdown-menu";
import { LanguageSwitch } from "../../components/language-switch";
import { PageBoundary } from "../../components/page-boundary";
import { useInstanceStatus } from "../instance/hooks";
import { UnsavedChangesProvider } from "../../components/unsaved-changes";
import { preservesSubscriptionDraft } from "../../lib/subscription-node-view";
const Sources = lazy(() =>
  import("../source-library/library").then((m) => ({
    default: m.SourceLibrary,
  })),
);
const Subscriptions = lazy(() =>
  import("../subscription-library/library").then((m) => ({
    default: m.SubscriptionLibrary,
  })),
);
const Machines = lazy(() =>
  import("../machine-library/library").then((m) => ({
    default: m.MachineLibrary,
  })),
);
const NodeDetail = lazy(() => import("../machine-library/node-detail"));
const Recipes = lazy(() => import("../recipe-library/library"));
const Groups = lazy(() =>
  import("./groups").then((m) => ({ default: m.Groups })),
);
const Members = lazy(() =>
  import("./members").then((m) => ({ default: m.Members })),
);
const Directory = lazy(() =>
  import("./directory").then((m) => ({ default: m.CircleDirectory })),
);
const Keys = lazy(() => import("./keys").then((m) => ({ default: m.ApiKeys })));
const ActivityPage = lazy(() =>
  import("./activity").then((m) => ({ default: m.Activity })),
);
const Account = lazy(() =>
  import("../auth/account").then((m) => ({ default: m.Account })),
);
const Invitations = lazy(() =>
  import("./invitations").then((m) => ({ default: m.Invitations })),
);
const Operations = lazy(() =>
  import("./operations").then((m) => ({ default: m.Operations })),
);
const SourceGovernance = lazy(() =>
  import("./source-governance").then((m) => ({ default: m.SourceGovernance })),
);
const UsageSettings = lazy(() =>
  import("./usage-settings").then((m) => ({ default: m.UsageSettings })),
);
const AccessSettings = lazy(() =>
  import("./access-settings").then((m) => ({ default: m.AccessSettings })),
);
const Notices = lazy(() =>
  import("./notices").then((m) => ({ default: m.Notices })),
);
const AdminOverview = lazy(() =>
  import("./admin-overview").then((m) => ({ default: m.AdminOverview })),
);
const Site = lazy(() =>
  import("./settings").then((m) => ({ default: m.SiteSettings })),
);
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
      ["/admin/groups", "circle.groups", FolderTree],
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
    <UnsavedChangesProvider preservesForms={preservesSubscriptionDraft}>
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
  const [menu, setMenu] = useState(false);
  const manager = session.member.role !== "member";
  const admin = location.pathname.startsWith("/admin");
  const nav = admin && manager ? adminNav : personalNav;
  const navGroups =
    admin && manager
      ? adminNavGroups
      : [{ label: "shell.personal", items: personalNav }];
  const current = nav.find(([path]) =>
    path === "/admin"
      ? location.pathname === path
      : location.pathname.startsWith(path),
  );
  const navigationType = useNavigationType();
  const previousLocation = useRef(location);
  useEffect(() => {
    setMenu(false);
    const previous = previousLocation.current;
    previousLocation.current = location;
    const returningFromAnchor = navigationType === "POP" && previous.pathname === location.pathname && previous.hash;
    if (!location.hash && !returningFromAnchor) window.scrollTo(0, 0);
  }, [location, navigationType]);
  const navigation = (
    <>
      <Link className="brand" to="/subscriptions">
        <Brand />
      </Link>
      <nav aria-label={t(admin ? "shell.adminNav" : "shell.mainNav")}>
        {navGroups.map((group) => (
          <div className="nav-group" key={group.label}>
            <p>{t(group.label)}</p>
            {group.items.map(([path, label, Icon]) => (
              <NavLink
                key={path}
                to={path}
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
          <Link to={admin ? "/subscriptions" : "/admin/users"}>
            {admin ? <ArrowLeft size={17} /> : <Settings2 size={17} />}{" "}
            {t(admin ? "shell.backPersonal" : "circle.admin")}
          </Link>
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
          </DropdownMenuContent>
        </DropdownMenu>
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
            <span className="truncate max-w-48">
              {site.data?.site_name ?? "PalsProxy"}
            </span>
            <ChevronRight size={14} />
            <strong>
              {t(
                current?.[1] ??
                  (location.pathname === "/login" ||
                  location.pathname === "/join"
                    ? "auth.returnTitle"
                    : location.pathname === "/activity"
                      ? "circle.activity"
                      : "circle.account"),
              )}
            </strong>
          </div>
          <div className="live-language">
            <LanguageSwitch />
          </div>
        </header>
        <main id="main" tabIndex={-1} className="page">
          <PageBoundary key={location.pathname}>
            <Suspense fallback={<Skeleton />}>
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
                <Route path="/subscriptions/:id?" element={<Subscriptions />} />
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
                  element={<Directory manager={manager} />}
                />
                <Route
                  path="/automation"
                  element={<Keys />}
                />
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
                      <AccessSettings owner={session.member.role === "owner"} />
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
                      <Invitations />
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
                  element={
                    manager ? (
                      <Groups manager administration />
                    ) : (
                      <Navigate replace to="/subscriptions" />
                    )
                  }
                />
                <Route
                  path="/admin/site"
                  element={
                    manager ? (
                      <Site />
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
