import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { Skeleton } from "../../components/ui/skeleton";
const HighlightedCode = lazy(() => import("../subscriptions/highlighted-code"));
export function AssetCode({
  source,
  kind,
}: {
  source: string;
  kind: "template" | "script";
}) {
  const { t } = useTranslation();
  return (
    <section className="panel min-w-0 space-y-4">
      <h2>{t("assetLibrary.tabs.code")}</h2>
      <p className="text-sm text-muted-foreground">
        {kind === "script" ? "JavaScript" : "JSON"} · SDK 1
      </p>
      <pre
        className="max-h-[55dvh] min-w-0 overflow-auto rounded-md border border-border bg-muted/30 p-3 text-xs"
        tabIndex={0}
      >
        <Suspense fallback={<Skeleton className="h-32" />}>
          <HighlightedCode
            code={source}
            language={kind === "script" ? "javascript" : "json"}
          />
        </Suspense>
      </pre>
    </section>
  );
}
