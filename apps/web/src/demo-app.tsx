import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "./components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "./components/ui/sheet";
import { SelectField } from "./components/fields";
import { Brand } from "./components/brand";

import { TooltipProvider } from "./components/ui/tooltip";
import { Label } from "./components/ui/label";

import { lazy, Suspense, useState } from "react";

import {
  HashRouter,
  NavLink,
  Route,
  Routes,
  Navigate,
  useLocation,
  Link,
} from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Layers,
  Radio,
  Code2,
  Server,
  TerminalSquare,
  Settings2,
  Users,
  Mail,
  ShieldCheck,
  Gauge,
  Activity,
  Megaphone,
  ClipboardList,
  LayoutDashboard,
  PanelLeftClose,
  Menu,
  ArrowLeft,
  Network,
} from "lucide-react";
import { DemoProvider, useDemo } from "./demo/context";
import { Skeleton } from "./components/ui/common";
import { Button } from "./components/ui/button";
import "./style.css";
import { PageBoundary } from "./components/page-boundary";
const MemberPages = lazy(() => import("./pages/member"));
const Workspace = lazy(() => import("./pages/workspace"));
const AdminPages = lazy(() => import("./pages/admin"));
const InfrastructurePage = lazy(() => import("./pages/infrastructure"));
const userNav = [
  {
    group: "个人空间",
    items: [
      ["/subscriptions", "我的订阅", Layers],
      ["/sources", "来源库", Radio],
      ["/circle", "朋友圈", Users],
      ["/recipes", "模板与脚本", Code2],
      ["/machines", "自建服务器", Server],
      ["/automation", "API 与自动化", TerminalSquare],
    ],
  },
] as const;
const adminNav = [
  { group: "概览", items: [["/admin", "管理概览", LayoutDashboard]] },
  {
    group: "用户与邀请",
    items: [
      ["/admin/users", "用户管理", Users],
      ["/admin/invitations", "邀请管理", Mail],
    ],
  },
  {
    group: "站点",
    items: [
      ["/admin/site", "站点设置", Settings2],
      ["/admin/access", "注册与访问", ShieldCheck],
      ["/admin/notices", "通知与公告", Megaphone],
    ],
  },
  {
    group: "资源与运行",
    items: [
      ["/admin/resources", "资源治理", Network],
      ["/admin/limits", "用量与限制", Gauge],
      ["/admin/operations", "运行与任务", Activity],
      ["/admin/audit", "审计日志", ClipboardList],
    ],
  },
] as const;
function App() {
  const { role, setRole } = useDemo();
  const location = useLocation();
  const admin = location.pathname.startsWith("/admin");
  const [menu, setMenu] = useState(false);
  const nav = admin && role === "owner" ? adminNav : userNav;
  const navigation = (
    <>
      <Link
        className="brand"
        to="/subscriptions"
        onClick={() => setMenu(false)}
      >
        <Brand />
      </Link>
      <nav aria-label={admin ? "管理后台导航" : "主导航"}>
        {nav.map((group) => (
          <div className="nav-group" key={group.group}>
            <p>{group.group}</p>
            {group.items.map(([to, label, Icon]) => (
              <NavLink
                end={to === "/admin"}
                to={to}
                key={to}
                onClick={() => setMenu(false)}
              >
                <Icon size={18} />
                {label}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="sidebar-bottom">
        {admin ? (
          <Link to="/subscriptions" onClick={() => setMenu(false)}>
            <ArrowLeft size={17} />
            返回个人空间
          </Link>
        ) : (
          role === "owner" && (
            <Link to="/admin" onClick={() => setMenu(false)}>
              <Settings2 size={17} />
              管理后台
              <ArrowUp />
            </Link>
          )
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="account-trigger">
              <span className="avatar">A</span>
              <span>
                Alex
                <small>
                  {role === "owner" ? "站点所有者" : "普通成员 · 演示"}
                </small>
              </span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem asChild>
              <Link to="/settings/account" onClick={() => setMenu(false)}>
                账户设置
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link to="/activity" onClick={() => setMenu(false)}>
                活动记录
              </Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  );
  return (
    <>
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        跳到主要内容
      </a>
      <aside className="sidebar">{navigation}</aside>
      <Sheet open={menu} onOpenChange={setMenu}>
        <SheetContent side="left" className="w-72 overflow-y-auto p-5">
          <SheetHeader>
            <SheetTitle>导航</SheetTitle>
            <SheetDescription>选择要完成的任务</SheetDescription>
          </SheetHeader>
          <div className="mobile-nav">{navigation}</div>
        </SheetContent>
      </Sheet>
      <div className="app-content">
        <header className="topbar">
          <div className="row">
            <Button
              className="mobile-menu"
              variant="ghost"
              aria-label="打开导航"
              onClick={() => setMenu(true)}
            >
              <Menu size={20} />
            </Button>
            <PanelLeftClose className="desktop-only" size={18} />
            <span>工作空间</span>
            <span className="muted">/</span>
            <strong>{admin ? "管理后台" : "个人空间"}</strong>
          </div>
          <div className="row">
            <span className="demo-label">交互原型</span>
            <Label className="role-select">
              <span className="sr-only">演示身份</span>
              <SelectField
                value={role}
                onChange={(e) => setRole(e.target.value as "owner" | "member")}
              >
                <option value="owner">所有者视角</option>
                <option value="member">成员视角</option>
              </SelectField>
            </Label>
          </div>
        </header>
        <div className="demo-banner">
          <span className="status-dot" />
          当前使用模拟数据，操作仅保留在本次页面会话；刷新后重置。未连接业务
          API。
        </div>
        <main id="main" tabIndex={-1} className="page">
          <PageBoundary key={location.pathname}>
            <Suspense fallback={<Skeleton />}>
              <Routes>
                <Route
                  path="/"
                  element={<Navigate replace to="/subscriptions" />}
                />
                <Route path="/profiles/:id" element={<Workspace />} />
                <Route path="/machines" element={<InfrastructurePage />} />
                <Route path="/machines/:id" element={<InfrastructurePage />} />
                <Route
                  path="/machines/:id/nodes/:nodeId"
                  element={<InfrastructurePage />}
                />
                <Route
                  path="/domains"
                  element={<Navigate replace to="/machines" />}
                />
                <Route
                  path="/admin/*"
                  element={
                    role === "owner" ? (
                      <AdminPages />
                    ) : (
                      <div className="panel">
                        <h1>此视角没有管理权限</h1>
                        <p>
                          切换为所有者视角可体验后台。正式权限将由服务端校验。
                        </p>
                        <Link to="/subscriptions">返回我的订阅</Link>
                      </div>
                    )
                  }
                />
                <Route path="/*" element={<MemberPages />} />
              </Routes>
            </Suspense>
          </PageBoundary>
        </main>
        <footer className="footer">
          <span>PalsProxy · Built for your circle.</span>
          <span>分享由你决定，连接由你掌握。</span>
        </footer>
      </div>
    </>
  );
}
function ArrowUp() {
  return <span className="nav-arrow">↗</span>;
}
const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});
export default function DemoApplication() {
  return (
    <QueryClientProvider client={client}>
      <HashRouter>
        <DemoProvider>
          <TooltipProvider delayDuration={300} skipDelayDuration={100}>
            <App />
          </TooltipProvider>
        </DemoProvider>
      </HashRouter>
    </QueryClientProvider>
  );
}
