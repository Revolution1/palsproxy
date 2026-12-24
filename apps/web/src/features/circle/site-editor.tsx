import { ReleaseInfo } from "./release-info";
import { useTranslation } from "react-i18next";
import { ChevronDown, Eye } from "lucide-react";
import {
  siteInputSchema,
  siteSchema,
  okSchema,
  type z,
} from "@palsproxy/contracts";
import { useVersionedForm } from "../../lib/use-versioned-form";
import { FieldError, RevisionConflict } from "../../components/form-feedback";
import { Input } from "../../components/ui/input";
import { Textarea } from "../../components/ui/textarea";
import { Label } from "../../components/ui/label";
import { Button } from "../../components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";
import { SelectField } from "../../components/fields";
import { useCircleCommand } from "./hooks";
import { Feedback } from "./common";
export function SiteEditor({
  site,
  owner,
}: {
  owner?: boolean;
  site: z.infer<typeof siteSchema>;
}) {
  const { t } = useTranslation();
  const { revision, ...values } = site;
  const state = useVersionedForm({ values, revision, schema: siteInputSchema });
  const command = useCircleCommand(okSchema);
  const draft = state.form.watch();
  return (
    <form
      className="managed-form grid! gap-6"
      noValidate
      onSubmit={state.form.handleSubmit(async (input) => {
        if (state.stale) return;
        try {
          await command.mutateAsync({
            path: "/admin/site",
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
      <RevisionConflict
        visible={state.stale}
        onReload={state.loadLatest}
        onKeep={state.keepDraft}
        disabled={command.isPending}
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <section className="rounded-xl border bg-card p-5 sm:p-6 space-y-5 min-w-0">
          <h3 className="font-semibold">{t("siteSettings.basic")}</h3>
          {(["site_name", "description", "help_url", "timezone"] as const).map(
            (field) => (
              <div key={field} className="space-y-2">
                <Label className="m-0! mb-2!" htmlFor={"site-" + field}>
                  {t("siteSettings." + field)}
                </Label>
                {field === "description" ? (
                  <Textarea
                    id={"site-" + field}
                    aria-invalid={!!state.form.formState.errors[field]}
                    aria-describedby={
                      state.form.formState.errors[field]
                        ? "site-" + field + "-error"
                        : undefined
                    }
                    {...state.form.register(field)}
                    maxLength={500}
                    disabled={command.isPending}
                  />
                ) : (
                  <Input
                    id={"site-" + field}
                    aria-invalid={!!state.form.formState.errors[field]}
                    aria-describedby={
                      state.form.formState.errors[field]
                        ? "site-" + field + "-error"
                        : undefined
                    }
                    {...state.form.register(field)}
                    maxLength={
                      field === "help_url"
                        ? 2048
                        : field === "timezone"
                          ? 100
                          : 80
                    }
                    disabled={command.isPending}
                  />
                )}
                <FieldError
                  invalid={state.form.formState.errors[field]}
                  id={"site-" + field + "-error"}
                />
              </div>
            ),
          )}
          <div className="space-y-2">
            <Label className="m-0! mb-2!" htmlFor="site-language">
              {t("siteSettings.default_language")}
            </Label>
            <SelectField
              id="site-language"
              value={draft.default_language}
              disabled={command.isPending}
              onChange={(event) =>
                state.form.setValue(
                  "default_language",
                  event.target.value as "zh-CN" | "en",
                  { shouldDirty: true, shouldValidate: true },
                )
              }
            >
              <option value="zh-CN">简体中文</option>
              <option value="en">English</option>
            </SelectField>
          </div>
          <p className="hint">{t("siteSettings.defaultsHint")}</p>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
            <Feedback
              error={command.error}
              success={command.isSuccess && !state.dirty}
            />
            <div className="ml-auto flex gap-2">
              <Button
                disabled={!state.dirty || state.stale || command.isPending}
              >
                {t("common.submit")}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={command.isPending || !state.dirty}
                onClick={state.loadLatest}
              >
                {t("siteSettings.cancel")}
              </Button>
            </div>
          </div>
        </section>
        <div className="min-w-0 space-y-5">
          <Collapsible className="min-w-0 rounded-xl border bg-muted/40 p-4">
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                className="group w-full justify-start text-muted-foreground"
              >
                <Eye aria-hidden="true" />
                {t("siteSettings.preview")}
                <ChevronDown
                  aria-hidden="true"
                  className="ml-auto group-data-[state=open]:rotate-180"
                />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="flex! flex-col items-center gap-5 py-6 text-center">
                <img
                  src="/brand/palsproxy-icon.svg"
                  width="72"
                  height="72"
                  alt=""
                  aria-hidden="true"
                  className="rounded-2xl"
                />
                <strong className="text-xl break-words max-w-full">
                  {draft.site_name}
                </strong>
                <p className="whitespace-pre-wrap break-words">
                  {draft.description}
                </p>
                <p className="break-all text-sm text-muted-foreground">
                  {draft.help_url}
                </p>
              </div>
            </CollapsibleContent>
          </Collapsible>
          <ReleaseInfo owner={owner} />
        </div>
      </div>
    </form>
  );
}
