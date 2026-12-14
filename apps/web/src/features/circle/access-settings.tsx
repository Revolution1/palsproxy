import { useTranslation } from "react-i18next";
import {
  accessPolicySchema,
  accessPolicyInputSchema,
  okSchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "./hooks";
import { QueryView, Feedback } from "./common";
import { Heading } from "../../components/ui/common";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { RevisionConflict, FieldError } from "../../components/form-feedback";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Button } from "../../components/ui/button";
import { CheckField } from "../../components/fields";
export function AccessSettings({ owner }: { owner: boolean }) {
  const { t } = useTranslation(),
    query = useCircleQuery("/admin/access", accessPolicySchema);
  return (
    <div className="space-y-6">
      <Heading
        title={t("accessSettings.title")}
        description={t("accessSettings.description")}
      />
      <QueryView query={query} layout="form">
        {query.data && <AccessEditor data={query.data} owner={owner} />}
      </QueryView>
    </div>
  );
}
function AccessEditor({
  data,
  owner,
}: {
  data: z.infer<typeof accessPolicySchema>;
  owner: boolean;
}) {
  const { t } = useTranslation();
  const { revision, environment, member_count, ...values } = data;
  const state = useVersionedForm({
      values,
      revision,
      schema: accessPolicyInputSchema,
    }),
    command = useCircleCommand(okSchema),
    draft = state.form.watch();
  const numbers = [
    "invitation_days",
    "member_limit",
    "session_days",
    "key_days",
  ] as const;
  const flags = [
    "invitations_enabled",
    "member_invitations",
    "password_allowed",
    "github_allowed",
  ] as const;
  return (
    <form
      className="managed-form panel space-y-6 max-w-3xl"
      noValidate
      onSubmit={state.form.handleSubmit(async (input) => {
        if (!owner || state.stale) return;
        try {
          await command.mutateAsync({
            path: "/admin/access",
            method: "PATCH",
            revision: state.revision,
            input,
          });
          state.accept(input);
        } catch (error) {
          state.report(error);
        }
      })}
    >
      <p className="text-sm">
        {t("accessSettings.inviteOnly")}{" "}
        {t("accessSettings.members", { count: member_count })}
      </p>
      {!owner && <p role="status">{t("accessSettings.readOnly")}</p>}
      <RevisionConflict
        visible={state.stale}
        onReload={state.loadLatest}
        onKeep={state.keepDraft}
        disabled={command.isPending}
      />
      <fieldset
        disabled={!owner || command.isPending}
        className="grid gap-5 sm:grid-cols-2"
      >
        {numbers.map((field) => (
          <div className="space-y-2" key={field}>
            <Label htmlFor={"access-" + field}>
              {t("accessSettings." + field)}
            </Label>
            <Input
              id={"access-" + field} aria-invalid={!!state.form.formState.errors[field]} aria-describedby={state.form.formState.errors[field] ? "access-" + field + "-error" : undefined}
              type="number"
              {...state.form.register(field, { valueAsNumber: true })}
            />
            <FieldError
              invalid={state.form.formState.errors[field]}
              id={"access-" + field + "-error"}
            />
          </div>
        ))}
      </fieldset>
      <fieldset disabled={!owner || command.isPending} className="space-y-4">
        {flags.map((field) => {
          const blocked =
            (field === "password_allowed" && !environment.password) ||
            (field === "github_allowed" &&
              (!environment.github || !environment.github_ready));
          return (
            <div className="space-y-1" key={field}>
              <Label className="flex! items-center gap-3! font-normal!">
                <CheckField
                  checked={draft[field]}
                  disabled={blocked}
                  onChange={(e) =>
                    state.form.setValue(field, e.target.checked, {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                />
                {t("accessSettings." + field)}
              </Label>
              {blocked && (
                <p className="text-sm">
                  {t("accessSettings.environmentBlocked")}
                </p>
              )}
            </div>
          );
        })}
      </fieldset>
      <aside className="rounded-lg border bg-muted/30 p-4 space-y-2 text-sm">
        <strong>{t("accessSettings.impactTitle")}</strong>
        <p>{t("accessSettings.impact")}</p>
        <p>{t("accessSettings.recovery")}</p>
      </aside>
      <Feedback
        error={command.error}
        success={command.isSuccess && !state.dirty}
      />
      {owner && (
        <div className="flex gap-2">
          <Button disabled={!state.dirty || state.stale || command.isPending}>
            {t("common.submit")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!state.dirty || command.isPending}
            onClick={state.loadLatest}
          >
            {t("siteSettings.cancel")}
          </Button>
        </div>
      )}
    </form>
  );
}
