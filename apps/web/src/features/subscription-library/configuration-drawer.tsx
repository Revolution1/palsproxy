import {siteDateTimeFormat} from "../../i18n";
import {
  FullConfigurationActions,
  type FullConfiguration,
} from "./full-configuration-actions";
import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { subscriptionConfigurationSchema } from "@palsproxy/contracts";
import { api } from "../../lib/api";
import { Button } from "../../components/ui/button";
import { Skeleton } from "../../components/ui/skeleton";
import {
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetClose,
} from "../../components/ui/sheet";
import { Feedback } from "../circle/common";
const HighlightedCode = lazy(() => import("../subscriptions/highlighted-code"));

export function ConfigurationDrawer({ id }: { id: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button type="button" variant="outline">
          {t("configurationPreview.open")}
        </Button>
      </SheetTrigger>
      <SheetContent
        showCloseButton={false}
        className="w-full min-w-0 overflow-y-auto p-5 sm:max-w-3xl"
      >
        <SheetHeader className="p-0">
          <div className="flex items-center justify-between gap-3">
            <SheetTitle>{t("configurationPreview.open")}</SheetTitle>
            <SheetClose asChild>
              <Button variant="ghost">{t("configurationPreview.close")}</Button>
            </SheetClose>
          </div>
          <SheetDescription>{t("configurationPreview.hint")}</SheetDescription>
        </SheetHeader>
        {open && <ConfigurationContent key={id} id={id} />}
      </SheetContent>
    </Sheet>
  );
}
function ConfigurationContent({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const [full, setFull] = useState<FullConfiguration | null>(null);
  const query = useQuery({
    queryKey: ["subscription-configuration-preview", id],
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: () =>
      api(
        `/api/v1/subscriptions/${id}/configuration-preview`,
        subscriptionConfigurationSchema,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        },
      ),
  });
  const data = full ?? query.data;
  // Mounted only while open; do not keep generated configuration in the query cache.
  return (
    <div className="min-w-0 space-y-4">
      <Button
        onClick={() => {
          setFull(null);
          void query.refetch();
        }}
        disabled={query.isFetching}
      >
        {t(
          query.isFetching
            ? "configurationPreview.loading"
            : "configurationPreview.generate",
        )}
      </Button>
      <FullConfigurationActions
        id={id}
        onReveal={setFull}
        revealed={full !== null}
      />
      <Feedback error={query.error} />
      {query.isFetching && <Skeleton className="h-64 w-full" />}
      {data && (full !== null || query.isSuccess) && !query.isFetching && (
        <>
          <div className="space-y-1 text-sm text-muted-foreground">
            <p>
              {t("configurationPreview.metadata", {
                revision: data.revision,
                target: data.target === "surge" ? "Surge" : data.target === "sing-box" ? "sing-box" : "Mihomo",
                format: data.format.toUpperCase(),
              })}
            </p>
            <p>
              {siteDateTimeFormat(i18n.language, {
                dateStyle: "medium",
                timeStyle: "medium",
              }).format(new Date(data.generated_at))}
            </p>
            <p>
              {t(
                data.redacted
                  ? "configurationPreview.redacted"
                  : "configurationPreview.fullWarning",
              )}
            </p>
            {!!data.omitted.length && (
              <p>
                {t("configurationPreview.omitted", {
                  count: data.omitted.length,
                })}
              </p>
            )}
          </div>
          <Suspense fallback={<Skeleton className="h-64 w-full" />}>
            <pre
              tabIndex={0}
              aria-label={t(
                data.redacted
                  ? "configurationPreview.code"
                  : "configurationPreview.fullCode",
                {format: data.format.toUpperCase()},
              )}
              className="min-w-0 max-w-full overflow-auto rounded-md border bg-muted/30 p-3 text-xs"
            >
              <HighlightedCode language={data.format} code={data.format === "conf" ? data.conf : data.format === "json" ? data.json : data.yaml} />
            </pre>
          </Suspense>
        </>
      )}
    </div>
  );
}
