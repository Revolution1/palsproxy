import { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import {
  xhttpExtraSchema,
  validXHTTPExtra,
  type XHTTPExtra,
} from "@palsproxy/contracts";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Badge } from "./ui/badge";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "./ui/collapsible";
const HighlightedCode = lazy(() => import("./highlighted-code"));

export function XHTTPExtraFields({
  value,
  configured = false,
  mode,
  onChange,
  disabled = false,
}: {
  value?: XHTTPExtra;
  configured?: boolean;
  mode?: string;
  onChange: (value: XHTTPExtra | undefined) => void;
  disabled?: boolean;
}) {
  const id = useId(),
    { t } = useTranslation(),
    [error, setError] = useState(false);
  const readVersion = useRef(0),
    change = useRef(onChange);
  change.current = onChange;
  useEffect(() => {
    readVersion.current++;
    return () => {
      readVersion.current++;
    };
  }, [mode, value, disabled]);
  const loaded = value !== undefined && Object.keys(value).length > 0,
    clearing = configured && value !== undefined && !loaded;
  const invalid =
    value !== undefined &&
    !validXHTTPExtra({
      network: "xhttp",
      xhttp_mode: mode,
      xhttp_extra: value,
    });
  return (
    <Collapsible className="min-w-0 space-y-3 rounded-lg border p-3 sm:col-span-2">
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-auto w-full justify-between gap-2 whitespace-normal text-left"
          disabled={disabled}
        >
          <span>
            {t("xhttpExtra.title")}
            {configured && (
              <Badge variant="secondary" className="ml-2">
                {t("xhttpExtra.configured")}
              </Badge>
            )}
          </span>
          <ChevronDown className="size-4 shrink-0" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="min-w-0 space-y-4">
        <p className="text-sm text-muted-foreground">{t("xhttpExtra.hint")}</p>
        {configured && value === undefined && (
          <p role="status" className="rounded-md bg-muted p-3 text-sm">
            {t("xhttpExtra.keepHint")}
          </p>
        )}
        <div className="space-y-2">
          <Label htmlFor={id}>{t("xhttpExtra.file")}</Label>
          <Input
            id={id}
            type="file"
            accept="application/json,.json"
            disabled={disabled}
            aria-describedby={id + "-error"}
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              const version = ++readVersion.current;
              setError(false);
              try {
                if (file.size > 32768) throw new Error();
                const parsed = xhttpExtraSchema.safeParse(
                  JSON.parse(await file.text()),
                );
                if (!parsed.success) throw new Error();
                if (version === readVersion.current)
                  change.current(parsed.data);
              } catch {
                if (version === readVersion.current) setError(true);
              }
            }}
          />
        </div>
        {(error || invalid) && (
          <p
            id={id + "-error"}
            role="alert"
            className="text-sm text-destructive"
          >
            {t(error ? "xhttpExtra.invalidFile" : "xhttpExtra.invalidMode")}
          </p>
        )}
        {loaded && (
          <>
            <p className="text-sm text-muted-foreground">
              {t("xhttpExtra.replaceHint")}
            </p>
            <pre
              aria-label={t("xhttpExtra.preview")}
              className="max-h-64 min-w-0 overflow-auto rounded-md border bg-muted/30 p-3 text-xs"
            >
              <Suspense fallback={t("common.loading")}>
                <HighlightedCode
                  language="json"
                  code={JSON.stringify(value, null, 2)}
                />
              </Suspense>
            </pre>
          </>
        )}
        {clearing && (
          <p role="status" className="text-sm">
            {t("xhttpExtra.clearing")}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {(loaded || configured) && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled || clearing}
              onClick={() => {
                readVersion.current++;
                setError(false);
                onChange({});
              }}
            >
              {t("xhttpExtra.clear")}
            </Button>
          )}
          {value !== undefined && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={() => {
                readVersion.current++;
                setError(false);
                onChange(undefined);
              }}
            >
              {t(configured ? "xhttpExtra.keep" : "xhttpExtra.reset")}
            </Button>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
