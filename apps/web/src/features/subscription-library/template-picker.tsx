import { RecipeBinding } from "./recipe-binding";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  recipesResponseSchema,
  type SubscriptionInput,
} from "@palsproxy/contracts";
import { useCircleQuery } from "../circle/hooks";
import { QueryView, Pager } from "../circle/common";
import { Button } from "../../components/ui/button";
import { HelpTip } from "../../components/help-tip";

type Binding = NonNullable<SubscriptionInput["template"]>;
export function TemplatePicker({
  value,
  onChange,
  disabled,
  kind,
}: {
  value: Binding | null;
  onChange: (value: Binding | null) => void;
  disabled: boolean;
  kind?: "script";
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState("");
  return (
    <section className="rounded-lg border p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>
          {t(
            kind
              ? "subscriptionBindings.script"
              : "subscriptions.templateTitle",
          )}
          <HelpTip
            label={t(
              kind
                ? "subscriptionBindings.script"
                : "subscriptions.templateTitle",
            )}
          >
            {t(
              kind
                ? "subscriptionBindings.scriptPickerHint"
                : "subscriptions.templateHint",
            )}
          </HelpTip>
        </strong>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {t(
            kind
              ? "subscriptionBindings.chooseScript"
              : "subscriptions.chooseTemplate",
          )}
        </Button>
      </div>
      {value ? (
        <RecipeBinding
          key={value.recipe_id + ":" + value.version}
          value={value}
          onChange={onChange}
          disabled={disabled}
        />
      ) : (
        <p className="text-sm">
          {t(
            kind
              ? "subscriptionBindings.noScript"
              : "subscriptions.defaultTemplate",
          )}
        </p>
      )}
      {value && (
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          onClick={() => onChange(null)}
        >
          {t(
            kind
              ? "subscriptionBindings.noScript"
              : "subscriptions.defaultTemplate",
          )}
        </Button>
      )}
      {open && (
        <Choices
          kind={kind}
          cursor={cursor}
          setCursor={setCursor}
          disabled={disabled}
          value={value}
          onChange={(binding) => {
            onChange(binding);
            setOpen(false);
          }}
        />
      )}
    </section>
  );
}
function Choices({
  cursor,
  kind,
  setCursor,
  disabled,
  value,
  onChange,
}: {
  cursor: string;
  kind?: "script";
  setCursor: (cursor: string) => void;
  disabled: boolean;
  value: Binding | null;
  onChange: (value: Binding) => void;
}) {
  const { t, i18n } = useTranslation();
  const query = useCircleQuery(
    "/recipes?kind=" + (kind ?? "template"),
    recipesResponseSchema,
    cursor,
  );
  const templates = (query.data?.items ?? []).filter(
    (item) => !kind || item.kind === kind,
  );
  return (
    <QueryView query={query}>
      <p className="hint">
        {t(
          kind
            ? "subscriptionBindings.scriptPickerHint"
            : "subscriptions.templateHint",
        )}
      </p>
      {!templates.length && <p>{t("subscriptions.noTemplates")}</p>}
      {templates.map((item) => (
        <Button
          key={item.id}
          type="button"
          variant={
            value?.recipe_id === item.id && value.version === item.version
              ? "secondary"
              : "outline"
          }
          disabled={disabled}
          className="h-auto w-full justify-start whitespace-normal break-all text-left"
          aria-pressed={
            value?.recipe_id === item.id && value.version === item.version
          }
          onClick={() =>
            onChange({ recipe_id: item.id, version: item.version })
          }
        >
          {item.name} · {t("recipes." + item.kind)} ·{" "}
          {t("recipes.version", {
            version: new Intl.NumberFormat(i18n.language).format(item.version),
          })}
        </Button>
      ))}
      <Pager
        cursor={cursor}
        next={query.data?.next_cursor}
        onChange={setCursor}
      />
    </QueryView>
  );
}
