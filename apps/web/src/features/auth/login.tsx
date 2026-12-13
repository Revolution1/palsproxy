import { KeyRound, LogIn } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useGithubLogin, usePasswordLogin } from "./hooks";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { errorKey } from "../../i18n";
export type Methods = {
  password: { enabled: boolean; ready: boolean };
  github: { enabled: boolean; ready: boolean };
  owner_binding_required: boolean;
};
export function Login({
  methods,
  invitation,
  initialError,
}: {
  methods: Methods;
  invitation?: string;
  initialError?: string;
}) {
  const { t } = useTranslation(),
    [secret, setSecret] = useState("");
  const password = usePasswordLogin(methods.owner_binding_required),
    github = useGithubLogin();
  const busy = password.isPending || github.isPending;
  return (
    <section className="panel">
      <h1>
        {t(methods.owner_binding_required ? "auth.ownerTitle" : "auth.title")}
      </h1>
      <p>
        {t(
          methods.owner_binding_required ? "auth.ownerHint" : "auth.loginHint",
        )}
      </p>
      {invitation && <p>{t("auth.invitationPresent")}</p>}
      {invitation && !methods.github.ready && (
        <p role="status">{t("auth.invitationUnavailable")}</p>
      )}
      {initialError && <p role="alert">{t(errorKey(initialError))}</p>}
      {methods.owner_binding_required && (
        <div className="instance-form">
          <Label htmlFor="binding-secret">{t("auth.ownerSecret")}</Label>
          <Input
            id="binding-secret"
            type="password"
            autoComplete="off"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            maxLength={256}
            disabled={busy}
          />
        </div>
      )}
      {methods.github.enabled && (
        <div className="auth-action">
          <Button
            variant={methods.github.ready ? "default" : "outline"}
            disabled={busy || !methods.github.ready}
            onClick={() =>
              github.mutate({
                ...(invitation ? { invitation } : {}),
                ...(methods.owner_binding_required
                  ? { setup_secret: secret }
                  : {}),
              })
            }
          >
            <LogIn aria-hidden="true" />
            {t("auth.github")}
          </Button>
          {!methods.github.ready && (
            <p className="hint">{t("auth.githubUnavailable")}</p>
          )}
        </div>
      )}
      {github.error && <p role="alert">{t(errorKey(github.error))}</p>}
      {methods.password.enabled && (
        <form
          className="instance-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (busy) return;
            const f = new FormData(e.currentTarget);
            password.mutate(
              {
                email: f.get("email"),
                password: f.get("password"),
                ...(methods.owner_binding_required
                  ? { setup_secret: secret }
                  : {}),
              },
              { onSuccess: () => setSecret("") },
            );
          }}
        >
          <Label htmlFor="login-email">{t("common.email")}</Label>
          <Input
            id="login-email"
            name="email"
            type="email"
            autoComplete="username"
            maxLength={254}
            required
            disabled={busy}
          />
          <Label htmlFor="login-password">{t("common.password")}</Label>
          <Input
            id="login-password"
            name="password"
            type="password"
            autoComplete={
              methods.owner_binding_required
                ? "new-password"
                : "current-password"
            }
            maxLength={128}
            required
            disabled={busy}
          />
          {password.error && <p role="alert">{t(errorKey(password.error))}</p>}
          <Button type="submit" variant={methods.github.ready ? "outline" : "default"} disabled={busy}>
            <KeyRound aria-hidden="true" />
            {t(
              busy
                ? "common.working"
                : methods.owner_binding_required
                  ? "auth.ownerPassword"
                  : "auth.passwordLogin",
            )}
          </Button>
        </form>
      )}
      {!methods.github.ready && !methods.password.ready && (
        <p role="status">{t("auth.noMethods")}</p>
      )}
    </section>
  );
}
