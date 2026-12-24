import "./style.css";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import i18next from "i18next";
import { initReactI18next, useTranslation } from "react-i18next";
import { Brand } from "./components/brand";
import { Button } from "./components/ui/button";
import { Input } from "./components/ui/input";
import { Label } from "./components/ui/label";
import { Checkbox } from "./components/ui/checkbox";

const zh = {
  title: "在本机配置站点",
  intro:
    "无需 Git 仓库。云平台授权只在本机使用，完成或取消后会尝试撤销。请使用专用 OAuth 应用，以免影响其他连接。",
  install: "安装新站",
  adopt: "接管已有站点",
  installNote:
    "使用空白 Supabase 项目和未占用的 workers.dev 地址。仅支持 GitHub 登录。",
  adoptNote:
    "只读取现有部署和项目状态，保存本机配置。保留原站密钥、域名和登录方式。",
  unavailable: "缺少对应授权配置或已核验的安装 SQL。",
  authorize: "连接云账号",
  only: "只选择目标账号和单个项目。",
  connected: "已连接",
  cancel: "取消并撤权",
  target: "核对站点",
  ref: "Supabase 项目",
  account: "Cloudflare 账户 ID",
  worker: "Worker 名称",
  origin: "站点地址（HTTPS，不带末尾斜杠）",
  secret: "Supabase 运行密钥（sb_secret_）",
  github: "GitHub 登录应用 Client ID",
  githubSecret: "GitHub 登录应用 Client Secret",
  preview: "预检",
  review: "确认站点和版本",
  panel: "面板",
  agent: "Agent",
  commit: "部署提交",
  edit: "修改",
  risk: "确认项目为空且已暂停其他部署。将保存私有密钥、初始化数据库并发布 Worker。执行后无法自动回滚。",
  read: "确认保存原站配置到新目录。不会发布或运行迁移。",
  apply: "确认安装",
  saveConfig: "保存配置",
  working: "正在处理，请保持窗口打开…",
  cancelled: "已取消，未部署。",
  denied: "授权未通过。请核对应用权限、项目范围和有效期，重新启动安装器。",
  failed:
    "操作未完成。先检查本机目录、数据库和 Worker 现状，保留生成的密钥，切勿直接重装。",
  installed:
    "已验证站点。请在新站使用私有目录下 install.json 中的 SETUP_SECRET 绑定所有者，并加密备份目录。",
  adopted:
    "已保存 instance.json。请保留原有密钥，按升级指南准备数据库备份配置。",
  open: "打开站点",
  revoked: "平台已接受撤权请求。",
  manual: "请到两个平台检查应用连接，手动撤销剩余授权。",
  project: "无法确认项目。请核对授权项目和运行状态。",
  domain: "请核对账号的 workers.dev 子域和站点地址。",
  database: "项目已有安装记录或无法验证密钥和数据库，请检查后重试。",
  site: "请检查 Worker 名称、账号权限、站点版本、登录配置和 Wrangler 版本。",
  save: "无法新建私有目录。",
  initialize: "请检查数据库初始化结果。",
  publish: "请检查数据接口和 Worker 发布状态。",
  lost: "会话不可用。请检查终端与部署状态后重新启动。",
  licenses: "第三方许可",
  language: "English",
};
const en: Record<keyof typeof zh, string> = {
  title: "Set up a site locally",
  intro:
    "No Git repository required. This computer requests revocation on completion or cancellation. Use dedicated OAuth apps to avoid disconnecting other integrations.",
  install: "Install a new site",
  adopt: "Connect an existing site",
  installNote:
    "Use a blank Supabase project and an unused workers.dev address. GitHub sign-in only.",
  adoptNote:
    "Read the live deployment and project, then save local settings. Preserve secrets, domain and sign-in.",
  unavailable: "Missing OAuth configuration or approved SQL.",
  authorize: "Connect your accounts",
  only: "Select only the target account and one project.",
  connected: "Connected",
  cancel: "Cancel and revoke",
  target: "Check site details",
  ref: "Supabase project",
  account: "Cloudflare account ID",
  worker: "Worker name",
  origin: "HTTPS site URL without a trailing slash",
  secret: "Supabase secret key (sb_secret_)",
  github: "GitHub sign-in client ID",
  githubSecret: "GitHub sign-in client secret",
  preview: "Preview",
  review: "Verify site and versions",
  panel: "Panel",
  agent: "Agent",
  commit: "Deployment commit",
  edit: "Edit",
  risk: "I confirm the project is blank and other deployments are paused. Save private keys, initialize the database and publish the Worker. No automatic rollback.",
  read: "Save the current site settings in a new directory. No deployment or migration.",
  apply: "Confirm installation",
  saveConfig: "Save settings",
  working: "Working. Keep this window open…",
  cancelled: "Cancelled without deployment.",
  denied:
    "Authorization failed. Check scopes, project selection and expiry, then restart.",
  failed:
    "Incomplete. Check local files, database and Worker before retrying. Keep any generated keys.",
  installed:
    "Site verified. Use SETUP_SECRET from private install.json to claim ownership. Encrypt and back up the directory.",
  adopted:
    "Saved instance.json. Keep existing keys and prepare the database backup configuration before upgrading.",
  open: "Open site",
  revoked: "Revocation requests accepted.",
  manual: "Check both providers and manually revoke any remaining grants.",
  project: "Check the authorized project and its health.",
  domain: "Check the workers.dev subdomain and site URL.",
  database:
    "Check for an existing installation and verify the project key and database.",
  site: "Check Worker name, account permissions, live versions, sign-in details and Wrangler version.",
  save: "Cannot create private directory.",
  initialize: "Check database initialization.",
  publish: "Check the Data API and Worker deployment.",
  lost: "Session unavailable. Check the terminal and deployment before restarting.",
  licenses: "Third-party licenses",
  language: "简体中文",
};

type Mode = "install" | "adopt";
type View = {
  modes: Mode[];
  mode?: Mode;
  scope?: string;
  ref?: string;
  connected: string[];
  plan?: { id: string } & Record<string, string>;
  finished?: string;
  revoked?: boolean;
  error?: string;
  link?: string;
};
function Wizard() {
  const { t, i18n } = useTranslation();
  const [data, set] = useState<View>(),
    [busy, wait] = useState(false),
    [lost, fail] = useState(false),
    [ok, confirm] = useState(false);
  async function act(action: string, fields = {}) {
    wait(true);
    try {
      const res = await fetch("/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...fields }),
      });
      if (!res.ok) throw Error();
      const state = await res.json();
      if (state.redirect) {
        location.assign(state.redirect);
        return;
      }
      confirm(false);
      set(state);
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void act("view");
  }, []);
  const install = data?.mode === "install",
    plan = data?.plan;
  const language = i18n.language === "zh";
  useEffect(() => {
    document.documentElement.lang = language ? "zh-CN" : "en";
  }, [language]);
  return (
    <main className="mx-auto grid w-full max-w-xl gap-6 px-5 py-8 sm:py-14">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-lg font-semibold">
          <Brand />
        </div>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            sessionStorage.setItem("lang", language ? "en" : "zh");
            void i18n.changeLanguage(language ? "en" : "zh");
          }}
        >
          {t("language")}
        </Button>
      </header>
      <section
        className="grid gap-5 rounded-2xl border bg-background p-5 text-sm leading-relaxed shadow-sm sm:p-7"
        aria-busy={busy}
      >
        <h1 className="text-xl font-semibold">
          {t(
            !data?.mode || data.finished
              ? "title"
              : plan
                ? "review"
                : data.connected.length < 2
                  ? "authorize"
                  : "target",
          )}
        </h1>
        {lost ? (
          <p role="alert">{t("lost")}</p>
        ) : (
          data && (
            <>
              {data.finished ? (
                <>
                  <p role="status">
                    {t(
                      data.finished === "done"
                        ? install
                          ? "installed"
                          : "adopted"
                        : data.finished,
                    )}
                  </p>
                  {data.revoked !== undefined && (
                    <p>{t(data.revoked ? "revoked" : "manual")}</p>
                  )}
                  {data.link && (
                    <Button asChild>
                      <a href={data.link}>{t("open")}</a>
                    </Button>
                  )}
                </>
              ) : !data.mode ? (
                <>
                  <p>{t("intro")}</p>
                  {(["install", "adopt"] as Mode[]).map((mode) => (
                    <div className="grid gap-2 border-t pt-4" key={mode}>
                      <p>{t(mode + "Note")}</p>
                      <Button
                        disabled={busy || !data.modes.includes(mode)}
                        variant={mode === "install" ? "default" : "outline"}
                        onClick={() => act(mode)}
                      >
                        {t(mode)}
                      </Button>
                      {!data.modes.includes(mode) && (
                        <small>{t("unavailable")}</small>
                      )}
                    </div>
                  ))}
                </>
              ) : plan ? (
                <>
                  <dl className="grid gap-3">
                    {Object.entries(plan)
                      .filter(([k]) => k !== "id")
                      .map(([key, value]) => (
                        <div key={key}>
                          <dt className="text-xs text-muted-foreground">
                            {t(key)}
                          </dt>
                          <dd className="break-all font-mono">{value}</dd>
                        </div>
                      ))}
                  </dl>
                  <Label className="items-start leading-relaxed">
                    <Checkbox
                      checked={ok}
                      onCheckedChange={(value) => confirm(value === true)}
                    />
                    {t(install ? "risk" : "read")}
                  </Label>
                  <Button
                    disabled={!ok || busy}
                    onClick={() => act("apply", { id: plan.id })}
                  >
                    {t(install ? "apply" : "saveConfig")}
                  </Button>
                  <Button
                    disabled={busy}
                    variant="outline"
                    onClick={() => act("edit")}
                  >
                    {t("edit")}
                  </Button>
                </>
              ) : (
                <>
                  <p>
                    {t(data.mode + "Note")} {t("only")}
                  </p>
                  {data.connected.length < 2 ? (
                    ["Cloudflare", "Supabase"].map((name) => {
                      const provider = name.toLowerCase(),
                        done = data.connected.includes(provider);
                      return (
                        <div key={provider} className="grid gap-2">
                          <Button
                            disabled={busy || done}
                            variant={done ? "outline" : "default"}
                            onClick={() => act("authorize", { provider })}
                          >
                            {name}
                            {done ? " · " + t("connected") : ""}
                          </Button>
                          <small>
                            {provider === "cloudflare"
                              ? data.scope
                              : "projects:read" +
                                (install ? " · database:write" : "")}
                          </small>
                        </div>
                      );
                    })
                  ) : (
                    <form
                      className="grid gap-4"
                      autoComplete="off"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void act(
                          "preview",
                          Object.fromEntries(new FormData(event.currentTarget)),
                        );
                      }}
                    >
                      <p>
                        {t("ref")} · <strong>{data.ref}</strong>
                      </p>
                      {[
                        "account",
                        "worker",
                        "origin",
                        ...(install
                          ? ["secret", "github", "githubSecret"]
                          : []),
                      ].map((name) => (
                        <div className="grid gap-1.5" key={name}>
                          <Label htmlFor={name}>{t(name)}</Label>
                          <Input
                            id={name}
                            name={name}
                            type={/secret/i.test(name) ? "password" : "text"}
                            required
                            spellCheck={false}
                            autoComplete="off"
                          />
                        </div>
                      ))}
                      <Button disabled={busy} type="submit">
                        {t("preview")}
                      </Button>
                    </form>
                  )}
                </>
              )}
              {data.error && (
                <p role="alert" className="text-destructive">
                  {t(data.error)}
                </p>
              )}
              {!data.finished && (
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => act("cancel")}
                >
                  {t("cancel")}
                </Button>
              )}
            </>
          )
        )}
        {busy && <p role="status">{t("working")}</p>}
      </section>
      <a
        className="text-xs text-muted-foreground"
        href="/licenses.txt"
        target="_blank"
        rel="noreferrer"
      >
        {t("licenses")}
      </a>
    </main>
  );
}
void i18next
  .use(initReactI18next)
  .init({
    resources: { zh: { translation: zh }, en: { translation: en } },
    lng:
      sessionStorage.getItem("lang") ??
      (navigator.language.startsWith("zh") ? "zh" : "en"),
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  })
  .then(() => createRoot(document.getElementById("root")!).render(<Wizard />));
