import {siteDateTimeFormat} from "../../i18n";
import {
  FullConfigurationActions,
  type FullConfiguration,
} from "./full-configuration-actions";
import { IncompatibleNodes, PreviewFeedback, useConfigurationPreview } from "./format-compatibility";
import { lazy, Suspense, useContext, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Route } from "lucide-react";
import { OutputFormat, outputLabel } from "./output-format";
import { configurationText, isNodeListTarget, type SubscriptionTarget } from "@palsproxy/contracts";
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
import { queryAccessDenied } from "../circle/common";
import { ActorContext } from "../circle/hooks";
const HighlightedCode = lazy(() => import("../subscriptions/highlighted-code"));

export function ConfigurationDrawer({ id, name, initialTarget = "clash-meta" }: { id: string; name: string; initialTarget?: SubscriptionTarget }) {
  const { t } = useTranslation();
  const actor = useContext(ActorContext);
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
        {open && (
          <ConfigurationContent
            key={actor + ":" + id}
            actor={actor}
            id={id}
            name={name}
            initialTarget={initialTarget}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
function ConfigurationContent({ actor, id, name, initialTarget }: {
  name: string;
  actor: string;
  id: string;
  initialTarget: SubscriptionTarget;
}) {
  const { t, i18n } = useTranslation();
  const [target, setTarget] = useState<SubscriptionTarget>(initialTarget);
  const [full, setFull] = useState<FullConfiguration | null>(null);
  const query = useConfigurationPreview(actor, id, target);
  const denied = queryAccessDenied(query);
  useEffect(() => {
    if (denied) setFull(null);
  }, [denied]);
  const data = denied ? undefined : (full?.target === target ? full : null) ?? query.data;
  // Mounted only while open; do not keep generated configuration in the query cache.
  return (
    <div className="min-w-0 space-y-4">
      <OutputFormat value={target} onChange={(next) => { setFull(null); setTarget(next); }} />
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
      {!denied && (
        <FullConfigurationActions
          key={target}
          id={id}
          name={name}
          target={target}
          onReveal={setFull}
          revealed={full !== null}
        />
      )}
      <PreviewFeedback error={query.error} />
      {query.isFetching && <Skeleton className="h-64 w-full" />}
      {data && (full !== null || query.isSuccess) && !query.isFetching && (
        <>
          <div className="space-y-1 text-sm text-muted-foreground">
            <p>
              {t("configurationPreview.metadata", {
                revision: data.revision,
                target: outputLabel(data.target,t("configurationPreview.auto")),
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
            {data.redacted && !isNodeListTarget(data.target) && (
              <div className="flex items-start gap-2 rounded-md bg-muted/50 p-3">
                <Route aria-hidden className="mt-0.5 size-4 shrink-0 text-info" />
                <div className="min-w-0 space-y-1">
                  <p className="font-medium text-foreground">
                    {t("configurationPreview.routing", data.routing)}
                  </p>
                  <p>{data.routing.specific_rules
                    ? t("configurationPreview.specificRules", { count: data.routing.specific_rules })
                    : t("configurationPreview.fallbackOnly")}</p>
                </div>
              </div>
            )}
            {!!data.omitted.length && (
              <p>
                {t("configurationPreview.omitted", {
                  count: data.omitted.length,
                })}
              </p>
            )}
          </div>
          <IncompatibleNodes nodes={data.incompatible} />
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
              {data.format === "txt" ? <code className="whitespace-pre-wrap break-all">{data.text}</code> :
              <HighlightedCode language={data.format} code={configurationText(data)} />}
            </pre>
          </Suspense>
        </>
      )}
    </div>
  );
}
