import { useId } from "react";
import { useTranslation } from "react-i18next";
import {
  z,
  blockedHostnamesSchema,
  nodeRegionSchema,
  nodeTagsSchema,
  sourceNodeChangedSchema,
  type Source,
} from "@palsproxy/contracts";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { Modal } from "../../components/ui/common";
import { Input } from "../../components/ui/input";
import { Textarea } from "../../components/ui/textarea";
import { Label } from "../../components/ui/label";
import { Button } from "../../components/ui/button";
import { FieldError, RevisionConflict } from "../../components/form-feedback";

const linesFromText = (text: string) =>
  text
    .split("\n")
    .map((tag) => tag.trim())
    .filter(Boolean);
const maxHostsInputLength = 16 * 255 - 1;
const fields = z.object({
  blockedHostnames: z
    .string()
    .max(maxHostsInputLength)
    .refine(
      (value) => blockedHostnamesSchema.safeParse(linesFromText(value)).success,
    ),
  region: z
    .string()
    .refine(
      (value) => !value.trim() || nodeRegionSchema.safeParse(value).success,
    ),
  tags: z
    .string()
    .max(500)
    .refine((value) => nodeTagsSchema.safeParse(linesFromText(value)).success),
});

export function NodeMetadataEditor({
  source,
  nodeId,
  restrictions,
  close,
  returnFocus,
}: {
  source: Source;
  nodeId: string;
  restrictions?: boolean;
  close: () => void;
  returnFocus: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const node = source.nodes.find((value) => value.id === nodeId);
  const state = useVersionedForm({
    values: {
      region: node?.metadata?.region ?? "",
      tags: node?.metadata?.tags.join("\n") ?? "",
      blockedHostnames: node?.metadata?.blocked_hostnames?.join("\n") ?? "",
    },
    schema: fields,
    revision: source.revision,
    conflictOnRevision: true,
  });
  const command = useCircleCommand(sourceNodeChangedSchema);
  const disabled = command.isPending || source.status !== "active" || !node;
  return (
    <Modal
      open
      title={t(restrictions ? "libraryUX.restrict" : "nodeMetadata.edit")}
      description={t(
        restrictions ? "libraryUX.restrictHint" : "nodeMetadata.hint",
      )}
      onOpenChange={(open) =>
        !open && !command.isPending && state.discard(close)
      }
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        returnFocus();
      }}
    >
      <form
        noValidate
        className="grid gap-4"
        onSubmit={state.form.handleSubmit(async (values) => {
          if (disabled || state.stale || !node) return;
          try {
            await command.mutateAsync({
              path: `/sources/${source.id}/nodes/${nodeId}/metadata`,
              method: "PUT",
              revision: state.revision,
              input: {
                region: restrictions
                  ? (node.metadata?.region ?? null)
                  : values.region.trim()
                    ? nodeRegionSchema.parse(values.region)
                    : null,
                tags: restrictions
                  ? (node.metadata?.tags ?? [])
                  : linesFromText(values.tags),
                blocked_hostnames: restrictions
                  ? blockedHostnamesSchema.parse(
                      linesFromText(values.blockedHostnames),
                    )
                  : (node.metadata?.blocked_hostnames ?? []),
              },
            });
            state.accept(values, close);
          } catch (error) {
            state.report(error);
          }
        })}
      >
        <strong>{node?.name}</strong>
        <RevisionConflict
          visible={state.stale}
          onReload={state.loadLatest}
          onKeep={state.keepDraft}
          disabled={command.isPending}
        />
        {!restrictions && (
          <>
            <div className="grid gap-2">
              <Label htmlFor={id + "-region"}>{t("nodeMetadata.region")}</Label>
              <Input
                id={id + "-region"}
                maxLength={2}
                disabled={disabled}
                {...state.form.register("region")}
                aria-invalid={!!state.form.formState.errors.region}
              />
              <p className="text-sm text-muted-foreground">
                {t("nodeMetadata.regionHint")}
              </p>
              <FieldError invalid={state.form.formState.errors.region} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={id + "-tags"}>{t("nodeMetadata.tags")}</Label>
              <Textarea
                id={id + "-tags"}
                maxLength={500}
                rows={4}
                disabled={disabled}
                {...state.form.register("tags")}
                aria-invalid={!!state.form.formState.errors.tags}
              />
              <p className="text-sm text-muted-foreground">
                {t("nodeMetadata.tagsHint")}
              </p>
              <FieldError invalid={state.form.formState.errors.tags} />
            </div>
          </>
        )}
        {restrictions && (
          <div className="grid gap-2">
            <Label htmlFor={id + "-restrictions"}>
              {t("nodeMetadata.blockedHostnames")}
            </Label>
            <Textarea
              id={id + "-restrictions"}
              maxLength={maxHostsInputLength}
              rows={3}
              disabled={disabled}
              aria-describedby={id + "-restrictions-hint"}
              aria-invalid={!!state.form.formState.errors.blockedHostnames}
              {...state.form.register("blockedHostnames")}
            />
            <p
              id={id + "-restrictions-hint"}
              className="text-sm text-muted-foreground"
            >
              {t("nodeMetadata.blockedHostnamesHint")}
            </p>
            <FieldError
              invalid={state.form.formState.errors.blockedHostnames}
            />
          </div>
        )}
        <p className="text-sm text-muted-foreground">
          {t("nodeMetadata.impact")}
        </p>
        <Feedback error={command.error} />
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={command.isPending}
            onClick={() => state.discard(close)}
          >
            {t("interaction.cancel")}
          </Button>
          <Button disabled={disabled || state.stale || !state.dirty}>
            {t("common.submit")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
