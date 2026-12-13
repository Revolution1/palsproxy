import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  sessionListSchema,
  revokeOtherSessionsSchema,
} from "@palsproxy/contracts";
import { api, ApiError } from "../../lib/api";
import { formatDate, formatNumber, errorKey } from "../../i18n";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { HelpTip } from "../../components/help-tip";
import { ConfirmAction } from "../../components/confirm-action";
import { useCircleCommand } from "../circle/hooks";
import { QueryView, Pager } from "../circle/common";

export function SessionList({ memberId }: { memberId: string }) {
  const { t } = useTranslation();
  const revoke = useCircleCommand(revokeOtherSessionsSchema);
  const [cursor, setCursor] = useState("");
  const query = useQuery({
    queryKey: ["auth", "sessions", memberId, cursor],
    queryFn: ({ signal }) =>
      api(
        "/api/v1/auth/sessions" +
          (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""),
        sessionListSchema,
        { signal },
      ),
  });
  return (
    <section className="panel grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2>{t("sessions.title")}</h2>
          <HelpTip label={t("sessions.title")}>{t("sessions.hint")}</HelpTip>
        </div>
        <div className="flex flex-wrap gap-2">
          <ConfirmAction
            title={t("sessions.revokeTitle")}
            confirmLabel={t("sessions.revoke")}
            description={t("sessions.revokeHint")}
            trigger={
              <Button
                variant="outline"
                disabled={!query.data?.other_sessions || query.isError}
              >
                {t("sessions.revoke")}
              </Button>
            }
            error={
              revoke.error && (
                <p role="alert" className="text-sm text-destructive">
                  {t(
                    revoke.error instanceof ApiError &&
                      revoke.error.code === "reauthentication_required"
                      ? "sessions.signInAgain"
                      : errorKey(revoke.error),
                  )}
                </p>
              )
            }
            onConfirm={async () => {
              await revoke.mutateAsync({
                path: "/auth/sessions/revoke-others",
              });
              setCursor("");
            }}
          />
          <Button
            variant="outline"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {t("sessions.refresh")}
          </Button>
        </div>
      </div>
      {revoke.isSuccess && (
        <p role="status" className="m-0! text-sm text-muted-foreground">
          {t("sessions.revoked", {
            value: formatNumber(revoke.data.revoked_count),
          })}
        </p>
      )}
      <QueryView query={query}>
        {query.data && (
          <>
            <p className="m-0! text-sm text-muted-foreground">
              {t("sessions.count", {
                total: t("sessions.total", {
                  count: query.data.total,
                  value: formatNumber(query.data.total),
                }),
                others: t("sessions.others", {
                  count: query.data.other_sessions,
                  value: formatNumber(query.data.other_sessions),
                }),
              })}
            </p>
            <ul className="m-0! grid list-none gap-3 p-0!">
              {query.data.items.map((session) => (
                <li
                  key={session.id}
                  className="grid gap-3 rounded-lg border border-border p-4 sm:grid-cols-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {t(
                        session.method === "github"
                          ? "auth.githubMethod"
                          : "auth.passwordMethod",
                      )}
                    </span>
                    {session.current && (
                      <Badge variant="secondary">{t("sessions.current")}</Badge>
                    )}
                  </div>
                  <div className="grid gap-1 text-sm">
                    <span className="text-muted-foreground">
                      {t("sessions.created")}
                    </span>
                    <span>{formatDate(session.created_at)}</span>
                  </div>
                  <div className="grid gap-1 text-sm">
                    <span className="text-muted-foreground">
                      {t("sessions.expires")}
                    </span>
                    <span>{formatDate(session.expires_at)}</span>
                  </div>
                </li>
              ))}
            </ul>
            {!query.data.items.length && <p>{t("sessions.emptyPage")}</p>}
            {(cursor || query.data.next_cursor) && (
              <Pager
                cursor={cursor}
                next={query.data.next_cursor}
                onChange={setCursor}
              />
            )}
          </>
        )}
      </QueryView>
    </section>
  );
}
