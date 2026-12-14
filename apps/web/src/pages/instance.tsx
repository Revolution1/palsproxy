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
  const { t } = useTranslation(),
    query = useInstanceStatus();
  const auth = useAuthState(query.isPending || !!query.data?.initialized);
  if (query.isPending) return <Startup />;
  if (query.data?.initialized) return <AuthScreen {...auth} />;
  return (
    <main className="instance-page">
      <header className="instance-header">
        <div>
          <div className="brand"><Brand /></div>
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
