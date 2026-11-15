import { GroupChangeConfirm } from "./group-change-confirm";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  groupSchema,
  membersResponseSchema,
  okSchema,
  groupUpdateSchema,
  type z,
} from "@palsproxy/contracts";
import { useCircleCommand, useCircleQuery } from "./hooks";
import { QueryView, Feedback, Pager } from "./common";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { CheckField } from "../../components/fields";
import { MemberAvatar } from "../../components/member-avatar";
import { Modal } from "../../components/ui/common";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { FieldError, RevisionConflict } from "../../components/form-feedback";

export function GroupEditor({
  group,
  close,
}: {
  group: z.infer<typeof groupSchema>;
  close: () => void;
}) {
  const { t } = useTranslation();
  const [cursor, setCursor] = useState("");
  const query = useCircleQuery("/members", membersResponseSchema, cursor);
  const draft = useVersionedForm<z.infer<typeof groupUpdateSchema>>({
    values: {
      name: group.name,
      status: group.status,
      member_ids:
        group.status === "active" ? [...group.member_ids].sort() : undefined,
    },
    revision: group.revision,
    schema: groupUpdateSchema,
  });
  const [proposal, setProposal] = useState<z.infer<
    typeof groupUpdateSchema
  > | null>(null);
  const mutation = useCircleCommand(okSchema);
  const selection = draft.form.watch("member_ids") ?? group.member_ids;
  const pending = mutation.isPending;
  const dismiss = () => {
    if (!pending) draft.discard(close);
  };
  return (
    <Modal
      open
      focusTitle
      title={group.name}
      description={t("circle.groupHint")}
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
    >
      <form
        className="grid gap-5"
        noValidate
        onSubmit={draft.form.handleSubmit(async (input) => {
          if (draft.stale) return;
          const proposed = {
            ...input,
            member_ids:
              JSON.stringify(input.member_ids) ===
              JSON.stringify([...group.member_ids].sort())
                ? undefined
                : input.member_ids,
          };
          if (
            proposed.member_ids !== undefined ||
            proposed.status !== group.status
          ) {
            setProposal(proposed);
            return;
          }
          try {
            await mutation.mutateAsync({
              path: "/groups/" + group.id,
              method: "PATCH",
              revision: draft.revision,
              input: proposed,
            });
            draft.accept(input, close);
          } catch (error) {
            draft.report(error);
          }
        })}
      >
        <RevisionConflict
          visible={draft.stale}
          onReload={draft.loadLatest}
          onKeep={draft.keepDraft}
          disabled={pending}
        />
        <div className="grid gap-2">
          <Label className="m-0!" htmlFor="group-name">
            {t("circle.groupName")}
          </Label>
          <Input
            id="group-name"
            {...draft.form.register("name")}
            maxLength={80}
            disabled={pending}
            aria-invalid={!!draft.form.formState.errors.name}
            aria-describedby={
              draft.form.formState.errors.name ? "group-name-error" : undefined
            }
          />
          <FieldError
            invalid={draft.form.formState.errors.name}
            id="group-name-error"
          />
        </div>
        <fieldset
          className="min-w-0 grid gap-3 border-0 p-0 m-0"
          disabled={pending || group.status === "archived"}
        >
          <legend className="mb-3 text-sm font-medium">
            {t("circle.groupSelection", { count: selection.length })}
          </legend>
          <QueryView query={query}>
            <div className="grid gap-1 rounded-lg border border-border p-2">
              {query.data?.items.map((member) => (
                <Label
                  className="m-0! flex! min-w-0 gap-3! rounded-md px-2 py-2.5 hover:bg-muted/60"
                  key={member.id}
                >
                  <CheckField
                    checked={selection.includes(member.id)}
                    disabled={pending || group.status === "archived"}
                    onChange={(event) =>
                      draft.form.setValue(
                        "member_ids",
                        (event.target.checked
                          ? [...selection, member.id]
                          : selection.filter((id) => id !== member.id)
                        ).sort(),
                        {
                          shouldDirty: true,
                          shouldValidate: draft.form.formState.isSubmitted,
                        },
                      )
                    }
                  />
                  <MemberAvatar member={member} className="size-7 shrink-0" />
                  <span className="min-w-0 break-words leading-5">
                    {member.display_name}
                  </span>
                </Label>
              ))}
            </div>
            {(cursor || query.data?.next_cursor) && (
              <Pager
                cursor={cursor}
                next={query.data?.next_cursor}
                onChange={setCursor}
              />
            )}
          </QueryView>
          <FieldError invalid={draft.form.formState.errors.member_ids} />
        </fieldset>
        <Feedback error={mutation.error} />
        <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={dismiss}
          >
            {t("interaction.cancel")}
          </Button>
          <Button
            disabled={
              pending ||
              draft.stale ||
              query.isPending ||
              query.isError ||
              !draft.dirty
            }
          >
            {t("circle.saveGroup")}
          </Button>
        </div>
      </form>
      {proposal && (
        <GroupChangeConfirm
          id={group.id}
          revision={draft.revision!}
          input={proposal}
          close={() => setProposal(null)}
          saved={() => draft.accept(draft.form.getValues(), close)}
        />
      )}
    </Modal>
  );
}
