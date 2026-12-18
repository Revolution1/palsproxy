import { useContext } from "react";
import { useTranslation } from "react-i18next";
import {
  noticeInputSchema,
  noticeSchema,
  okSchema,
  z,
} from "@palsproxy/contracts";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { Modal } from "../../components/ui/common";
import { Label } from "../../components/ui/label";
import { Input } from "../../components/ui/input";
import { Textarea } from "../../components/ui/textarea";
import { Button } from "../../components/ui/button";
import { SelectField } from "../../components/fields";
import { FieldError, RevisionConflict } from "../../components/form-feedback";
import { ResourcePicker } from "./resource-picker";
import { ActorContext, useCircleCommand } from "./hooks";
import { Feedback } from "./common";
export function NoticeEditor({
  notice,
  close,
}: {
  notice?: z.infer<typeof noticeSchema>;
  close: () => void;
}) {
  const { t } = useTranslation();
  const actor = useContext(ActorContext);
  const state = useVersionedForm<z.infer<typeof noticeInputSchema>>({
    values: notice
      ? {
          title: notice.title,
          body: notice.body,
          audience: notice.audience,
          group_ids: notice.group_ids,
        }
      : { title: "", body: "", audience: "all", group_ids: [] },
    revision: notice?.revision,
    schema: noticeInputSchema,
  });
  const command = useCircleCommand(z.union([noticeSchema, okSchema]));
  const draft = state.form.watch();
  const dismiss = () => {
    if (!command.isPending) state.discard(close);
  };
  return (
    <Modal
      open
      title={t(notice ? "notices.edit" : "notices.create")}
      description={t("notices.editorHint")}
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
    >
      <form
        className="managed-form grid gap-5"
        noValidate
        onSubmit={state.form.handleSubmit(async (input) => {
          if (state.stale) return;
          try {
            await command.mutateAsync({
              path: notice ? "/admin/notices/" + notice.id : "/admin/notices",
              method: notice ? "PATCH" : "POST",
              revision: state.revision,
              input,
            });
            state.accept(input, close);
          } catch (e) {
            state.report(e);
          }
        })}
      >
        <RevisionConflict
          visible={state.stale}
          onReload={state.loadLatest}
          onKeep={state.keepDraft}
          disabled={command.isPending}
        />
        <div className="grid gap-2">
          <Label htmlFor="notice-title">{t("notices.titleField")}</Label>
          <Input
            id="notice-title" aria-invalid={!!state.form.formState.errors.title} aria-describedby={state.form.formState.errors.title ? "notice-title-error" : undefined}
            maxLength={100}
            {...state.form.register("title")}
            disabled={command.isPending}
          />
          <FieldError
            invalid={state.form.formState.errors.title}
            id="notice-title-error"
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="notice-body">{t("notices.bodyField")}</Label>
          <Textarea
            id="notice-body" aria-invalid={!!state.form.formState.errors.body} aria-describedby={state.form.formState.errors.body ? "notice-body-error" : undefined}
            rows={8}
            maxLength={3000}
            {...state.form.register("body")}
            disabled={command.isPending}
          />
          <FieldError
            invalid={state.form.formState.errors.body}
            id="notice-body-error"
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="notice-audience">{t("notices.audience")}</Label>
          <SelectField
            id="notice-audience"
            value={draft.audience}
            onChange={(e) => {
              state.form.setValue(
                "audience",
                e.target.value as "all" | "groups",
                { shouldDirty: true },
              );
              if (e.target.value === "all")
                state.form.setValue("group_ids", [], { shouldDirty: true });
            }}
            disabled={command.isPending}
          >
            <option value="all">{t("notices.all")}</option>
            {(!notice || notice.created_by === actor) && (
              <option value="groups">{t("notices.groups")}</option>
            )}
          </SelectField>
        </div>
        {draft.audience === "groups" && (
          <>
            <p className="hint">{t("notices.groupHint")}</p>
            <ResourcePicker
              kind="groups"
              selected={draft.group_ids}
              onChange={(ids) =>
                state.form.setValue("group_ids", ids, { shouldDirty: true })
              }
              disabled={command.isPending}
            />
            <div className="flex items-center gap-3 text-sm">
              <span>
                {t("notices.selected", { count: draft.group_ids.length })}
              </span>
              <Button
                type="button"
                variant="ghost"
                disabled={command.isPending || !draft.group_ids.length}
                onClick={() =>
                  state.form.setValue("group_ids", [], { shouldDirty: true })
                }
              >
                {t("activityView.clear")}
              </Button>
            </div>
            <FieldError
              invalid={state.form.formState.errors.group_ids}
              id="notice-groups-error"
            />
          </>
        )}
        <Feedback error={command.error} />
        <div className="flex gap-2">
          <Button disabled={command.isPending || state.stale || !state.dirty}>
            {t("notices.saveDraft")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={command.isPending}
            onClick={dismiss}
          >
            {t("siteSettings.cancel")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
