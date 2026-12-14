import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import type { recipeBundleSchema, z } from "@palsproxy/contracts";
import { templateYamlView } from "@palsproxy/subscriptions/template-source";
import { Button } from "../../components/ui/button";
import { Skeleton } from "../../components/ui/skeleton";
const HighlightedCode = lazy(() => import("../../components/highlighted-code"));

export function AssetCode({
  payload,
}: {
  payload: z.infer<typeof recipeBundleSchema>["payload"];
}) {
  const { t } = useTranslation();
  const [showJson, setShowJson] = useState(false);
  const jsonTemplate = payload.kind === "template" && payload.format === "json";
  const language =
    payload.kind === "script"
      ? "JavaScript"
      : jsonTemplate && showJson
        ? "JSON"
        : "YAML";
  const code =
    jsonTemplate && !showJson
      ? templateYamlView(payload.source)
      : payload.source;
  return (
    <section className="panel min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>{t("assetLibrary.tabs.code")}</h2>
        {jsonTemplate ? (
          <div className="flex gap-1 rounded-lg bg-muted p-1">
            {["YAML", "JSON"].map((format) => (
              <Button
                key={format}
                type="button"
                size="sm"
                variant={language === format ? "secondary" : "ghost"}
                className={
                  language === format ? "bg-background shadow-sm" : undefined
                }
                aria-pressed={language === format}
                onClick={() => setShowJson(format === "JSON")}
              >
                {format}
              </Button>
            ))}
          </div>
        ) : (
          <span className="text-sm text-muted-foreground">{language}</span>
        )}
      </div>
      <pre
        aria-label={t("recipes.code")}
        className="max-h-[60dvh] min-w-0 max-w-full overflow-auto rounded-md border border-border bg-muted/30 p-3 text-xs leading-5"
        tabIndex={0}
      >
        <Suspense fallback={<Skeleton className="h-32" />}>
          <HighlightedCode code={code} language={language} />
        </Suspense>
      </pre>
    </section>
  );
}
