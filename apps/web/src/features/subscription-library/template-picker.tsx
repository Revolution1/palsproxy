import { parseTemplateSource } from "@palsproxy/subscriptions/template-source";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  recipeDraftTemplateSchema,
  recipeVersionContentSchema,
  recipesResponseSchema,
  z,
  type SubscriptionInput,
} from "@palsproxy/contracts";
import {
  useCircleQuery,
  circleQueryOptions,
  ActorContext,
} from "../circle/hooks";
import { Feedback, QueryView, Pager } from "../circle/common";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "../../components/ui/dialog";
import { RecipeBinding } from "./recipe-binding";

type Binding = NonNullable<SubscriptionInput["template"]>;
const capabilities = z.object({ script_sdk_versions: z.array(z.string()) });

export function TemplatePicker({
  value,
  onChange,
  disabled,
  kind,
  selectedKind,
}: {
  value: Binding | null;
  onChange: (value: Binding | null, kind?: "script" | "template") => void;
  disabled: boolean;
  kind?: "script";
  selectedKind?: "script" | "template";
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState("");
  const actor = useContext(ActorContext);
  const client = useQueryClient();
  const [checking, setChecking] = useState(false);
  const [draftOnly, setDraftOnly] = useState<string[]>([]);
  const [error, setError] = useState<unknown>(null);
  const current = kind ?? selectedKind;
  const caps = useCircleQuery("/capabilities", capabilities);
  const enabled = caps.data?.script_sdk_versions.includes("1");
  const query = useQuery({
    ...circleQueryOptions(
      actor,
      kind ? "/recipes?kind=script" : "/recipes",
      recipesResponseSchema,
      cursor,
    ),
    enabled: open,
  });
  const close = () => {
    if (checking) return;
    setError(null);
    setOpen(false);
    setCursor("");
  };
  const choose = (next: Binding | null, type?: "script" | "template") => {
    if (
      next?.recipe_id !== value?.recipe_id ||
      next?.version !== value?.version
    )
      onChange(next, type);
    close();
  };
  async function select(binding: Binding, type: "template" | "script") {
    setError(null);
    if (type === "template") {
      setChecking(true);
      try {
        const data = await client.fetchQuery(
          circleQueryOptions(
            actor,
            "/recipes/" + binding.recipe_id + "/versions/" + binding.version,
            recipeVersionContentSchema,
          ),
        );
        if (
          data.bundle.payload.kind === "template" && recipeDraftTemplateSchema.safeParse(
            parseTemplateSource(data.bundle.payload),
          ).success
        ) {
          setDraftOnly((ids) => [
            ...ids,
            binding.recipe_id + ":" + binding.version,
          ]);
          return;
        }
      } catch (e) {
        setError(e);
        return;
      } finally {
        setChecking(false);
      }
    }
    choose(binding, type);
  }
  const label = t(kind ? "subscriptionBindings.chooseScript" : "plans.change");
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>{t(kind ? "subscriptionBindings.script" : "plans.title")}</h2>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          onClick={() => setOpen(true)}
        >
          {label}
        </Button>
      </div>
      {current === "script" && enabled === false && (
        <p role="alert">{t("plans.off")}</p>
      )}
      {value && (
        <RecipeBinding
          key={value.recipe_id}
          value={value}
          disabled={disabled}
          onChange={(next) => onChange(next, current)}
        />
      )}
      {value && (
        <Button
          type="button"
          variant="outline"
          disabled={disabled || checking}
          onClick={() => choose(null)}
        >
          {t(kind ? "subscriptionBindings.noScript" : "plans.restore")}
        </Button>
      )}
      <Dialog
        open={open}
        onOpenChange={(next) => (next ? setOpen(true) : close())}
      >
        <DialogContent className="max-h-[85dvh] overflow-auto">
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>
            {t(kind ? "subscriptionBindings.scriptPickerHint" : "plans.hint")}
          </DialogDescription>
          {!kind && (
            <Button
              type="button"
              variant={!value ? "secondary" : "outline"}
              aria-pressed={!value}
              className="justify-start"
              disabled={disabled || checking}
              onClick={() => choose(null)}
            >
              {t("routing.title")} · {t("routing.official")}
            </Button>
          )}
          <Feedback error={error} />
          <QueryView query={query}>
            {!query.data?.items.length && (
              <p className="hint">{t("plans.empty")}</p>
            )}
            {query.data?.items.map((item) => {
              const active =
                value?.recipe_id === item.id && value.version === item.version;
              const draft = draftOnly.includes(item.id + ":" + item.version);
              const blocked = item.kind === "script" && !enabled;
              return (
                <Button
                  key={item.id}
                  type="button"
                  variant={active ? "secondary" : "outline"}
                  aria-pressed={active}
                  disabled={disabled || blocked || checking || draft}
                  className="h-auto w-full flex-wrap justify-between gap-2 whitespace-normal break-words py-3 text-left"
                  onClick={() =>
                    void select(
                      { recipe_id: item.id, version: item.version },
                      item.kind,
                    )
                  }
                >
                  <span className="min-w-0 break-all">{item.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {draft
                      ? t("plans.draftOnly")
                      : blocked
                        ? t(caps.isPending ? "plans.checking" : "plans.off")
                        : t("recipes." + item.kind)}
                  </span>
                </Button>
              );
            })}
            <Pager
              cursor={cursor}
              next={query.data?.next_cursor}
              onChange={setCursor}
            />
          </QueryView>
        </DialogContent>
      </Dialog>
    </>
  );
}
