import { Brand } from "../../components/brand";
import { LanguageSwitch } from "../../components/language-switch";
import { readAuthFragment } from "../../lib/auth-fragment";
import { lazy, useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import type { useAuthState } from "./hooks";
import { Login } from "./login";
import { InvitationEntry } from "./invitation-entry";
import { Startup } from "../../components/startup";
import { Button } from "../../components/ui/button";
import { ApiError } from "../../lib/api";
import { errorKey } from "../../i18n";
const Workspace = lazy(() => import("../circle/workspace").then(m => ({ default: m.Workspace })));
export function AuthScreen({ methods, session }: ReturnType<typeof useAuthState>) {
  const { t } = useTranslation();
  const [fragment, setFragment] = useState(() =>
    readAuthFragment(window.location.hash),
  );
  const [entryVersion, setEntryVersion] = useState(0);
  useEffect(() => {
    const read = () => {
      setFragment(readAuthFragment(window.location.hash));
      setEntryVersion((value) => value + 1);
    };
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  useEffect(() => {
    if (fragment.hasAuthFragment)
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
  }, [fragment]);
  const denied =
    session.error instanceof ApiError &&
    (session.error.status === 401 || session.error.status === 403);
  const sessionCurrent =
    session.data?.session &&
    session.data.session.expires_at > Date.now() / 1000;

  if (sessionCurrent && session.data?.session && !denied) {
    return (
      <>
        {(session.isError || methods.isError) && (
          <div
            role="status"
            className="border-b bg-muted px-4 py-2 text-sm text-muted-foreground"
          >
            {t(errorKey(session.error ?? methods.error))}
          </div>
        )}
        <Workspace
          key={session.data.session.member.id}
          session={session.data.session}
          passwordEnabled={methods.data?.password.enabled ?? false}
        />
      </>
    );
  }
  if (methods.isPending || session.isPending) return <Startup />;
  if (methods.isError || session.isError)
    return (
      <section className="instance-page panel">
        <p role="alert">{t(errorKey(methods.error ?? session.error))}</p>
        <Button
          disabled={methods.isFetching || session.isFetching}
          onClick={() => {
            void methods.refetch();
            void session.refetch();
          }}
        >
          {t("common.retry")}
        </Button>
      </section>
    );
  return (
    <main className="grid min-h-dvh bg-background lg:grid-cols-2">
      <aside className="relative m-4 mr-0 hidden overflow-hidden rounded-2xl bg-primary p-[4vw] text-primary-foreground lg:flex lg:flex-col">
        <div className="brand [&_img]:rounded-lg [&_img]:bg-background [&_img]:p-1">
          <Brand />
        </div>
        <div className="relative z-10 mt-[12vh] max-w-lg">
          <h2 className="text-balance text-[clamp(2rem,3.5vw,4.2rem)]! leading-tight! tracking-tight">
            {t("auth.headline")}
          </h2>
          <p className="mt-5 max-w-md text-lg leading-relaxed text-primary-foreground/70">
            {t("auth.intro")}
          </p>
        </div>
        <svg
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-[53%] w-full"
          viewBox="0 0 660 480"
          preserveAspectRatio="none"
          fill="none"
          stroke="currentColor"
        >
          {Array.from({ length: 42 }, (_, i) => (
            <path
              key={i}
              opacity={0.18 + i / 110}
              strokeWidth=".75"
              d={`M-10 ${170 + i * 6} C160 ${490 + i * 2} 410 ${-120 + i * 12} 680 ${175 + i * 9}`}
            />
          ))}
          {[
            [100, 302],
            [328, 220],
            [548, 161],
          ].map(([x, y]) => (
            <g key={x} transform={`translate(${x} ${y})`}>
              <circle r="13" opacity=".3" />
              <circle r="5" fill="currentColor" />
            </g>
          ))}
        </svg>
      </aside>
      <div className="flex min-w-0 flex-col px-6 py-6 sm:p-10">
        <header className="flex items-center justify-between lg:justify-end">
          <div className="brand lg:hidden!">
            <Brand />
          </div>
          <LanguageSwitch />
        </header>
        <div className="mx-auto my-auto grid w-full min-w-0 max-w-[390px] gap-6 py-12 [--control-height:44px] [&_[role=alert]]:text-destructive">
          {fragment.invitation ||
          fragment.error === "invalid_invitation_link" ? (
            <InvitationEntry
              key={entryVersion + ":" + (fragment.invitation ?? fragment.error)}
              methods={methods.data}
              invitation={fragment.invitation}
              initialError={fragment.error}
              onLeave={() => {
                setFragment(readAuthFragment("#/login"));
                window.history.replaceState(
                  null,
                  "",
                  window.location.pathname + window.location.search + "#/login",
                );
              }}
            />
          ) : (
            <Login methods={methods.data} initialError={fragment.error} />
          )}
        </div>
      </div>
    </main>
  );
}
