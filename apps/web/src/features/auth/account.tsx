import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "../../components/ui/collapsible";
import { ChevronDown } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Copy, MailPlus, LogOut, ShieldCheck } from "lucide-react";
import { Heading, Modal } from "../../components/ui/common";

import { Badge } from "../../components/ui/badge";
import { SessionList } from "./session-list";
import { ProfileSettings } from "./profile-settings";
import { useEffect, useState, type FormEvent } from "react";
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
  const [params, setParams] = useSearchParams();
  const [result] = useState(() => params.get("verification"));
  useEffect(() => {
    if (params.has("verification")) setParams({}, { replace: true });
  }, [params, setParams]);
  const githubSession = session.method === "github";
  const verify = () =>
    guard.discard(() => github.mutate({ reauthenticate: "account" }));
  const { member } = session;
  return (
    <div className="account-page grid gap-5">
      <Heading
        title={t("sessions.accountTitle")}
        description={t("sessions.accountHint")}
      />
      <div className="grid items-stretch gap-5 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)]">
        <ProfileSettings key={member.id} session={session} />
        <section className="panel min-w-0 flex flex-col gap-4">
          <h2 className="m-0!">{t("sessions.security")}</h2>
          <dl className="grid gap-4 text-sm">
            <div>
              <dt>{t("sessions.role")}</dt>
              <dd>
                <Badge variant="secondary">{t("auth." + member.role)}</Badge>
              </dd>
            </div>
            <div>
              <dt>{t("sessions.email")}</dt>
              <dd className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 break-all">{member.email}</span>
                {member.email_verified && (
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <ShieldCheck size={14} />
                    {t("sessions.verified")}
                  </span>
                )}
              </dd>
            </div>
            <div>
              <dt>{t("auth.method")}</dt>
              <dd>
                {t(githubSession ? "auth.githubMethod" : "auth.passwordMethod")}
              </dd>
            </div>
            {member.avatar_url && (
              <div>
                <dt>{t("sessions.linked")}</dt>
                <dd className="break-all">
                  {t("sessions.githubId", {
                    id: new URL(member.avatar_url).pathname.split("/").pop(),
                  })}
                </dd>
              </div>
            )}
            <div>
              <dt>{t("sessions.currentExpiry")}</dt>
              <dd>{formatDate(session.expires_at)}</dd>
            </div>
          </dl>
          {!member.email_verified && (
            <p className="hint m-0!">{t("auth.emailUnverified")}</p>
          )}
          {passwordEnabled && <PasswordSettings session={session} />}
          <div className="mt-auto border-t pt-4 grid gap-3">
            {githubSession && (
              <p className="m-0! text-sm text-muted-foreground">
                {t("auth.reauthenticateGithubHint")}
              </p>
            )}
            {result && (
              <p
                role={result === "ok" ? "status" : "alert"}
                className="m-0! text-sm"
              >
                {t(
                  result === "ok"
                    ? "sessions.verificationOk"
                    : result === "mismatch"
                      ? "sessions.mismatch"
                      : "sessions.verifyFailed",
                )}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {githubSession && (
                <Button
                  variant="outline"
                  disabled={github.isPending || logout.isPending}
                  onClick={verify}
                >
                  <ShieldCheck />
                  {t("auth.reauthenticateGithub")}
                </Button>
              )}
              <Button
                variant="ghost"
                disabled={logout.isPending || github.isPending}
                onClick={() => guard.discard(() => logout.mutate())}
              >
                <LogOut />
                {t("common.logout")}
              </Button>
            </div>
            {github.error && <p role="alert">{t(errorKey(github.error))}</p>}
            {logout.error && <p role="alert">{t(errorKey(logout.error))}</p>}
          </div>
        </section>
      </div>
      <SessionList
        memberId={member.id}
        onVerify={githubSession ? verify : undefined}
      />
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
    <Collapsible>
      <CollapsibleTrigger asChild>
        <Button variant="outline" size="sm" className="group">
          {t("auth.passwordTitle")}{" "}
          <ChevronDown className="group-data-[state=open]:rotate-180" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent forceMount className="data-[state=closed]:hidden">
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
      </CollapsibleContent>
    </Collapsible>
  );
}
export function InvitationForm({ close }: { close?: () => void }) {
  const { t } = useTranslation(),
    mutation = useCreateInvitation(),
    [copyState, setCopyState] = useState("");
  const [emailDraft, setEmailDraft] = useState("");
  const guard = useUnsavedChanges(emailDraft.length > 0);
  const content = <>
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
          <MailPlus aria-hidden="true" />{" "}
          {t(mutation.isPending ? "common.working" : "auth.createInvite")}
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
  </>;
  return close ? (
    <Modal open presentation="drawer" title={t("auth.inviteTitle")} description={t("auth.inviteHint")}
      onOpenChange={open=>{if (!open && !mutation.isPending) guard.discard(close)}}>
      {content}
    </Modal>
  ) : <section className="panel"><h2>{t("auth.inviteTitle")}</h2><p>{t("auth.inviteHint")}</p>{content}</section>;
}
