import { Brand } from "../components/brand";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button";
import { Skeleton } from "../components/ui/common";
import { LanguageSwitch } from "../components/language-switch";
import { SetupForm } from "../features/instance/setup-form";
import { useInstanceStatus } from "../features/instance/hooks";
import { AuthScreen } from "../features/auth/screen";
import { errorKey } from "../i18n";
export default function InstancePage() {
  const { t } = useTranslation(),
    query = useInstanceStatus();
  if (query.data?.initialized) return <AuthScreen />;
  return (
    <main className="instance-page">
      <header className="instance-header">
        <div>
          <div className="brand"><Brand /></div>
          <p>{t("common.tagline")}</p>
        </div>
        <LanguageSwitch />
      </header>
      {query.isPending ? (
        <Skeleton />
      ) : query.isError ? (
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
      ) : query.data.initialized ? (
        <>
          <p className="instance-site-name">{query.data.site_name}</p>
          <AuthScreen />
        </>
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
