import { useState } from "react";
import { Button } from "../../components/ui/button";
import { serviceCandidates, type RoutingPreview } from "./routing-preview";
import { useTranslation } from "react-i18next";
import { officialRouting, type SmartRouting } from "@palsproxy/contracts";
import { SelectField } from "../../components/fields";
import { Label } from "../../components/ui/label";

export function RoutingPreferences({
  value = {},
  disabled,
  onChange,
  detail,
  preview,
}: {
  value?: SmartRouting;
  detail?: boolean;
  preview?: RoutingPreview;
  disabled: boolean;
  onChange: (routing: SmartRouting) => void;
}) {
  const { t, i18n } = useTranslation();
  const names = new Intl.DisplayNames(i18n.language, { type: "region" });
  const regions = new Set([
    ...officialRouting.regions,
    ...officialRouting.services.map((key) => value[key]),
  ]);
  const [more, setMore] = useState(false);
  const services = officialRouting.services.filter(
    (key) =>
      !detail ||
      more ||
      value[key] ||
      ["openai", "netflix", "disney", "youtube"].includes(key),
  );
  const groups = [
    { title: "plans.ai", keys: ["openai", "claude", "gemini"] },
    { title: "plans.media", keys: ["netflix", "disney", "youtube"] },
    { title: "plans.other", keys: ["sensitive", "gaming"] },
  ];
  const blocked = preview
    ? officialRouting.services.filter(
        (key) => !serviceCandidates(preview, key).length,
      )
    : [];
  return (
    <fieldset className="min-w-0 space-y-3" disabled={disabled}>
      <legend className={detail ? "sr-only" : "mb-1 font-medium"}>
        {t("routing.regions")}
      </legend>
      <p className="text-sm text-muted-foreground">
        {t(detail ? "detail.hint" : "routing.hint")}
      </p>
      {groups.map((group) => {
        const visible = services.filter((key) => group.keys.includes(key));
        if (!visible.length) return null;
        return (
          <fieldset key={group.title} className="min-w-0">
            <legend className="mb-2 text-sm font-semibold">
              {t(group.title)}
            </legend>
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {visible.map((key) => {
                const candidates = preview
                  ? serviceCandidates(preview, key)
                  : undefined;
                return (
                  <div key={key} className="grid min-w-0 gap-1.5">
                    <Label htmlFor={"routing-" + key}>
                      {t("routing." + key)}
                    </Label>
                    <SelectField
                      id={"routing-" + key}
                      value={value[key] ?? "auto"}
                      disabled={disabled}
                      onChange={(event) => {
                        const next = { ...value };
                        if (event.target.value === "auto") delete next[key];
                        else next[key] = event.target.value;
                        onChange(next);
                      }}
                    >
                      <option value="auto">
                        {t(
                          ["openai", "claude", "gemini", "sensitive"].includes(
                            key,
                          )
                            ? "routing.stable"
                            : "routing.fast",
                        )}
                      </option>
                      {[...regions].map(
                        (code) =>
                          code && (
                            <option key={code} value={code}>
                              {names.of(code)} ({code})
                            </option>
                          ),
                      )}
                    </SelectField>
                    {candidates?.length === 0 && value[key] && (
                      <p className="text-xs text-destructive">
                        {t("plans.noMatch")}
                      </p>
                    )}
                    {candidates && candidates.length > 0 && (
                      <p className="break-words text-xs text-muted-foreground">
                        {t("detail.matches", {
                          count: candidates.length,
                          names:
                            candidates
                              .slice(0, 2)
                              .map((n) => n.name)
                              .join(" · ") +
                            (candidates.length > 2 ? " …" : ""),
                        })}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </fieldset>
        );
      })}
      {blocked.length > 0 && (
        <p role="status" className="text-sm text-destructive">
          {t("detail.blocked", {
            services: blocked.map((k) => t("routing." + k)).join(" / "),
          })}
        </p>
      )}
      {detail && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-expanded={more}
          onClick={() => setMore(!more)}
        >
          {t(more ? "detail.less" : "detail.all")}
        </Button>
      )}
    </fieldset>
  );
}
