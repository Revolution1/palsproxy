import { StatusBadge } from "../../components/status-badge";
import {
  FilterSearch,
  FilterSelect,
  ListFilters,
} from "../../components/list-filters";
import { useSearchUpdate } from "../../lib/use-search-update";
import { Ban, Eye, Plus } from "lucide-react";
import { InvitationReveal } from "./invitation-reveal";
import { useState, useContext } from "react";
import { useTranslation } from "react-i18next";
import {
  invitationListSchema,
  okSchema,
  personalAccessSchema,
  type z,
} from "@palsproxy/contracts";
import { ActorContext, useCircleCommand, useCircleQuery } from "./hooks";
import { QueryView, Pager, Feedback } from "./common";
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
} from "../../components/ui/table";
import { Heading } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { InvitationForm } from "../auth/account";
import { formatDate } from "../../i18n";
import { ConfirmAction } from "../../components/confirm-action";
export function Invitations({ managed = false }: { managed?: boolean }) {
  const { t } = useTranslation(),
    { search, updateSearch } = useSearchUpdate(),
    [creating, setCreating] = useState(false),
    cursor = search.get("cursor") ?? "",
    q = search.get("q") ?? "",
    status = search.get("status") ?? "",
    params = new URLSearchParams();
  if (q) params.set("q", q);
  if (status) params.set("status", status);
  function filter(key: string, value: string) {
    updateSearch((next) => {
      next.delete("cursor");
      value ? next.set(key, value) : next.delete(key);
    }, key === "q");
  }
  const [revealing, setRevealing] = useState<string | null>(null),
    access = useCircleQuery("/me/access", personalAccessSchema),
    query = useCircleQuery(
      "/invitations" + (params.size ? "?" + params : ""),
      invitationListSchema,
      cursor,
    ),
    revoke = useCircleCommand(okSchema);
  const actor = useContext(ActorContext);
  const rows = (query.data?.items ?? []).map((invite) => ({
    invite,
    state:
      invite.revoked_at !== null
        ? "revoked"
        : invite.consumed_at !== null
          ? "consumed"
          : invite.expires_at * 1000 <= Date.now()
            ? "expired"
            : "active",
  }));
  const actions = (
    i: z.infer<typeof invitationListSchema>["items"][number],
    state: string,
  ) =>
    state !== "active" ? null : (
      <div className="flex flex-wrap justify-end gap-1">
        {i.created_by === actor && (
          <Button
            variant="ghost"
            size="sm"
            disabled={!access.data?.can_invite}
            onClick={() => setRevealing(i.id)}
          >
            <Eye aria-hidden="true" />
            {t("inviteAdmin.reveal")}
          </Button>
        )}
        <ConfirmAction
          title={t("circle.revoke")}
          description={t("interaction.revokeInviteHint")}
          error={<Feedback error={revoke.error} />}
          disabled={revoke.isPending}
          onConfirm={() =>
            revoke.mutateAsync({ path: "/invitations/" + i.id + "/revoke" })
          }
          trigger={
            <Button variant="ghost" size="sm" disabled={revoke.isPending}>
              <Ban aria-hidden="true" />
              {t("circle.revoke")}
            </Button>
          }
        />
      </div>
    );
  return (
    <div className="space-y-6">
      <Heading
        title={t("circle.invitations")}
        description={t("circle.invitationListHint")}
        action={
          managed &&
          access.data?.can_invite && (
            <Button onClick={() => setCreating(true)}>
              <Plus aria-hidden />
              {t("auth.inviteTitle")}
            </Button>
          )
        }
      />
      <QueryView query={access}>
        {access.data?.can_invite ? (
          managed ? (
            creating && <InvitationForm close={() => setCreating(false)} />
          ) : (
            <InvitationForm />
          )
        ) : (
          <p>{t("accessSettings.invitesDisabled")}</p>
        )}
      </QueryView>
      {revealing && (
        <InvitationReveal id={revealing} close={() => setRevealing(null)} />
      )}
      <ListFilters compact
        onClear={
          params.size
            ? () =>
                updateSearch((next) => {
                  for (const k of ["q", "cursor", "status"]) next.delete(k);
                })
            : undefined
        }
      >
        <FilterSearch
          label={t("common.email")}
          placeholder={t("circle.emailSearch")}
          value={q}
          maxLength={254}
          onChange={(e) => filter("q", e.target.value)}
        />
        <FilterSelect
          label={t("circle.status")}
          value={status || "all"}
          onChange={(e) =>
            filter("status", e.target.value === "all" ? "" : e.target.value)
          }
        >
          <option value="all">{t("circle.anyStatus")}</option>
          {["active", "consumed", "expired", "revoked"].map((k) => (
            <option key={k} value={k}>
              {t("circle." + k)}
            </option>
          ))}
        </FilterSelect>
      </ListFilters>
      <section className="space-y-4" aria-label={t("circle.invitations")}>
        <Feedback error={revoke.error} />
        <QueryView query={query}>
          {rows.length > 0 && (
            <div className="hidden sm:block">
              <Table className="admin-table admin-actions">
                <TableHeader>
                  <TableRow>
                    {[
                      "common.email",
                      "inviteAdmin.creator",
                      "inviteAdmin.created",
                      "circle.status",
                      "inviteAdmin.used",
                      "circle.validity",
                      "circle.actions",
                    ].map((label) => (
                      <TableHead key={label}>{t(label)}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(({ invite: i, state }) => (
                    <TableRow key={i.id}>
                      <TableCell>{i.email ?? t("circle.anyEmail")}</TableCell>
                      <TableCell>{i.creator_name}</TableCell>
                      <TableCell>{formatDate(i.created_at)}</TableCell>
                      <TableCell>
                        <StatusBadge
                          tone={state === "active" ? "success" : "secondary"}
                        >
                          {t("circle." + state)}
                        </StatusBadge>
                      </TableCell>
                      <TableCell>
                        {i.consumed_at === null
                          ? t("inviteAdmin.unused")
                          : formatDate(i.consumed_at)}
                      </TableCell>
                      <TableCell>{formatDate(i.expires_at)}</TableCell>
                      <TableCell>{actions(i, state) ?? "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <div className="grid gap-4 sm:hidden">
            {rows.map(({ invite: i, state }) => (
              <article key={i.id} className="rounded-lg border p-4 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <strong className="break-all text-sm">
                    {i.email ?? t("circle.anyEmail")}
                  </strong>
                  <span className="text-sm text-muted-foreground">
                    {t("circle." + state)}
                  </span>
                </div>
                <dl className="grid grid-cols-2 gap-2 text-sm">
                  {[
                    ["inviteAdmin.creator", i.creator_name],
                    ["inviteAdmin.created", formatDate(i.created_at)],
                    [
                      "inviteAdmin.used",
                      i.consumed_at === null
                        ? t("inviteAdmin.unused")
                        : formatDate(i.consumed_at),
                    ],
                    ["circle.validity", formatDate(i.expires_at)],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-muted-foreground">{t(label)}</dt>
                      <dd className="break-words">{value}</dd>
                    </div>
                  ))}
                </dl>
                {actions(i, state)}
              </article>
            ))}
          </div>
          {!query.data?.items.length && (
            <p role="status" className="text-sm text-muted-foreground">
              {t("listFilters.noInvites")}
            </p>
          )}
          <Pager
            cursor={cursor}
            next={query.data?.next_cursor}
            onChange={(value) => filter("cursor", value)}
          />
        </QueryView>
      </section>
    </div>
  );
}
