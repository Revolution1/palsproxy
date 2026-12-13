import { Link } from "react-router-dom";
import { Code2, Copy, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { builtinRecipeSchema, officialRouting } from "@palsproxy/contracts";
import { Badge } from "../../components/ui/badge";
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
    `/builtin-recipes/${slug}/versions/${version}`,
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
          {query.data && (
            <AssetCode
              source={query.data.bundle.payload.source}
              kind="script"
            />
          )}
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
    <section className="min-w-0 space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Code2 className="size-4" aria-hidden="true" />
        <strong>{t("routing.title")}</strong>
        <span className="text-xs text-muted-foreground">v{version}</span>
        <Badge variant="secondary">{t("routing.official")}</Badge>
        <Badge variant="outline">{t("routing.script")}</Badge>
        <Badge variant="outline">{t("routing.default")}</Badge>
      </div>
      <p className="text-sm text-muted-foreground">{t("routing.summary")}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setAction("source")}
        >
          <Code2 />
          {t("routing.source")}
        </Button>
        {configure && (
          <Button type="button" size="sm" variant="outline" onClick={configure}>
            <SlidersHorizontal />
            {t("routing.configure")}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => setAction("copy")}
        >
          <Copy />
          {t("routing.copy")}
        </Button>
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
          path={`/builtin-recipes/${slug}/copies`}
          hint={t("routing.details")}
          close={close}
          onCopied={(href) => {
            setCopy(href);
            close();
          }}
        />
      )}
    </section>
  );
}
