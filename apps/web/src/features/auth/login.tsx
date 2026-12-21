import { Eye, EyeOff, KeyRound } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useGithubLogin, usePasswordLogin } from "./hooks";
import { GitHubMark } from "../../components/github-mark";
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
    [secret, setSecret] = useState(""),
    [visible, setVisible] = useState(false);
  const password = usePasswordLogin(methods.owner_binding_required),
    github = useGithubLogin();
  const busy = password.isPending || github.isPending;
  return (
    <section className="grid min-w-0 gap-5">
      <div className="grid gap-2">
        <h1>
          {t(methods.owner_binding_required ? "auth.ownerTitle" : "auth.title")}
        </h1>
        <p>
          {t(
            methods.owner_binding_required
              ? "auth.ownerHint"
              : invitation
                ? "auth.invitationPresent"
                : "auth.loginHint",
          )}
        </p>
      </div>
      {invitation && !methods.github.ready && (
        <p role="status">{t("auth.invitationUnavailable")}</p>
      )}
      {initialError && <p role="alert">{t(errorKey(initialError))}</p>}
      {methods.owner_binding_required && (
        <div className="grid gap-3">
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
        <div className="grid gap-2 text-sm">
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
            <GitHubMark />
            {t("auth.github")}
          </Button>
          {!methods.github.ready && (
            <p className="hint">{t("auth.githubUnavailable")}</p>
          )}
        </div>
      )}
      {github.error && <p role="alert">{t(errorKey(github.error))}</p>}
      {methods.github.ready && methods.password.enabled && (
        <div className="flex items-center gap-4 text-xs text-muted-foreground">
          <span className="h-px flex-1 bg-border" />
          {t("auth.or")}
          <span className="h-px flex-1 bg-border" />
        </div>
      )}
      {methods.password.enabled && (
        <form
          className="grid gap-3"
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
          <div className="relative">
            <Input
              className="pr-12"
              id="login-password"
              name="password"
              type={visible ? "text" : "password"}
              autoComplete={
                methods.owner_binding_required
                  ? "new-password"
                  : "current-password"
              }
              maxLength={128}
              required
              disabled={busy}
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              disabled={busy}
              className="absolute inset-y-0 right-0 text-muted-foreground"
              onClick={() => setVisible(!visible)}
              aria-label={t(visible ? "auth.hide" : "auth.show")}
            >
              {visible ? <EyeOff /> : <Eye />}
            </Button>
          </div>
          {password.error && <p role="alert">{t(errorKey(password.error))}</p>}
          <Button
            className="mt-2"
            type="submit"
            variant={methods.github.ready ? "outline" : "default"}
            disabled={busy}
          >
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
