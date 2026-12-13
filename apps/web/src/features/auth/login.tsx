import { Eye, EyeOff, KeyRound } from "lucide-react";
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
            {/* GitHub Octicons mark-github-16, see /octicons-LICENSE.txt */}
            <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" className="size-5">
              <path d="M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656" />
            </svg>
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
