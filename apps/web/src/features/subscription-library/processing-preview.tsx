import { useState, lazy, Suspense, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  isNodeListTarget,
  subscriptionFormat,
  recipePreviewSchema,
  configurationPreviewSchema,
  type SubscriptionInput,
  type SubscriptionTarget,
  type z,
} from "@palsproxy/contracts";
import { api } from "../../lib/api";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { SelectField } from "../../components/fields";
import { Feedback } from "../circle/common";
import { OutputFormat } from "./output-format";
import { PreviewResult } from "../recipe-library/preview-result";

const HighlightedCode = lazy(() => import("../../components/highlighted-code"));

export function ProcessingPreview({
  saved,
  draft,
  dirty,
  disabled,
}: {
  saved: SubscriptionInput;
  draft: SubscriptionInput;
  dirty: boolean;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const [context, setContext] = useState("draft");
  const mode = dirty ? context : "saved";
  const input = mode === "saved" ? saved : draft;
  return (
    <ProcessingTrial
      key={mode + JSON.stringify(input)}
      input={input}
      disabled={disabled}
      tools={
        <div className="grid min-w-0 gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm! font-semibold">
              {t("subscriptionBindings.previewContext")}
            </h3>
            {!dirty && (
              <Badge variant="secondary">
                {t("subscriptionBindings.savedContext")}
              </Badge>
            )}
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            {t("detailTools.trialHint")}
          </p>
          {dirty && (
            <SelectField
              className="w-full min-w-0"
              aria-label={t("subscriptionBindings.previewContext")}
              value={mode}
              disabled={disabled}
              onChange={(event) => setContext(event.target.value)}
            >
              <option value="saved">
                {t("subscriptionBindings.savedContext")}
              </option>
              <option value="draft">
                {t("subscriptionBindings.draftContext")}
              </option>
            </SelectField>
          )}
        </div>
      }
    />
  );
}

export function ProcessingTrial({
  input,
  disabled,
  compact,
  tools,
  onStart,
  onSuccess,
}: {
  input: SubscriptionInput;
  disabled: boolean;
  compact?: boolean;
  tools?: ReactNode;
  onStart?: () => void;
  onSuccess?: () => void;
}) {
  const { t } = useTranslation();
  const [target, setTarget] = useState<SubscriptionTarget>(
    input.target ?? "clash-meta",
  );
  const primary = input.template ?? input.script;
  const mutation = useMutation<z.infer<typeof configurationPreviewSchema>>({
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
            dns: input.routing?.dns,
            append_node_id: input.routing?.append_node_id,
            include_redacted_config: !!input.template,
          }),
        },
      );
    },
  });
  return (
    <div
      className={tools ? "contents" : "grid min-w-0 justify-items-start gap-3"}
    >
      <div
        className={
          tools
            ? "grid min-w-0 content-start gap-3 border-t pt-4 @min-[48rem]:border-t-0 @min-[48rem]:border-l @min-[48rem]:pt-0 @min-[48rem]:pl-6"
            : "contents"
        }
      >
        {tools}
        <div
          className={
            tools
              ? "flex min-w-0 flex-wrap items-center justify-between gap-2"
              : "contents"
          }
        >
          {!compact && (
            <OutputFormat
              compact={!!tools}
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
        </div>
      </div>
      {(mutation.error || mutation.isSuccess) && (
        <div className="col-span-full grid w-full min-w-0 gap-3">
          <Feedback error={mutation.error} />
          {mutation.isSuccess && mutation.data.redacted_config && (
            <details className="min-w-0 text-sm">
              <summary className="cursor-pointer">
                {t("composer.config")}
              </summary>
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
      )}
    </div>
  );
}
