import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { recipeDependenciesSchema } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetTrigger,
  SheetClose,
} from "../../components/ui/sheet";
import { QueryView, Pager } from "../circle/common";
import { useCircleQuery } from "../circle/hooks";

export function RecipeDependencies({
  id,
  version,
  count,
}: {
  id: string;
  version?: number;
  count?: number | null;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (count === null)
    return (
      <span className="text-sm text-muted-foreground">
        {t("assetLibrary.usageUnknown")}
      </span>
    );
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="link"
          className="h-auto max-w-full whitespace-normal p-0 text-left text-sm"
        >
          {count === undefined
            ? t("assetVersions.dependencies")
            : t("assetLibrary.usageCount", { count })}
        </Button>
      </SheetTrigger>
      <SheetContent
        showCloseButton={false}
        className="w-full min-w-0 overflow-y-auto border-border p-5 sm:max-w-xl"
      >
        <SheetHeader className="p-0">
          <div className="flex items-center justify-between gap-3">
            <SheetTitle>{t("assetVersions.dependencies")}</SheetTitle>
            <SheetClose asChild>
              <Button variant="ghost">{t("configurationPreview.close")}</Button>
            </SheetClose>
          </div>
          <SheetDescription>
            {t(
              version
                ? "assetVersions.versionDependencies"
                : "assetVersions.allDependencies",
              { version },
            )}
          </SheetDescription>
        </SheetHeader>
        {open && <RecipeDependencyList id={id} version={version} />}
      </SheetContent>
    </Sheet>
  );
}
export function RecipeDependencyList({
  id,
  version,
}: {
  id: string;
  version?: number;
}) {
  const { t } = useTranslation();
  const [cursor, setCursor] = useState("");
  const query = useCircleQuery(
    `/recipes/${id}/dependencies` + (version ? "?version=" + version : ""),
    recipeDependenciesSchema,
    cursor,
  );
  return (
    <div className="min-w-0 space-y-4">
      <Button
        type="button"
        variant="outline"
        disabled={query.isFetching}
        onClick={() => (cursor ? setCursor("") : void query.refetch())}
      >
        {t("subscriptionHistory.refresh")}
      </Button>
      <QueryView query={query}>
        {query.data && !query.isError && (
          <>
            {!query.data.items.length && (
              <p className="py-5 text-sm text-muted-foreground">
                {t("assetVersions.noDependencies")}
              </p>
            )}
            <ul className="divide-y divide-border">
              {query.data.items.map((item) => (
                <li
                  key={item.id}
                  className="space-y-2 py-4 first:pt-0 last:pb-0"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      className="break-words font-medium underline-offset-4 hover:underline"
                      to={`/subscriptions/${item.id}?tab=advanced`}
                    >
                      {item.name}
                    </Link>
                    <Badge variant="secondary">
                      {t(
                        item.status === "paused"
                          ? "assetVersions.paused"
                          : "assetVersions.active",
                      )}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {item.bindings
                      .map((binding) =>
                        t("assetVersions.binding", {
                          kind: t("assetLibrary.typeNames." + binding.kind),
                          version: binding.version,
                        }),
                      )
                      .join(" · ")}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
      </QueryView>
      {(cursor || query.data?.next_cursor) && (
        <Pager
          cursor={cursor}
          next={query.isError ? null : query.data?.next_cursor}
          onChange={setCursor}
        />
      )}
    </div>
  );
}
