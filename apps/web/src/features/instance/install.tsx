import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ExternalLink, Download } from "lucide-react";
import {
  recommendationsSchema,
  recommendedDeployment,
  recommendationsURL,
  systemStatusSchema,
  type RecommendedDeployment,
} from "@palsproxy/contracts";
import { Brand } from "../../components/brand";
import { LanguageSwitch } from "../../components/language-switch";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Checkbox } from "../../components/ui/checkbox";
import { Label } from "../../components/ui/label";
import { Skeleton } from "../../components/ui/skeleton";

const guide =
  "https://github.com/Revolution1/palsproxy/blob/main/docs/supabase-self-hosting.md";
const buttonURL =
  "https://deploy.workers.cloudflare.com/?url=https://github.com/Revolution1/palsproxy";
const panel = "space-y-4 rounded-xl border bg-card p-5 sm:p-6";
const link = "inline-flex items-center gap-1 underline underline-offset-4";
const options: RequestInit = {
  cache: "no-store",
  redirect: "error",
  referrerPolicy: "no-referrer",
  credentials: "omit",
};
async function read(url: string, signal: AbortSignal) {
  const r = await fetch(url, {
    ...options,
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
  });
  if (!r.ok) throw Error();
  return r.json();
}
function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function saveRecovery() {
  const random = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(32)), (v) =>
      v.toString(16).padStart(2, "0"),
    ).join("");
  download(
    "palsproxy-recovery.json",
    new Blob(
      [
        JSON.stringify(
          { DATA_ENCRYPTION_KEY: random(), SETUP_SECRET: random() },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    ),
  );
}
function validOrigin(value: string) {
  try {
    const url = new URL(value);
    return (
      value === url.origin &&
      url.protocol === "https:" &&
      !url.port &&
      url.hostname.includes(".") &&
      !url.hostname.endsWith(".example.com")
    );
  } catch {
    return false;
  }
}
function Launch({ target }: { target: RecommendedDeployment }) {
  const { t } = useTranslation();
  const [origin, setOrigin] = useState("");
  const [generated, setGenerated] = useState(false);
  const [saved, setSaved] = useState(false);
  const valid = validOrigin(origin);
  return (
    <>
      <section className={panel}>
        <h2 className="font-semibold text-base">{t("installer.accounts")}</h2>
        <p>{t("installer.accountsHelp")}</p>
        <div className="flex flex-wrap gap-4">
          <a
            className={link}
            target="_blank"
            rel="noreferrer"
            href="https://supabase.com/dashboard/new"
          >
            {t("installer.project")}{" "}
            <ExternalLink className="size-4" aria-hidden />
          </a>
          <a
            className={link}
            target="_blank"
            rel="noreferrer"
            href="https://github.com/settings/applications/new"
          >
            {t("installer.github")}{" "}
            <ExternalLink className="size-4" aria-hidden />
          </a>
        </div>
        <div className="space-y-2">
          <Label htmlFor="install-origin">{t("installer.origin")}</Label>
          <Input
            id="install-origin"
            type="url"
            autoComplete="off"
            value={origin}
            placeholder="https://panel.example.org"
            onChange={(e) => setOrigin(e.target.value.trim())}
          />
          {origin && !valid && (
            <p role="alert" className="text-destructive">
              {t("installer.invalid")}
            </p>
          )}
        </div>
        {valid && (
          <div className="space-y-1">
            <Label htmlFor="install-callback">{t("installer.callback")}</Label>
            <code
              id="install-callback"
              className="block select-all break-all bg-muted rounded-md p-3"
            >
              {origin}/api/v1/auth/github/callback
            </code>
          </div>
        )}
      </section>
      <section className={panel}>
        <h2 className="font-semibold text-base">{t("installer.keys")}</h2>
        <p>{t("installer.keysHelp")}</p>
        <Button
          type="button"
          variant="outline"
          disabled={generated}
          onClick={() => {
            saveRecovery();
            setGenerated(true);
          }}
        >
          <Download aria-hidden />
          {t(generated ? "installer.downloaded" : "installer.download")}
        </Button>
        <Label className="flex items-start gap-3 leading-relaxed">
          <Checkbox
            checked={saved}
            onCheckedChange={(v) => setSaved(v === true)}
          />
          {t("installer.saved")}
        </Label>
      </section>
      <section className={panel}>
        <h2 className="font-semibold text-base">{t("installer.deploy")}</h2>
        <p>{t("installer.deployHelp")}</p>
        <code className="block select-all rounded-md bg-muted p-3 break-all">
          pnpm site:install {target.deployment_commit}
        </code>
        <p>{t("installer.secrets")}</p>
        <div className="flex flex-wrap items-center gap-4">
          {valid && saved ? (
            <>
              <Button asChild>
                <a rel="noreferrer" target="_blank" href={buttonURL}>
                  {t("installer.create")}
                </a>
              </Button>
              <a
                className={link}
                href={origin + "/install/site"}
                rel="noreferrer"
                target="_blank"
              >
                {t("installer.continue")}
                <ExternalLink className="size-4" aria-hidden />
              </a>
            </>
          ) : (
            <p className="text-muted-foreground">{t("installer.required")}</p>
          )}
        </div>
      </section>
    </>
  );
}

function Database({
  target,
  refresh,
}: {
  target: RecommendedDeployment;
  refresh: () => void;
}) {
  const { t } = useTranslation();
  const [empty, setEmpty] = useState(false);
  const sql = useQuery({
    queryKey: ["install-sql", target.browser_install_sha256],
    enabled: empty,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const r = await fetch("/install/palsproxy.sql", {
        ...options,
        signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
      });
      if (!r.ok) throw Error();
      const bytes = await r.arrayBuffer();
      const sum = Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
        (v) => v.toString(16).padStart(2, "0"),
      ).join("");
      if (sum !== target.browser_install_sha256) throw Error();
      return new Blob([bytes], { type: "text/plain" });
    },
  });
  return (
    <section className={panel}>
      <h2 className="text-base font-semibold">{t("installer.database")}</h2>
      <p>{t("installer.databaseHelp")}</p>
      <Label className="flex items-start gap-3 leading-relaxed">
        <Checkbox
          checked={empty}
          onCheckedChange={(v) => setEmpty(v === true)}
        />
        {t("installer.empty")}
      </Label>
      {empty && (
        <>
          {sql.isError ? (
            <div className="space-y-2">
              <p role="alert">{t("installer.badSQL")}</p>
              <Button
                variant="outline"
                onClick={() => void sql.refetch()}
                disabled={sql.isFetching}
              >
                {t("installer.retrySQL")}
              </Button>
            </div>
          ) : sql.data ? (
            <>
              <code className="mt-3 block break-all text-xs text-muted-foreground">
                SHA-256 · {target.browser_install_sha256}
              </code>
              <Button
                variant="outline"
                onClick={() => download("palsproxy.sql", sql.data)}
              >
                <Download aria-hidden />
                {t("installer.sql")}
              </Button>
              <p>{t("installer.editor")}</p>
              <a
                className={link}
                href="https://supabase.com/dashboard/projects"
                rel="noreferrer"
                target="_blank"
              >
                {t("installer.openEditor")}
              </a>
            </>
          ) : (
            <Skeleton className="h-10 w-48" />
          )}
        </>
      )}
      <div>
        <Button onClick={refresh}>{t("installer.retry")}</Button>
      </div>
    </section>
  );
}
export default function Install() {
  const { t } = useTranslation();
  const own = location.pathname.replace(/\/$/, "") === "/install/site";
  const check = useQuery({
    queryKey: ["browser-install", own],
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const status = own
        ? await read("/api/v1/system/status", signal)
            .then((r) => systemStatusSchema.parse(r))
            .catch(() => null)
        : null;
      if (status?.initialized) return { state: "existing" } as const;
      const target = recommendedDeployment(
        recommendationsSchema.parse(await read(recommendationsURL, signal)),
      );
      if (!target?.browser_install_sha256)
        return { state: "manual", target } as const;
      if (!own) return { state: "launch", target } as const;
      const [release, api, agent] = await Promise.all(
        [
          "/release.json",
          "/api/v1/capabilities",
          "/downloads/agent/release.json",
        ].map((url) => read(url, signal)),
      );
      if (
        release.channel !== "stable" ||
        release.dirty !== false ||
        release.deployment_sha256 !== target.deployment_sha256 ||
        release.commit !== target.panel.commit ||
        release.version !== target.panel.version ||
        agent.channel !== "stable" ||
        agent.version !== target.agent.version ||
        agent.commit !== target.agent.commit ||
        release.agent_commit !== agent.commit ||
        release.agent_version !== agent.version ||
        api.release !== release.version ||
        api.bundled_agent_version !== agent.version
      )
        return { state: "mismatch" } as const;
      return {
        state: !status
          ? "database"
          : status.setup_available
            ? "ready"
            : "missing",
        target,
      } as const;
    },
  });
  const data = check.data;
  const retry = () => void check.refetch();
  return (
    <main className="mx-auto w-full max-w-2xl space-y-5 px-4 py-6 text-sm leading-relaxed sm:py-10">
      <header className="flex items-center justify-between gap-2">
        <div className="brand">
          <Brand />
        </div>
        <div className="w-32">
          <LanguageSwitch />
        </div>
      </header>
      <h1 className="text-2xl font-semibold tracking-tight">
        {t(own ? "installer.check" : "installer.title")}
      </h1>
      {!own && (
        <section className={panel}>
          <a
            className={link}
            href="https://github.com/Revolution1/palsproxy/blob/main/docs/self-hosting.md#无仓库安装器"
            target="_blank"
            rel="noreferrer"
          >
            {t("installer.standalone")}
            <ExternalLink className="size-4" aria-hidden />
          </a>
          <p>{t("installer.standaloneHelp")}</p>
        </section>
      )}
      {check.isError ? (
        <section className={panel}>
          <p role="alert">{t("installer.unavailable")}</p>
          <Button onClick={retry}>{t("installer.retry")}</Button>
        </section>
      ) : !data ? (
        <Skeleton className="h-52 w-full" />
      ) : (
        <>
          {data.target && (
            <p className="rounded-lg bg-muted px-4 py-3 font-medium">
              {t("release.recommendedPair", {
                panel: data.target.panel.version,
                agent: data.target.agent.version,
              })}
            </p>
          )}
          {data.state === "launch" ? (
            <Launch target={data.target} />
          ) : data.state === "database" ? (
            <Database target={data.target} refresh={retry} />
          ) : (
            <section className={panel}>
              <p role="status">{t("installer." + data.state)}</p>
              {data.state === "existing" || data.state === "ready" ? (
                <Button asChild>
                  <a href={data.state === "ready" ? "/" : "/#/admin/updates"}>
                    {t(
                      data.state === "ready"
                        ? "installer.bind"
                        : "installer.signIn",
                    )}
                  </a>
                </Button>
              ) : (
                <Button
                  variant="outline"
                  disabled={check.isFetching}
                  onClick={retry}
                >
                  {t("installer.retry")}
                </Button>
              )}
            </section>
          )}
        </>
      )}
      <a className={link} href={guide} target="_blank" rel="noreferrer">
        {t("installer.guide")}
        <ExternalLink className="size-4" aria-hidden />
      </a>
    </main>
  );
}
