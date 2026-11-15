import { useTranslation } from "react-i18next";
import { groupInputSchema, groupSchema, type z } from "@palsproxy/contracts";
import { useCircleCommand } from "./hooks";
import { Feedback } from "./common";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Modal } from "../../components/ui/common";
import { FieldError } from "../../components/form-feedback";
import { useVersionedForm } from "../../lib/use-versioned-form";

export function GroupCreator({ close }: { close: () => void }) {
  const { t } = useTranslation();
  const draft = useVersionedForm<z.infer<typeof groupInputSchema>>({
    values: { name: "" },
    schema: groupInputSchema,
  });
  const create = useCircleCommand(groupSchema);
  const dismiss = () => {
    if (!create.isPending) draft.discard(close);
  };
  return (
    <Modal
      open
      title={t("circle.createGroup")}
      description={t("circle.createGroupHint")}
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
    >
      <form
        noValidate
        className="grid gap-5"
        onSubmit={draft.form.handleSubmit(async (input) => {
          try {
            await create.mutateAsync({ path: "/groups", input });
            draft.accept(input, close);
          } catch (error) {
            draft.report(error);
          }
        })}
      >
        <div className="grid gap-2">
          <Label className="m-0!" htmlFor="new-group-name">
            {t("circle.groupName")}
          </Label>
          <Input
            id="new-group-name"
            {...draft.form.register("name")}
            maxLength={80}
            disabled={create.isPending}
            aria-invalid={!!draft.form.formState.errors.name}
            aria-describedby={
              draft.form.formState.errors.name
                ? "new-group-name-error"
                : undefined
            }
          />
          <FieldError
            invalid={draft.form.formState.errors.name}
            id="new-group-name-error"
          />
        </div>
        <Feedback error={create.error} />
        <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            disabled={create.isPending}
            onClick={dismiss}
          >
            {t("interaction.cancel")}
          </Button>
          <Button disabled={create.isPending}>{t("circle.createGroup")}</Button>
        </div>
      </form>
    </Modal>
  );
}
