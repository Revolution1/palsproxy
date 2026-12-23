import { Link } from "react-router-dom";
import { ChevronDown, Code2, Copy, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { builtinRecipeSchema, officialRouting } from "@palsproxy/contracts";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../../components/ui/dialog";
import { QueryView } from "../circle/common";
import { useCircleQuery } from "../circle/hooks";
import { AssetCode } from "../recipe-library/asset-code";
import { CopyRecipe } from "../recipe-library/shared-copy";

const { slug, version } = officialRouting;
function ScriptSource({ close }: { close: () => void }) {
  const { t } = useTranslation();
  const query = useCircleQuery(
    `/builtin-recipes/${slug}/versions/${version}?rules=active`,
    builtinRecipeSchema,
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-h-[90dvh] min-w-0 overflow-auto sm:max-w-3xl">
        <DialogTitle>
          {t("routing.title")} · v{version}
        </DialogTitle>
        <DialogDescription>{t("routing.details")}</DialogDescription>
        <QueryView query={query}>
          {query.data && <AssetCode payload={query.data.bundle.payload} />}
        </QueryView>
      </DialogContent>
    </Dialog>
  );
}

export function OfficialScript({ configure }: { configure?: () => void }) {
  const { t } = useTranslation();
  const [action, setAction] = useState<"source" | "copy">();
  const [copy, setCopy] = useState<string>();
  const close = () => setAction(undefined);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
            >
              {t("routing.officialPlan")} <ChevronDown aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="w-72 max-w-[calc(100vw-2rem)]"
          >
            <div className="grid gap-1 px-2 py-2 text-sm">
              <strong>
                {t("routing.officialPlan")} · {t("routing.default")}{" "}
                {t("routing.script")} v{version}
              </strong>
              <span className="text-muted-foreground">
                {t("routing.summary")}
              </span>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setAction("source")}>
              <Code2 aria-hidden />
              {t("routing.source")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setAction("copy")}>
              <Copy aria-hidden />
              {t("routing.copy")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {configure && (
          <Button type="button" size="sm" variant="outline" onClick={configure}>
            <SlidersHorizontal />
            {t("routing.configure")}
          </Button>
        )}
      </div>
      {copy && (
        <p role="status">
          <Link className="underline" to={copy} target="_blank" rel="noopener">
            {t("routing.openCopy")}
          </Link>
        </p>
      )}
      {action === "source" && <ScriptSource close={close} />}
      {action === "copy" && (
        <CopyRecipe
          data={{ name: t("routing.title"), version }}
          path={`/builtin-recipes/${slug}/copies?rules=active`}
          hint={t("routing.details")}
          close={close}
          onCopied={(href) => {
            setCopy(href);
            close();
          }}
        />
      )}
    </>
  );
}
