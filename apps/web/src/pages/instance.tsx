import { useQuery, useQueryClient } from "@tanstack/react-query";
import { bootstrapSchema } from "@palsproxy/contracts";
import { api } from "../lib/api";
import { initialBootstrap } from "../lib/startup";
import { Brand } from "../components/brand";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button";
import { Startup } from "../components/startup";
import { useAuthState } from "../features/auth/hooks";
import { LanguageSwitch } from "../components/language-switch";
import { SetupForm } from "../features/instance/setup-form";
import { useInstanceStatus } from "../features/instance/hooks";
import { AuthScreen } from "../features/auth/screen";
import { errorKey } from "../i18n";
export default function InstancePage() {
  const client = useQueryClient();
  const { t } = useTranslation();
  const start = useQuery({
    queryKey: ["workspace-start"],
    staleTime: Infinity,
    refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const data = await api(
        "/api/v1/auth/bootstrap",
        bootstrapSchema,
        { signal },
        initialBootstrap(),
      );
      if (signal.aborted) return false;
      client.setQueryData(["instance-status"], data.status);
      if (data.methods) {
        client.setQueryData(["auth", "methods"], data.methods);
        client.setQueryData(["auth", "session"], { session: data.session });
      }
      if (
        !data.session ||
        window.workspaceStart?.detail?.path !==
          location.hash.slice(1).split("?")[0]
      )
        delete window.workspaceStart;
      return true;
    },
  });
  if (start.isPending) return <Startup />;
  if (start.isError)
    return (
      <section className="instance-page panel">
        <p role="alert">{t(errorKey(start.error))}</p>
        <a className="underline" href="/install/site">{t("installer.check")}</a>
        <Button onClick={() => void start.refetch()}>
          {t("common.retry")}
        </Button>
      </section>
    );
  return <Instance />;
}

function Instance() {
  const { t } = useTranslation(),
    query = useInstanceStatus();
  const auth = useAuthState(query.isPending || !!query.data?.initialized);
  if (query.isPending) return <Startup />;
  if (query.data?.initialized) return <AuthScreen {...auth} />;
  return (
    <main className="instance-page">
      <header className="instance-header">
        <div>
          <div className="brand">
            <Brand />
          </div>
          <p>{t("common.tagline")}</p>
        </div>
        <LanguageSwitch />
      </header>
      {query.isError ? (
        <section className="panel">
          <h1>{t("setup.unavailable")}</h1>
          <p role="alert">{t(errorKey(query.error))}</p>
          <Button
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            {t("common.retry")}
          </Button>
        </section>
      ) : query.data.setup_available ? (
        <SetupForm />
      ) : (
        <section className="panel">
          <h1>{t("setup.waiting")}</h1>
          <p>{t("setup.waitingHint")}</p>
          <Button
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            {t("common.retry")}
          </Button>
        </section>
      )}
    </main>
  );
}
