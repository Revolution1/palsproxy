import { Brand } from "../../components/brand";
import { LanguageSwitch } from "../../components/language-switch";
import { readAuthFragment } from "../../lib/auth-fragment";
import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useAuthState } from "./hooks";
import { Login } from "./login";
import { InvitationEntry } from "./invitation-entry";
import { Workspace } from "../circle/workspace";
import { Skeleton } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { ApiError } from "../../lib/api";
import { errorKey } from "../../i18n";
export function AuthScreen() {
  const { t } = useTranslation(),
    { methods, session } = useAuthState();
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
  const denied = session.error instanceof ApiError &&
    (session.error.status === 401 || session.error.status === 403);
  const sessionCurrent = session.data?.session &&
    session.data.session.expires_at > Date.now() / 1000;

  if (sessionCurrent && session.data?.session && !denied) {
    return (
      <>
        {(session.isError || methods.isError) && (
          <div role="status" className="border-b bg-muted px-4 py-2 text-sm text-muted-foreground">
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
  if (methods.isPending || session.isPending) return <Skeleton />;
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
    <main className="instance-page">
      <header className="instance-header">
        <div className="brand"><Brand /></div>
        <LanguageSwitch />
      </header>
      {fragment.invitation || fragment.error === "invalid_invitation_link" ? (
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
    </main>
  );
}
