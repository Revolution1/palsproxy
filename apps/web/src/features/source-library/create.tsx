import { SourceRefreshFields } from "./refresh-fields";
import { useState, type ReactNode } from "react";
import {
  Link2,
  ClipboardPaste,
  PenLine,
  ChevronDown,
  NotebookPen,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  defaultDistributionPolicy,
  type SourceInput,
  type Source,
} from "@palsproxy/contracts";
import { errorKey, formatNumber } from "../../i18n";
import { isUnconfirmedMutation } from "../../lib/api";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Checkbox } from "../../components/ui/checkbox";
import { Textarea } from "../../components/ui/textarea";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";

import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "../../components/ui/collapsible";
import { HelpTip } from "../../components/help-tip";
import { FieldError } from "../../components/form-feedback";
import { ResourceRecordFields } from "../../components/resource-record-fields";
import { useCreateSource } from "./commands";
import { Feedback } from "../circle/common";
import { SharingFields, NodeFields } from "./forms";
import { PolicyFields } from "./policy-fields";
import { SourceURLField } from "./url-field";
import { SourceImportFields } from "./import-fields";
import { SourceHeaderFields } from "./header-fields";
import {
  PasteReview,
  blankSourceDraft,
  sourceCreateDraftSchema,
  sourceCreateInput,
} from "./create-model";

export function SourceCreateEditor({
  close,
  onCreated,
}: {
  close: () => void;
  onCreated?: (source: Source) => void;
}) {
  const { t } = useTranslation(),
    navigate = useNavigate();
  const [initial] = useState(blankSourceDraft),
    [uncertain, setUncertain] = useState<SourceInput | null>(null),
    [advancedOpen, setAdvancedOpen] = useState(false),
    [policyOpen, setPolicyOpen] = useState(false),
    [recordOpen, setRecordOpen] = useState(false);
  const [review, setReview] = useState<{ error: PasteReview; skip: boolean }>();
  const state = useVersionedForm({
      values: initial,
      schema: sourceCreateDraftSchema,
    }),
    mutation = useCreateSource();
  const value = state.form.watch(),
    errors = state.form.formState.errors;
  const pending = state.form.formState.isSubmitting || mutation.isPending;
  const fieldsDisabled = pending || uncertain !== null;
  const resetPaste = () => {
    setReview(undefined);
    if (mutation.error) mutation.reset();
  };
  const setOptions = {
    shouldDirty: true,
    shouldValidate: state.form.formState.isSubmitted,
  };
  return (
    <Modal
      open
      focusTitle
      className="flex flex-col overflow-hidden sm:max-w-[680px] max-sm:inset-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:p-4"
      onOpenChange={(open) => {
        if (!open && !pending) state.discard(close);
      }}
      title={t("sources.add")}
      description={t("sources.createHint")}
    >
      <form
        noValidate
        className="source-create-form flex min-h-0 flex-col max-w-3xl max-sm:flex-1"
        onSubmit={state.form.handleSubmit(
          async (draft) => {
            let input: SourceInput;
            try {
              input =
                uncertain ?? (await sourceCreateInput(draft, review?.skip));
            } catch (error) {
              setReview(
                error instanceof PasteReview
                  ? { error, skip: false }
                  : undefined,
              );
              const code =
                error instanceof Error
                  ? error.message
                  : "source_parser_unavailable";
              state.form.setError(
                "content",
                { type: "parse", message: code },
                { shouldFocus: true },
              );
              return;
            }
            try {
              const saved = await mutation.save(input);
              state.accept(blankSourceDraft(), () =>
                onCreated
                  ? onCreated(saved)
                  : navigate("/sources/" + saved.id, {
                      state: { created: saved.id },
                    }),
              );
            } catch (error) {
              state.report(error);
              if (isUnconfirmedMutation(error)) setUncertain(input);
            }
          },
          (invalid) => {
            if (invalid.input_format || invalid.upstream_headers)
              setAdvancedOpen(true);
            if (invalid.distribution) setPolicyOpen(true);
            if (invalid.record) setRecordOpen(true);
          },
        )}
      >
        <div className="grid min-h-0 gap-4 overflow-y-auto -mx-1 px-1 pb-4">
          <div
            role="group"
            aria-label={t("sources.kind")}
            className="grid gap-2 sm:grid-cols-3"
          >
            {(
              [
                ["subscription_url", "fromURL", Link2],
                ["subscription_text", "fromText", ClipboardPaste],
                ["manual", "manual", PenLine],
              ] as const
            ).map(([mode, key, Icon]) => (
              <Button
                key={mode}
                type="button"
                variant="outline"
                aria-label={t("sources." + key)}
                aria-pressed={value.kind === mode}
                disabled={fieldsDisabled}
                className="h-auto min-w-0 flex-wrap justify-start gap-1 whitespace-normal px-3 py-2 text-left aria-pressed:border-info aria-pressed:bg-info-soft"
                onClick={() => {
                  state.form.setValue("kind", mode, setOptions);
                  state.form.clearErrors("content");
                  resetPaste();
                }}
              >
                <Icon aria-hidden />
                {t("sources." + key)}
                <span className="text-xs font-normal text-muted-foreground sm:w-full">
                  {t("libraryUX." + mode)}
                </span>
              </Button>
            ))}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="source-create-name">{t("sources.name")}</Label>
            <Input
              {...state.form.register("name")}
              id="source-create-name"
              maxLength={80}
              disabled={fieldsDisabled}
              aria-invalid={!!errors.name}
              aria-describedby="source-create-name-error"
            />
            <FieldError id="source-create-name-error" invalid={errors.name} />
          </div>
          {value.kind === "subscription_url" ? (
            <div className="grid gap-3">
              <div className="flex items-start gap-1">
                <p className="hint">{t("sourceCreate.syncHint")}</p>
                <HelpTip label={t("sourceSync.help")}>
                  {t("sourceSync.hint")}
                </HelpTip>
              </div>
              <SourceURLField
                field={state.form.register("url")}
                invalid={errors.url}
                disabled={fieldsDisabled}
              />
              <div className="grid items-start gap-4">
                <SourceRefreshFields
                  value={value.refresh_interval_seconds}
                  onChange={(interval) =>
                    state.form.setValue(
                      "refresh_interval_seconds",
                      interval,
                      setOptions,
                    )
                  }
                  disabled={fieldsDisabled}
                  invalid={errors.refresh_interval_seconds}
                />
              </div>
            </div>
          ) : value.kind === "subscription_text" ? (
            <div className="grid min-w-0 gap-2">
              <Label htmlFor="source-content">
                {t("sourceCreate.content")}
              </Label>
              <Textarea
                {...state.form.register("content", {
                  onChange: resetPaste,
                })}
                onPaste={(event) => {
                  const text = event.clipboardData.getData("text/plain");
                  // Avoid very slow multiline editing in Chromium for large rulesets.
                  if (text.length < 65536 || fieldsDisabled) return;
                  event.preventDefault();
                  const field = event.currentTarget;
                  field.setRangeText(
                    text,
                    field.selectionStart,
                    field.selectionEnd,
                    "end",
                  );
                  state.form.setValue("content", field.value, setOptions);
                  resetPaste();
                }}
                id="source-content"
                className="field-sizing-fixed h-40 resize-y font-mono"
                placeholder={t("sourceCreate.contentPlaceholder")}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                disabled={fieldsDisabled}
                aria-invalid={!!errors.content && !review?.skip}
                aria-describedby="source-content-hint source-content-error"
              />
              <p id="source-content-hint" className="hint">
                {t("sourceCreate.contentHint")}
              </p>
              {review ? (
                <div id="source-content-error" className="grid gap-2 text-sm">
                  <div role="alert" className="grid gap-1 text-destructive">
                    <p>
                      {t("sourceCreate.rejected", {
                        rejected: formatNumber(review.error.issues.length),
                      })}
                    </p>
                    <ul className="max-h-24 overflow-y-auto break-words font-mono text-xs">
                      {review.error.issues.map(({ index, protocol, field }) => (
                        <li key={index}>
                          {["#" + formatNumber(index), protocol, field]
                            .filter(Boolean)
                            .join(" · ")}
                        </li>
                      ))}
                    </ul>
                  </div>
                  {review.error.available > 0 && (
                    <Label className="flex items-center gap-2">
                      <Checkbox
                        disabled={fieldsDisabled}
                        checked={review.skip}
                        onCheckedChange={(checked) =>
                          setReview({ ...review, skip: checked === true })
                        }
                      />
                      {t("sourceCreate.skipInvalid", {
                        available: formatNumber(review.error.available),
                      })}
                    </Label>
                  )}
                </div>
              ) : errors.content?.type === "parse" ? (
                <p
                  id="source-content-error"
                  role="alert"
                  className="text-sm text-destructive"
                >
                  {t(errorKey(errors.content.message))}
                </p>
              ) : (
                <FieldError
                  id="source-content-error"
                  invalid={errors.content}
                />
              )}
            </div>
          ) : (
            <NodeFields
              nodes={value.nodes}
              onChange={(nodes) =>
                state.form.setValue("nodes", nodes, setOptions)
              }
              disabled={fieldsDisabled}
              errors={Array.isArray(errors.nodes) ? errors.nodes : undefined}
            />
          )}
          <section className="grid gap-2">
            <SharingFields
              icon={
                <UsersRound
                  aria-hidden="true"
                  className="size-4 text-purpose"
                />
              }
              sharing={value.sharing}
              onChange={(sharing) =>
                state.form.setValue("sharing", sharing, setOptions)
              }
              disabled={fieldsDisabled}
            />
            <FieldError invalid={errors.sharing} />
          </section>
          <div className="divide-y divide-border rounded-lg border border-border">
            {value.kind === "subscription_url" && (
              <FormDisclosure
                open={advancedOpen}
                onOpenChange={setAdvancedOpen}
                icon={SlidersHorizontal}
                label={t("sourceCreate.advanced")}
              >
                <SourceImportFields
                  value={value.input_format ?? "auto"}
                  onChange={(format) =>
                    state.form.setValue("input_format", format, setOptions)
                  }
                  disabled={fieldsDisabled}
                  invalid={errors.input_format}
                />
                <SourceHeaderFields
                  value={value.upstream_headers}
                  onChange={(headers) =>
                    state.form.setValue("upstream_headers", headers, setOptions)
                  }
                  disabled={fieldsDisabled}
                  invalid={errors.upstream_headers}
                />
              </FormDisclosure>
            )}
            <FormDisclosure
              open={policyOpen}
              onOpenChange={setPolicyOpen}
              icon={ShieldCheck}
              label={t("sourceCreate.policy")}
            >
              <p className="hint">{t("sourceCreate.policyHint")}</p>
              <PolicyFields
                value={value.distribution ?? defaultDistributionPolicy}
                onChange={(distribution) =>
                  state.form.setValue("distribution", distribution, setOptions)
                }
                invalid={errors.distribution}
                disabled={fieldsDisabled}
              />
            </FormDisclosure>
            <FormDisclosure
              open={recordOpen}
              onOpenChange={setRecordOpen}
              icon={NotebookPen}
              label={t("sources.record")}
            >
              <p className="hint">{t("sources.recordHint")}</p>
              <ResourceRecordFields
                value={value.record}
                onChange={(record) =>
                  state.form.setValue("record", record, setOptions)
                }
                errors={errors.record}
                disabled={fieldsDisabled}
              />
            </FormDisclosure>
          </div>
        </div>
        <div className="grid shrink-0 gap-3 border-t border-border bg-background pt-3">
          <Feedback
            error={uncertain ? null : mutation.error}
            pending={pending}
          />
          {uncertain && (
            <p role="alert" className="hint">
              {t("sourceCreate.uncertain")}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => state.discard(close)}
            >
              {t("interaction.cancel")}
            </Button>
            <Button disabled={pending}>
              <Save aria-hidden="true" />
              {t(uncertain ? "sourceCreate.retrySame" : "sourceCreate.save")}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function FormDisclosure({
  open,
  onOpenChange,
  icon: Icon,
  label,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  icon: LucideIcon;
  label: string;
  children: ReactNode;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange}>
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className="group h-11 w-full justify-start px-4"
        >
          <Icon aria-hidden="true" className="text-info" />
          {label}
          <ChevronDown
            aria-hidden="true"
            className="ml-auto text-muted-foreground group-data-[state=open]:rotate-180"
          />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="grid gap-3 px-4 pb-4 data-[state=closed]:hidden">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}
