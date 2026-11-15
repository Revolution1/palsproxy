import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { SourceUpstreamHeaders } from "@palsproxy/contracts";
import { SelectField } from "../../components/fields";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { HelpTip } from "../../components/help-tip";
import { FieldError } from "../../components/form-feedback";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";
import { Button } from "../../components/ui/button";

export function SourceHeaderFields({
  value,
  onChange,
  configured = [],
  disabled = false,
  invalid,
}: {
  value: SourceUpstreamHeaders | undefined;
  onChange: (value: SourceUpstreamHeaders | undefined) => void;
  configured?: string[];
  disabled?: boolean;
  invalid?: unknown;
}) {
  const { t } = useTranslation(),
    id = useId();
  const [open, setOpen] = useState(false),
    [mode, setMode] = useState(() =>
      value === undefined
        ? "keep"
        : Object.keys(value).length
          ? "replace"
          : "clear",
    );
  useEffect(() => {
    if (value === undefined) setMode("keep");
    else if (Object.keys(value).length) setMode("replace");
  }, [value]);
  useEffect(() => {
    if (invalid) setOpen(true);
  }, [invalid]);
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="source-form-fields rounded-lg border border-border p-4"
    >
      <CollapsibleTrigger asChild>
        <Button type="button" variant="ghost">
          {t("sourceHeaders.title")}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-3 grid gap-3">
        <p className="hint">{t("sourceHeaders.hint")}</p>
        <p className="hint">
          {t("sourceHeaders.configured", {
            names: configured.length
              ? configured.join(", ")
              : t("sourceHeaders.none"),
          })}
        </p>
        <div className="flex items-center gap-2">
          <Label htmlFor={id}>{t("sourceHeaders.action")}</Label>
          <HelpTip label={t("sourceHeaders.help")}>
            {t("sourceHeaders.originHint")}
          </HelpTip>
        </div>
        <SelectField
          id={id}
          value={mode}
          disabled={disabled}
          onChange={(e) => {
            setMode(e.target.value);
            onChange(e.target.value === "keep" ? undefined : {});
          }}
        >
          {(["keep", "replace", "clear"] as const).map((m) => (
            <option value={m} key={m}>
              {t("sourceHeaders." + m)}
            </option>
          ))}
        </SelectField>
        {mode === "replace" && (
          <div className="grid gap-4">
            {(["User-Agent", "Accept", "Authorization"] as const).map(
              (name) => (
                <div className="grid gap-2" key={name}>
                  <Label htmlFor={id + name}>{name}</Label>
                  <Input
                    id={id + name}
                    type="password"
                    autoComplete="off"
                    value={value?.[name] ?? ""}
                    disabled={disabled}
                    maxLength={
                      name === "Authorization"
                        ? 2048
                        : name === "Accept"
                          ? 512
                          : 256
                    }
                    aria-invalid={
                      !!invalid && !!(invalid as Record<string, unknown>)[name]
                    }
                    aria-describedby={id + name + "-error"}
                    onChange={(e) => {
                      const next = { ...value };
                      if (e.target.value) next[name] = e.target.value;
                      else delete next[name];
                      onChange(next);
                    }}
                  />
                  <FieldError
                    id={id + name + "-error"}
                    invalid={
                      invalid && (invalid as Record<string, unknown>)[name]
                    }
                  />
                </div>
              ),
            )}
          </div>
        )}
        <FieldError invalid={invalid} />
      </CollapsibleContent>
    </Collapsible>
  );
}
