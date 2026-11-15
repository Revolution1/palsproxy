import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { invitationPreviewSchema, type z } from "@palsproxy/contracts";
import { api } from "../../lib/api";
import { errorKey, formatDate } from "../../i18n";
import { Button } from "../../components/ui/button";
import { Skeleton } from "../../components/ui/common";
import { Login, type Methods } from "./login";

type Preview = z.infer<typeof invitationPreviewSchema>;
export function InvitationEntry({
  invitation,
  initialError,
  methods,
  onLeave,
}: {
  invitation?: string;
  initialError?: string;
  methods: Methods;
  onLeave: () => void;
}) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!invitation) return;
    const controller = new AbortController();
    setPreview(null);
    setError(null);
    void api("/api/v1/auth/invitations/inspect", invitationPreviewSchema, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ invitation }),
      signal: controller.signal,
    })
      .then((value) => {
        if (!controller.signal.aborted) setPreview(value);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure);
      });
    return () => controller.abort();
  }, [invitation, attempt]);
  return (
    <>
      <section className="panel space-y-3">
        <h1>{t("join.title", { name: preview?.site_name ?? "PalsProxy" })}</h1>
        {initialError && <p role="alert">{t(errorKey(initialError))}</p>}
        {invitation && !preview && !error && <Skeleton />}
        {error !== null && (
          <>
            <p role="alert">{t(errorKey(error))}</p>
            <Button
              variant="outline"
              onClick={() => setAttempt((value) => value + 1)}
            >
              {t("common.retry")}
            </Button>
          </>
        )}
        {preview && (
          <>
            <p role="status">{t("join." + preview.status)}</p>
            {preview.status === "valid" && preview.expires_at !== null && (
              <p className="hint">
                {t("auth.inviteExpires", {
                  date: formatDate(preview.expires_at),
                })}
              </p>
            )}
          </>
        )}
        {invitation && !methods.github.ready && (
          <p role="status">{t("auth.invitationUnavailable")}</p>
        )}
        <p className="hint">{t("join.recovery")}</p>
        <Button variant="outline" onClick={onLeave}>
          {t("join.backLogin")}
        </Button>
      </section>
      <Login
        methods={methods}
        invitation={preview?.status === "valid" ? invitation : undefined}
      />
    </>
  );
}
