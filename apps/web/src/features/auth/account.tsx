import { Copy, MailPlus } from "lucide-react";
import { Heading } from "../../components/ui/common";
import { MemberAvatar } from "../../components/member-avatar";
import { Badge } from "../../components/ui/badge";
import { SessionList } from "./session-list";
import { ProfileSettings } from "./profile-settings";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { z, sessionSchema } from "@palsproxy/contracts";
import {
  useLogout,
  usePasswordChange,
  useCreateInvitation,
  useGithubLogin,
} from "./hooks";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { errorKey, formatDate } from "../../i18n";
import { useUnsavedChanges } from "../../components/unsaved-changes";
type Session = z.infer<typeof sessionSchema>;
export function Account({
  session,
  passwordEnabled,
}: {
  session: Session;
  passwordEnabled: boolean;
}) {
  const { t } = useTranslation(),
    logout = useLogout(),
    github = useGithubLogin();
  const guard = useUnsavedChanges(false);
  return (
    <div className="space-y-6">
      <Heading
        title={t("sessions.accountTitle")}
        description={t("sessions.accountHint")}
      />
      <section className="panel grid gap-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <MemberAvatar
              member={session.member}
              className="size-12 shrink-0"
            />
            <div className="min-w-0 grid gap-1">
              <h2 className="m-0! break-words">
                {session.member.display_name}
              </h2>
              <span className="text-sm text-muted-foreground break-all">
                {session.member.email}
              </span>
            </div>
          </div>
          <Badge variant="secondary">{t("auth." + session.member.role)}</Badge>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-4 border-t pt-4">
          <div className="grid gap-2 text-sm text-muted-foreground">
            <span>
              {t("auth.method")} ·{" "}
              {t(
                session.method === "github"
                  ? "auth.githubMethod"
                  : "auth.passwordMethod",
              )}
            </span>
            <span>
              {t("auth.expires", { date: formatDate(session.expires_at) })}
            </span>
            {!session.member.email_verified && (
              <span>{t("auth.emailUnverified")}</span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {session.method === "github" && (
              <Button
                variant="outline"
                disabled={github.isPending}
                onClick={() => guard.discard(() => github.mutate({}))}
              >
                {t("auth.reauthenticateGithub")}
              </Button>
            )}
            <Button
              variant="outline"
              disabled={logout.isPending}
              onClick={() => guard.discard(() => logout.mutate())}
            >
              {t("common.logout")}
            </Button>
          </div>
        </div>
        {session.method === "github" && (
          <p className="hint m-0!">{t("auth.reauthenticateGithubHint")}</p>
        )}
        {github.error && <p role="alert">{t(errorKey(github.error))}</p>}
        {logout.error && <p role="alert">{t(errorKey(logout.error))}</p>}
      </section>
      <ProfileSettings session={session} />
      <SessionList memberId={session.member.id} />
      {passwordEnabled && <PasswordSettings session={session} />}
    </div>
  );
}
function PasswordSettings({ session }: { session: Session }) {
  const { t } = useTranslation(),
    mutation = usePasswordChange();
  const [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (mutation.isPending) return;
    const form = e.currentTarget,
      f = new FormData(form);
    try {
      await mutation.mutateAsync({
        password: f.get("password"),
        ...(session.method === "password"
          ? { current_password: f.get("current_password") }
          : {}),
      });
      form.reset();
      setDirty(false);
    } catch {}
  }
  return (
    <section className="panel">
      <h2>{t("auth.passwordTitle")}</h2>
      <p className="hint">{t("auth.passwordHint")}</p>
      <form
        noValidate
        className="instance-form max-w-xl"
        onSubmit={submit}
        onChange={(event) =>
          setDirty(
            [...new FormData(event.currentTarget).values()].some(
              (value) => String(value).length > 0,
            ),
          )
        }
      >
        {session.method === "password" && (
          <>
            <Label htmlFor="current-password">
              {t("auth.currentPassword")}
            </Label>
            <Input
              id="current-password"
              name="current_password"
              type="password"
              autoComplete="current-password"
              maxLength={128}
              disabled={mutation.isPending}
            />
          </>
        )}
        <Label htmlFor="new-password">{t("auth.newPassword")}</Label>
        <Input
          id="new-password"
          name="password"
          type="password"
          autoComplete="new-password"
          maxLength={128}
          disabled={mutation.isPending}
        />
        <Button className="w-fit" disabled={mutation.isPending}>
          {t(mutation.isPending ? "common.working" : "common.submit")}
        </Button>
        {mutation.error && <p role="alert">{t(errorKey(mutation.error))}</p>}
        {mutation.isSuccess && <p role="status">{t("auth.passwordSaved")}</p>}
      </form>
    </section>
  );
}
export function InvitationForm() {
  const { t } = useTranslation(),
    mutation = useCreateInvitation(),
    [copyState, setCopyState] = useState("");
  const [emailDraft, setEmailDraft] = useState("");
  useUnsavedChanges(emailDraft.length > 0);
  return (
    <section className="panel">
      <h2>{t("auth.inviteTitle")}</h2>
      <p>{t("auth.inviteHint")}</p>
      <form
        noValidate
        className="instance-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (mutation.isPending) return;
          setCopyState("");
          const email = String(
            new FormData(e.currentTarget).get("email") ?? "",
          ).trim();
          mutation.mutate(email ? { email } : {}, {
            onSuccess: () => setEmailDraft(""),
          });
        }}
      >
        <Label htmlFor="invite-email">{t("auth.inviteEmail")}</Label>
        <Input
          id="invite-email"
          name="email"
          value={emailDraft}
          onChange={(event) => setEmailDraft(event.target.value)}
          type="email"
          maxLength={254}
          disabled={mutation.isPending}
        />
        <Button disabled={mutation.isPending}>
          <MailPlus aria-hidden="true" /> {t(mutation.isPending ? "common.working" : "auth.createInvite")}
        </Button>
      </form>
      {mutation.error && <p role="alert">{t(errorKey(mutation.error))}</p>}
      {mutation.data && (
        <div className="instance-form">
          <Input
            aria-label={t("common.copy")}
            readOnly
            value={mutation.data.url}
          />
          <p className="hint">
            {t("auth.inviteExpires", {
              date: formatDate(mutation.data.expires_at),
            })}
          </p>
          <Button
            variant="outline"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(mutation.data!.url);
                setCopyState("common.copied");
              } catch {
                setCopyState("common.copyFailed");
              }
            }}
          >
            <Copy aria-hidden="true" />
            {t("common.copy")}
          </Button>
          {copyState && <p role="status">{t(copyState)}</p>}
        </div>
      )}
    </section>
  );
}
