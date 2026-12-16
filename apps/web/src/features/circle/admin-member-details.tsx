import { ArrowRight, UserRound, UsersRound } from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  managedMemberDetailSchema,
  memberUpdateSchema,
  okSchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "./hooks";
import { QueryView, Feedback, queryAccessDenied } from "./common";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Label } from "../../components/ui/label";
import { SelectField } from "../../components/fields";
import { RevisionConflict } from "../../components/form-feedback";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { formatDate, formatNumber } from "../../i18n";
type Detail = z.infer<typeof managedMemberDetailSchema>;
export function AdminMemberDetails({
  id,
  owner,
  close,
  restoreFocus,
  onAccessDenied,
}: {
  id: string;
  owner: boolean;
  close: () => void;
  restoreFocus: () => void;
  onAccessDenied: (error: unknown) => void;
}) {
  const { t } = useTranslation();
  const query = useCircleQuery(
    "/admin/members/" + id,
    managedMemberDetailSchema,
  );
  const denied = queryAccessDenied(query);
  useEffect(() => {
    if (denied && !query.isFetching) onAccessDenied(query.error);
  }, [denied, query.error, query.isFetching, onAccessDenied]);
  return query.data && !denied ? (
    <MemberDetailDialog
      query={query}
      member={query.data}
      owner={owner}
      close={close}
      restoreFocus={restoreFocus}
    />
  ) : (
    <Modal presentation="drawer"
      open
      focusTitle
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        restoreFocus();
      }}
      title={t("memberAdmin.viewDetails")}
      description={t("memberAdmin.metadataOnly")}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <QueryView query={query}>{null}</QueryView>
    </Modal>
  );
}
function MemberDetailDialog({
  query,
  member,
  owner,
  close,
  restoreFocus,
}: {
  query: ReturnType<typeof useCircleQuery<Detail>>;
  member: Detail;
  owner: boolean;
  close: () => void;
  restoreFocus: () => void;
}) {
  const { t } = useTranslation(),
    command = useCircleCommand(okSchema),
    form = useVersionedForm({
      values: {
        role: member.role,
        status:
          member.status === "suspended"
            ? ("suspended" as const)
            : ("active" as const),
      },
      revision: member.revision,
      schema: memberUpdateSchema,
      conflictOnRevision: true,
    });
  const role = form.form.watch("role"),
    status = form.form.watch("status");
  const readReady = !query.isError && !query.isFetching;
  const editable =
    member.status !== "pending_verification" &&
    (owner || member.role === "member");
  const dismiss = () => {
    if (!command.isPending) form.discard(close);
  };
  const statusChanged = form.dirty && status !== member.status;
  const suspending = statusChanged && status === "suspended";
  const roleChanged = form.dirty && role !== member.role;
  const name = member.display_name;
  const closeButton = (
    <Button type="button" variant="outline" className="min-h-11" onClick={dismiss} disabled={command.isPending}>
      {t("memberAdmin.close")}
    </Button>
  );
  return (
    <Modal presentation="drawer"
      open
      focusTitle
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        restoreFocus();
      }}
      title={t("memberAdmin.details", { name })}
      description={member.email}
      className="min-w-0 [&_[data-slot=dialog-description]]:break-all [&_[data-slot=dialog-title]]:[overflow-wrap:anywhere]"
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
    >
      <div className="grid min-w-0 gap-5">
        <QueryView query={query}>{null}</QueryView>
        {!editable ? (
          <div className="grid gap-2 text-sm">
            <p className="font-medium">{t("auth." + member.role)} · {t("circle." + member.status)}</p>
            <p>{t("memberAdmin.readOnly")}</p>
            <div>{closeButton}</div>
          </div>
        ) : (
          <form
            className="grid gap-4"
            onSubmit={form.form.handleSubmit(async (input) => {
              if (form.stale || !readReady) return;
              try {
                await command.mutateAsync({
                  path: "/admin/members/" + member.id,
                  method: "PATCH",
                  revision: form.revision,
                  input,
                });
                form.accept(input);
              } catch (error) {
                form.report(error);
              }
            })}
          >
            <RevisionConflict
              visible={form.stale}
              onReload={form.loadLatest}
              onKeep={form.keepDraft}
              disabled={command.isPending}
            />
            <div className="grid gap-3 min-[380px]:grid-cols-2">
              <div className="min-w-0 space-y-2">
                <Label className="m-0!" htmlFor="member-role">
                  {t("auth.role")}
                </Label>
                <SelectField
                  className="max-[600px]:min-h-[44px]!"
                  id="member-role"
                  value={role}
                  disabled={
                    !owner || member.last_active_owner || command.isPending
                  }
                  onChange={(e) =>
                    form.form.setValue("role", e.target.value as typeof role, {
                      shouldDirty: true,
                    })
                  }
                >
                  {["member", "admin", "owner"].map((value) => (
                    <option key={value} value={value}>
                      {t("auth." + value)}
                    </option>
                  ))}
                </SelectField>
              </div>
              <div className="min-w-0 space-y-2">
                <Label className="m-0!" htmlFor="member-status">
                  {t("circle.status")}
                </Label>
                <SelectField
                  className="max-[600px]:min-h-[44px]!"
                  id="member-status"
                  value={status}
                  disabled={member.last_active_owner || command.isPending}
                  onChange={(e) =>
                    form.form.setValue(
                      "status",
                      e.target.value as typeof status,
                      { shouldDirty: true },
                    )
                  }
                >
                  {["active", "suspended"].map((value) => (
                    <option key={value} value={value}>
                      {t("circle." + value)}
                    </option>
                  ))}
                </SelectField>
              </div>
            </div>
            {member.last_active_owner && (
              <p className="text-sm">{t("memberAdmin.lastOwner")}</p>
            )}
            <div className={statusChanged ? "grid min-w-0 gap-4 rounded-lg border bg-muted/30 p-4" : "grid min-w-0 gap-3"}>
              {(statusChanged || roleChanged) && (
                <div role="status" className="grid gap-3 text-sm leading-relaxed">
                  {statusChanged && (
                    <>
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b pb-3 font-medium">
                        <span>{t("memberAdmin.currentState", { status: t("circle." + member.status) })}</span>
                        <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <strong className={suspending ? "text-destructive" : "text-foreground"}>
                          {t("memberAdmin.afterSave", { status: t("circle." + status) })}
                        </strong>
                      </p>
                      <dl className="m-0 grid gap-3">
                        <div>
                          <dt className="flex items-center gap-2 font-semibold">
                            <UserRound className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <span className="[overflow-wrap:anywhere]">{t("memberAdmin.memberAffected", { name })}</span>
                          </dt>
                          <dd className="m-0! mt-0.5! ps-6">
                            {t(suspending ? "memberAdmin.suspendImpact" : "memberAdmin.restoreImpact")}
                          </dd>
                        </div>
                        <div>
                          <dt className="flex items-center gap-2 font-semibold">
                            <UsersRound className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                            {t("memberAdmin.otherMembers")}
                          </dt>
                          <dd className="m-0! mt-0.5! ps-6 [overflow-wrap:anywhere]">
                            {t(suspending ? "memberAdmin.suspendShares" : "memberAdmin.restoreShares", { name })}
                          </dd>
                        </div>
                      </dl>
                    </>
                  )}
                  {roleChanged && (
                    <p>{t("memberAdmin.roleImpact", { from: t("auth." + member.role), to: t("auth." + role) })}</p>
                  )}
                </div>
              )}
              <Feedback error={command.error} success={command.isSuccess && !form.dirty} />
              <div className="flex flex-wrap items-center justify-end gap-2">
                {closeButton}
                <Button
                  type="submit"
                  variant={suspending ? "destructive" : "default"}
                  className="h-auto min-h-11 max-w-full whitespace-normal [overflow-wrap:anywhere]"
                  disabled={!readReady || !form.dirty || form.stale || command.isPending || member.last_active_owner}
                >
                  {statusChanged
                    ? t(suspending ? "memberAdmin.suspendMember" : "memberAdmin.restoreMember", { name })
                    : t("common.submit")}
                </Button>
              </div>
            </div>
          </form>
        )}
        <section className="min-w-0 border-t pt-4 text-sm">
          <h3 className="mb-2 font-semibold">{t("memberAdmin.accountInformation")}</h3>
          <dl className="grid gap-1.5">
            {[
              [t("memberAdmin.sessions"), formatNumber(member.active_sessions)],
              [t("memberAdmin.keys"), formatNumber(member.active_keys)],
              [t("memberAdmin.joined"), formatDate(Date.parse(member.created_at) / 1000)],
              [t("memberAdmin.accountId"), member.id],
            ].map(([label, value]) => (
              <div key={label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="m-0! [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </Modal>
  );
}
