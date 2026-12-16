import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  sessionListSchema,
  revokeOtherSessionsSchema,
} from "@palsproxy/contracts";
import { api, ApiError } from "../../lib/api";
import { formatDate, formatNumber, errorKey } from "../../i18n";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableBody,
  TableCell,
} from "../../components/ui/table";
import { HelpTip } from "../../components/help-tip";
import { ConfirmAction } from "../../components/confirm-action";
import { useCircleCommand } from "../circle/hooks";
import { QueryView, Pager } from "../circle/common";

export function SessionList({
  memberId,
  onVerify,
}: {
  memberId: string;
  onVerify?: () => void;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const revoke = useCircleCommand(revokeOtherSessionsSchema);
  const [cursor, setCursor] = useState("");
  const [confirm, setConfirm] = useState(false);
  const key = ["auth", "sessions", memberId];
  const query = useQuery({
    queryKey: [...key, cursor],
    queryFn: ({ signal }) =>
      api(
        "/api/v1/auth/sessions" +
          (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""),
        sessionListSchema,
        { signal },
      ),
  });
  const data = query.data;
  const expired =
    revoke.error instanceof ApiError &&
    revoke.error.code === "reauthentication_required";
  return (
    <section className="panel min-w-0 grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="m-0!">{t("sessions.title")}</h2>
          <HelpTip label={t("sessions.title")}>{t("sessions.hint")}</HelpTip>
          {data && !query.isError && (
            <span className="text-sm text-muted-foreground">
              {data.other_sessions === 0
                ? t("sessions.only")
                : t("sessions.total", {
                    count: data.total,
                    value: formatNumber(data.total),
                  })}
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="ghost"
            size="icon-sm"
            title={t("sessions.refresh")}
            aria-label={t("sessions.refresh")}
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw
              className={query.isFetching ? "motion-safe:animate-spin" : ""}
            />
          </Button>
          <ConfirmAction
            open={confirm}
            onOpenChange={(open) => {
              if (open) revoke.reset();
              setConfirm(open);
            }}
            title={t("sessions.revokeTitle")}
            confirmLabel={t("sessions.revoke")}
            description={t("sessions.revokeHint")}
            trigger={
              data?.other_sessions ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={query.isError || query.isFetching}
                >
                  {t("sessions.revoke")}
                </Button>
              ) : undefined
            }
            disabled={expired}
            error={
              revoke.error && (
                <div className="grid gap-3">
                  <p role="alert" className="text-sm text-destructive">
                    {t(
                      expired
                        ? onVerify
                          ? "sessions.verifyFirst"
                          : "sessions.signInAgain"
                        : errorKey(revoke.error),
                    )}
                  </p>
                  {expired && onVerify && (
                    <Button
                      onClick={() => {
                        setConfirm(false);
                        onVerify();
                      }}
                    >
                      {t("auth.reauthenticateGithub")}
                    </Button>
                  )}
                </div>
              )
            }
            onConfirm={async () => {
              await revoke.mutateAsync({
                path: "/auth/sessions/revoke-others",
              });
              setCursor("");
              await client.invalidateQueries({ queryKey: key });
            }}
          />
        </div>
      </div>
      {revoke.isSuccess && !query.isFetching && (
        <p role="status" className="m-0! text-sm text-muted-foreground">
          {t("sessions.revoked", {
            value: formatNumber(revoke.data.revoked_count),
          })}
        </p>
      )}
      <QueryView query={query}>
        {data && (
          <>
            <Table className="account-sessions">
              <TableHeader>
                <TableRow>
                  <TableHead>{t("sessions.device")}</TableHead>
                  <TableHead>{t("auth.method")}</TableHead>
                  <TableHead>{t("sessions.created")}</TableHead>
                  <TableHead>{t("sessions.active")}</TableHead>
                  <TableHead>{t("sessions.expires")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...data.items]
                  .sort((a, b) => Number(b.current) - Number(a.current))
                  .map((s) => (
                    <TableRow key={s.id}>
                      <TableCell>
                        <div className="flex items-center gap-2 flex-wrap font-medium">
                          {s.device ?? t("sessions.unknownDevice")}
                          {s.current && (
                            <Badge variant="secondary">
                              {t("sessions.current")}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell data-label={t("auth.method")}>
                        {t(
                          s.method === "github"
                            ? "auth.githubMethod"
                            : "auth.passwordMethod",
                        )}
                      </TableCell>
                      <TableCell data-label={t("sessions.created")}>
                        {formatDate(s.created_at)}
                      </TableCell>
                      <TableCell data-label={t("sessions.active")}>
                        {s.last_active_at ? formatDate(s.last_active_at) : "—"}
                      </TableCell>
                      <TableCell data-label={t("sessions.expires")}>
                        {formatDate(s.expires_at)}
                      </TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
            {!data.items.length && <p>{t("sessions.emptyPage")}</p>}
            {(cursor || data.next_cursor) && (
              <Pager
                cursor={cursor}
                next={data.next_cursor}
                onChange={setCursor}
              />
            )}
          </>
        )}
      </QueryView>
    </section>
  );
}
