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
import { Badge } from "../../components/ui/badge";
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
    <Modal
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
  return (
    <Modal
      open
      focusTitle
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        restoreFocus();
      }}
      title={t("memberAdmin.details", { name: member.display_name })}
      description={t("memberAdmin.metadataOnly")}
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
    >
      <div className="space-y-5">
        <QueryView query={query}>{null}</QueryView>
        <dl className="grid gap-3 text-sm">
          {[
            [t("common.email"), member.email],
            [t("memberAdmin.accountId"), member.id],
            [
              t("memberAdmin.joined"),
              formatDate(Date.parse(member.created_at) / 1000),
            ],
            [t("memberAdmin.sessions"), formatNumber(member.active_sessions)],
            [t("memberAdmin.keys"), formatNumber(member.active_keys)],
          ].map(([label, value]) => (
            <div
              key={label}
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3"
            >
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="m-0! break-all">{value}</dd>
            </div>
          ))}
        </dl>
        <Badge variant="outline">{t("circle." + member.status)}</Badge>
        <p className="text-sm text-muted-foreground">
          {t("memberAdmin.credentialsHint")}
        </p>
        {!editable ? (
          <p>{t("memberAdmin.readOnly")}</p>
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
            <div className="space-y-2">
              <Label className="m-0!" htmlFor="member-role">
                {t("auth.role")}
              </Label>
              <SelectField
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
            <div className="space-y-2">
              <Label className="m-0!" htmlFor="member-status">
                {t("circle.status")}
              </Label>
              <SelectField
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
            {member.last_active_owner && (
              <p className="text-sm">{t("memberAdmin.lastOwner")}</p>
            )}
            {(role !== member.role || status !== member.status) && (
              <div
                role="status"
                className="rounded-lg border bg-muted/30 p-3 text-sm space-y-2"
              >
                {status !== member.status && (
                  <p>
                    {t(
                      status === "suspended"
                        ? "memberAdmin.suspendImpact"
                        : "memberAdmin.restoreImpact",
                    )}
                  </p>
                )}
                {role !== member.role && <p>{t("memberAdmin.roleImpact")}</p>}
              </div>
            )}
            <Feedback
              error={command.error}
              success={command.isSuccess && !form.dirty}
            />
            <Button
              disabled={
                !readReady ||
                !form.dirty ||
                form.stale ||
                command.isPending ||
                member.last_active_owner
              }
            >
              {t("common.submit")}
            </Button>
          </form>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={dismiss}
            disabled={command.isPending}
          >
            {t("memberAdmin.close")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
