import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { SlidersHorizontal } from "lucide-react";
import {
  defaultGroupInterval,
  groupOptions,
  groupTestUrl,
} from "@palsproxy/contracts";
import { formatNumber } from "../../i18n";
import { CheckField, SelectField } from "../../components/fields";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import type { Group } from "./local-routing";

export function changeGroupType(group: Group, type: Group["type"]): Group {
  const next = { ...group, type };
  if (type !== "load-balance") delete next.strategy;
  if (type !== "url-test") delete next.tolerance;
  if (type === "select") {
    delete next.interval;
    delete next.timeout;
    delete next.url;
    delete next.lazy;
  }
  return next;
}

export function groupSummary(
  group: Group,
  t: ReturnType<typeof useTranslation>["t"],
) {
  if (group.type === "select") return "";
  return [
    group.type === "load-balance" &&
      t("probes." + (group.strategy ?? "consistent-hashing")),
    t("probes.seconds", {
      seconds: formatNumber(group.interval ?? defaultGroupInterval),
    }),
    group.type === "url-test" &&
      (group.tolerance === undefined
        ? t("probes.automatic")
        : t("probes.ms", { ms: formatNumber(group.tolerance) })),
    group.timeout !== undefined &&
      t("probes.wait", { ms: formatNumber(group.timeout) }),
    group.lazy === false && t("probes.always"),
    group.url === groupTestUrl.options[1] && "Cloudflare",
  ]
    .filter(Boolean)
    .join(" · ");
}

function fields(group?: Group) {
  return {
    interval: String(group?.interval ?? defaultGroupInterval),
    tolerance: String(group?.tolerance ?? ""),
    timeout: String(group?.timeout ?? ""),
    lazy: group?.lazy ?? true,
    url: group?.url ?? groupTestUrl.options[0],
    strategy: group?.strategy ?? "consistent-hashing",
  };
}

export function GroupSettings({
  group,
  onChange,
}: {
  group: Group;
  onChange: (group: Group) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [draft, set] = useState(() => fields(group));
  const balance = group.type === "load-balance";
  const test = group.type === "url-test";
  const title = t(balance ? "probes.balance" : "probes.title");
  const summary = groupSummary(group, t);
  const numeric = (name: "interval" | "tolerance" | "timeout") => {
    const schema = groupOptions[name].unwrap();
    const value = draft[name];
    const invalid =
      (value !== "" || name === "interval") &&
      !schema.safeParse(Number(value)).success;
    const inputId = id + name;
    return (
      <div className="grid min-w-0 gap-1.5">
        <Label htmlFor={inputId}>{t("probes." + name)}</Label>
        <Input
          id={inputId}
          type="number"
          inputMode="numeric"
          min={schema.minValue!}
          max={schema.maxValue!}
          required={name === "interval"}
          value={value}
          aria-invalid={invalid}
          aria-describedby={invalid ? inputId + "-error" : undefined}
          placeholder={name === "timeout" ? "5000" : t("probes.default")}
          onChange={(e) => set({ ...draft, [name]: e.target.value })}
        />
        {invalid && (
          <span
            id={inputId + "-error"}
            role="alert"
            className="text-xs text-destructive"
          >
            {t("probes.range", {
              min: formatNumber(schema.minValue!),
              max: formatNumber(schema.maxValue!),
            })}
          </span>
        )}
      </div>
    );
  };
  function apply() {
    const next = { ...group };
    if (draft.interval !== String(defaultGroupInterval))
      next.interval = Number(draft.interval);
    else delete next.interval;
    if (draft.url !== groupTestUrl.options[0]) next.url = draft.url;
    else delete next.url;
    if (test && draft.tolerance !== "")
      next.tolerance = Number(draft.tolerance);
    else delete next.tolerance;
    if (balance) next.strategy = draft.strategy;
    if (draft.timeout !== "") next.timeout = Number(draft.timeout);
    else delete next.timeout;
    if (!draft.lazy) next.lazy = false;
    else delete next.lazy;
    onChange(next);
    setOpen(false);
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (value) set(fields(group));
        setOpen(value);
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          aria-label={title}
          aria-describedby={id + "summary"}
          size="xs"
          variant="ghost"
          className="my-1 h-auto! w-full min-w-0 flex-wrap justify-start! gap-x-2 gap-y-1 bg-muted/50 py-2 whitespace-normal"
        >
          <span className="inline-flex items-center gap-1.5">
            <SlidersHorizontal className="size-3.5" />
            {title}
          </span>
          <span
            id={id + "summary"}
            className="text-left font-normal text-muted-foreground"
          >
            {summary}
          </span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="mt-1 break-words">
            {group.name} · {t("composer." + group.type)}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid min-w-0 gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            apply();
          }}
        >
          {balance && (
            <div className="grid gap-1.5">
              <Label htmlFor={id + "strategy"}>{t("probes.strategy")}</Label>
              <SelectField
                id={id + "strategy"}
                value={draft.strategy}
                onChange={(e) =>
                  set({
                    ...draft,
                    strategy: groupOptions.strategy
                      .unwrap()
                      .parse(e.target.value),
                  })
                }
              >
                {groupOptions.strategy.unwrap().options.map((s) => (
                  <option key={s} value={s}>
                    {t("probes." + s)}
                  </option>
                ))}
              </SelectField>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {t("probes." + draft.strategy + "Hint")}
              </p>
            </div>
          )}
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor={id + "url"}>{t("probes.url")}</Label>
            <SelectField
              id={id + "url"}
              value={draft.url}
              onChange={(e) =>
                set({ ...draft, url: groupTestUrl.parse(e.target.value) })
              }
            >
              {groupTestUrl.options.map((url) => (
                <option key={url} value={url}>
                  {new URL(url).hostname}
                </option>
              ))}
            </SelectField>
            <p className="text-xs text-muted-foreground">
              {t("probes.urlHint")}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {numeric("interval")}
            {test && numeric("tolerance")}
          </div>
          {test && (
            <p className="-mt-2 text-xs leading-relaxed text-muted-foreground">
              {t("probes.toleranceHint")}
            </p>
          )}
          <fieldset className="grid min-w-0 items-center gap-3 border-t pt-2 sm:grid-cols-2">
            <legend className="pr-2 text-xs text-muted-foreground">
              {t("probes.mihomo")}
            </legend>
            {numeric("timeout")}
            <Label className="flex items-center gap-2 sm:mt-5">
              <CheckField
                checked={draft.lazy}
                onChange={(e) => set({ ...draft, lazy: e.target.checked })}
              />
              {t("probes.lazy")}
            </Label>
          </fieldset>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              className="sm:mr-auto"
              onClick={() => set(fields())}
            >
              {t("probes.reset")}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
            >
              {t("interaction.cancel")}
            </Button>
            <Button type="submit">{t("picker.apply")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
