import { useState, lazy, Suspense } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  isNodeListTarget,
  subscriptionFormat,
  recipePreviewSchema,
  configurationPreviewSchema,
  type SubscriptionInput,
  type SubscriptionTarget,
} from "@palsproxy/contracts";
import { api } from "../../lib/api";
import { Button } from "../../components/ui/button";
import { SelectField } from "../../components/fields";
import { Feedback } from "../circle/common";
import { OutputFormat } from "./output-format";
import { PreviewResult } from "../recipe-library/preview-result";

const HighlightedCode = lazy(() => import("../../components/highlighted-code"));

export function ProcessingPreview({
  saved,
  draft,
  disabled,
}: {
  saved: SubscriptionInput;
  draft: SubscriptionInput;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const [context, setContext] = useState("draft");
  const input = context === "saved" ? saved : draft;
  return (
    <section className="min-w-0 space-y-3 border-t pt-4">
      <h3 className="font-medium">
        {t("subscriptionBindings.previewContext")}
      </h3>
      <SelectField
        aria-label={t("subscriptionBindings.previewContext")}
        value={context}
        disabled={disabled}
        onChange={(event) => setContext(event.target.value)}
      >
        <option value="saved">{t("subscriptionBindings.savedContext")}</option>
        <option value="draft">{t("subscriptionBindings.draftContext")}</option>
      </SelectField>
      <p className="text-sm text-muted-foreground">
        {t("subscriptionBindings.previewHint")}
      </p>
      <ProcessingTrial
        key={JSON.stringify(input)}
        input={input}
        disabled={disabled}
      />
    </section>
  );
}

export function ProcessingTrial({
  input,
  disabled,
  compact,
  onStart,
  onSuccess,
}: {
  input: SubscriptionInput;
  disabled: boolean;
  compact?: boolean;
  onStart?: () => void;
  onSuccess?: () => void;
}) {
  const { t } = useTranslation();
  const [target, setTarget] = useState<SubscriptionTarget>(
    input.target ?? "clash-meta",
  );
  const primary = input.template ?? input.script;
  const mutation = useMutation({
    onSuccess: () => onSuccess?.(),
    mutationFn: () => {
      if (!primary)
        return api(
          "/api/v1/subscriptions/preview",
          configurationPreviewSchema,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              inputs: input.inputs,
              target,
              routing: input.routing,
              include_redacted_config: !!input.routing?.custom,
            }),
          },
        );
      return api(
        `/api/v1/recipes/${primary.recipe_id}/versions/${primary.version}/preview`,
        recipePreviewSchema,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            inputs: input.inputs,
            target,
            params: primary.params,
            custom: input.routing?.custom,
            include_redacted_config: !!input.template,
          }),
        },
      );
    },
  });
  return (
    <div className="min-w-0 space-y-3">
      {!compact && (
        <OutputFormat
          value={target}
          disabled={disabled || mutation.isPending}
          onChange={(value) => {
            setTarget(value);
            mutation.reset();
          }}
        />
      )}
      <Button
        type="button"
        variant="outline"
        disabled={disabled || mutation.isPending}
        onClick={() => {
          onStart?.();
          mutation.mutate();
        }}
      >
        {t(
          mutation.isPending
            ? "recipes.running"
            : isNodeListTarget(target)
              ? "recipes.previewNodes"
              : "recipes.run",
        )}
      </Button>
      <Feedback error={mutation.error} />
      {mutation.isSuccess && mutation.data.redacted_config && (
        <details className="min-w-0 text-sm">
          <summary className="cursor-pointer">{t("composer.config")}</summary>
          <Suspense fallback={<p>{t("common.loading")}</p>}>
            <pre className="mt-2 max-h-[55vh] max-w-full overflow-auto rounded-md border bg-muted/30 p-3 text-xs">
              {subscriptionFormat(target) === "txt" ? (
                <code className="whitespace-pre-wrap break-all">
                  {mutation.data.redacted_config}
                </code>
              ) : (
                <HighlightedCode
                  language={subscriptionFormat(target)}
                  code={mutation.data.redacted_config}
                />
              )}
            </pre>
          </Suspense>
        </details>
      )}
      {mutation.isSuccess && (
        <PreviewResult
          data={mutation.data}
          sourceIds={input.inputs.map((item) => item.source_id)}
        />
      )}
    </div>
  );
}
