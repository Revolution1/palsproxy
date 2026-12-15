import type { RecipeParameterDefinition } from "@palsproxy/contracts";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/button";

export function RecipeReference({
  id,
  version,
  kind,
}: {
  id: string;
  version: number;
  kind: "script" | "template";
}) {
  const { t } = useTranslation();
  const [result, setResult] = useState<"id" | "agent" | "error">();
  async function copy(mode: "id" | "agent") {
    try {
      await navigator.clipboard.writeText(
        mode === "id" ? id : JSON.stringify({ recipe_id: id, version }),
      );
      setResult(mode);
    } catch {
      setResult("error");
    }
  }
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <span>
        {t(
          kind === "script"
            ? "assetLibrary.scriptId"
            : "assetLibrary.templateId",
        )}
      </span>
      <code className="select-all break-all text-xs">{id}</code>
      <span className="text-muted-foreground">
        {t("recipes.version", { version })}
      </span>
      {(["id", "agent"] as const).map((mode) => {
        const Icon = result === mode ? Check : Copy;
        return (
          <Button
            key={mode}
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => copy(mode)}
          >
            <Icon aria-hidden="true" />
            {t(
              mode === "id" ? "assetLibrary.copyId" : "assetLibrary.copyAgent",
            )}
          </Button>
        );
      })}
      <span
        role="status"
        className={
          result === "error" ? "text-destructive" : "text-muted-foreground"
        }
      >
        {result &&
          t(
            result === "error"
              ? "assetLibrary.manualCopy"
              : result === "agent"
                ? "assetLibrary.agentCopied"
                : "common.copied",
          )}
      </span>
    </div>
  );
}

type RecipeText = RecipeParameterDefinition["label"];

export function recipeText(value: RecipeText, language: string) {
  return typeof value === "string" ? value : value[language.startsWith("zh") ? "zh-CN" : "en"];
}

export function RecipeDescription({ text }: { text?: RecipeText }) {
  const { i18n } = useTranslation();
  return text ? (
    <p className="max-w-prose whitespace-pre-wrap text-sm leading-6 [overflow-wrap:anywhere]">
      {recipeText(text, i18n.language)}
    </p>
  ) : null;
}
